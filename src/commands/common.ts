import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonInteraction,
  ButtonStyle,
  ChannelType,
  ComponentType,
  EmbedBuilder,
  ModalBuilder,
  PermissionFlagsBits,
  SlashCommandBuilder,
  StringSelectMenuBuilder,
  TextChannel,
  TextInputBuilder,
  TextInputStyle,
  ThreadAutoArchiveDuration,
  ThreadChannel,
  type InteractionEditReplyOptions,
} from 'discord.js';
import { chipsToUsd, config, formatMoney, formatUsd } from '../config.js';
import type { BetRecord } from '../db/database.js';
import { deriveFloat } from '../services/fairness.js';
import type { BotContext, CommandModule } from '../types.js';
import { decorateEmbedPayload } from '../utils/embedDecorator.js';

interface HelpPage {
  id: string;
  label: string;
  description: string;
  title: string;
  body: string;
}

const HELP_PAGES: HelpPage[] = [
  {
    id: 'main',
    label: 'Main Menu',
    description: 'Overview, quick start & chip rate',
    title: '🛡️ Help Menu',
    body: [
      'Welcome to **HOKAS BET**, the best Discord Crypto Casino Bot!',
      '💳 Instant deposits & withdrawals',
      '',
      '**Rate:** `$0.01 = 2 Chips` (`$1.00 USD = 200 Chips`)',
      '',
      '**Use the dropdown below to navigate!**',
    ].join('\n'),
  },
  {
    id: 'games',
    label: 'Casino Games',
    description: '15 provably fair games with PNG & GIF visuals',
    title: '🎰 Help Command - Casino Games',
    body: [
      '**Animated & Interactive Games:**',
      '• `.slots <bet>` — Animated 3×3 Neon Slots with 3D icons',
      '• `.crash <bet> [auto]` — Live rocket curve & Cash Out',
      '• `.bj <bet>` — Blackjack with Hit / Stand / Double buttons',
      '• `.mines <bet> [mines]` — 5×5 Mines board',
      '• `.hilo <bet>` — Higher / Lower card streak',
      '• `.towers <bet> [easy|medium]` — 8-floor Dragon Towers',
      '',
      '**Instant Visual Games:**',
      '• `.cf <bet> <h|t>` — Coinflip (1.96x)',
      '• `.dice <bet> <over|under> <target>` — Dice slider',
      '• `.rl <bet> <choice>` — European Roulette (`red`, `black`, `0-36`, `1st12`)',
      '• `.plinko <bet> [low|medium|high] [8|12]` — Plinko pegs',
      '• `.limbo <bet> <target>` — Limbo multiplier (up to 50x)',
      '• `.keno <bet>` — Interactive 20-ball Keno board (green Start button)',
      '• `.rps <bet> <rock|paper|scissors>` • `.duel <@user> <bet>` • `.jackpot [bet]`',
    ].join('\n'),
  },
  {
    id: 'wallet',
    label: 'Wallet & Crypto',
    description: 'Deposits, withdrawals, housebal & vault',
    title: '💰 Help Command - Wallet & Crypto',
    body: [
      '• `.bal [@user]` / `/balance` — View chip & vault wallet card',
      '• `.profile [@user]` — Detailed win rate, wager & referral stats',
      '• `.hb` / `/housebal` — Live house funds image available for withdrawal',
      '• `.dep <coin> <usd>` / `/deposit` — Create instant Apirone invoice (`$0.01 = 2 Chips`, min `$1`)',
      '• `.ds <invoice_id>` / `/deposit-status` — Check deposit status',
      '• `.wd <coin> <chips> <address>` / `/withdraw` — Fast crypto payout (min `400 Chips = $2`)',
      '• `.vault <deposit|withdraw> <chips>` — Lock chips in safe vault',
      '• `.tip <@user> <chips>` — Send chips to another player',
      '• `.convert <coin> <usd>` — Live crypto & chip price preview',
      '• `.tx` / `.wds` / `.wr` — Transactions, withdrawals & playthrough left',
      '• `.history` — Full paginated win/loss game history',
    ].join('\n'),
  },
  {
    id: 'ranks',
    label: 'VIP Rank & Rewards',
    description: 'Rank line, auto-role claiming & bonuses',
    title: '🏆 Help Command - VIP Rank & Rewards',
    body: [
      '• `.rank [@user]` / `/rank` — View your VIP progress line & click **Claim Rank** to receive bonus chips + automatic Discord role!',
      '• `.daily` — Claim daily streak bonus',
      '• `.weekly` / `.monthly` — Wager-scaled VIP bonuses',
      '• `.rb` / `/rakeback` — Claim accumulated wager rakeback',
      '• `.promo <code>` — Redeem promo code',
      '• `.ref [code]` — View or bind referral code (0.15% commission)',
      '• `.rain <chips>` — Drop chip rain in chat',
      '• `.lb [daily|weekly|monthly]` — Top 10 wagerers leaderboard',
      '• `.tos` — View official HOKAS BET Terms of Service',
    ].join('\n'),
  },
  {
    id: 'fairness',
    label: 'Fairness & Safety',
    description: 'Provably fair verification & self-exclusion',
    title: '🛡️ Help Command - Fairness & Safety',
    body: [
      '• `.fairness [new_seed]` — View or rotate HMAC-SHA256 server/client seeds',
      '• `.verify <bet_id>` — Cryptographically verify any past bet outcome',
      '• `.privacy [public|private]` — Hide your balance & profile from other players',
      '• `.thread` — Create a private casino room with friends',
      '• `.self-exclude <hours>` — Voluntarily lock yourself from betting',
    ].join('\n'),
  },
  {
    id: 'admin',
    label: 'Admin Commands',
    description: 'Security, house liquidity, balances & approvals',
    title: '⚙️ Help Command - Admin Commands',
    body: [
      '• `/spam off` (`.spam off`) — Auto-kick scam messages & phishing links',
      '• `/link disable` (`.link disable`) — Block all links from non-admins',
      '• `/bot spam off` (`.bot spam off`) — Anti-bot-raid & message flood guard',
      '• `.admin housebal <add|set|clear> <coin> [amount] [usd|crypto]` — Manage crypto liquidity',
      '• `.admin give <@user> <chips>` / `.admin take <@user> <chips>` / `.admin set-balance`',
      '• `.admin freeze <@user>` / `.admin unfreeze <@user>` / `.admin wipe <@user>`',
      '• `.admin credit-invoice <id>` / `.admin deposits` / `.admin withdrawals`',
      '• `.admin backup` / `.admin restore` / `.admin stats` / `.admin audit-log`',
    ].join('\n'),
  },
];

