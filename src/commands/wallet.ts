import crypto from 'node:crypto';
import { AttachmentBuilder, EmbedBuilder, SlashCommandBuilder } from 'discord.js';
import { COIN_CATALOG, config, formatMoney, parseAmountCents } from '../config.js';
import type { DepositRecord, WithdrawalRecord } from '../db/database.js';
import { renderHouseBalanceImage, renderProfileCardImage } from '../graphics/casinoCards.js';
import type { BotContext, CommandModule } from '../types.js';

const coinChoices = config.supportedCoins.map((c) => ({
  name: `${COIN_CATALOG[c].symbol} (${COIN_CATALOG[c].network})`,
  value: c,
}));

export const balanceCommand: CommandModule = {
  data: new SlashCommandBuilder()
    .setName('balance')
    .setDescription('View your (or another user\'s) chip balance, vault, and wager stats')
    .addUserOption((opt) => opt.setName('user').setDescription('Player to inspect')),
  async execute(interaction, ctx) {
    const target = interaction.options.getUser('user') ?? interaction.user;
    const user = ctx.db.getOrCreateUser(target.id, target.username);
    const rank = ctx.db.getCurrentRank(user.wagered_cents);

    const png = renderProfileCardImage({
      username: target.username,
      balanceCents: user.balance_cents,
      vaultCents: user.vault_cents,
      wageredCents: user.wagered_cents,
      wonCents: user.won_cents,
      rakebackCents: user.rakeback_cents,
      rankName: rank?.name ?? 'Unranked',
      rankColor: rank?.color ?? '#38BDF8',
    });

    const attachment = new AttachmentBuilder(png, { name: 'balance.png' });
    const embed = new EmbedBuilder()
      .setColor((rank?.color ?? '#38BDF8') as `#${string}`)
      .setTitle(`${target.username}'s Casino Wallet`)
      .setImage('attachment://balance.png')
      .setFooter({ text: `Playthrough Remaining: ${formatMoney(user.wager_req_cents)}` });

    await interaction.reply({ embeds: [embed], files: [attachment] });
  },
};

export const profileCommand: CommandModule = {
  data: new SlashCommandBuilder()
    .setName('profile')
    .setDescription('View detailed casino profile & statistics')
    .addUserOption((opt) => opt.setName('user').setDescription('Player to inspect')),
  async execute(interaction, ctx) {
    const target = interaction.options.getUser('user') ?? interaction.user;
    const user = ctx.db.getOrCreateUser(target.id, target.username);
    const rank = ctx.db.getCurrentRank(user.wagered_cents);
    const stats = ctx.db.db
      .prepare(
        `SELECT COUNT(*) AS total,
                SUM(CASE WHEN outcome = 'win' THEN 1 ELSE 0 END) AS wins,
                COALESCE(MAX(payout_cents), 0) AS biggest_win
         FROM bets WHERE user_id = ?`,
      )
      .get(target.id) as { total: number; wins: number | null; biggest_win: number };

    const winRate = stats.total > 0 ? (((stats.wins ?? 0) / stats.total) * 100).toFixed(1) : '0.0';
    const png = renderProfileCardImage({
      username: target.username,
      balanceCents: user.balance_cents,
      vaultCents: user.vault_cents,
      wageredCents: user.wagered_cents,
      wonCents: user.won_cents,
      rakebackCents: user.rakeback_cents,
      rankName: rank?.name ?? 'Unranked',
      rankColor: rank?.color ?? '#38BDF8',
    });

    const attachment = new AttachmentBuilder(png, { name: 'profile.png' });
    const embed = new EmbedBuilder()
      .setColor((rank?.color ?? '#38BDF8') as `#${string}`)
      .setTitle(`${target.username} • Player Profile`)
      .setDescription(
        [
          `**Bets Placed:** ${stats.total} (${winRate}% win rate)`,
          `**Biggest Win:** ${formatMoney(stats.biggest_win)}`,
          `**Total Deposited:** ${formatMoney(user.deposited_cents)} • **Withdrawn:** ${formatMoney(user.withdrawn_cents)}`,
          `**Referral Code:** \`${user.referral_code}\``,
        ].join('\n'),
      )
      .setImage('attachment://profile.png');

    await interaction.reply({ embeds: [embed], files: [attachment] });
  },
};

