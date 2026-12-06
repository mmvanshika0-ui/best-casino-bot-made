import {
  ActionRowBuilder,
  AttachmentBuilder,
  ButtonBuilder,
  ButtonStyle,
  ComponentType,
  EmbedBuilder,
  SlashCommandBuilder,
} from 'discord.js';
import { formatMoney, parseAmountCents } from '../config.js';
import { renderLeaderboardImage, renderRankProgressImage, type LeaderboardRowInput } from '../graphics/casinoCards.js';
import type { BotContext, CommandModule } from '../types.js';
import { buildRankClaimRows } from './rankHelper.js';

export const rankCommand: CommandModule = {
  data: new SlashCommandBuilder()
    .setName('rank')
    .setDescription('View your VIP rank progression line & claim unlocked rank rewards/roles')
    .addUserOption((opt) => opt.setName('user').setDescription('Player to check')),
  async execute(interaction, ctx) {
    const target = interaction.options.getUser('user') ?? interaction.user;
    const user = ctx.db.getOrCreateUser(target.id, target.username);
    const currentRank = ctx.db.getCurrentRank(user.wagered_cents);
    const nextRank = ctx.db.getNextRank(user.wagered_cents);
    const unclaimed = ctx.db.getUnclaimedEligibleRanks(user);

    const png = renderRankProgressImage({
      username: target.username,
      wageredCents: user.wagered_cents,
      currentRank,
      nextRank,
      unclaimedRanks: unclaimed,
    });

    const attachment = new AttachmentBuilder(png, { name: 'rank-progress.png' });
    const embed = new EmbedBuilder()
      .setColor((currentRank?.color ?? '#38BDF8') as `#${string}`)
      .setTitle(`${target.username} • VIP Rank Progression`)
      .setImage('attachment://rank-progress.png');

    if (unclaimed.length > 0 && target.id === interaction.user.id) {
      embed.setDescription(
        `You reached **${unclaimed.map((r) => r.name).join(', ')}**! Click a button below to claim your bonus chips and automatically receive your Discord rank role.`,
      );
    }

    const components = target.id === interaction.user.id ? buildRankClaimRows(unclaimed, target.id) : [];
    await interaction.reply({ embeds: [embed], files: [attachment], components });
  },
};

export const dailyCommand: CommandModule = {
  data: new SlashCommandBuilder().setName('daily').setDescription('Claim your daily 10 Chips bonus'),
  async execute(interaction, ctx) {
    const now = Date.now();
    const dayMs = 24 * 60 * 60 * 1000;

    await ctx.db.withUserLock(interaction.user.id, async () => {
      const user = ctx.db.getOrCreateUser(interaction.user.id, interaction.user.username);
      if (now - user.last_daily_at < dayMs) {
        const nextTs = Math.floor((user.last_daily_at + dayMs) / 1000);
        await interaction.reply({ content: `Daily already claimed! Come back <t:${nextTs}:R>.`, ephemeral: true });
        return;
      }

      const streak = now - user.last_daily_at <= dayMs * 2 ? Math.min(user.daily_streak + 1, 14) : 1;
      const rewardCents = 10;

      const newBal = ctx.db.transaction(() => {
        ctx.db.db
          .prepare('UPDATE users SET last_daily_at = ?, daily_streak = ?, wager_req_cents = wager_req_cents + ? WHERE user_id = ?')
          .run(now, streak, rewardCents, interaction.user.id);
        return ctx.db.adjustBalance(interaction.user.id, rewardCents, 'daily', `Daily Reward (Streak ${streak})`);
      });

      const embed = new EmbedBuilder()
        .setColor(0x22c55e)
        .setTitle('🎁 Daily Bonus Claimed')
        .setDescription(
          `Claimed **${formatMoney(rewardCents)}** daily bonus (Streak **${streak}** days)!\n**New Balance:** ${formatMoney(newBal)}`,
        );
      await interaction.reply({ embeds: [embed] });
    });
  },
};

