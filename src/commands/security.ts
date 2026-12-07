import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ComponentType,
  EmbedBuilder,
  PermissionFlagsBits,
  SlashCommandBuilder,
  type GuildMember,
  type Message,
} from 'discord.js';
import { config } from '../config.js';
import { isBotAdmin, type BotContext, type CommandModule } from '../types.js';
import { decorateEmbedPayload } from '../utils/embedDecorator.js';

const SCAM_PATTERNS: RegExp[] = [
  /\b(free\s+nitro|discord\s+nitro\s+gift|claim\s+your\s+nitro|steam\s*gift|steamcommunity\.|airdrop\s+claim|claim\s+airdrop|wallet\s*drainer|seed\s*phrase)\b/i,
  /(discord\.gg\/|discord\.com\/invite\/|discordapp\.com\/invite\/)/i,
  /(@everyone|@here)[\s\S]{0,120}(https?:\/\/|discord\.gg\/|t\.me\/)/i,
  /\b(bit\.ly|tinyurl\.com|rb\.gy|is\.gd|t\.co|cutt\.ly|shorturl\.at)\/\S+/i,
  /\b(crypto\s+giveaway|elon\s+musk|double\s+your\s+(btc|eth|crypto)|guaranteed\s+profit)[\s\S]{0,120}(https?:\/\/|t\.me\/)/i,
];

const URL_REGEX =
  /(https?:\/\/\S+|www\.\S+|discord\.gg\/\S+|discord\.com\/invite\/\S+|t\.me\/\S+|\b[a-z0-9-]{2,}\.(com|net|org|io|gg|xyz|co|me|app|site|club|link|info|ru|tk|top|vip|bet)(?:\/\S*)?\b)/i;

const userFloodTracker = new Map<string, { timestamps: number[]; lastContent: string; duplicateCount: number }>();
const recentJoinTracker = new Map<string, number[]>();

function isImmuneMember(message: Message): boolean {
  if (config.ownerIds.includes(message.author.id)) return true;
  const member = message.member;
  if (!member) return false;
  if (member.permissions.has(PermissionFlagsBits.Administrator)) return true;
  if (member.permissions.has(PermissionFlagsBits.ManageGuild)) return true;
  if (config.adminRoleId && member.roles.cache.has(config.adminRoleId)) return true;
  return false;
}

function sendTempNotice(message: Message, embed: EmbedBuilder, deleteAfterMs = 6000): void {
  const ch = message.channel;
  if (!ch || !('send' in ch)) return;
  (ch as any)
    .send(decorateEmbedPayload({ embeds: [embed] }))
    .then((sent: Message) => {
      if (deleteAfterMs > 0) {
        setTimeout(() => void sent.delete().catch(() => {}), deleteAfterMs).unref();
      }
    })
    .catch(() => {});
}