export const housebalCommand: CommandModule = {
  data: new SlashCommandBuilder()
    .setName('housebal')
    .setDescription('View live Apirone house funds available for instant /withdraw'),
  async execute(interaction, ctx) {
    await interaction.deferReply();
    const { coins, totalUsdCents, sandbox } = await ctx.apirone.getHouseBalances(ctx.db);
    const png = renderHouseBalanceImage(coins, totalUsdCents, sandbox);
    const attachment = new AttachmentBuilder(png, { name: 'housebal.png' });

    const embed = new EmbedBuilder()
      .setColor(sandbox ? 0xf59e0b : 0x22c55e)
      .setTitle('House Liquidity • Available Withdrawal Funds')
      .setDescription(
        `Total Withdrawable Liquidity: **${formatMoney(totalUsdCents)}** (${sandbox ? 'Sandbox Mode' : 'Live Apirone Wallet'})`,
      )
      .setImage('attachment://housebal.png')
      .setTimestamp();

    await interaction.editReply({ embeds: [embed], files: [attachment] });
  },
};

export const depositCommand: CommandModule = {
  data: new SlashCommandBuilder()
    .setName('deposit')
    .setDescription('Create an instant Apirone crypto deposit invoice')
    .addStringOption((opt) =>
      opt
        .setName('coin')
        .setDescription('Cryptocurrency / network')
        .setRequired(true)
        .addChoices(...coinChoices),
    )
    .addNumberOption((opt) =>
      opt.setName('amount').setDescription('Amount in USD to deposit').setRequired(true).setMinValue(0.5),
    ),
  async execute(interaction, ctx) {
    if (!ctx.db.areDepositsEnabled()) {
      await interaction.reply({ content: 'Crypto deposits are temporarily paused by admins.', ephemeral: true });
      return;
    }

    const coin = interaction.options.getString('coin', true).toLowerCase();
    if (!COIN_CATALOG[coin]) {
      await interaction.reply({
        content: `Unsupported coin \`${coin}\`. Supported coins: ${config.supportedCoins.map((c) => `\`${c}\``).join(', ')}`,
        ephemeral: true,
      });
      return;
    }
    const amountCents = parseAmountCents(interaction.options.getNumber('amount', true));
    if (!amountCents || amountCents < config.minDepositCents) {
      await interaction.reply({
        content: `Minimum deposit is **${formatMoney(config.minDepositCents)}**.`,
        ephemeral: true,
      });
      return;
    }

    const user = ctx.db.getOrCreateUser(interaction.user.id, interaction.user.username);
    if (user.frozen) {
      await interaction.reply({ content: 'Your account is frozen.', ephemeral: true });
      return;
    }

    await interaction.deferReply({ ephemeral: true });
    const invoice = await ctx.apirone.createDepositInvoice(ctx.db, interaction.user.id, coin, amountCents);
    const meta = COIN_CATALOG[coin];

    const embed = new EmbedBuilder()
      .setColor(0x38bdf8)
      .setTitle(`Crypto Deposit • ${meta.symbol} (${meta.network})`)
      .setDescription(
        [
          `Send **${invoice.cryptoAmount} ${meta.symbol}** (${formatMoney(invoice.amountCents)}) to the address below.`,
          'Your balance credits **automatically** once Apirone confirms the transaction.',
          '',
          `**Invoice ID:** \`${invoice.invoiceId}\``,
          `**Address:** \`${invoice.address}\``,
          `**Payment Link:** [Open Apirone Checkout](${invoice.invoiceUrl})`,
          invoice.sandbox
            ? '\n*Sandbox Mode Active: Admins can run `/admin credit-invoice ' + invoice.invoiceId + '` to test auto-crediting.*'
            : '',
        ].join('\n'),
      )
      .setFooter({ text: `Playthrough requirement: ${config.playthroughMultiplier}x deposit before withdrawal` });

    await interaction.editReply({ embeds: [embed] });
  },
};

