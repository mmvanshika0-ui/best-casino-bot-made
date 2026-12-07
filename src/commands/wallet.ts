import crypto from 'node:crypto';
import {
  ActionRowBuilder,
  AttachmentBuilder,
  ButtonBuilder,
  ButtonStyle,
  ComponentType,
  EmbedBuilder,
  ModalBuilder,
  SlashCommandBuilder,
  TextInputBuilder,
  TextInputStyle,
  type User,
} from 'discord.js';
import {
  chipsToUsd,
  COIN_CATALOG,
  config,
  formatMoney,
  formatUsd,
  formatUsdCents,
  parseAmountCents,
  parseUsdToChips,
  usdToChips,
} from '../config.js';
import type { DepositRecord, WithdrawalRecord } from '../db/database.js';
import {
  getCoinIconBuffer,
  renderBalanceCardImage,
  renderDepositQrCardImage,
  renderHouseBalanceImage,
  renderProfileCardImage,
  renderTipCardImage,
} from '../graphics/casinoCards.js';
import type { BotContext, CommandModule } from '../types.js';
import { scheduleAutoDelete } from '../utils/autoDelete.js';
import { decorateEmbedPayload } from '../utils/embedDecorator.js';

const COIN_BADGE: Record<string, string> = {
  ltc: 'Ł',
  trx: '◈',
  'usdt@trx': '₮',
  'usdt@bnb': '₮',
  'usdt@ton': '₮',
  doge: 'Ð',
  btc: '₿',
  eth: 'Ξ',
  bnb: '◆',
  gram: '💎',
};

function coinLabel(code: string): string {
  const meta = COIN_CATALOG[code];
  const sym = COIN_BADGE[code] ?? '';
  const prefix = sym ? `${sym} ` : '';
  return meta.network === meta.name ? `${prefix}${meta.symbol}` : `${prefix}${meta.symbol} (${meta.network})`;
}

const coinChoices = config.supportedCoins.map((c) => ({
  name: coinLabel(c),
  value: c,
}));

async function fetchAvatarDataUri(user: User): Promise<string | null> {
  try {
    const url = user.displayAvatarURL({ extension: 'png', size: 256 });
    const controller = new AbortController();
    const t = setTimeout(() => controller.abort(), 3000);
    const res = await fetch(url, { signal: controller.signal });
    clearTimeout(t);
    if (!res.ok) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    return `data:image/png;base64,${buf.toString('base64')}`;
  } catch {
    return null;
  }
}

export const balanceCommand: CommandModule = {
  data: new SlashCommandBuilder()
    .setName('balance')
    .setDescription('View your (or another user\'s) chip balance')
    .addUserOption((opt) => opt.setName('user').setDescription('Player to inspect')),
  async execute(interaction, ctx) {
    const target = interaction.options.getUser('user') ?? interaction.user;
    const user = ctx.db.getOrCreateUser(target.id, target.username);
    if (target.id !== interaction.user.id && user.is_private === 1) {
      await interaction.reply({
        embeds: [
          new EmbedBuilder()
            .setColor(0xf43f5e)
            .setTitle('🔒 Private Profile')
            .setDescription(`**${target.username}** has set their balance & profile to **Private**.`),
        ],
        ephemeral: true,
      });
      return;
    }

    await interaction.deferReply();
    const avatarDataUri = await fetchAvatarDataUri(target);

    const png = renderBalanceCardImage({
      username: target.username,
      balanceCents: user.balance_cents,
      avatarDataUri,
    });

    const attachment = new AttachmentBuilder(png, { name: 'balance.png' });
    const embed = new EmbedBuilder().setColor(0xa855f7).setImage('attachment://balance.png');

    await interaction.editReply({ embeds: [embed], files: [attachment] });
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
    if (target.id !== interaction.user.id && user.is_private === 1) {
      await interaction.reply({
        embeds: [
          new EmbedBuilder()
            .setColor(0xf43f5e)
            .setTitle('🔒 Private Profile')
            .setDescription(`**${target.username}** has set their profile & balance to **Private**.`),
        ],
        ephemeral: true,
      });
      return;
    }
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
        `Total Withdrawable Liquidity: **${formatUsdCents(totalUsdCents)}** (${sandbox ? 'Sandbox Mode' : 'Live Apirone Wallet'})`,
      )
      .setImage('attachment://housebal.png')
      .setTimestamp();

    await interaction.editReply({ embeds: [embed], files: [attachment] });
  },
};