export const weeklyCommand: CommandModule = {
  data: new SlashCommandBuilder().setName('weekly').setDescription('Claim 35 Chips + 5% of your 7-day wager every 7 days'),
  async execute(interaction, ctx) {
    const now = Date.now();
    const weekMs = 7 * 24 * 60 * 60 * 1000;

    await ctx.db.withUserLock(interaction.user.id, async () => {
      const user = ctx.db.getOrCreateUser(interaction.user.id, interaction.user.username);
      const refAt = user.last_weekly_at > 0 ? user.last_weekly_at : user.created_at;
      if (now - refAt < weekMs) {
        const nextTs = Math.floor((refAt + weekMs) / 1000);
        await interaction.reply({
          content: `Weekly bonus unlocks <t:${nextTs}:R> (available once every 7 days).`,
          ephemeral: true,
        });
        return;
      }

      const weeklyWager = ctx.db.getUserWageredSince(interaction.user.id, now - weekMs);
      const wagerBonus = Math.floor(weeklyWager * 0.05);
      const rewardCents = 35 + wagerBonus;

      const newBal = ctx.db.transaction(() => {
        ctx.db.db
          .prepare('UPDATE users SET last_weekly_at = ?, wager_req_cents = wager_req_cents + ? WHERE user_id = ?')
          .run(now, rewardCents, interaction.user.id);
        return ctx.db.adjustBalance(interaction.user.id, rewardCents, 'weekly', 'Weekly Bonus (35 + 5% Wager)');
      });

      const embed = new EmbedBuilder()
        .setColor(0x22c55e)
        .setTitle('📅 Weekly Bonus Claimed')
        .setDescription(
          [
            `**Base Weekly:** 35 Chips`,
            `**5% Weekly Wager Bonus:** +${formatMoney(wagerBonus)} (from **${formatMoney(weeklyWager)}** wagered in 7d)`,
            `**Total Credited:** **${formatMoney(rewardCents)}**`,
            `**New Balance:** ${formatMoney(newBal)}`,
          ].join('\n'),
        );
      await interaction.reply({ embeds: [embed] });
    });
  },
};

export const monthlyCommand: CommandModule = {
  data: new SlashCommandBuilder().setName('monthly').setDescription('Claim 5% of your 30-day wagered amount every 30 days'),
  async execute(interaction, ctx) {
    const now = Date.now();
    const monthMs = 30 * 24 * 60 * 60 * 1000;

    await ctx.db.withUserLock(interaction.user.id, async () => {
      const user = ctx.db.getOrCreateUser(interaction.user.id, interaction.user.username);
      const refAt = user.last_monthly_at > 0 ? user.last_monthly_at : user.created_at;
      if (now - refAt < monthMs) {
        const nextTs = Math.floor((refAt + monthMs) / 1000);
        await interaction.reply({
          content: `Monthly bonus unlocks <t:${nextTs}:R> (available once every 30 days).`,
          ephemeral: true,
        });
        return;
      }

      const monthlyWager = ctx.db.getUserWageredSince(interaction.user.id, now - monthMs);
      const rewardCents = Math.floor(monthlyWager * 0.05);
      if (rewardCents < 1) {
        await interaction.reply({
          content: `You need at least **20 Chips** wagered over the last 30 days to claim 5% monthly wager cashback! (Current 30d wager: **${formatMoney(monthlyWager)}**)`,
          ephemeral: true,
        });
        return;
      }

      const newBal = ctx.db.transaction(() => {
        ctx.db.db
          .prepare('UPDATE users SET last_monthly_at = ?, wager_req_cents = wager_req_cents + ? WHERE user_id = ?')
          .run(now, rewardCents, interaction.user.id);
        return ctx.db.adjustBalance(interaction.user.id, rewardCents, 'monthly', 'Monthly Bonus (5% Wager)');
      });

      const embed = new EmbedBuilder()
        .setColor(0xa855f7)
        .setTitle('🗓️ Monthly Wager Cashback Claimed')
        .setDescription(
          [
            `**30-Day Wager:** ${formatMoney(monthlyWager)}`,
            `**5% Monthly Reward:** **${formatMoney(rewardCents)}**`,
            `**New Balance:** ${formatMoney(newBal)}`,
          ].join('\n'),
        );
      await interaction.reply({ embeds: [embed] });
    });
  },
};