export const depositStatusCommand: CommandModule = {
  data: new SlashCommandBuilder()
    .setName('deposit-status')
    .setDescription('Check the confirmation status of a deposit invoice')
    .addStringOption((opt) => opt.setName('invoice_id').setDescription('Invoice ID').setRequired(true)),
  async execute(interaction, ctx) {
    const invoiceId = interaction.options.getString('invoice_id', true).trim();
    const dep = await ctx.apirone.refreshInvoiceStatus(ctx.db, invoiceId);
    if (!dep || dep.user_id !== interaction.user.id) {
      await interaction.reply({ content: 'Deposit invoice not found for your account.', ephemeral: true });
      return;
    }
    await interaction.reply({
      ephemeral: true,
      content: `Invoice \`${dep.id}\` • **${dep.coin.toUpperCase()}** • **${formatMoney(dep.amount_cents)}** • Status: **${dep.status.toUpperCase()}** • Credited: **${dep.credited ? 'Yes' : 'No'}**`,
    });
  },
};

export const withdrawCommand: CommandModule = {
  data: new SlashCommandBuilder()
    .setName('withdraw')
    .setDescription('Withdraw chips to cryptocurrency via Apirone')
    .addStringOption((opt) =>
      opt
        .setName('coin')
        .setDescription('Cryptocurrency / network')
        .setRequired(true)
        .addChoices(...coinChoices),
    )
    .addNumberOption((opt) =>
      opt.setName('amount').setDescription('Amount in USD to withdraw').setRequired(true).setMinValue(1),
    )
    .addStringOption((opt) => opt.setName('address').setDescription('Destination wallet address').setRequired(true)),
  async execute(interaction, ctx) {
    const coin = interaction.options.getString('coin', true).toLowerCase();
    if (!COIN_CATALOG[coin]) {
      await interaction.reply({
        content: `Unsupported coin \`${coin}\`. Supported coins: ${config.supportedCoins.map((c) => `\`${c}\``).join(', ')}`,
        ephemeral: true,
      });
      return;
    }
    const amountCents = parseAmountCents(interaction.options.getNumber('amount', true));
    const address = interaction.options.getString('address', true).trim();

    if (!amountCents || amountCents < config.minWithdrawCents) {
      await interaction.reply({
        content: `Minimum withdrawal is **${formatMoney(config.minWithdrawCents)}**.`,
        ephemeral: true,
      });
      return;
    }

    if (!ctx.apirone.isValidAddress(coin, address)) {
      await interaction.reply({
        content: `That does not look like a valid **${COIN_CATALOG[coin].name} (${COIN_CATALOG[coin].network})** address.`,
        ephemeral: true,
      });
      return;
    }

    await interaction.deferReply({ ephemeral: true });

    await ctx.db.withUserLock(interaction.user.id, async () => {
      const user = ctx.db.getOrCreateUser(interaction.user.id, interaction.user.username);
      if (user.frozen) {
        await interaction.editReply(`Account frozen: ${user.freeze_reason ?? 'Contact support.'}`);
        return;
      }
      if (user.wager_req_cents > 0) {
        await interaction.editReply(
          `You still have **${formatMoney(user.wager_req_cents)}** in playthrough requirement before withdrawing.`,
        );
        return;
      }
      if (user.balance_cents < amountCents) {
        await interaction.editReply(`Insufficient balance. Available: **${formatMoney(user.balance_cents)}**.`);
        return;
      }

      const userDaily = ctx.db.getUserDailyWithdrawTotalCents(interaction.user.id);
      if (userDaily + amountCents > config.userDailyWithdrawLimitCents) {
        await interaction.editReply(
          `Exceeds 24h personal withdrawal limit (${formatMoney(config.userDailyWithdrawLimitCents)}).`,
        );
        return;
      }

      const globalDaily = ctx.db.getGlobalDailyWithdrawTotalCents();
      if (globalDaily + amountCents > config.globalDailyWithdrawLimitCents) {
        await interaction.editReply('Global daily withdrawal cap reached. Please try again later or contact an admin.');
        return;
      }

      // Verify house liquidity for selected coin before locking funds
      const house = await ctx.apirone.getHouseBalances(ctx.db);
      const coinLiquidity = house.coins.find((c) => c.coin === coin);
      if (!coinLiquidity || coinLiquidity.usdValueCents < amountCents) {
        await interaction.editReply(
          `Insufficient house liquidity in **${coin.toUpperCase()}**. Run \`/housebal\` to see available coins.`,
        );
        return;
      }

      const prices = await ctx.apirone.getPricesUsd();
      const cryptoAmount = (amountCents / 100 / (prices[coin] ?? 1)).toFixed(Math.min(COIN_CATALOG[coin].decimals, 6));
      const withdrawId = `WD-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
      const isAuto = amountCents <= config.autoWithdrawMaxCents;
      const now = Date.now();

      // Atomic deduction + withdrawal record
      ctx.db.transaction(() => {
        ctx.db.adjustBalance(interaction.user.id, -amountCents, 'withdraw', `Withdraw ${withdrawId} (${coin})`);
        ctx.db.db
          .prepare(
            `INSERT INTO withdrawals (id, user_id, coin, amount_cents, crypto_amount, address, status, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          )
          .run(withdrawId, interaction.user.id, coin, amountCents, cryptoAmount, address, isAuto ? 'processing' : 'pending_approval', now, now);
      });

      if (!isAuto) {
        await interaction.editReply(
          `Withdrawal \`${withdrawId}\` for **${formatMoney(amountCents)}** (${cryptoAmount} ${COIN_CATALOG[coin].symbol}) queued for admin approval (over auto-payout threshold of ${formatMoney(config.autoWithdrawMaxCents)}).`,
        );
        return;
      }

      const transfer = await ctx.apirone.sendWithdrawal(coin, address, amountCents, ctx.db);
      if (!transfer.ok) {
        ctx.db.transaction(() => {
          ctx.db.db
            .prepare('UPDATE withdrawals SET status = ?, note = ?, updated_at = ? WHERE id = ?')
            .run('failed', transfer.error ?? 'Transfer failed', Date.now(), withdrawId);
          ctx.db.adjustBalance(interaction.user.id, amountCents, 'withdraw_refund', `Refund failed withdraw ${withdrawId}`);
        });
        await interaction.editReply(`Withdrawal failed and your chips were refunded: ${transfer.error}`);
        return;
      }

      ctx.db.transaction(() => {
        ctx.db.db
          .prepare('UPDATE withdrawals SET status = ?, tx_hash = ?, updated_at = ? WHERE id = ?')
          .run('completed', transfer.txHash, Date.now(), withdrawId);
        ctx.db.db
          .prepare('UPDATE users SET withdrawn_cents = withdrawn_cents + ? WHERE user_id = ?')
          .run(amountCents, interaction.user.id);
      });

      const embed = new EmbedBuilder()
        .setColor(0x22c55e)
        .setTitle('Instant Withdrawal Sent')
        .setDescription(
          [
            `**ID:** \`${withdrawId}\``,
            `**Amount:** ${formatMoney(amountCents)} (${cryptoAmount} ${COIN_CATALOG[coin].symbol})`,
            `**Address:** \`${address}\``,
            `**TX Hash:** \`${transfer.txHash ?? 'Pending'}\``,
          ].join('\n'),
        );
      await interaction.editReply({ embeds: [embed] });
    });
  },
};