export async function enforceServerSecurity(message: Message, ctx: BotContext): Promise<boolean> {
  if (!message.guild || !message.member) return false;
  if (message.author.id === ctx.client.user?.id) return false;

  const guildId = message.guild.id;
  const antiRaid = ctx.db.isGuildSecurityEnabled(guildId, 'antiraid');
  const antiScam = ctx.db.isGuildSecurityEnabled(guildId, 'antiscam');
  const noLinks = ctx.db.isGuildSecurityEnabled(guildId, 'nolinks');

  if (!antiRaid && !antiScam && !noLinks) return false;

  // Block foreign bots / webhook raid spam when Anti-Bot-Raid is active
  if (antiRaid && (message.author.bot || message.webhookId)) {
    await message.delete().catch(() => {});
    if (message.author.bot && message.member.kickable) {
      await message.member.kick('HOKAS Anti-Bot-Raid: Foreign bot blocked').catch(() => {});
    }
    return true;
  }

  if (message.author.bot || isImmuneMember(message)) return false;

  const now = Date.now();

  // 1. Anti-Bot-Raid & Flood Guard (`/bot spam off`)
  if (antiRaid) {
    const mentionCount = message.mentions.users.size + message.mentions.roles.size + (message.mentions.everyone ? 5 : 0);
    const key = `${guildId}:${message.author.id}`;
    const entry = userFloodTracker.get(key) ?? { timestamps: [], lastContent: '', duplicateCount: 0 };
    entry.timestamps = entry.timestamps.filter((t) => now - t < 4_500);
    entry.timestamps.push(now);

    const normalized = message.content.trim().toLowerCase();
    if (normalized.length >= 6 && normalized === entry.lastContent) {
      entry.duplicateCount++;
    } else {
      entry.lastContent = normalized;
      entry.duplicateCount = 1;
    }
    userFloodTracker.set(key, entry);

    const isFlood = entry.timestamps.length >= 5 || entry.duplicateCount >= 3 || mentionCount >= 4;
    if (isFlood) {
      await message.delete().catch(() => {});
      let actionNote = 'deleted spam messages';
      if (message.member.kickable) {
        await message.member.kick('HOKAS Anti-Raid: Spam / mass-mention raid detected').catch(() => {});
        actionNote = 'kicked for raid/spam flood';
      } else if (message.member.moderatable) {
        await message.member.timeout(10 * 60_000, 'HOKAS Anti-Raid: Spam / mass-mention flood').catch(() => {});
        actionNote = 'timed out (10m) for spam flood';
      }
      sendTempNotice(
        message,
        new EmbedBuilder()
          .setColor(0xf43f5e)
          .setTitle('🛡️ Anti-Raid Guard Triggered')
          .setDescription(`<@${message.author.id}> was **${actionNote}**.`),
        10_000,
      );
      return true;
    }
  }

  // 2. Anti-Scam Instant Kick (`/spam off`)
  if (antiScam) {
    const content = message.content;
    const isScam = SCAM_PATTERNS.some((rx) => rx.test(content));
    if (isScam) {
      await message.delete().catch(() => {});
      let kicked = false;
      if (message.member.kickable) {
        await message.member
          .kick('HOKAS Security (/spam off): Scam / phishing link or message detected')
          .then(() => {
            kicked = true;
          })
          .catch(() => {});
      }
      sendTempNotice(
        message,
        new EmbedBuilder()
          .setColor(0xf43f5e)
          .setTitle('🚨 Scam / Spam Blocked')
          .setDescription(
            kicked
              ? `Removed scam message and **kicked** <@${message.author.id}> immediately.`
              : `Removed scam message from <@${message.author.id}> (grant bot **Kick Members** permission for auto-kick).`,
          ),
        10_000,
      );
      return true;
    }
  }

  // 3. No Links Allowed (`/link disable`)
  if (noLinks && URL_REGEX.test(message.content)) {
    await message.delete().catch(() => {});
    sendTempNotice(
      message,
      new EmbedBuilder()
        .setColor(0xf59e0b)
        .setTitle('🔗 Links Disabled')
        .setDescription(`<@${message.author.id}>, sending links is disabled in this server.`),
      6_000,
    );
    return true;
  }

  return false;
}

export async function handleGuildMemberJoinSecurity(member: GuildMember, ctx: BotContext): Promise<void> {
  if (!ctx.db.isGuildSecurityEnabled(member.guild.id, 'antiraid')) return;

  // Block unauthorized bots added while Anti-Bot-Raid is active
  if (member.user.bot && member.id !== ctx.client.user?.id) {
    if (member.kickable) {
      await member.kick('HOKAS Anti-Bot-Raid (/bot spam off): Unauthorized bot join blocked').catch(() => {});
    }
    return;
  }

  // Join spike detection (>= 5 joins within 10 seconds)
  const now = Date.now();
  const list = (recentJoinTracker.get(member.guild.id) ?? []).filter((t) => now - t < 10_000);
  list.push(now);
  recentJoinTracker.set(member.guild.id, list);

  if (list.length >= 5 && member.kickable) {
    await member.kick('HOKAS Anti-Raid (/bot spam off): Sudden join raid spike detected').catch(() => {});
  }
}