function buildCoinPickerRows(prefix: string): ActionRowBuilder<ButtonBuilder>[] {
  const rows: ActionRowBuilder<ButtonBuilder>[] = [];
  for (let i = 0; i < config.supportedCoins.length; i += 4) {
    const chunk = config.supportedCoins.slice(i, i + 4);
    const row = new ActionRowBuilder<ButtonBuilder>();
    for (const c of chunk) {
      row.addComponents(new ButtonBuilder().setCustomId(`${prefix}:${c}`).setLabel(coinLabel(c)).setStyle(ButtonStyle.Primary));
    }
    rows.push(row);
  }
  return rows;
}

async function sendDmWithJumpButton(
  user: User,
  dmEmbed: EmbedBuilder,
  buttonLabel: string,
  autoDeleteMs?: number,
  dmFiles?: AttachmentBuilder[],
  dmComponents?: ActionRowBuilder<ButtonBuilder>[],
): Promise<ActionRowBuilder<ButtonBuilder>> {
  let dmUrl: string;
  try {
    const dmMsg = await user.send(
      decorateEmbedPayload({
        embeds: [dmEmbed],
        ...(dmFiles && dmFiles.length > 0 ? { files: dmFiles } : {}),
        ...(dmComponents && dmComponents.length > 0 ? { components: dmComponents } : {}),
      }) as any,
    );
    dmUrl = dmMsg.url;
    if (autoDeleteMs) {
      scheduleAutoDelete(dmMsg, autoDeleteMs);
    }
  } catch {
    throw new Error(
      'I could not send you a DM. Please enable **Direct Messages from server members** in your Discord Privacy Settings and try again.',
    );
  }
  return new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder().setLabel(buttonLabel).setStyle(ButtonStyle.Link).setURL(dmUrl),
  );
}

async function buildDepositDmPayload(
  user: User,
  coin: string,
  amountCents: number,
  ctx: BotContext,
) {
  const invoice = await ctx.apirone.createDepositInvoice(ctx.db, user.id, coin, amountCents);
  const meta = COIN_CATALOG[coin];
  const usdText = formatUsd(chipsToUsd(invoice.amountCents));

  const qrPng = await renderDepositQrCardImage({
    coinCode: coin,
    coinSymbol: meta.symbol,
    coinNetwork: meta.network,
    coinColor: meta.color,
    cryptoAmount: invoice.cryptoAmount,
    amountChips: invoice.amountCents,
    invoiceId: invoice.invoiceId,
    address: invoice.address,
  });

  const files: AttachmentBuilder[] = [new AttachmentBuilder(qrPng, { name: 'deposit-qr.png' })];
  const coinBuf = getCoinIconBuffer(coin);
  if (coinBuf) {
    files.push(new AttachmentBuilder(coinBuf, { name: 'coin-icon.png' }));
  }

  const dmEmbed = new EmbedBuilder()
    .setColor(meta.color as `#${string}`)
    .setTitle(`${coinLabel(coin)} • Deposit`)
    .setDescription(
      [
        `Send **${invoice.cryptoAmount} ${meta.symbol}** (${usdText} USD → **+${formatMoney(invoice.amountCents)}**) to the address below:`,
        '',
        `**💳 Deposit Address (${meta.network}):**`,
        `\`\`\`\n${invoice.address}\n\`\`\``,
        `# 🔗 [**OPEN APIRONE CHECKOUT**](${invoice.invoiceUrl})`,
        invoice.sandbox
          ? `\n🧪 *Sandbox Mode: Run \`.admin credit-invoice ${invoice.invoiceId}\` to test instant crediting.*`
          : '',
      ]
        .filter(Boolean)
        .join('\n'),
    )
    .addFields(
      { name: '💎 Amount', value: `\`${invoice.cryptoAmount} ${meta.symbol}\`\n(${usdText})`, inline: true },
      { name: '🎰 You Receive', value: `**+${formatMoney(invoice.amountCents)}**\n(\`$0.01 = 2 Chips\`)`, inline: true },
      { name: '🆔 Invoice ID', value: `\`${invoice.invoiceId}\`\nPlaythrough: **${config.playthroughMultiplier}x**`, inline: true },
    )
    .setImage('attachment://deposit-qr.png')
    .setFooter({ text: `HOKAS BET • Use .ds ${invoice.invoiceId} to check status` });

  if (coinBuf) {
    dmEmbed.setThumbnail('attachment://coin-icon.png');
  }

  const dmActionRow = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId(`dep_copy:${invoice.invoiceId}`)
      .setLabel('📋 Copy Address')
      .setStyle(ButtonStyle.Secondary),
    new ButtonBuilder()
      .setLabel('🌐 Open Apirone Checkout')
      .setStyle(ButtonStyle.Link)
      .setURL(invoice.invoiceUrl),
  );

  return {
    invoice,
    dmPayload: decorateEmbedPayload({
      embeds: [dmEmbed],
      files,
      components: [dmActionRow],
    }),
  };
}