export const rakebackCommand: CommandModule = {
  data: new SlashCommandBuilder().setName('rakeback').setDescription('Claim your accumulated wager rakeback (1% of every bet, min 1 Chip)'),
  async execute(interaction, ctx) {
    await ctx.db.withUserLock(interaction.user.id, async () => {
      const user = ctx.db.getOrCreateUser(interaction.user.id, interaction.user.username);
      const rank = ctx.db.getCurrentRank(user.wagered_cents);
      const ratePct = (Math.max(100, rank ? rank.rakebackBps : 100) / 100).toFixed(2);
      const pendingFrac = ((user.rakeback_micro ?? 0) / 10000).toFixed(2);

      if (user.rakeback_cents < 1) {
        const embed = new EmbedBuilder()
          .setColor(0xa855f7)
          .setTitle('💎 Rakeback Status')
          .setDescription(
            [
              `Minimum rakeback claim is **1 Chip**.`,
              `**Your Rate:** \`${ratePct}%\` of every bet`,
              `**Pending Progress:** \`${pendingFrac} / 1.00 Chips\``,
              'Keep playing any casino game to reach **1 Chip**!',
            ].join('\n'),
          );
        await interaction.reply({ embeds: [embed], ephemeral: true });
        return;
      }

      const amount = user.rakeback_cents;
      const newBal = ctx.db.transaction(() => {
        ctx.db.db.prepare('UPDATE users SET rakeback_cents = 0 WHERE user_id = ?').run(interaction.user.id);
        return ctx.db.adjustBalance(interaction.user.id, amount, 'rakeback', 'Rakeback Claim');
      });
      const embed = new EmbedBuilder()
        .setColor(0x22c55e)
        .setTitle('💎 Rakeback Claimed!')
        .setDescription(
          [
            `Claimed **${formatMoney(amount)}** in rakeback (**${ratePct}%** wager back)!`,
            `**New Balance:** ${formatMoney(newBal)}`,
            `**Remaining Fractional Progress:** \`${pendingFrac} Chips\``,
          ].join('\n'),
        );
      await interaction.reply({ embeds: [embed] });
    });
  },
};

export const promoCommand: CommandModule = {
  data: new SlashCommandBuilder()
    .setName('promo')
    .setDescription('Redeem a promo code for bonus chips')
    .addStringOption((opt) => opt.setName('code').setDescription('Promo code').setRequired(true)),
  async execute(interaction, ctx) {
    const code = interaction.options.getString('code', true).trim().toUpperCase();
    await ctx.db.withUserLock(interaction.user.id, async () => {
      const promo = ctx.db.db.prepare('SELECT * FROM promo_codes WHERE code = ?').get(code) as
        | { code: string; amount_cents: number; max_uses: number; uses: number; wager_mult: number }
        | undefined;
      if (!promo) {
        await interaction.reply({ content: 'Invalid promo code.', ephemeral: true });
        return;
      }
      if (promo.uses >= promo.max_uses) {
        await interaction.reply({ content: 'This promo code has reached its max uses.', ephemeral: true });
        return;
      }
      const already = ctx.db.db
        .prepare('SELECT 1 FROM promo_redemptions WHERE code = ? AND user_id = ?')
        .get(code, interaction.user.id);
      if (already) {
        await interaction.reply({ content: 'You already redeemed this promo code.', ephemeral: true });
        return;
      }

      const newBal = ctx.db.transaction(() => {
        ctx.db.db.prepare('INSERT INTO promo_redemptions (code, user_id, created_at) VALUES (?, ?, ?)').run(code, interaction.user.id, Date.now());
        ctx.db.db.prepare('UPDATE promo_codes SET uses = uses + 1 WHERE code = ?').run(code);
        ctx.db.db
          .prepare('UPDATE users SET wager_req_cents = wager_req_cents + ? WHERE user_id = ?')
          .run(promo.amount_cents * promo.wager_mult, interaction.user.id);
        return ctx.db.adjustBalance(interaction.user.id, promo.amount_cents, 'promo', `Promo Code ${code}`);
      });

      await interaction.reply({
        ephemeral: true,
        content: `Redeemed \`${code}\` for **${formatMoney(promo.amount_cents)}**! Balance: **${formatMoney(newBal)}**.`,
      });
    });
  },
};

export const referralCommand: CommandModule = {
  data: new SlashCommandBuilder()
    .setName('referral')
    .setDescription('View your referral code or link a friend\'s referral code')
    .addStringOption((opt) => opt.setName('code').setDescription('Friend\'s referral code to bind')),
  async execute(interaction, ctx) {
    const code = interaction.options.getString('code')?.trim().toUpperCase();
    const user = ctx.db.getOrCreateUser(interaction.user.id, interaction.user.username);
    if (!code) {
      const refs = ctx.db.db.prepare('SELECT COUNT(*) AS cnt FROM users WHERE referred_by = ?').get(interaction.user.id) as { cnt: number };
      await interaction.reply({
        ephemeral: true,
        content: `Your Referral Code: \`${user.referral_code}\`\nFriends Referred: **${refs.cnt}** (Earn 0.15% of their wagers as rakeback!)`,
      });
      return;
    }

    if (user.referred_by) {
      await interaction.reply({ content: 'You already linked a referral code.', ephemeral: true });
      return;
    }
    const owner = ctx.db.db.prepare('SELECT user_id FROM users WHERE referral_code = ?').get(code) as { user_id: string } | undefined;
    if (!owner || owner.user_id === interaction.user.id) {
      await interaction.reply({ content: 'Invalid referral code.', ephemeral: true });
      return;
    }
    ctx.db.db.prepare('UPDATE users SET referred_by = ? WHERE user_id = ?').run(owner.user_id, interaction.user.id);
    await interaction.reply({ ephemeral: true, content: `Referral code \`${code}\` linked!` });
  },
};