export const privacyCommand: CommandModule = {
  data: new SlashCommandBuilder()
    .setName('privacy')
    .setDescription('Set your profile & balance visibility to Public or Private')
    .addStringOption((opt) =>
      opt
        .setName('mode')
        .setDescription('Choose Public or Private')
        .addChoices(
          { name: 'Private (hide balance & profile from others)', value: 'private' },
          { name: 'Public (allow others to view)', value: 'public' },
        ),
    ),
  async execute(interaction, ctx) {
    const mode = interaction.options.getString('mode');
    if (mode === 'private' || mode === 'public') {
      const isPrivate = mode === 'private';
      ctx.db.setUserPrivacy(interaction.user.id, isPrivate, interaction.user.username);
      const embed = new EmbedBuilder()
        .setColor(isPrivate ? 0xf59e0b : 0x22c55e)
        .setTitle(isPrivate ? '🔒 Privacy Mode: PRIVATE' : '🔓 Privacy Mode: PUBLIC')
        .setDescription(
          isPrivate
            ? 'Your **balance** and **profile** are now **hidden** from other players.'
            : 'Your **balance** and **profile** are now **publicly visible** again.',
        );
      await interaction.reply({ embeds: [embed], ephemeral: true });
      return;
    }

    const user = ctx.db.getOrCreateUser(interaction.user.id, interaction.user.username);
    const buildPrivacyView = (isPriv: boolean) => {
      const embed = new EmbedBuilder()
        .setColor(isPriv ? 0xf59e0b : 0x22c55e)
        .setTitle(isPriv ? '🔒 Privacy Settings • Currently PRIVATE' : '🔓 Privacy Settings • Currently PUBLIC')
        .setDescription(
          [
            isPriv
              ? 'Other players **cannot** check your `.bal` or `.profile`.'
              : 'Other players **can** view your `.bal` and `.profile`.',
            '',
            'Click a button below to switch anytime:',
          ].join('\n'),
        );

      const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder()
          .setCustomId('priv_private')
          .setLabel('🔒 Set Private')
          .setStyle(isPriv ? ButtonStyle.Success : ButtonStyle.Secondary),
        new ButtonBuilder()
          .setCustomId('priv_public')
          .setLabel('🔓 Set Public')
          .setStyle(!isPriv ? ButtonStyle.Success : ButtonStyle.Secondary),
      );
      return decorateEmbedPayload({ embeds: [embed], components: [row] });
    };

    const msg = await interaction.reply({ ...buildPrivacyView(user.is_private === 1), fetchReply: true });
    const collector = msg.createMessageComponentCollector({ componentType: ComponentType.Button, time: 90_000 });
    collector.on('collect', async (btn) => {
      if (btn.user.id !== interaction.user.id) {
        await btn.reply({ content: 'Run `.privacy` to change your own privacy setting.', ephemeral: true });
        return;
      }
      const nextPrivate = btn.customId === 'priv_private';
      ctx.db.setUserPrivacy(interaction.user.id, nextPrivate, interaction.user.username);
      await btn.update(buildPrivacyView(nextPrivate));
    });
    collector.on('end', async () => {
      await msg.edit({ components: [] }).catch(() => {});
    });
  },
};

export const spamCommand: CommandModule = {
  data: new SlashCommandBuilder()
    .setName('spam')
    .setDescription('Admin: Auto-kick members who send scam messages or phishing/invite links')
    .addSubcommand((sub) =>
      sub.setName('off').setDescription('Turn scam/spam OFF (enables instant-kick anti-scam protection)'),
    )
    .addSubcommand((sub) => sub.setName('on').setDescription('Disable automatic anti-scam kick protection')),
  async execute(interaction, ctx) {
    if (!interaction.guild) {
      await interaction.reply({ content: 'This command can only be used in a server.', ephemeral: true });
      return;
    }
    if (!isBotAdmin(interaction)) {
      await interaction.reply({ content: 'Admin permissions required.', ephemeral: true });
      return;
    }
    const sub = interaction.options.getSubcommand();
    const enabled = sub === 'off';
    ctx.db.setGuildSecurityEnabled(interaction.guild.id, 'antiscam', enabled);
    ctx.db.logAudit(interaction.user.id, `spam_${sub}`, interaction.guild.id, `antiscam=${enabled}`);

    const embed = new EmbedBuilder()
      .setColor(enabled ? 0x22c55e : 0xf59e0b)
      .setTitle(enabled ? '🛡️ Anti-Scam Kick ENABLED (`/spam off`)' : '⚠️ Anti-Scam Kick DISABLED')
      .setDescription(
        enabled
          ? 'Anyone (non-admin) sending scam messages, phishing links, or Discord invite links will be **deleted and kicked instantly**.'
          : 'Automatic anti-scam kick protection has been turned off.',
      );
    await interaction.reply({ embeds: [embed] });
  },
};