async function executeDepositToDm(
  user: User,
  coin: string,
  amountCents: number,
  ctx: BotContext,
): Promise<{ serverEmbed: EmbedBuilder; components: ActionRowBuilder<ButtonBuilder>[] }> {
  const { invoice, dmPayload } = await buildDepositDmPayload(user, coin, amountCents, ctx);
  const meta = COIN_CATALOG[coin];
  const usdText = formatUsd(chipsToUsd(invoice.amountCents));

  let dmUrl: string;
  try {
    const dmMsg = await user.send(dmPayload as any);
    dmUrl = dmMsg.url;
  } catch {
    throw new Error(
      'I could not send you a DM. Please enable **Direct Messages from server members** in your Discord Privacy Settings and try again.',
    );
  }

  const dmRow = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder().setLabel('Open Deposit in DMs').setStyle(ButtonStyle.Link).setURL(dmUrl),
  );

  const serverEmbed = new EmbedBuilder()
    .setColor(0x22c55e)
    .setTitle(`💎 Deposit Sent to Your DMs • ${coinLabel(coin)}`)
    .setDescription(
      `<@${user.id}>, your **${usdText} → +${formatMoney(invoice.amountCents)}** deposit QR code, address & checkout link were sent to your DMs!`,
    );

  return { serverEmbed, components: [dmRow] };
}