export const helpCommand: CommandModule = {
  data: new SlashCommandBuilder().setName('help').setDescription('Open the HOKAS BET interactive help menu'),
  async execute(interaction, ctx) {
    let pageIndex = 0;
    const avatarUrl = ctx.client.user?.displayAvatarURL() ?? undefined;

    const buildPayload = (idx: number) => {
      const page = HELP_PAGES[idx];
      const embed = new EmbedBuilder()
        .setColor(0x5865f2)
        .setTitle(page.title)
        .setDescription(page.body)
        .setFooter({ text: `HOKAS BET • Page ${idx + 1}/${HELP_PAGES.length}`, iconURL: avatarUrl });

      const select = new StringSelectMenuBuilder()
        .setCustomId(`help_select_${interaction.id}`)
        .setPlaceholder('Select a category...')
        .addOptions(
          HELP_PAGES.map((p, i) => ({
            label: p.label,
            description: p.description,
            value: String(i),
            default: i === idx,
          })),
        );

      const row1 = new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(select);
      const row2 = new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder()
          .setCustomId(`help_prev_${interaction.id}`)
          .setLabel('⬅️ Previous')
          .setStyle(ButtonStyle.Secondary)
          .setDisabled(idx === 0),
        new ButtonBuilder()
          .setCustomId(`help_home_${interaction.id}`)
          .setLabel('💳 Home')
          .setStyle(ButtonStyle.Success),
        new ButtonBuilder()
          .setCustomId(`help_next_${interaction.id}`)
          .setLabel('➡️ Next')
          .setStyle(ButtonStyle.Secondary)
          .setDisabled(idx === HELP_PAGES.length - 1),
        new ButtonBuilder()
          .setCustomId(`help_tos_${interaction.id}`)
          .setLabel('📄 Terms of Service')
          .setStyle(ButtonStyle.Secondary),
      );

      return decorateEmbedPayload({ embeds: [embed], components: [row1, row2] });
    };

    const msg = await interaction.reply({ ...buildPayload(pageIndex), fetchReply: true });
    const collector = msg.createMessageComponentCollector({ time: 180_000 });

    collector.on('collect', async (comp) => {
      if (comp.user.id !== interaction.user.id) {
        await comp.reply({ content: 'Run `.help` or `/help` to open your own menu.', ephemeral: true });
        return;
      }

      if (comp.isStringSelectMenu()) {
        pageIndex = Math.max(0, Math.min(HELP_PAGES.length - 1, Number(comp.values[0]) || 0));
        await comp.update(buildPayload(pageIndex));
        return;
      }

      if (comp.isButton()) {
        if (comp.customId.startsWith('help_tos_')) {
          const tosEmbed = new EmbedBuilder()
            .setColor(0xfbbf24)
            .setTitle('📜 HOKAS BET • Terms Of Service')
            .setDescription(
              [
                '1. **Eligibility:** You must follow Discord Terms of Service and be of legal age in your jurisdiction.',
                `2. **Exchange Rate:** \`$0.01 = 2 Chips\` (\`$1.00 = 200 Chips\`) • Min Deposit \`$1.00\`, Min Withdraw \`$2.00\`.`,
                `3. **Playthrough:** Deposited funds carry a ${config.playthroughMultiplier}x wager requirement before withdrawal.`,
                '4. **Provably Fair:** All outcomes are deterministically derived via HMAC-SHA256 and verifiable with `/verify`.',
                '5. **Responsible Play:** Use `.self-exclude <hours>` anytime to take a break.',
              ].join('\n'),
            )
            .setFooter({ text: 'HOKAS BET', iconURL: avatarUrl });
          await comp.reply({ ...decorateEmbedPayload({ embeds: [tosEmbed] }), ephemeral: true });
          return;
        }

        if (comp.customId.startsWith('help_prev_')) {
          pageIndex = Math.max(0, pageIndex - 1);
        } else if (comp.customId.startsWith('help_next_')) {
          pageIndex = Math.min(HELP_PAGES.length - 1, pageIndex + 1);
        } else if (comp.customId.startsWith('help_home_')) {
          pageIndex = 0;
        }
        await comp.update(buildPayload(pageIndex));
      }
    });

    collector.on('end', async () => {
      await msg.edit({ components: [] } as InteractionEditReplyOptions).catch(() => {});
    });
  },
};