export const vaultCommand: CommandModule = {
  data: new SlashCommandBuilder()
    .setName('vault')
    .setDescription('Move chips between your playable balance and safe vault')
    .addStringOption((opt) =>
      opt
        .setName('action')
        .setDescription('Deposit into vault or withdraw to playable balance')
        .setRequired(true)
        .addChoices({ name: 'Deposit to Vault', value: 'deposit' }, { name: 'Withdraw from Vault', value: 'withdraw' }),
    )
    .addNumberOption((opt) => opt.setName('amount').setDescription('USD amount').setRequired(true).setMinValue(0.1)),
  async execute(interaction, ctx) {
    const action = interaction.options.getString('action', true);
    const amountCents = parseAmountCents(interaction.options.getNumber('amount', true));
    if (!amountCents) {
      await interaction.reply({ content: 'Enter a valid amount.', ephemeral: true });
      return;
    }

    await ctx.db.withUserLock(interaction.user.id, async () => {
      const user = ctx.db.getOrCreateUser(interaction.user.id, interaction.user.username);
      if (action === 'deposit') {
        if (user.balance_cents < amountCents) {
          await interaction.reply({ content: 'Insufficient chip balance.', ephemeral: true });
          return;
        }
        ctx.db.transaction(() => {
          ctx.db.adjustBalance(interaction.user.id, -amountCents, 'vault_in', 'Moved to Vault');
          ctx.db.db.prepare('UPDATE users SET vault_cents = vault_cents + ? WHERE user_id = ?').run(amountCents, interaction.user.id);
        });
      } else {
        if (user.vault_cents < amountCents) {
          await interaction.reply({ content: 'Insufficient vault balance.', ephemeral: true });
          return;
        }
        ctx.db.transaction(() => {
          ctx.db.db.prepare('UPDATE users SET vault_cents = vault_cents - ? WHERE user_id = ?').run(amountCents, interaction.user.id);
          ctx.db.adjustBalance(interaction.user.id, amountCents, 'vault_out', 'Withdrawn from Vault');
        });
      }
      const updated = ctx.db.getOrCreateUser(interaction.user.id);
      await interaction.reply({
        ephemeral: true,
        content: `Vault updated! Playable: **${formatMoney(updated.balance_cents)}** • Vault: **${formatMoney(updated.vault_cents)}**`,
      });
    });
  },
};