async function executeWithdrawToDm(
  user: User,
  coin: string,
  amountCents: number,
  address: string,
  ctx: BotContext,
): Promise<{ serverEmbed: EmbedBuilder; components: ActionRowBuilder<ButtonBuilder>[] }> {
  if (!ctx.apirone.isValidAddress(coin, address)) {
    throw new Error(`That does not look like a valid **${COIN_CATALOG[coin].name} (${COIN_CATALOG[coin].network})** address.`);
  }

  return await ctx.db.withUserLock(user.id, async () => {
    const record = ctx.db.getOrCreateUser(user.id, user.username);
    if (record.frozen) {
      throw new Error(`Account frozen: ${record.freeze_reason ?? 'Contact support.'}`);
    }
    if (record.wager_req_cents > 0) {
      throw new Error(`You still have **${formatMoney(record.wager_req_cents)}** in playthrough requirement before withdrawing.`);
    }
    if (record.balance_cents < amountCents) {
      throw new Error(`Insufficient balance. Available: **${formatMoney(record.balance_cents)}**.`);
    }

    const userDaily = ctx.db.getUserDailyWithdrawTotalCents(user.id);
    if (userDaily + amountCents > config.userDailyWithdrawLimitCents) {
      throw new Error(`Exceeds 24h personal withdrawal limit (${formatMoney(config.userDailyWithdrawLimitCents)}).`);
    }

    const globalDaily = ctx.db.getGlobalDailyWithdrawTotalCents();
    if (globalDaily + amountCents > config.globalDailyWithdrawLimitCents) {
      throw new Error('Global daily withdrawal cap reached. Please try again later or contact an admin.');
    }

    const house = await ctx.apirone.getHouseBalances(ctx.db);
    const coinLiquidity = house.coins.find((c) => c.coin === coin);
    const neededUsdCents = Math.round(chipsToUsd(amountCents) * 100);
    if (!coinLiquidity || coinLiquidity.usdValueCents < neededUsdCents) {
      throw new Error(`Insufficient house liquidity in **${coin.toUpperCase()}**. Run \`.hb\` / \`/housebal\` to see available coins.`);
    }

    const prices = await ctx.apirone.getPricesUsd();
    const usdAmount = chipsToUsd(amountCents);
    const cryptoAmount = (usdAmount / (prices[coin] ?? 1)).toFixed(Math.min(COIN_CATALOG[coin].decimals, 6));
    const withdrawId = `WD-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
    const isAuto = amountCents <= config.autoWithdrawMaxCents;
    const now = Date.now();

    ctx.db.transaction(() => {
      ctx.db.adjustBalance(user.id, -amountCents, 'withdraw', `Withdraw ${withdrawId} (${coin})`);
      ctx.db.db
        .prepare(
          `INSERT INTO withdrawals (id, user_id, coin, amount_cents, crypto_amount, address, status, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(withdrawId, user.id, coin, amountCents, cryptoAmount, address, isAuto ? 'processing' : 'pending_approval', now, now);
    });

    if (!isAuto) {
      const dmEmbed = new EmbedBuilder()
        .setColor(0xfbbf24)
        .setTitle(`HOKAS BET • Withdrawal Queued (${withdrawId})`)
        .setDescription(
          [
            `**Amount:** ${formatMoney(amountCents)} (${formatUsd(chipsToUsd(amountCents))} • ${cryptoAmount} ${COIN_CATALOG[coin].symbol})`,
            `**Address:** \`${address}\``,
            `**Status:** Pending Admin Approval (over auto-payout limit of ${formatMoney(config.autoWithdrawMaxCents)})`,
          ].join('\n'),
        );
      const dmRow = await sendDmWithJumpButton(user, dmEmbed, 'Open Withdrawal in DMs');
      const serverEmbed = new EmbedBuilder()
        .setColor(0xfbbf24)
        .setTitle('Withdrawal Queued • Check Your DMs')
        .setDescription(`<@${user.id}>, your withdrawal receipt (\`${withdrawId}\`) was sent to your DMs.`);
      return { serverEmbed, components: [dmRow] };
    }

    const transfer = await ctx.apirone.sendWithdrawal(coin, address, amountCents, ctx.db);
    if (!transfer.ok) {
      ctx.db.transaction(() => {
        ctx.db.db
          .prepare('UPDATE withdrawals SET status = ?, note = ?, updated_at = ? WHERE id = ?')
          .run('failed', transfer.error ?? 'Transfer failed', Date.now(), withdrawId);
        ctx.db.adjustBalance(user.id, amountCents, 'withdraw_refund', `Refund failed withdraw ${withdrawId}`);
      });
      throw new Error(`Withdrawal failed and your chips were refunded: ${transfer.error}`);
    }

    ctx.db.transaction(() => {
      ctx.db.db
        .prepare('UPDATE withdrawals SET status = ?, tx_hash = ?, updated_at = ? WHERE id = ?')
        .run('completed', transfer.txHash, Date.now(), withdrawId);
      ctx.db.db
        .prepare('UPDATE users SET withdrawn_cents = withdrawn_cents + ? WHERE user_id = ?')
        .run(amountCents, user.id);
    });

    const dmEmbed = new EmbedBuilder()
      .setColor(0x22c55e)
      .setTitle('HOKAS BET • Instant Withdrawal Sent')
      .setDescription(
        [
          `**ID:** \`${withdrawId}\``,
          `**Amount:** ${formatMoney(amountCents)} (${formatUsd(chipsToUsd(amountCents))} • ${cryptoAmount} ${COIN_CATALOG[coin].symbol})`,
          `**Address:** \`${address}\``,
          `**TX Hash:** \`${transfer.txHash ?? 'Pending'}\``,
        ].join('\n'),
      );
    const dmRow = await sendDmWithJumpButton(user, dmEmbed, 'Open Withdrawal in DMs');
    const serverEmbed = new EmbedBuilder()
      .setColor(0x22c55e)
      .setTitle(`Withdrawal Sent to DMs • ${COIN_CATALOG[coin].symbol}`)
      .setDescription(
        `<@${user.id}>, your **${formatMoney(amountCents)}** (${formatUsd(chipsToUsd(amountCents))}) payout confirmation was sent to your DMs.\nClick the button below to jump directly to your DM receipt!`,
      );
    return { serverEmbed, components: [dmRow] };
  });
}

