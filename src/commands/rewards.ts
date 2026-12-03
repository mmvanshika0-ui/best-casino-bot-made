import {
  ActionRowBuilder,
  AttachmentBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  SlashCommandBuilder,
} from 'discord.js';
import { formatMoney, parseAmountCents } from '../config.js';
import { renderRankProgressImage } from '../graphics/casinoCards.js';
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
  data: new SlashCommandBuilder().setName('daily').setDescription('Claim your daily bonus chips with streak rewards'),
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
      const rank = ctx.db.getCurrentRank(user.wagered_cents);
      const baseCents = 1_00 + (rank ? Math.floor(rank.bonusCents * 0.05) : 0);
      const rewardCents = baseCents + (streak - 1) * 25;

      const newBal = ctx.db.transaction(() => {
        ctx.db.db
          .prepare('UPDATE users SET last_daily_at = ?, daily_streak = ?, wager_req_cents = wager_req_cents + ? WHERE user_id = ?')
          .run(now, streak, rewardCents, interaction.user.id);
        return ctx.db.adjustBalance(interaction.user.id, rewardCents, 'daily', `Daily Reward (Streak ${streak})`);
      });

      await interaction.reply(
        `Claimed **${formatMoney(rewardCents)}** daily bonus (Streak **${streak}** days)! New balance: **${formatMoney(newBal)}**.`,
      );
    });
  },
};

export const weeklyCommand: CommandModule = {
  data: new SlashCommandBuilder().setName('weekly').setDescription('Claim your weekly wager-scaled bonus'),
  async execute(interaction, ctx) {
    const now = Date.now();
    const weekMs = 7 * 24 * 60 * 60 * 1000;

    await ctx.db.withUserLock(interaction.user.id, async () => {
      const user = ctx.db.getOrCreateUser(interaction.user.id, interaction.user.username);
      if (now - user.last_weekly_at < weekMs) {
        const nextTs = Math.floor((user.last_weekly_at + weekMs) / 1000);
        await interaction.reply({ content: `Weekly bonus available <t:${nextTs}:R>.`, ephemeral: true });
        return;
      }
      const rank = ctx.db.getCurrentRank(user.wagered_cents);
      const rewardCents = 2_50 + (rank ? Math.floor(rank.bonusCents * 0.15) : 0);
      const newBal = ctx.db.transaction(() => {
        ctx.db.db
          .prepare('UPDATE users SET last_weekly_at = ?, wager_req_cents = wager_req_cents + ? WHERE user_id = ?')
          .run(now, rewardCents, interaction.user.id);
        return ctx.db.adjustBalance(interaction.user.id, rewardCents, 'weekly', 'Weekly VIP Bonus');
      });
      await interaction.reply(`Claimed **${formatMoney(rewardCents)}** weekly bonus! Balance: **${formatMoney(newBal)}**.`);
    });
  },
};

export const monthlyCommand: CommandModule = {
  data: new SlashCommandBuilder().setName('monthly').setDescription('Claim your monthly VIP bonus'),
  async execute(interaction, ctx) {
    const now = Date.now();
    const monthMs = 30 * 24 * 60 * 60 * 1000;

    await ctx.db.withUserLock(interaction.user.id, async () => {
      const user = ctx.db.getOrCreateUser(interaction.user.id, interaction.user.username);
      if (now - user.last_monthly_at < monthMs) {
        const nextTs = Math.floor((user.last_monthly_at + monthMs) / 1000);
        await interaction.reply({ content: `Monthly bonus available <t:${nextTs}:R>.`, ephemeral: true });
        return;
      }
      const rank = ctx.db.getCurrentRank(user.wagered_cents);
      const rewardCents = 10_00 + (rank ? Math.floor(rank.bonusCents * 0.4) : 0);
      const newBal = ctx.db.transaction(() => {
        ctx.db.db
          .prepare('UPDATE users SET last_monthly_at = ?, wager_req_cents = wager_req_cents + ? WHERE user_id = ?')
          .run(now, rewardCents, interaction.user.id);
        return ctx.db.adjustBalance(interaction.user.id, rewardCents, 'monthly', 'Monthly VIP Bonus');
      });
      await interaction.reply(`Claimed **${formatMoney(rewardCents)}** monthly bonus! Balance: **${formatMoney(newBal)}**.`);
    });
  },
};

export const rakebackCommand: CommandModule = {
  data: new SlashCommandBuilder().setName('rakeback').setDescription('Claim your accumulated wager rakeback'),
  async execute(interaction, ctx) {
    await ctx.db.withUserLock(interaction.user.id, async () => {
      const user = ctx.db.getOrCreateUser(interaction.user.id, interaction.user.username);
      if (user.rakeback_cents < 1) {
        await interaction.reply({ content: 'No rakeback available to claim yet. Place bets to earn rakeback!', ephemeral: true });
        return;
      }
      const amount = user.rakeback_cents;
      const newBal = ctx.db.transaction(() => {
        ctx.db.db.prepare('UPDATE users SET rakeback_cents = 0 WHERE user_id = ?').run(interaction.user.id);
        return ctx.db.adjustBalance(interaction.user.id, amount, 'rakeback', 'Rakeback Claim');
      });
      await interaction.reply(`Claimed **${formatMoney(amount)}** in rakeback! Balance: **${formatMoney(newBal)}**.`);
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
    .addNumberOption((opt) => opt.setName('amount').setDescription('Total USD pot').setRequired(true).setMinValue(1)),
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

export const leaderboardCommand: CommandModule = {
  data: new SlashCommandBuilder()
    .setName('leaderboard')
    .setDescription('Top players by wagered volume, balance, or net profit')
    .addStringOption((opt) =>
      opt
        .setName('metric')
        .setDescription('Ranking metric')
        .addChoices(
          { name: 'Total Wagered', value: 'wagered' },
          { name: 'Chip Balance', value: 'balance' },
          { name: 'Net Profit', value: 'profit' },
        ),
    ),
  async execute(interaction, ctx) {
    const metric = interaction.options.getString('metric') ?? 'wagered';
    const orderCol =
      metric === 'balance'
        ? 'balance_cents DESC'
        : metric === 'profit'
          ? '(won_cents - wagered_cents) DESC'
          : 'wagered_cents DESC';

    const rows = ctx.db.db
      .prepare(`SELECT user_id, username, balance_cents, wagered_cents, won_cents FROM users ORDER BY ${orderCol} LIMIT 10`)
      .all() as Array<{ user_id: string; username: string; balance_cents: number; wagered_cents: number; won_cents: number }>;

    const lines = rows.map((r, i) => {
      const val =
        metric === 'balance'
          ? formatMoney(r.balance_cents)
          : metric === 'profit'
            ? formatMoney(r.won_cents - r.wagered_cents)
            : formatMoney(r.wagered_cents);
      return `**#${i + 1}** <@${r.user_id}> — **${val}**`;
    });

    const embed = new EmbedBuilder()
      .setColor(0xfbbf24)
      .setTitle(`Leaderboard • ${metric.toUpperCase()}`)
      .setDescription(lines.join('\n') || 'No players yet.');
    await interaction.reply({ embeds: [embed] });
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