export const fairnessCommand: CommandModule = {
  data: new SlashCommandBuilder()
    .setName('fairness')
    .setDescription('View or rotate your provably fair server/client seed pair')
    .addStringOption((opt) => opt.setName('new_client_seed').setDescription('Provide a new client seed to rotate')),
  async execute(interaction, ctx) {
    const newSeed = interaction.options.getString('new_client_seed');
    if (!newSeed) {
      const user = ctx.db.getOrCreateUser(interaction.user.id, interaction.user.username);
      await interaction.reply({
        ephemeral: true,
        embeds: [
          new EmbedBuilder()
            .setColor(0x38bdf8)
            .setTitle('Provably Fair Seeds')
            .setDescription(
              [
                `**Client Seed:** \`${user.client_seed}\``,
                `**Active Server Seed Hash (SHA-256):** \`${user.server_seed_hash}\``,
                `**Current Nonce:** \`${user.nonce}\``,
                '\nPass `new_client_seed` to rotate & reveal your previous unhashed server seed.',
              ].join('\n'),
            ),
        ],
      });
      return;
    }

    const rotated = ctx.db.rotateSeeds(interaction.user.id, newSeed);
    await interaction.reply({
      ephemeral: true,
      embeds: [
        new EmbedBuilder()
          .setColor(0x22c55e)
          .setTitle('Seeds Rotated')
          .setDescription(
            [
              `**Revealed Previous Server Seed:** \`${rotated.oldServerSeed}\``,
              `**New Client Seed:** \`${rotated.clientSeed}\``,
              `**New Server Seed Hash:** \`${rotated.newServerSeedHash}\``,
              'Nonce has been reset to `0`.',
            ].join('\n'),
          ),
      ],
    });
  },
};