export const rainCommand: CommandModule = {
  data: new SlashCommandBuilder()
    .setName('rain')
    .setDescription('Drop chip rain in chat for active members to grab')
    .addNumberOption((opt) => opt.setName('amount').setDescription('Total Chips pot').setRequired(true).setMinValue(1)),
  async execute(interaction, ctx) {
    const amountCents = parseAmountCents(interaction.options.getNumber('amount', true));
    if (!amountCents) {
      await interaction.reply({ content: 'Invalid amount.', ephemeral: true });
      return;
    }

    let ok = false;
    await ctx.db.withUserLock(interaction.user.id, async () => {
      const user = ctx.db.getOrCreateUser(interaction.user.id, interaction.user.username);
      if (user.balance_cents < amountCents) {
        await interaction.reply({ content: 'Insufficient balance.', ephemeral: true });
        return;
      }
      ctx.db.adjustBalance(interaction.user.id, -amountCents, 'rain', 'Started Rain Pot');
      ok = true;
    });
    if (!ok) return;

    const claimers = new Set<string>();
    const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder().setCustomId(`rain_grab_${interaction.id}`).setLabel('Grab Rain!').setStyle(ButtonStyle.Success),
    );
    const embed = new EmbedBuilder()
      .setColor(0x38bdf8)
      .setTitle(`Chip Rain: ${formatMoney(amountCents)}!`)
      .setDescription(`<@${interaction.user.id}> dropped **${formatMoney(amountCents)}**! Click **Grab Rain!** within 25 seconds to claim an equal share.`);

    const msg = await interaction.reply({ embeds: [embed], components: [row], fetchReply: true });
    const collector = msg.createMessageComponentCollector({ time: 25_000 });
    collector.on('collect', async (btn) => {
      if (btn.user.id === interaction.user.id) {
        await btn.reply({ content: 'You cannot grab your own rain!', ephemeral: true });
        return;
      }
      if (claimers.has(btn.user.id)) {
        await btn.reply({ content: 'You are already in the rain pool!', ephemeral: true });
        return;
      }
      claimers.add(btn.user.id);
      await btn.reply({ content: `You joined the rain! (${claimers.size} participants)`, ephemeral: true });
    });

    collector.on('end', async () => {
      if (claimers.size === 0) {
        ctx.db.adjustBalance(interaction.user.id, amountCents, 'rain', 'Rain Refund (No Claimers)');
        await msg.edit({
          embeds: [embed.setDescription('Nobody grabbed the rain — chips were refunded to the host.')],
          components: [],
        });
        return;
      }
      const share = Math.floor(amountCents / claimers.size);
      for (const uid of claimers) {
        ctx.db.adjustBalance(uid, share, 'rain', `Rain Share from ${interaction.user.username}`);
      }
      await msg.edit({
        embeds: [
          embed.setDescription(
            `Rain ended! **${claimers.size}** players each received **${formatMoney(share)}**!`,
          ),
        ],
        components: [],
      });
    });
  },
};

type LeaderboardPeriod = 'daily' | 'weekly' | 'monthly';

function getPeriodWindow(period: LeaderboardPeriod): { sinceMs: number; resetUnixSec: number; dateLabel: string } {
  const now = new Date();
  const y = now.getUTCFullYear();
  const m = now.getUTCMonth();
  const d = now.getUTCDate();
  const dateLabel = now.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' });

  if (period === 'daily') {
    const start = Date.UTC(y, m, d, 0, 0, 0, 0);
    const reset = start + 24 * 60 * 60 * 1000;
    return { sinceMs: start, resetUnixSec: Math.floor(reset / 1000), dateLabel };
  }
  if (period === 'weekly') {
    const dayOfWeek = now.getUTCDay(); // 0=Sun..6=Sat
    const diffToMonday = (dayOfWeek + 6) % 7;
    const start = Date.UTC(y, m, d - diffToMonday, 0, 0, 0, 0);
    const reset = start + 7 * 24 * 60 * 60 * 1000;
    return { sinceMs: start, resetUnixSec: Math.floor(reset / 1000), dateLabel };
  }
  const start = Date.UTC(y, m, 1, 0, 0, 0, 0);
  const reset = Date.UTC(y, m + 1, 1, 0, 0, 0, 0);
  return { sinceMs: start, resetUnixSec: Math.floor(reset / 1000), dateLabel };
}