export const tipCommand: CommandModule = {
  data: new SlashCommandBuilder()
    .setName('tip')
    .setDescription('Send chips to another player')
    .addUserOption((opt) => opt.setName('user').setDescription('Recipient').setRequired(true))
    .addNumberOption((opt) => opt.setName('amount').setDescription('Amount in USD').setRequired(true).setMinValue(0.1)),
  async execute(interaction, ctx) {
    const target = interaction.options.getUser('user', true);
    const amountCents = parseAmountCents(interaction.options.getNumber('amount', true));
    if (target.bot || target.id === interaction.user.id) {
      await interaction.reply({ content: 'Cannot tip yourself or a bot.', ephemeral: true });
      return;
    }
    if (!amountCents) {
      await interaction.reply({ content: 'Invalid amount.', ephemeral: true });
      return;
    }

    await ctx.db.withUserLock(interaction.user.id, async () => {
      const sender = ctx.db.getOrCreateUser(interaction.user.id, interaction.user.username);
      if (sender.frozen) {
        await interaction.reply({ content: 'Your account is frozen.', ephemeral: true });
        return;
      }
      if (sender.balance_cents < amountCents) {
        await interaction.reply({ content: 'Insufficient balance.', ephemeral: true });
        return;
      }

      ctx.db.transaction(() => {
        ctx.db.adjustBalance(interaction.user.id, -amountCents, 'tip_out', `Tipped ${target.username}`, interaction.user.username);
        ctx.db.adjustBalance(target.id, amountCents, 'tip_in', `Tip from ${interaction.user.username}`, target.username);
      });

      await interaction.reply(`<@${interaction.user.id}> tipped **${formatMoney(amountCents)}** to <@${target.id}>!`);
    });
  },
};