export const verifyCommand: CommandModule = {
  data: new SlashCommandBuilder()
    .setName('verify')
    .setDescription('Verify the provably fair cryptographic output of a past bet')
    .addStringOption((opt) => opt.setName('bet_id').setDescription('Bet ID (e.g. B-1A2B3C4D)').setRequired(true)),
  async execute(interaction, ctx) {
    const betId = interaction.options.getString('bet_id', true).trim().toUpperCase();
    const bet = ctx.db.db.prepare('SELECT * FROM bets WHERE id = ?').get(betId) as BetRecord | undefined;
    if (!bet) {
      await interaction.reply({ content: 'Bet ID not found.', ephemeral: true });
      return;
    }
    const user = ctx.db.getOrCreateUser(bet.user_id);
    const seedRevealed = user.server_seed !== bet.server_seed;
    const sampleFloat = deriveFloat(bet.server_seed, bet.client_seed, bet.nonce, 0);

    const embed = new EmbedBuilder()
      .setColor(0x22c55e)
      .setTitle(`Fairness Verification • ${bet.id}`)
      .setDescription(
        [
          `**Game:** ${bet.game.toUpperCase()} • **Outcome:** ${bet.outcome.toUpperCase()} (${bet.multiplier.toFixed(2)}x)`,
          `**Wager:** ${formatMoney(bet.bet_cents)} • **Payout:** ${formatMoney(bet.payout_cents)}`,
          `**Client Seed:** \`${bet.client_seed}\` • **Nonce:** \`${bet.nonce}\``,
          `**Server Seed Hash:** \`${bet.server_seed_hash}\``,
          `**Server Seed:** ${seedRevealed ? `\`${bet.server_seed}\`` : '*Hidden until you rotate seeds with `/fairness`*'}` ,
          seedRevealed ? `**Verified Primary Float [0,1):** \`${sampleFloat.toFixed(10)}\`` : '',
        ].join('\n'),
      );
    await interaction.reply({ embeds: [embed], ephemeral: true });
  },
};

export const selfExcludeCommand: CommandModule = {
  data: new SlashCommandBuilder()
    .setName('self-exclude')
    .setDescription('Voluntarily lock yourself from placing bets for a set number of hours')
    .addIntegerOption((opt) => opt.setName('hours').setDescription('Hours (1 to 720)').setRequired(true).setMinValue(1).setMaxValue(720)),
  async execute(interaction, ctx) {
    const hours = interaction.options.getInteger('hours', true);
    const until = Date.now() + hours * 3_600_000;
    ctx.db.getOrCreateUser(interaction.user.id, interaction.user.username);
    ctx.db.db.prepare('UPDATE users SET self_excluded_until = ? WHERE user_id = ?').run(until, interaction.user.id);
    await interaction.reply({
      ephemeral: true,
      content: `Self-exclusion enabled. You will not be able to place bets until <t:${Math.floor(until / 1000)}:F>.`,
    });
  },
};