export const depositCommand: CommandModule = {
  data: new SlashCommandBuilder()
    .setName('deposit')
    .setDescription('Create an instant Apirone crypto deposit invoice ($0.01 = 2 Chips)')
    .addStringOption((opt) =>
      opt
        .setName('coin')
        .setDescription('Cryptocurrency / network')
        .addChoices(...coinChoices),
    )
    .addNumberOption((opt) => opt.setName('amount').setDescription('Amount in USD to deposit (Min $1.00 = 200 Chips)').setMinValue(1)),
  async execute(interaction, ctx) {
    if (!ctx.db.areDepositsEnabled()) {
      await interaction.reply({ content: 'Crypto deposits are temporarily paused by admins.', ephemeral: true });
      return;
    }

    const user = ctx.db.getOrCreateUser(interaction.user.id, interaction.user.username);
    if (user.frozen) {
      await interaction.reply({ content: 'Your account is frozen.', ephemeral: true });
      return;
    }

    const coinArg = interaction.options.getString('coin')?.toLowerCase() ?? null;
    const amountRaw = interaction.options.getNumber('amount');

    if (coinArg && !COIN_CATALOG[coinArg]) {
      await interaction.reply({
        content: `Unsupported coin \`${coinArg}\`. Supported coins: ${config.supportedCoins.map((c) => `\`${c}\``).join(', ')}`,
        ephemeral: true,
      });
      return;
    }

    // Direct mode if both coin and amount were provided (amountRaw is USD)
    if (coinArg && amountRaw !== null) {
      const amountChips = parseUsdToChips(amountRaw);
      if (!amountChips || amountChips < config.minDepositCents) {
        await interaction.reply({
          content: `Minimum deposit is **${formatUsd(chipsToUsd(config.minDepositCents))}** (**${formatMoney(config.minDepositCents)}**).`,
          ephemeral: true,
        });
        return;
      }
      await interaction.deferReply();
      const { serverEmbed, components } = await executeDepositToDm(interaction.user, coinArg, amountChips, ctx);
      await interaction.editReply({ embeds: [serverEmbed], components });
      return;
    }

    // DM-First Interactive Deposit UI: send coin picker directly to user's DMs!
    const prices = await ctx.apirone.getPricesUsd();
    const rateLines = config.supportedCoins
      .map((c) => `• **${coinLabel(c)}** — \`$${(prices[c] ?? 1).toLocaleString('en-US', { maximumFractionDigits: 4 })}\``)
      .join('\n');

    const minUsdStr = formatUsd(chipsToUsd(config.minDepositCents));
    const pickerEmbed = new EmbedBuilder()
      .setColor(0xa855f7)
      .setTitle('💎 HOKAS BET • Select Deposit Cryptocurrency')
      .setDescription(
        [
          'Click a cryptocurrency below to get your **QR Code**, **Deposit Address**, and **Apirone Checkout Link**!',
          `**Exchange Rate:** \`$0.01 = 2 Chips\` (\`$1.00 = 200 Chips\`)`,
          `**Minimum Deposit:** ${minUsdStr} (**${formatMoney(config.minDepositCents)}**)`,
          `**Playthrough Requirement:** ${config.playthroughMultiplier}x deposit`,
          '',
          rateLines,
        ].join('\n'),
      )
      .setFooter({ text: 'HOKAS BET • Instant Crypto Cashier' });

    await interaction.deferReply();

    let dmMsg;
    try {
      dmMsg = await interaction.user.send(
        decorateEmbedPayload({
          embeds: [pickerEmbed],
          components: buildCoinPickerRows(`dep_coin_${interaction.id}`),
        }) as any,
      );
    } catch {
      await interaction.editReply({
        content:
          'I could not send you a DM. Please enable **Direct Messages from server members** in your Discord Privacy Settings and run `.depo` again.',
      });
      return;
    }

    const serverEmbed = new EmbedBuilder()
      .setColor(0xa855f7)
      .setTitle('📩 Deposit Menu Sent to Your DMs')
      .setDescription(
        `<@${interaction.user.id}>, check your DMs to choose your cryptocurrency and get your deposit QR code & address!`,
      );
    const jumpRow = new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder().setLabel('Open Deposit in DMs').setStyle(ButtonStyle.Link).setURL(dmMsg.url),
    );
    await interaction.editReply({ embeds: [serverEmbed], components: [jumpRow] });

    const collector = dmMsg.createMessageComponentCollector({ componentType: ComponentType.Button, time: 600_000 });
    collector.on('collect', async (btn) => {
      if (btn.user.id !== interaction.user.id) return;
      if (!btn.customId.startsWith(`dep_coin_${interaction.id}:`)) return;

      const selectedCoin = btn.customId.split(':').pop()!;
      if (amountRaw !== null) {
        const amountChips = parseUsdToChips(amountRaw);
        if (!amountChips || amountChips < config.minDepositCents) {
          await btn.reply({
            content: `Minimum deposit is **${minUsdStr}** (**${formatMoney(config.minDepositCents)}**).`,
            ephemeral: true,
          });
          return;
        }
        collector.stop('done');
        await btn.deferUpdate();
        try {
          const { dmPayload } = await buildDepositDmPayload(interaction.user, selectedCoin, amountChips, ctx);
          await dmMsg.edit(dmPayload as any);
        } catch (err) {
          await dmMsg.edit({ content: err instanceof Error ? err.message : 'Deposit failed.', embeds: [], components: [] });
        }
        return;
      }

      const modalId = `dep_modal_${btn.id}`;
      const modal = new ModalBuilder().setCustomId(modalId).setTitle(`Deposit ${COIN_CATALOG[selectedCoin].symbol}`);
      const amtInput = new TextInputBuilder()
        .setCustomId('usd_amount')
        .setLabel(`Amount in USD (Min ${minUsdStr} = ${config.minDepositCents} Chips)`)
        .setPlaceholder('1')
        .setStyle(TextInputStyle.Short)
        .setRequired(true);
      modal.addComponents(new ActionRowBuilder<TextInputBuilder>().addComponents(amtInput));
      await btn.showModal(modal);

      try {
        const submit = await btn.awaitModalSubmit({
          time: 120_000,
          filter: (m) => m.customId === modalId && m.user.id === interaction.user.id,
        });
        const amtNum = Number(submit.fields.getTextInputValue('usd_amount').replace(/^\$/, '').trim());
        const amountChips = parseUsdToChips(amtNum);
        if (!amountChips || amountChips < config.minDepositCents) {
          await submit.reply({
            content: `Minimum deposit is **${minUsdStr}** (**${formatMoney(config.minDepositCents)}**).`,
            ephemeral: true,
          });
          return;
        }
        collector.stop('done');
        await submit.deferUpdate();
        const { dmPayload } = await buildDepositDmPayload(interaction.user, selectedCoin, amountChips, ctx);
        await dmMsg.edit(dmPayload as any);
      } catch (err) {
        // Modal timed out or failed
        if (err instanceof Error && !/time/i.test(err.message)) {
          await dmMsg.edit({ content: `Deposit error: ${err.message}`, embeds: [], components: [] }).catch(() => {});
        }
      }
    });

    collector.on('end', async (_, reason) => {
      if (reason === 'time') {
        await dmMsg.edit({ components: [] }).catch(() => {});
      }
    });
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
    .setDescription('Withdraw chips to cryptocurrency via Apirone ($0.01 = 2 Chips)')
    .addStringOption((opt) =>
      opt
        .setName('coin')
        .setDescription('Cryptocurrency / network')
        .addChoices(...coinChoices),
    )
    .addNumberOption((opt) => opt.setName('amount').setDescription('Amount in Chips (Min 400 Chips = $2.00)').setMinValue(1))
    .addStringOption((opt) => opt.setName('address').setDescription('Destination wallet address')),
  async execute(interaction, ctx) {
    const coinArg = interaction.options.getString('coin')?.toLowerCase() ?? null;
    const amountRaw = interaction.options.getNumber('amount');
    const addressArg = interaction.options.getString('address')?.trim() ?? null;
    const minWdUsd = formatUsd(chipsToUsd(config.minWithdrawCents));

    if (coinArg && !COIN_CATALOG[coinArg]) {
      await interaction.reply({
        content: `Unsupported coin \`${coinArg}\`. Supported coins: ${config.supportedCoins.map((c) => `\`${c}\``).join(', ')}`,
        ephemeral: true,
      });
      return;
    }

    if (coinArg && amountRaw !== null && addressArg) {
      const amountCents = parseAmountCents(amountRaw);
      if (!amountCents || amountCents < config.minWithdrawCents) {
        await interaction.reply({
          content: `Minimum withdrawal is **${formatMoney(config.minWithdrawCents)}** (**${minWdUsd}**).`,
          ephemeral: true,
        });
        return;
      }
      await interaction.deferReply();
      const { serverEmbed, components } = await executeWithdrawToDm(interaction.user, coinArg, amountCents, addressArg, ctx);
      await interaction.editReply({ embeds: [serverEmbed], components });
      return;
    }

    // Interactive Withdraw UI
    const user = ctx.db.getOrCreateUser(interaction.user.id, interaction.user.username);
    const pickerEmbed = new EmbedBuilder()
      .setColor(0x22c55e)
      .setTitle('HOKAS BET • Select Withdrawal Cryptocurrency')
      .setDescription(
        [
          `Choose a cryptocurrency below to enter your Chips amount and wallet address. Your receipt will be sent to **DMs**.`,
          `**Exchange Rate:** \`2 Chips = $0.01\` (\`400 Chips = $2.00\`)`,
          `**Available Balance:** ${formatMoney(user.balance_cents)} (${formatUsd(chipsToUsd(user.balance_cents))})`,
          `**Playthrough Remaining:** ${formatMoney(user.wager_req_cents)} (${formatUsd(chipsToUsd(user.wager_req_cents))})`,
          `**Minimum Withdraw:** ${formatMoney(config.minWithdrawCents)} (${minWdUsd})`,
        ].join('\n'),
      )
      .setFooter({ text: 'HOKAS BET • Run .hb to check live house liquidity' });

    const msg = await interaction.reply({
      embeds: [pickerEmbed],
      components: buildCoinPickerRows(`wd_coin_${interaction.id}`),
      fetchReply: true,
    });

    const collector = msg.createMessageComponentCollector({ componentType: ComponentType.Button, time: 90_000 });
    collector.on('collect', async (btn) => {
      if (btn.user.id !== interaction.user.id) {
        await btn.reply({ content: 'Run `.wd` or `/withdraw` to start your own withdrawal.', ephemeral: true });
        return;
      }

      const selectedCoin = btn.customId.split(':').pop()!;
      const modalId = `wd_modal_${btn.id}`;
      const modal = new ModalBuilder().setCustomId(modalId).setTitle(`Withdraw ${COIN_CATALOG[selectedCoin].symbol}`);
      const amtInput = new TextInputBuilder()
        .setCustomId('usd_amount')
        .setLabel(`Amount in Chips (Min ${config.minWithdrawCents} Chips = ${minWdUsd})`)
        .setPlaceholder(amountRaw ? String(amountRaw) : String(config.minWithdrawCents))
        .setStyle(TextInputStyle.Short)
        .setRequired(true);
      const addrInput = new TextInputBuilder()
        .setCustomId('wallet_address')
        .setLabel(`${COIN_CATALOG[selectedCoin].network} Destination Address`)
        .setPlaceholder(`Paste your ${COIN_CATALOG[selectedCoin].symbol} address`)
        .setStyle(TextInputStyle.Short)
        .setRequired(true);
      modal.addComponents(
        new ActionRowBuilder<TextInputBuilder>().addComponents(amtInput),
        new ActionRowBuilder<TextInputBuilder>().addComponents(addrInput),
      );
      await btn.showModal(modal);

      try {
        const submit = await btn.awaitModalSubmit({
          time: 90_000,
          filter: (m) => m.customId === modalId && m.user.id === interaction.user.id,
        });
        const amtNum = Number(submit.fields.getTextInputValue('usd_amount').replace(/chips?/gi, '').trim());
        const addr = submit.fields.getTextInputValue('wallet_address').trim();
        const amountCents = parseAmountCents(amtNum);
        if (!amountCents || amountCents < config.minWithdrawCents) {
          await submit.reply({
            content: `Minimum withdrawal is **${formatMoney(config.minWithdrawCents)}** (**${minWdUsd}**).`,
            ephemeral: true,
          });
          return;
        }
        await submit.deferReply({ ephemeral: true });
        try {
          const { serverEmbed, components } = await executeWithdrawToDm(interaction.user, selectedCoin, amountCents, addr, ctx);
          collector.stop('done');
          await msg.edit({ embeds: [serverEmbed], components });
          await submit.editReply({ content: 'Withdrawal details sent to your DMs!', components });
        } catch (err) {
          await submit.editReply({ content: err instanceof Error ? err.message : 'Withdrawal failed.' });
        }
      } catch {
        // Modal timed out
      }
    });

    collector.on('end', async (_, reason) => {
      if (reason === 'time') {
        await msg.edit({ components: [] }).catch(() => {});
      }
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
    .addNumberOption((opt) => opt.setName('amount').setDescription('Amount in Chips').setRequired(true).setMinValue(1)),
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
    .addNumberOption((opt) => opt.setName('amount').setDescription('Amount in Chips').setRequired(true).setMinValue(1)),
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

      await interaction.deferReply();
      ctx.db.transaction(() => {
        ctx.db.adjustBalance(interaction.user.id, -amountCents, 'tip_out', `Tipped ${target.username}`, interaction.user.username);
        ctx.db.adjustBalance(target.id, amountCents, 'tip_in', `Tip from ${interaction.user.username}`, target.username);
      });

      const [senderAvatarUri, recipientAvatarUri] = await Promise.all([
        fetchAvatarDataUri(interaction.user),
        fetchAvatarDataUri(target),
      ]);

      const png = renderTipCardImage({
        senderName: interaction.user.username,
        recipientName: target.username,
        amountCents,
        senderAvatarUri,
        recipientAvatarUri,
      });

      const attachment = new AttachmentBuilder(png, { name: 'tip.png' });
      const embed = new EmbedBuilder()
        .setColor(0x22c55e)
        .setTitle('✅ Tip Sent')
        .setDescription(`You sent **${formatMoney(amountCents)}** to <@${target.id}>.`)
        .setImage('attachment://tip.png')
        .setFooter({ text: 'HOKAS BET' });

      await interaction.editReply({ embeds: [embed], files: [attachment] });
    });
  },
};

export const convertCommand: CommandModule = {
  data: new SlashCommandBuilder()
    .setName('convert')
    .setDescription('Preview live crypto & Chip conversion rates ($0.01 = 2 Chips)')
    .addStringOption((opt) =>
      opt.setName('coin').setDescription('Coin').setRequired(true).addChoices(...coinChoices),
    )
    .addNumberOption((opt) => opt.setName('amount').setDescription('USD amount').setRequired(true).setMinValue(0.01)),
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
    const chips = usdToChips(usd);
    const prices = await ctx.apirone.getPricesUsd();
    const price = prices[coin] ?? 1;
    const cryptoAmt = (usd / price).toFixed(Math.min(COIN_CATALOG[coin].decimals, 6));
    await interaction.reply({
      ephemeral: true,
      content: `**${formatUsd(usd)} USD** = **${formatMoney(chips)}** ≈ **${cryptoAmt} ${COIN_CATALOG[coin].symbol}** (${COIN_CATALOG[coin].network}) at **$${price.toLocaleString('en-US', { maximumFractionDigits: 4 })}**`,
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