export const linkCommand: CommandModule = {
  data: new SlashCommandBuilder()
    .setName('link')
    .setDescription('Admin: Disable or enable sending URLs/links in this server')
    .addSubcommand((sub) => sub.setName('disable').setDescription('Block all links from non-admins in the server'))
    .addSubcommand((sub) => sub.setName('enable').setDescription('Allow links in the server again')),
  async execute(interaction, ctx) {
    if (!interaction.guild) {
      await interaction.reply({ content: 'This command can only be used in a server.', ephemeral: true });
      return;
    }
    if (!isBotAdmin(interaction)) {
      await interaction.reply({ content: 'Admin permissions required.', ephemeral: true });
      return;
    }
    const sub = interaction.options.getSubcommand();
    const disabled = sub === 'disable';
    ctx.db.setGuildSecurityEnabled(interaction.guild.id, 'nolinks', disabled);
    ctx.db.logAudit(interaction.user.id, `link_${sub}`, interaction.guild.id, `nolinks=${disabled}`);

    const embed = new EmbedBuilder()
      .setColor(disabled ? 0x22c55e : 0x38bdf8)
      .setTitle(disabled ? '🚫 Server Links DISABLED' : '✅ Server Links ENABLED')
      .setDescription(
        disabled
          ? 'Non-admin members can no longer send URLs or website links in this server — any links sent will be deleted automatically.'
          : 'Links are now allowed in this server again.',
      );
    await interaction.reply({ embeds: [embed] });
  },
};

export const botSecurityCommand: CommandModule = {
  data: new SlashCommandBuilder()
    .setName('bot')
    .setDescription('Admin: Server anti-raid & bot-spam protection')
    .addSubcommandGroup((grp) =>
      grp
        .setName('spam')
        .setDescription('Anti-bot-raid and message flood guard')
        .addSubcommand((sub) =>
          sub.setName('off').setDescription('Turn bot spam/raids OFF (blocks foreign bots, raid floods & mass mentions)'),
        )
        .addSubcommand((sub) => sub.setName('on').setDescription('Disable anti-bot-raid protection')),
    ),
  async execute(interaction, ctx) {
    if (!interaction.guild) {
      await interaction.reply({ content: 'This command can only be used in a server.', ephemeral: true });
      return;
    }
    if (!isBotAdmin(interaction)) {
      await interaction.reply({ content: 'Admin permissions required.', ephemeral: true });
      return;
    }
    const sub = interaction.options.getSubcommand();
    const enabled = sub === 'off';
    ctx.db.setGuildSecurityEnabled(interaction.guild.id, 'antiraid', enabled);
    ctx.db.logAudit(interaction.user.id, `bot_spam_${sub}`, interaction.guild.id, `antiraid=${enabled}`);

    const embed = new EmbedBuilder()
      .setColor(enabled ? 0x22c55e : 0xf59e0b)
      .setTitle(enabled ? '🛡️ Anti-Bot-Raid ENABLED (`/bot spam off`)' : '⚠️ Anti-Bot-Raid DISABLED')
      .setDescription(
        enabled
          ? [
              'Server anti-raid protection is now **ACTIVE**:',
              '• Deletes & kicks foreign bots / webhook spam',
              '• Auto-kicks/timeouts mass-mention & rapid flood raiders (`>=5 msgs/4.5s` or `>=4 mentions`)',
              '• Blocks join-spike raids when `ENABLE_MEMBERS_INTENT=true` is enabled',
            ].join('\n')
          : 'Anti-bot-raid protection has been turned off.',
      );
    await interaction.reply({ embeds: [embed] });
  },
};

export const securityCommands: CommandModule[] = [
  privacyCommand,
  spamCommand,
  linkCommand,
  botSecurityCommand,
];