export const historyCommand: CommandModule = {
  data: new SlashCommandBuilder()
    .setName('history')
    .setDescription('View all casino games you played with win/loss outcome and amounts')
    .addIntegerOption((opt) => opt.setName('page').setDescription('Page number').setMinValue(1)),
  async execute(interaction, ctx) {
    const pageSize = 10;
    let page = Math.max(1, interaction.options.getInteger('page') ?? 1);
    const initial = ctx.db.getUserBetsPaginated(interaction.user.id, pageSize, (page - 1) * pageSize);

    if (initial.total === 0) {
      await interaction.reply({
        embeds: [
          new EmbedBuilder()
            .setColor(0xa855f7)
            .setTitle(`${interaction.user.username} • Game History`)
            .setDescription('You have not played any games yet. Try `.cf 10`, `.keno 10`, or `.bj 10`!'),
        ],
      });
      return;
    }

    const totalPages = Math.max(1, Math.ceil(initial.total / pageSize));
    page = Math.min(page, totalPages);

    const buildPage = (p: number) => {
      const data = ctx.db.getUserBetsPaginated(interaction.user.id, pageSize, (p - 1) * pageSize);
      const net = data.totalWon - data.totalWagered;
      const netStr = `${net >= 0 ? '+' : ''}${formatMoney(net)}`;

      const lines = data.rows.map((b) => {
        const icon = b.outcome === 'win' ? '🟢 WIN' : b.outcome === 'push' ? '🟡 PUSH' : '🔴 LOSS';
        const ts = Math.floor(b.created_at / 1000);
        return `**${icon}** • **${b.game.toUpperCase()}** (\`${b.id}\`) — Bet: **${formatMoney(b.bet_cents)}** → Payout: **${formatMoney(b.payout_cents)}** (${b.multiplier.toFixed(2)}x) • <t:${ts}:R>`;
      });

      const embed = new EmbedBuilder()
        .setColor(net >= 0 ? 0x22c55e : 0xa855f7)
        .setTitle(`${interaction.user.username} • Game History (Page ${p}/${totalPages})`)
        .setDescription(
          [
            `**Total Games:** ${data.total} (**${data.wins}W** / **${data.losses}L**) • **Wagered:** ${formatMoney(data.totalWagered)} • **Won:** ${formatMoney(data.totalWon)} • **Net:** ${netStr}`,
            '',
            ...lines,
          ].join('\n'),
        )
        .setFooter({ text: `HOKAS BET • Page ${p} of ${totalPages}` });

      const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder()
          .setCustomId(`hist_prev_${interaction.id}`)
          .setLabel('◀ Prev')
          .setStyle(ButtonStyle.Secondary)
          .setDisabled(p <= 1),
        new ButtonBuilder()
          .setCustomId(`hist_next_${interaction.id}`)
          .setLabel('Next ▶')
          .setStyle(ButtonStyle.Primary)
          .setDisabled(p >= totalPages),
      );

      return decorateEmbedPayload({ embeds: [embed], components: totalPages > 1 ? [row] : [] });
    };

    const msg = await interaction.reply({ ...buildPage(page), fetchReply: true });
    if (totalPages <= 1) return;

    const collector = msg.createMessageComponentCollector({ componentType: ComponentType.Button, time: 120_000 });
    collector.on('collect', async (btn) => {
      if (btn.user.id !== interaction.user.id) {
        await btn.reply({ content: 'Run `.history` to browse your own bet history.', ephemeral: true });
        return;
      }
      if (btn.customId.startsWith('hist_prev_')) page = Math.max(1, page - 1);
      else if (btn.customId.startsWith('hist_next_')) page = Math.min(totalPages, page + 1);
      await btn.update(buildPage(page));
    });

    collector.on('end', async () => {
      await msg.edit({ components: [] } as InteractionEditReplyOptions).catch(() => {});
    });
  },
};

export const tosCommand: CommandModule = {
  data: new SlashCommandBuilder().setName('tos').setDescription('Read the official HOKAS BET Casino Terms of Service'),
  async execute(interaction) {
    const minDepUsd = formatUsd(chipsToUsd(config.minDepositCents));
    const minWdUsd = formatUsd(chipsToUsd(config.minWithdrawCents));
    const embed = new EmbedBuilder()
      .setColor(0xa855f7)
      .setTitle('📜 HOKAS BET • Terms of Service')
      .setDescription(
        [
          '**1. Eligibility & Conduct**',
          '• You must be of legal age in your jurisdiction and comply with Discord Terms of Service.',
          '• Multi-accounting, bug exploitation, automated farming, or chargeback attempts result in permanent account freeze and forfeiture.',
          '',
          '**2. Chip Exchange Rate & Cashier**',
          `• Official rate: **\`$0.01 = 2 Chips\`** (**\`$1.00 = 200 Chips\`**).`,
          `• Minimum Deposit: **${minDepUsd}** (**${formatMoney(config.minDepositCents)}**) • Minimum Withdrawal: **${minWdUsd}** (**${formatMoney(config.minWithdrawCents)}**).`,
          `• All deposits carry a **${config.playthroughMultiplier}x** wager playthrough requirement before withdrawal (e.g. \`$1.00\` deposit = \`$10.00\` / \`2,000 Chips\` wager).`,
          '• Always send cryptocurrency on the exact matching network shown in your DM invoice; wrong-network transfers cannot be recovered.',
          '',
          '**3. Provably Fair & Persistence**',
          '• Every bet is generated deterministically via HMAC-SHA256 (`server_seed`, `client_seed`, `nonce`) and verifiable via `.verify <bet_id>`.',
          '• Your wallet balance, VIP rank, and full bet history are stored persistently in our ledger across restarts.',
          '',
          '**4. Responsible Gaming & Auto-Clean**',
          '• Use `.self-exclude <hours>` anytime for a cooling-off lock. Game and DM invoice messages auto-delete after 1 hour.',
        ].join('\n'),
      )
      .setFooter({ text: 'HOKAS BET • Playing confirms acceptance of these Terms' });

    await interaction.reply({ embeds: [embed] });
  },
};