async function fetchUserAvatarUri(ctx: BotContext, userId: string): Promise<string | null> {
  try {
    const u = ctx.client.users.cache.get(userId) ?? (await ctx.client.users.fetch(userId).catch(() => null));
    if (!u) return null;
    const url = u.displayAvatarURL({ extension: 'png', size: 128 });
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 2000);
    const res = await fetch(url, { signal: controller.signal });
    clearTimeout(timer);
    if (!res.ok) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    return `data:image/png;base64,${buf.toString('base64')}`;
  } catch {
    return null;
  }
}

async function buildLeaderboardPayload(ctx: BotContext, period: LeaderboardPeriod) {
  const { sinceMs, resetUnixSec, dateLabel } = getPeriodWindow(period);
  const rawRows = ctx.db.getTopWagerersSince(sinceMs, 10);

  const enriched: LeaderboardRowInput[] = await Promise.all(
    rawRows.map(async (r) => ({
      userId: r.user_id,
      username: r.username,
      wageredCents: r.wagered_cents,
      avatarDataUri: await fetchUserAvatarUri(ctx, r.user_id),
    })),
  );

  const png = renderLeaderboardImage({ period, rows: enriched, dateLabel });
  const attachment = new AttachmentBuilder(png, { name: `leaderboard_${period}.png` });
  const embed = new EmbedBuilder()
    .setColor(0xa855f7)
    .setTitle('ℹ️ Leaderboard')
    .setDescription(`Showing top 10 wagerers. Resets <t:${resetUnixSec}:R>.`)
    .setImage(`attachment://leaderboard_${period}.png`)
    .setFooter({ text: 'HOKAS BET' });

  const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId('lb_daily')
      .setLabel('Daily')
      .setStyle(period === 'daily' ? ButtonStyle.Success : ButtonStyle.Primary),
    new ButtonBuilder()
      .setCustomId('lb_weekly')
      .setLabel('Weekly')
      .setStyle(period === 'weekly' ? ButtonStyle.Success : ButtonStyle.Primary),
    new ButtonBuilder()
      .setCustomId('lb_monthly')
      .setLabel('Monthly')
      .setStyle(period === 'monthly' ? ButtonStyle.Success : ButtonStyle.Primary),
  );

  return { embeds: [embed], files: [attachment], components: [row] };
}

export const leaderboardCommand: CommandModule = {
  data: new SlashCommandBuilder()
    .setName('leaderboard')
    .setDescription('Top 10 wagerers leaderboard (Daily, Weekly & Monthly)')
    .addStringOption((opt) =>
      opt
        .setName('timeframe')
        .setDescription('Leaderboard timeframe')
        .addChoices(
          { name: 'Daily', value: 'daily' },
          { name: 'Weekly', value: 'weekly' },
          { name: 'Monthly', value: 'monthly' },
        ),
    ),
  async execute(interaction, ctx) {
    await interaction.deferReply();
    const rawTf = (interaction.options.getString('timeframe') ?? 'daily').toLowerCase();
    const initialPeriod: LeaderboardPeriod =
      rawTf === 'weekly' || rawTf === 'w' ? 'weekly' : rawTf === 'monthly' || rawTf === 'm' ? 'monthly' : 'daily';

    const payload = await buildLeaderboardPayload(ctx, initialPeriod);
    const msg = await interaction.editReply(payload);

    const collector = msg.createMessageComponentCollector({ componentType: ComponentType.Button, time: 120_000 });
    collector.on('collect', async (btn) => {
      const nextPeriod: LeaderboardPeriod =
        btn.customId === 'lb_weekly' ? 'weekly' : btn.customId === 'lb_monthly' ? 'monthly' : 'daily';
      await btn.deferUpdate();
      const nextPayload = await buildLeaderboardPayload(ctx, nextPeriod);
      await msg.edit(nextPayload);
    });

    collector.on('end', async () => {
      await msg.edit({ components: [] }).catch(() => {});
    });
  },
};

export const rewardCommands: CommandModule[] = [
  rankCommand,
  dailyCommand,
  weeklyCommand,
  monthlyCommand,
  rakebackCommand,
  promoCommand,
  referralCommand,
  rainCommand,
  leaderboardCommand,
];
