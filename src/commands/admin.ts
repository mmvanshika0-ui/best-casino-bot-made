import {
  ActionRowBuilder,
  AttachmentBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  SlashCommandBuilder,
} from 'discord.js';
import { COIN_CATALOG, config, formatMoney, parseAmountCents, RANK_TIERS } from '../config.js';
import type { DepositRecord, WithdrawalRecord } from '../db/database.js';
import { isBotAdmin, type CommandModule } from '../types.js';

const coinChoices = config.supportedCoins.map((c) => ({
  name: `${COIN_CATALOG[c].symbol} (${COIN_CATALOG[c].network})`,
  value: c,
}));

const rankChoices = RANK_TIERS.map((r) => ({ name: r.name, value: r.id }));
const gameChoices = [
  'coinflip',
  'dice',
  'blackjack',
  'mines',
  'crash',
  'slots',
  'roulette',
  'hilo',
  'plinko',
  'limbo',
  'keno',
  'towers',
  'rps',
  'duel',
  'jackpot',
].map((g) => ({ name: g, value: g }));

export const adminCommand: CommandModule = {
  data: new SlashCommandBuilder()
    .setName('admin')
    .setDescription('Casino administration, crypto approvals & configuration')
    .addSubcommand((sub) =>
      sub
        .setName('give')
        .setDescription('Credit chips to a player')
        .addUserOption((o) => o.setName('user').setDescription('Target user').setRequired(true))
        .addNumberOption((o) => o.setName('amount').setDescription('Chips amount').setRequired(true).setMinValue(1))
        .addStringOption((o) => o.setName('reason').setDescription('Audit reason')),
    )
    .addSubcommand((sub) =>
      sub
        .setName('take')
        .setDescription('Deduct chips from a player')
        .addUserOption((o) => o.setName('user').setDescription('Target user').setRequired(true))
        .addNumberOption((o) => o.setName('amount').setDescription('Chips amount').setRequired(true).setMinValue(1))
        .addStringOption((o) => o.setName('reason').setDescription('Audit reason')),
    )
    .addSubcommand((sub) =>
      sub
        .setName('set-balance')
        .setDescription('Set exact balance of a user')
        .addUserOption((o) => o.setName('user').setDescription('Target user').setRequired(true))
        .addNumberOption((o) => o.setName('amount').setDescription('Exact Chips amount').setRequired(true).setMinValue(0)),
    )
    .addSubcommand((sub) =>
      sub
        .setName('freeze')
        .setDescription('Freeze a user account')
        .addUserOption((o) => o.setName('user').setDescription('Target user').setRequired(true))
        .addStringOption((o) => o.setName('reason').setDescription('Reason')),
    )
    .addSubcommand((sub) =>
      sub
        .setName('unfreeze')
        .setDescription('Unfreeze a user account')
        .addUserOption((o) => o.setName('user').setDescription('Target user').setRequired(true)),
    )
    .addSubcommand((sub) =>
      sub
        .setName('wipe')
        .setDescription('Reset a user balance and vault to 0')
        .addUserOption((o) => o.setName('user').setDescription('Target user').setRequired(true)),
    )
    .addSubcommand((sub) =>
      sub
        .setName('credit-invoice')
        .setDescription('Manually verify/credit an Apirone or sandbox deposit invoice (idempotent)')
        .addStringOption((o) => o.setName('invoice_id').setDescription('Invoice ID').setRequired(true)),
    )
    .addSubcommand((sub) =>
      sub
        .setName('deposits')
        .setDescription('List recent crypto deposits')
        .addStringOption((o) => o.setName('status').setDescription('Filter status')),
    )
    .addSubcommand((sub) =>
      sub
        .setName('toggle-deposits')
        .setDescription('Enable or disable incoming crypto deposits')
        .addBooleanOption((o) => o.setName('enabled').setDescription('Enable deposits?').setRequired(true)),
    )
    .addSubcommand((sub) =>
      sub
        .setName('withdrawals')
        .setDescription('List pending or recent withdrawals')
        .addStringOption((o) => o.setName('status').setDescription('Filter status')),
    )
    .addSubcommand((sub) =>
      sub
        .setName('approve-withdraw')
        .setDescription('Approve & execute a queued Apirone withdrawal')
        .addStringOption((o) => o.setName('withdraw_id').setDescription('Withdrawal ID').setRequired(true)),
    )
    .addSubcommand((sub) =>
      sub
        .setName('reject-withdraw')
        .setDescription('Reject a queued withdrawal and refund user chips')
        .addStringOption((o) => o.setName('withdraw_id').setDescription('Withdrawal ID').setRequired(true))
        .addStringOption((o) => o.setName('reason').setDescription('Reason')),
    )
    .addSubcommand((sub) =>
      sub
        .setName('toggle-game')
        .setDescription('Enable or disable a casino game')
        .addStringOption((o) => o.setName('game').setDescription('Game name').setRequired(true).addChoices(...gameChoices))
        .addBooleanOption((o) => o.setName('enabled').setDescription('Enabled?').setRequired(true)),
    )
    .addSubcommand((sub) =>
      sub
        .setName('set-rank-role')
        .setDescription('Map a VIP rank tier to a Discord role for auto-assignment')
        .addStringOption((o) => o.setName('rank').setDescription('Rank tier').setRequired(true).addChoices(...rankChoices))
        .addRoleOption((o) => o.setName('role').setDescription('Discord role to grant').setRequired(true)),
    )
    .addSubcommand((sub) =>
      sub
        .setName('create-promo')
        .setDescription('Create a redeemable promo code')
        .addStringOption((o) => o.setName('code').setDescription('Code text').setRequired(true))
        .addNumberOption((o) => o.setName('amount').setDescription('Chips bonus').setRequired(true).setMinValue(1))
        .addIntegerOption((o) => o.setName('max_uses').setDescription('Max redemptions').setRequired(true).setMinValue(1))
        .addIntegerOption((o) => o.setName('wager_mult').setDescription('Playthrough multiplier').setMinValue(0)),
    )
    .addSubcommand((sub) => sub.setName('stats').setDescription('View casino volume, profit, deposits & withdrawals'))
    .addSubcommand((sub) => sub.setName('audit-log').setDescription('View latest 12 admin audit actions'))
    .addSubcommand((sub) =>
      sub
        .setName('giveaway')
        .setDescription('Start a chip giveaway in the current channel')
        .addNumberOption((o) => o.setName('amount').setDescription('Prize per winner (Chips)').setRequired(true).setMinValue(1))
        .addIntegerOption((o) => o.setName('winners').setDescription('Number of winners').setRequired(true).setMinValue(1).setMaxValue(10))
        .addIntegerOption((o) => o.setName('seconds').setDescription('Duration in seconds').setRequired(true).setMinValue(10).setMaxValue(3600)),
    )
    .addSubcommand((sub) =>
      sub
        .setName('housebal')
        .setDescription('Add, set, or clear crypto liquidity shown in /housebal')
        .addStringOption((o) =>
          o
            .setName('action')
            .setDescription('add, set, or clear')
            .setRequired(true)
            .addChoices({ name: 'Add Amount', value: 'add' }, { name: 'Set Exact Amount', value: 'set' }, { name: 'Clear Override', value: 'clear' }),
        )
        .addStringOption((o) =>
          o
            .setName('coin')
            .setDescription('Cryptocurrency')
            .setRequired(true)
            .addChoices(...coinChoices),
        )
        .addNumberOption((o) => o.setName('amount').setDescription('Amount (USD or crypto)').setMinValue(0))
        .addStringOption((o) =>
          o
            .setName('unit')
            .setDescription('Unit for amount (default: usd)')
            .addChoices({ name: 'USD ($)', value: 'usd' }, { name: 'Crypto Units', value: 'crypto' }),
        ),
    )
    .addSubcommand((sub) =>
      sub.setName('backup').setDescription('Export a JSON backup snapshot of all user balances, bets & settings'),
    )
    .addSubcommand((sub) =>
      sub
        .setName('restore')
        .setDescription('Restore user balances & bet history from a /admin backup JSON file')
        .addAttachmentOption((o) => o.setName('file').setDescription('Backup JSON file').setRequired(true)),
    ),

  async execute(interaction, ctx) {
    if (!isBotAdmin(interaction)) {
      await interaction.reply({ content: 'Admin permissions required.', ephemeral: true });
      return;
    }

    const sub = interaction.options.getSubcommand();

    if (sub === 'give' || sub === 'take') {
      const target = interaction.options.getUser('user', true);
      const cents = parseAmountCents(interaction.options.getNumber('amount', true));
      const reason = interaction.options.getString('reason') ?? 'Admin adjustment';
      if (!cents) {
        await interaction.reply({ content: 'Invalid amount.', ephemeral: true });
        return;
      }
      const delta = sub === 'give' ? cents : -cents;
      await ctx.db.withUserLock(target.id, async () => {
        const newBal = ctx.db.adjustBalance(target.id, delta, sub === 'give' ? 'admin_give' : 'admin_take', reason, target.username);
        ctx.db.logAudit(interaction.user.id, sub, target.id, `${formatMoney(delta)} (${reason})`);
        await interaction.reply({
          ephemeral: true,
          content: `${sub === 'give' ? 'Credited' : 'Deducted'} **${formatMoney(cents)}** ${sub === 'give' ? 'to' : 'from'} <@${target.id}>. New balance: **${formatMoney(newBal)}**.`,
        });
      });
      return;
    }

    if (sub === 'set-balance') {
      const target = interaction.options.getUser('user', true);
      const cents = Math.round(interaction.options.getNumber('amount', true));
      await ctx.db.withUserLock(target.id, async () => {
        const u = ctx.db.getOrCreateUser(target.id, target.username);
        const diff = cents - u.balance_cents;
        ctx.db.adjustBalance(target.id, diff, 'admin_give', 'Balance override', target.username);
        ctx.db.logAudit(interaction.user.id, 'set-balance', target.id, `Set to ${formatMoney(cents)}`);
        await interaction.reply({ ephemeral: true, content: `Set <@${target.id}> balance to **${formatMoney(cents)}**.` });
      });
      return;
    }

    if (sub === 'freeze' || sub === 'unfreeze') {
      const target = interaction.options.getUser('user', true);
      const reason = interaction.options.getString('reason') ?? 'Frozen by admin';
      ctx.db.getOrCreateUser(target.id, target.username);
      ctx.db.db
        .prepare('UPDATE users SET frozen = ?, freeze_reason = ? WHERE user_id = ?')
        .run(sub === 'freeze' ? 1 : 0, sub === 'freeze' ? reason : null, target.id);
      ctx.db.logAudit(interaction.user.id, sub, target.id, reason);
      await interaction.reply({ ephemeral: true, content: `User <@${target.id}> ${sub === 'freeze' ? 'frozen' : 'unfrozen'}.` });
      return;
    }

    if (sub === 'wipe') {
      const target = interaction.options.getUser('user', true);
      ctx.db.getOrCreateUser(target.id, target.username);
      ctx.db.db.prepare('UPDATE users SET balance_cents = 0, vault_cents = 0 WHERE user_id = ?').run(target.id);
      ctx.db.logAudit(interaction.user.id, 'wipe', target.id, 'Balance & vault wiped');
      await interaction.reply({ ephemeral: true, content: `Wiped <@${target.id}>'s chip & vault balances.` });
      return;
    }

    if (sub === 'credit-invoice') {
      const invoiceId = interaction.options.getString('invoice_id', true).trim();
      const result = ctx.db.creditDepositAtomic(invoiceId, `manual_${interaction.user.id}`, 'completed');
      if (result.creditedNow) {
        const prices = await ctx.apirone.getPricesUsd();
        ctx.apirone.creditSandboxBalance(result.deposit.coin, result.deposit.amount_cents, prices[result.deposit.coin] ?? 1);
      }
      ctx.db.logAudit(interaction.user.id, 'credit-invoice', result.deposit.user_id, `${invoiceId} (${result.creditedNow ? 'credited' : 'already credited'})`);
      await interaction.reply({
        ephemeral: true,
        content: result.creditedNow
          ? `Credited **${formatMoney(result.deposit.amount_cents)}** to <@${result.deposit.user_id}> for invoice \`${invoiceId}\`.`
          : `Invoice \`${invoiceId}\` was already credited.`,
      });
      return;
    }

    if (sub === 'deposits') {
      const status = interaction.options.getString('status');
      const rows = (
        status
          ? ctx.db.db.prepare('SELECT * FROM deposits WHERE status = ? ORDER BY created_at DESC LIMIT 12').all(status)
          : ctx.db.db.prepare('SELECT * FROM deposits ORDER BY created_at DESC LIMIT 12').all()
      ) as unknown as DepositRecord[];
      const lines = rows.map(
        (d) => `• \`${d.id}\` <@${d.user_id}> **${formatMoney(d.amount_cents)}** (${d.coin}) — **${d.status}**`,
      );
      await interaction.reply({ ephemeral: true, content: lines.join('\n') || 'No deposits found.' });
      return;
    }

    if (sub === 'toggle-deposits') {
      const enabled = interaction.options.getBoolean('enabled', true);
      ctx.db.setSetting('deposits_disabled', enabled ? '0' : '1');
      ctx.db.logAudit(interaction.user.id, 'toggle-deposits', null, `enabled=${enabled}`);
      await interaction.reply({ ephemeral: true, content: `Deposits **${enabled ? 'ENABLED' : 'PAUSED'}**.` });
      return;
    }

    if (sub === 'withdrawals') {
      const status = interaction.options.getString('status');
      const rows = (
        status
          ? ctx.db.db.prepare('SELECT * FROM withdrawals WHERE status = ? ORDER BY created_at DESC LIMIT 12').all(status)
          : ctx.db.db.prepare('SELECT * FROM withdrawals ORDER BY created_at DESC LIMIT 12').all()
      ) as unknown as WithdrawalRecord[];
      const lines = rows.map(
        (w) => `• \`${w.id}\` <@${w.user_id}> **${formatMoney(w.amount_cents)}** (${w.coin}) — **${w.status}** \`${w.address.slice(0, 12)}...\``,
      );
      await interaction.reply({ ephemeral: true, content: lines.join('\n') || 'No withdrawals found.' });
      return;
    }

    if (sub === 'approve-withdraw') {
      const id = interaction.options.getString('withdraw_id', true).trim().toUpperCase();
      const wd = ctx.db.db.prepare('SELECT * FROM withdrawals WHERE id = ?').get(id) as WithdrawalRecord | undefined;
      if (!wd || wd.status !== 'pending_approval') {
        await interaction.reply({ content: 'Withdrawal not found or not awaiting approval.', ephemeral: true });
        return;
      }
      await interaction.deferReply({ ephemeral: true });
      const transfer = await ctx.apirone.sendWithdrawal(wd.coin, wd.address, wd.amount_cents, ctx.db);
      if (!transfer.ok) {
        ctx.db.transaction(() => {
          ctx.db.db
            .prepare('UPDATE withdrawals SET status = ?, reviewed_by = ?, note = ?, updated_at = ? WHERE id = ?')
            .run('failed', interaction.user.id, transfer.error ?? 'Failed', Date.now(), id);
          ctx.db.adjustBalance(wd.user_id, wd.amount_cents, 'withdraw_refund', `Refund failed ${id}`);
        });
        await interaction.editReply(`Transfer failed (user refunded): ${transfer.error}`);
        return;
      }

      ctx.db.transaction(() => {
        ctx.db.db
          .prepare('UPDATE withdrawals SET status = ?, tx_hash = ?, reviewed_by = ?, updated_at = ? WHERE id = ?')
          .run('completed', transfer.txHash, interaction.user.id, Date.now(), id);
        ctx.db.db.prepare('UPDATE users SET withdrawn_cents = withdrawn_cents + ? WHERE user_id = ?').run(wd.amount_cents, wd.user_id);
        ctx.db.logAudit(interaction.user.id, 'approve-withdraw', wd.user_id, `${id} tx=${transfer.txHash}`);
      });
      await interaction.editReply(`Approved & sent \`${id}\`! TX: \`${transfer.txHash}\``);
      return;
    }

    if (sub === 'reject-withdraw') {
      const id = interaction.options.getString('withdraw_id', true).trim().toUpperCase();
      const reason = interaction.options.getString('reason') ?? 'Rejected by admin';
      const wd = ctx.db.db.prepare('SELECT * FROM withdrawals WHERE id = ?').get(id) as WithdrawalRecord | undefined;
      if (!wd || wd.status !== 'pending_approval') {
        await interaction.reply({ content: 'Withdrawal not found or not pending approval.', ephemeral: true });
        return;
      }
      ctx.db.transaction(() => {
        ctx.db.db
          .prepare('UPDATE withdrawals SET status = ?, reviewed_by = ?, note = ?, updated_at = ? WHERE id = ?')
          .run('rejected', interaction.user.id, reason, Date.now(), id);
        ctx.db.adjustBalance(wd.user_id, wd.amount_cents, 'withdraw_refund', `Rejected ${id}: ${reason}`);
        ctx.db.logAudit(interaction.user.id, 'reject-withdraw', wd.user_id, `${id}: ${reason}`);
      });
      await interaction.reply({ ephemeral: true, content: `Rejected \`${id}\` and refunded **${formatMoney(wd.amount_cents)}** to <@${wd.user_id}>.` });
      return;
    }

    if (sub === 'toggle-game') {
      const game = interaction.options.getString('game', true);
      const enabled = interaction.options.getBoolean('enabled', true);
      ctx.db.setSetting(`game_disabled:${game}`, enabled ? '0' : '1');
      ctx.db.logAudit(interaction.user.id, 'toggle-game', null, `${game}=${enabled}`);
      await interaction.reply({ ephemeral: true, content: `Game **${game}** is now **${enabled ? 'ENABLED' : 'DISABLED'}**.` });
      return;
    }

    if (sub === 'set-rank-role') {
      const rank = interaction.options.getString('rank', true);
      const role = interaction.options.getRole('role', true);
      ctx.db.setSetting(`rank_role:${rank}`, role.id);
      ctx.db.logAudit(interaction.user.id, 'set-rank-role', null, `${rank} -> ${role.id}`);
      await interaction.reply({ ephemeral: true, content: `Mapped **${rank}** rank to role <@&${role.id}>.` });
      return;
    }

    if (sub === 'create-promo') {
      const code = interaction.options.getString('code', true).trim().toUpperCase();
      const amountCents = parseAmountCents(interaction.options.getNumber('amount', true));
      const maxUses = interaction.options.getInteger('max_uses', true);
      const wagerMult = interaction.options.getInteger('wager_mult') ?? 1;
      if (!amountCents) {
        await interaction.reply({ content: 'Invalid amount.', ephemeral: true });
        return;
      }
      ctx.db.db
        .prepare(
          `INSERT INTO promo_codes (code, amount_cents, max_uses, wager_mult, created_by, created_at)
           VALUES (?, ?, ?, ?, ?, ?)
           ON CONFLICT(code) DO UPDATE SET amount_cents=excluded.amount_cents, max_uses=excluded.max_uses, wager_mult=excluded.wager_mult`,
        )
        .run(code, amountCents, maxUses, wagerMult, interaction.user.id, Date.now());
      ctx.db.logAudit(interaction.user.id, 'create-promo', null, `${code} ${formatMoney(amountCents)} x${maxUses}`);
      await interaction.reply({ ephemeral: true, content: `Promo \`${code}\` created (${formatMoney(amountCents)}, max ${maxUses} uses).` });
      return;
    }

    if (sub === 'stats') {
      const totals = ctx.db.db
        .prepare(
          `SELECT COUNT(*) AS users,
                  COALESCE(SUM(wagered_cents), 0) AS wagered,
                  COALESCE(SUM(won_cents), 0) AS won,
                  COALESCE(SUM(deposited_cents), 0) AS deposited,
                  COALESCE(SUM(withdrawn_cents), 0) AS withdrawn
           FROM users`,
        )
        .get() as { users: number; wagered: number; won: number; deposited: number; withdrawn: number };
      const houseEdgeProfit = totals.wagered - totals.won;
      const embed = new EmbedBuilder()
        .setColor(0x38bdf8)
        .setTitle('Casino Global Statistics')
        .setDescription(
          [
            `**Registered Players:** ${totals.users}`,
            `**Total Wagered:** ${formatMoney(totals.wagered)}`,
            `**Total Paid Out:** ${formatMoney(totals.won)}`,
            `**Gross House Gaming Profit:** ${formatMoney(houseEdgeProfit)}`,
            `**Total Deposited:** ${formatMoney(totals.deposited)}`,
            `**Total Withdrawn:** ${formatMoney(totals.withdrawn)}`,
          ].join('\n'),
        );
      await interaction.reply({ embeds: [embed], ephemeral: true });
      return;
    }

    if (sub === 'audit-log') {
      const logs = ctx.db.db
        .prepare('SELECT actor_id, action, target_id, details, created_at FROM audit_logs ORDER BY id DESC LIMIT 12')
        .all() as Array<{ actor_id: string; action: string; target_id: string | null; details: string; created_at: number }>;
      const lines = logs.map(
        (l) => `• <t:${Math.floor(l.created_at / 1000)}:R> <@${l.actor_id}> \`${l.action}\` ${l.target_id ? `<@${l.target_id}>` : ''} — ${l.details}`,
      );
      await interaction.reply({ ephemeral: true, content: lines.join('\n') || 'Audit log is empty.' });
      return;
    }

    if (sub === 'housebal') {
      const action = interaction.options.getString('action', true) as 'add' | 'set' | 'clear';
      const coin = interaction.options.getString('coin', true).toLowerCase();
      if (!COIN_CATALOG[coin]) {
        await interaction.reply({ content: `Unsupported coin \`${coin}\`.`, ephemeral: true });
        return;
      }

      if (action === 'clear') {
        ctx.db.clearHouseCoinAdjustment(coin);
        ctx.db.logAudit(interaction.user.id, 'housebal', null, `clear ${coin}`);
        await interaction.reply({ ephemeral: true, content: `Cleared custom housebal adjustment for **${coin.toUpperCase()}**.` });
        return;
      }

      const rawAmount = interaction.options.getNumber('amount');
      if (rawAmount === null || rawAmount < 0) {
        await interaction.reply({ content: 'Please specify a valid amount >= 0.', ephemeral: true });
        return;
      }

      const unit = (interaction.options.getString('unit') ?? 'usd').toLowerCase();
      const prices = await ctx.apirone.getPricesUsd();
      const priceUsd = prices[coin] ?? 1;
      const cryptoAmount = unit === 'crypto' ? rawAmount : rawAmount / priceUsd;

      if (action === 'set') {
        ctx.db.setHouseCoinOverride(coin, cryptoAmount);
        ctx.db.setSetting(`house_bonus:${coin}`, '0');
        ctx.db.logAudit(interaction.user.id, 'housebal', null, `set ${coin} = ${cryptoAmount.toFixed(6)} (${unit}=${rawAmount})`);
      } else {
        ctx.db.adjustHouseCoinBonus(coin, cryptoAmount);
        ctx.db.logAudit(interaction.user.id, 'housebal', null, `add ${coin} +${cryptoAmount.toFixed(6)} (${unit}=${rawAmount})`);
      }

      const updated = await ctx.apirone.getHouseBalances(ctx.db);
      const item = updated.coins.find((c) => c.coin === coin);
      await interaction.reply({
        ephemeral: true,
        content: `Updated **${COIN_CATALOG[coin].symbol} (${COIN_CATALOG[coin].network})** house balance: **${item?.cryptoAmount.toFixed(6) ?? cryptoAmount.toFixed(6)} ${COIN_CATALOG[coin].symbol}** (**${formatMoney(item?.usdValueCents ?? 0)}**).`,
      });
      return;
    }

    if (sub === 'giveaway') {
      const prizeCents = parseAmountCents(interaction.options.getNumber('amount', true));
      const winnersCount = interaction.options.getInteger('winners', true);
      const seconds = interaction.options.getInteger('seconds', true);
      if (!prizeCents) {
        await interaction.reply({ content: 'Invalid amount.', ephemeral: true });
        return;
      }

      const entries = new Set<string>();
      const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder().setCustomId(`gw_enter_${interaction.id}`).setLabel('Enter Giveaway').setStyle(ButtonStyle.Primary),
      );
      const endsAt = Math.floor((Date.now() + seconds * 1000) / 1000);
      const embed = new EmbedBuilder()
        .setColor(0xa855f7)
        .setTitle(`Chip Giveaway: ${formatMoney(prizeCents)} × ${winnersCount}!`)
        .setDescription(`Click **Enter Giveaway** to join! Ends <t:${endsAt}:R>.`);

      const msg = await interaction.reply({ embeds: [embed], components: [row], fetchReply: true });
      const collector = msg.createMessageComponentCollector({ time: seconds * 1000 });
      collector.on('collect', async (btn) => {
        if (entries.has(btn.user.id)) {
          await btn.reply({ content: 'You already entered!', ephemeral: true });
          return;
        }
        entries.add(btn.user.id);
        await btn.reply({ content: `Entered! Total participants: **${entries.size}**`, ephemeral: true });
      });

      collector.on('end', async () => {
        const pool = Array.from(entries);
        if (pool.length === 0) {
          await msg.edit({ embeds: [embed.setDescription('Giveaway ended with 0 entries.')], components: [] });
          return;
        }
        const picked: string[] = [];
        for (let i = 0; i < Math.min(winnersCount, pool.length); i++) {
          const idx = Math.floor(Math.random() * pool.length);
          picked.push(pool.splice(idx, 1)[0]);
        }
        for (const uid of picked) {
          ctx.db.adjustBalance(uid, prizeCents, 'admin_give', 'Giveaway Winner');
        }
        await msg.edit({
          embeds: [
            embed.setDescription(
              `Winners: ${picked.map((u) => `<@${u}>`).join(', ')} — each won **${formatMoney(prizeCents)}**!`,
            ),
          ],
          components: [],
        });
      });
      return;
    }

    if (sub === 'backup') {
      const snap = ctx.db.exportBackupSnapshot();
      const buf = Buffer.from(JSON.stringify(snap, null, 2), 'utf8');
      const att = new AttachmentBuilder(buf, { name: `hokas-backup-${Date.now()}.json` });
      ctx.db.logAudit(interaction.user.id, 'backup', null, 'Exported DB snapshot');
      await interaction.reply({
        ephemeral: true,
        content: `Database snapshot exported (${(snap.users as unknown[]).length} users, ${snap.betsCount} total bets).`,
        files: [att],
      });
      return;
    }

    if (sub === 'restore') {
      const att = interaction.options.getAttachment('file', true);
      await interaction.deferReply({ ephemeral: true });
      const res = await fetch(att.url);
      if (!res.ok) {
        await interaction.editReply({ content: 'Failed to download backup attachment.' });
        return;
      }
      const snap = (await res.json()) as Record<string, unknown>;
      const { usersRestored, betsRestored } = ctx.db.importBackupSnapshot(snap);
      ctx.db.logAudit(interaction.user.id, 'restore', null, `Restored ${usersRestored} users, ${betsRestored} bets`);
      await interaction.editReply({
        content: `✅ Restored **${usersRestored}** users and **${betsRestored}** bets safely into the database!`,
      });
    }
  },
};

export const adminCommands: CommandModule[] = [adminCommand];