export const gamesCommand: CommandModule = {
  data: new SlashCommandBuilder().setName('games').setDescription('Browse all 15 casino games with commands & payouts'),
  async execute(interaction) {
    const embed = new EmbedBuilder()
      .setColor(0xa855f7)
      .setTitle('🎮 HOKAS BET • All Casino Games (15)')
      .setDescription(
        [
          '**🎡 Interactive & Animated Games**',
          '• **Blackjack** — `.bj <bet>` / `/blackjack` (Hit / Stand / Double, Pays 3:2 on Natural 21)',
          '• **Slots 3×3** — `.slots <bet>` / `/slots` (Animated 3D neon reels, up to 25x)',
          '• **Crash** — `.crash <bet> [auto]` / `/crash` (Live rocket curve & Cash Out, up to 100x)',
          '• **Roulette** — `.rl <bet> [choice]` / `/roulette` (Full European pad + animated wheel, up to 36x)',
          '• **Mines** — `.mines <bet> [mines]` / `/mines` (20-button grid with gems & multipliers)',
          '• **Keno** — `.keno <bet>` / `/keno` (Interactive 1–20 board with Gold Brick & blackout reveal GIF)',
          '• **Hi-Lo** — `.hilo <bet>` / `/hilo` (Guess Higher/Lower card streak)',
          '• **Dragon Towers** — `.tower <bet> [easy|medium|hard]` / `/towers` (8 floors, 3 difficulty buttons, Green Diamonds & Bombs)',
          '',
          '**⚡ Instant Provably Fair Games**',
          '• **Coinflip** — `.cf <bet> [h|t]` / `/coinflip` (Custom Heads/Tails picker, 1.96x)',
          '• **Dice** — `.dice <bet> <over|under> <2-98>` / `/dice` (Precision odds slider)',
          '• **Plinko** — `.plinko <bet> [low|medium|high]` / `/plinko` (8–12 row peg board)',
          '• **Limbo** — `.limbo <bet> <target>` / `/limbo` (Target multiplier up to 50x)',
          '• **Rock Paper Scissors** — `.rps <bet> <rock|paper|scissors>` / `/rps` (1.96x)',
          '',
          '**⚔️ Multiplayer & Private Rooms**',
          '• **PvP Duel** — `.duel <@user> <bet> [coinflip|dice]` / `/duel` (Winner-take-all PvP)',
          '• **Jackpot Pot** — `.jackpot [bet]` / `/jackpot` (Community raffle pool)',
          '• **Private Room** — `.thread` / `/thread` (Play privately, add/remove friends & delete thread)',
        ].join('\n'),
      )
      .setFooter({ text: 'HOKAS BET • All bets in Chips ($0.01 = 2 Chips)' });

    await interaction.reply({ embeds: [embed] });
  },
};

function buildThreadPanel(ownerId: string) {
  const embed = new EmbedBuilder()
    .setColor(0xa855f7)
    .setTitle('🔒 Private Casino Thread')
    .setDescription(
      [
        `Owner: <@${ownerId}>`,
        'Play any HOKAS BET game privately in this room!',
        '',
        '• Use the buttons below (or `.thread add @friend`, `.thread remove @friend`, `.thread delete`) to manage access.',
      ].join('\n'),
    );

  const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder().setCustomId(`thread_add:${ownerId}`).setLabel('➕ Add Friend').setStyle(ButtonStyle.Success),
    new ButtonBuilder().setCustomId(`thread_rem:${ownerId}`).setLabel('➖ Remove Friend').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId(`thread_del:${ownerId}`).setLabel('🗑️ Delete Thread').setStyle(ButtonStyle.Danger),
  );

  return decorateEmbedPayload({ embeds: [embed], components: [row] });
}

async function resolveThreadMemberId(thread: ThreadChannel, rawInput: string): Promise<string | null> {
  const cleaned = rawInput.trim();
  const idMatch = cleaned.match(/^<@!?(\d+)>$/) ?? cleaned.match(/^(\d{16,22})$/);
  if (idMatch) return idMatch[1];

  const query = cleaned.replace(/^@/, '');
  if (!query) return null;
  try {
    const members = await thread.guild.members.fetch({ query, limit: 1 });
    return members.first()?.id ?? null;
  } catch {
    return null;
  }
}