export const convertCommand: CommandModule = {
  data: new SlashCommandBuilder()
    .setName('convert')
    .setDescription('Preview live crypto conversion rates for a USD amount')
    .addStringOption((opt) =>
      opt.setName('coin').setDescription('Coin').setRequired(true).addChoices(...coinChoices),
    )
    .addNumberOption((opt) => opt.setName('amount').setDescription('USD amount').setRequired(true).setMinValue(0.1)),
  async execute(interaction, ctx) {
    const coin = interaction.options.getString('coin', true).toLowerCase();
    if (!COIN_CATALOG[coin]) {
      await interaction.reply({
        content: `Unsupported coin \`${coin}\`. Supported coins: ${config.supportedCoins.map((c) => `\`${c}\``).join(', ')}`,
        ephemeral: true,
      });
      return;
    }
    const usd = interaction.options.getNumber('amount', true);
    const prices = await ctx.apirone.getPricesUsd();
    const price = prices[coin] ?? 1;
    const cryptoAmt = (usd / price).toFixed(Math.min(COIN_CATALOG[coin].decimals, 6));
    await interaction.reply({
      ephemeral: true,
      content: `**$${usd.toFixed(2)} USD** ≈ **${cryptoAmt} ${COIN_CATALOG[coin].symbol}** (${COIN_CATALOG[coin].network}) at **$${price.toLocaleString('en-US', { maximumFractionDigits: 4 })}**`,
    });
  },
};

export const transactionsCommand: CommandModule = {
  data: new SlashCommandBuilder().setName('transactions').setDescription('View your last 10 wallet transactions'),
  async execute(interaction, ctx) {
    const rows = ctx.db.db
      .prepare('SELECT type, amount_cents, description, created_at FROM transactions WHERE user_id = ? ORDER BY created_at DESC LIMIT 10')
      .all(interaction.user.id) as Array<{ type: string; amount_cents: number; description: string; created_at: number }>;

    if (rows.length === 0) {
      await interaction.reply({ content: 'No transactions yet.', ephemeral: true });
      return;
    }

    const lines = rows.map(
      (r) => `• <t:${Math.floor(r.created_at / 1000)}:R> **${r.type.toUpperCase()}** ${r.amount_cents >= 0 ? '+' : ''}${formatMoney(r.amount_cents)} — ${r.description}`,
    );
    const embed = new EmbedBuilder().setColor(0x38bdf8).setTitle('Recent Transactions').setDescription(lines.join('\n'));
    await interaction.reply({ embeds: [embed], ephemeral: true });
  },
};

export const withdrawalsCommand: CommandModule = {
  data: new SlashCommandBuilder().setName('withdrawals').setDescription('View your recent crypto withdrawals'),
  async execute(interaction, ctx) {
    const rows = ctx.db.db
      .prepare('SELECT * FROM withdrawals WHERE user_id = ? ORDER BY created_at DESC LIMIT 8')
      .all(interaction.user.id) as unknown as WithdrawalRecord[];
    if (rows.length === 0) {
      await interaction.reply({ content: 'No withdrawals found.', ephemeral: true });
      return;
    }
    const lines = rows.map(
      (w) => `• \`${w.id}\` **${formatMoney(w.amount_cents)}** (${w.crypto_amount} ${w.coin.toUpperCase()}) • **${w.status}** ${w.tx_hash ? `• \`${w.tx_hash.slice(0, 14)}...\`` : ''}`,
    );
    await interaction.reply({ embeds: [new EmbedBuilder().setColor(0x38bdf8).setTitle('Your Withdrawals').setDescription(lines.join('\n'))], ephemeral: true });
  },
};

export const wagerReqCommand: CommandModule = {
  data: new SlashCommandBuilder().setName('wager-req').setDescription('Check remaining playthrough requirement before withdrawal'),
  async execute(interaction, ctx) {
    const user = ctx.db.getOrCreateUser(interaction.user.id, interaction.user.username);
    const msg =
      user.wager_req_cents <= 0
        ? 'You have **0.00** playthrough remaining — your balance is ready to `/withdraw`!'
        : `Remaining playthrough required before withdrawal: **${formatMoney(user.wager_req_cents)}**.`;
    await interaction.reply({ content: msg, ephemeral: true });
  },
};

export const walletCommands: CommandModule[] = [
  balanceCommand,
  profileCommand,
  housebalCommand,
  depositCommand,
  depositStatusCommand,
  withdrawCommand,
  vaultCommand,
  tipCommand,
  convertCommand,
  transactionsCommand,
  withdrawalsCommand,
  wagerReqCommand,
];