export async function handleThreadButtonInteraction(interaction: ButtonInteraction, ctx: BotContext): Promise<void> {
  const [action, embeddedOwnerId] = interaction.customId.split(':');
  const channel = interaction.channel;
  if (!channel || !channel.isThread()) {
    await interaction.reply({ content: 'This button only works inside a casino thread.', ephemeral: true });
    return;
  }

  const dbOwnerId = ctx.db.getPrivateThreadOwner(channel.id);
  const ownerId = dbOwnerId ?? embeddedOwnerId;
  const isOwner = interaction.user.id === ownerId;
  const isAdmin = interaction.memberPermissions?.has(PermissionFlagsBits.ManageThreads) ?? false;

  if (!isOwner && !isAdmin) {
    await interaction.reply({ content: `Only the thread owner (<@${ownerId}>) can manage this room.`, ephemeral: true });
    return;
  }

  if (action === 'thread_del') {
    ctx.db.deletePrivateThreadRecord(channel.id);
    await interaction.reply({ content: 'Deleting private casino thread...', ephemeral: true });
    await channel.delete('Closed by private casino thread owner').catch(() => {});
    return;
  }

  const isAdd = action === 'thread_add';
  const modalId = `thread_modal_${isAdd ? 'add' : 'rem'}_${interaction.id}`;
  const modal = new ModalBuilder()
    .setCustomId(modalId)
    .setTitle(isAdd ? 'Add Friend to Private Thread' : 'Remove Friend from Thread');
  const input = new TextInputBuilder()
    .setCustomId('target_user')
    .setLabel('Friend Username or Discord User ID')
    .setPlaceholder('e.g. @username or 123456789012345678')
    .setStyle(TextInputStyle.Short)
    .setRequired(true);
  modal.addComponents(new ActionRowBuilder<TextInputBuilder>().addComponents(input));
  await interaction.showModal(modal);

  try {
    const submit = await interaction.awaitModalSubmit({
      time: 60_000,
      filter: (m) => m.customId === modalId && m.user.id === interaction.user.id,
    });
    const raw = submit.fields.getTextInputValue('target_user');
    const targetId = await resolveThreadMemberId(channel, raw);
    if (!targetId) {
      await submit.reply({
        content: `Could not find server member matching \`${raw}\`. Try pasting their Discord User ID or username.`,
        ephemeral: true,
      });
      return;
    }

    if (isAdd) {
      await channel.members.add(targetId);
      await submit.reply({ content: `✅ Added <@${targetId}> to this private thread!` });
    } else {
      if (targetId === ownerId || targetId === ctx.client.user?.id) {
        await submit.reply({ content: 'Cannot remove the thread owner or bot.', ephemeral: true });
        return;
      }
      await channel.members.remove(targetId);
      await submit.reply({ content: `🚫 Removed <@${targetId}> from this private thread.` });
    }
  } catch {
    // Modal timed out or closed
  }
}

export const threadCommand: CommandModule = {
  data: new SlashCommandBuilder()
    .setName('thread')
    .setDescription('Create and manage a private casino thread to play alone or with friends')
    .addSubcommand((sub) => sub.setName('create').setDescription('Create a new private casino thread'))
    .addSubcommand((sub) =>
      sub
        .setName('add')
        .setDescription('Add a friend to your private casino thread')
        .addUserOption((o) => o.setName('user').setDescription('Friend to invite').setRequired(true)),
    )
    .addSubcommand((sub) =>
      sub
        .setName('remove')
        .setDescription('Remove a friend from your private casino thread')
        .addUserOption((o) => o.setName('user').setDescription('User to remove').setRequired(true)),
    )
    .addSubcommand((sub) => sub.setName('delete').setDescription('Delete your private casino thread')),
  async execute(interaction, ctx) {
    if (!interaction.guild || !interaction.channel) {
      await interaction.reply({ content: 'Private threads can only be created inside a server channel.', ephemeral: true });
      return;
    }

    let sub = 'create';
    try {
      sub = interaction.options.getSubcommand() || 'create';
    } catch {
      sub = 'create';
    }

    if (sub === 'create') {
      if (interaction.channel.isThread() || !(interaction.channel instanceof TextChannel)) {
        await interaction.reply({
          content: 'Please run `.thread` inside a normal server text channel (not inside an existing thread).',
          ephemeral: true,
        });
        return;
      }

      await interaction.deferReply();
      const safeName = interaction.user.username.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 16) || 'vip';
      let thread: ThreadChannel;
      try {
        thread = await interaction.channel.threads.create({
          name: `🎰-${safeName}-casino`,
          autoArchiveDuration: ThreadAutoArchiveDuration.OneDay,
          type: ChannelType.PrivateThread,
          invitable: false,
          reason: `Private casino room for ${interaction.user.username}`,
        });
      } catch (err) {
        await interaction.editReply({
          content: `Could not create a private thread. Ensure the bot has **Create Private Threads**, **Manage Threads**, and **Send Messages in Threads** permissions (${err instanceof Error ? err.message : 'missing permissions'}).`,
        });
        return;
      }

      await thread.members.add(interaction.user.id).catch(() => {});
      ctx.db.registerPrivateThread(thread.id, interaction.user.id, interaction.guild.id);
      await thread.send(buildThreadPanel(interaction.user.id) as any);

      const jumpRow = new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder().setLabel('🚪 Open Private Thread').setStyle(ButtonStyle.Link).setURL(thread.url),
      );
      const createdEmbed = new EmbedBuilder()
        .setColor(0x22c55e)
        .setTitle('🔒 Private Casino Thread Created')
        .setDescription(
          `<@${interaction.user.id}>, your private room <#${thread.id}> is ready!\nClick below to enter and invite friends or play privately.`,
        );
      await interaction.editReply({ embeds: [createdEmbed], components: [jumpRow] });
      return;
    }

    // Subcommands `add`, `remove`, `delete`
    let targetThread: ThreadChannel | null = null;
    if (interaction.channel.isThread()) {
      targetThread = interaction.channel;
    } else {
      const latestId = ctx.db.getLatestPrivateThreadForUser(interaction.user.id, interaction.guild.id);
      if (latestId) {
        const fetched = await interaction.guild.channels.fetch(latestId).catch(() => null);
        if (fetched && fetched.isThread()) targetThread = fetched;
      }
    }

    if (!targetThread) {
      await interaction.reply({ content: 'No active private casino thread found. Create one with `.thread`!', ephemeral: true });
      return;
    }

    const ownerId = ctx.db.getPrivateThreadOwner(targetThread.id);
    const isAdmin = interaction.memberPermissions?.has(PermissionFlagsBits.ManageThreads) ?? false;
    if (ownerId && ownerId !== interaction.user.id && !isAdmin) {
      await interaction.reply({ content: `Only <@${ownerId}> can manage this private thread.`, ephemeral: true });
      return;
    }

    if (sub === 'delete') {
      ctx.db.deletePrivateThreadRecord(targetThread.id);
      await interaction.reply({ content: 'Deleting private casino thread...', ephemeral: true }).catch(() => {});
      await targetThread.delete('Closed via /thread delete').catch(() => {});
      return;
    }

    const target = interaction.options.getUser('user', true);
    if (sub === 'add') {
      await targetThread.members.add(target.id);
      await interaction.reply({
        embeds: [
          new EmbedBuilder()
            .setColor(0x22c55e)
            .setTitle('➕ Friend Added')
            .setDescription(`Added <@${target.id}> to <#${targetThread.id}>!`),
        ],
      });
      return;
    }

    if (sub === 'remove') {
      if (target.id === interaction.user.id || target.id === ctx.client.user?.id) {
        await interaction.reply({ content: 'Cannot remove yourself or the bot.', ephemeral: true });
        return;
      }
      await targetThread.members.remove(target.id);
      await interaction.reply({
        embeds: [
          new EmbedBuilder()
            .setColor(0xf43f5e)
            .setTitle('➖ Friend Removed')
            .setDescription(`Removed <@${target.id}> from <#${targetThread.id}>.`),
        ],
      });
    }
  },
};

export const commonCommands: CommandModule[] = [
  helpCommand,
  gamesCommand,
  threadCommand,
  fairnessCommand,
  verifyCommand,
  selfExcludeCommand,
  historyCommand,
  tosCommand,
];
