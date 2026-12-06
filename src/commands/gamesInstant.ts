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
} from 'discord.js';
import { formatMoney, parseAmountCents } from '../config.js';
import {
  renderCoinflipChooseImage,
  renderCoinflipImage,
  renderDiceSliderImage,
  renderKenoAnimatedGif,
  renderKenoBoardImage,
  renderLimboImage,
  renderPlinkoBoardImage,
  renderRouletteTablePadImage,
  renderRouletteWheelAnimatedGif,
  renderSlotsAnimatedGif,
} from '../graphics/casinoCards.js';
import { deriveFloat, deriveFloats, deriveInt, fairShuffle } from '../services/fairness.js';
import { validateBetInput, type BotContext, type CommandModule } from '../types.js';
import { scheduleAutoDelete } from '../utils/autoDelete.js';
import { decorateEmbedPayload } from '../utils/embedDecorator.js';
import { checkGameAllowed, formatRankUnlockNotice, getEndGameComponents } from './gameHelpers.js';

const RED_NUMBERS = new Set([1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36]);

const PLINKO_TABLES: Record<string, Record<number, number[]>> = {
  low: {
    8: [5.6, 2.1, 1.1, 1, 0.5, 1, 1.1, 2.1, 5.6],
    12: [10, 3, 1.6, 1.4, 1.1, 1, 0.5, 1, 1.1, 1.4, 1.6, 3, 10],
  },
  medium: {
    8: [13, 3, 1.3, 0.7, 0.4, 0.7, 1.3, 3, 13],
    12: [33, 11, 4, 2, 1.1, 0.6, 0.3, 0.6, 1.1, 2, 4, 11, 33],
  },
  high: {
    8: [29, 4, 1.5, 0.3, 0.2, 0.3, 1.5, 4, 29],
    12: [170, 24, 8.1, 2, 0.7, 0.2, 0.2, 0.2, 0.7, 2, 8.1, 24, 170],
  },
};

const SLOT_SYMBOLS = [
  { sym: 'CHR', weight: 32, mult3: 2 },
  { sym: 'STR', weight: 22, mult3: 3 },
  { sym: 'BEL', weight: 18, mult3: 3 },
  { sym: 'CRN', weight: 13, mult3: 5 },
  { sym: 'DIA', weight: 9, mult3: 8 },
  { sym: '777', weight: 6, mult3: 15 },
];

function pickSlotSymbol(f: number): string {
  const total = SLOT_SYMBOLS.reduce((s, x) => s + x.weight, 0);
  let r = f * total;
  for (const item of SLOT_SYMBOLS) {
    r -= item.weight;
    if (r <= 0) return item.sym;
  }
  return 'CHR';
}

const KENO_PAYOUTS: Record<number, Record<number, number>> = {
  1: { 1: 2.3 },
  2: { 1: 0.5, 2: 5.5 },
  3: { 2: 1.8, 3: 13.5 },
  4: { 2: 1.2, 3: 4.5, 4: 34 },
  5: { 2: 1.0, 3: 2.8, 4: 11, 5: 70 },
  6: { 3: 1.8, 4: 6.5, 5: 28, 6: 160 },
  7: { 3: 1.3, 4: 4.0, 5: 15, 6: 65, 7: 280 },
  8: { 3: 1.0, 4: 2.5, 5: 8.5, 6: 32, 7: 130, 8: 500 },
};

async function runSimpleGame(
  interaction: Parameters<CommandModule['execute']>[0],
  ctx: BotContext,
  game: string,
  betUsd: number,
  compute: (
    betCents: number,
    seeds: { serverSeed: string; clientSeed: string; nonce: number },
  ) => {
    payoutCents: number;
    multiplier: number;
    outcome: 'win' | 'loss' | 'push';
    png: Buffer;
    fileName?: string;
    title: string;
    description: string;
    color: number;
    details?: unknown;
    replayParams?: Record<string, string | number>;
  },
): Promise<void> {
  const disabled = checkGameAllowed(ctx, game);
  if (disabled) {
    await interaction.reply({ content: disabled, ephemeral: true });
    return;
  }
  const betCents = parseAmountCents(betUsd);
  const betErr = validateBetInput(betCents);
  if (betErr || !betCents) {
    await interaction.reply({ content: betErr ?? 'Invalid bet.', ephemeral: true });
    return;
  }

  await ctx.db.withUserLock(interaction.user.id, async () => {
    let placed;
    try {
      placed = ctx.db.placeBetAtomic(interaction.user.id, interaction.user.username, betCents);
    } catch (err) {
      await interaction.reply({ content: err instanceof Error ? err.message : 'Bet failed.', ephemeral: true });
      return;
    }

    const res = compute(betCents, placed);
    const settled = ctx.db.settleBetAtomic({
      userId: interaction.user.id,
      game,
      betCents,
      payoutCents: res.payoutCents,
      multiplier: res.multiplier,
      outcome: res.outcome,
      clientSeed: placed.clientSeed,
      serverSeed: placed.serverSeed,
      serverSeedHash: placed.serverSeedHash,
      nonce: placed.nonce,
      details: res.details,
    });

    const fileName = res.fileName ?? `${game}.png`;
    const attachment = new AttachmentBuilder(res.png, { name: fileName });
    const embed = new EmbedBuilder()
      .setColor(res.color)
      .setTitle(res.title)
      .setDescription(
        `${res.description}\n**Balance:** ${formatMoney(settled.newBalanceCents)} • **Bet ID:** \`${settled.betId}\`${formatRankUnlockNotice(settled.newlyEligibleRanks)}`,
      )
      .setImage(`attachment://${fileName}`);

    const replyMsg = await interaction.reply({
      embeds: [embed],
      files: [attachment],
      components: getEndGameComponents(settled.newlyEligibleRanks, {
        userId: interaction.user.id,
        game,
        betCents,
        params: res.replayParams,
      }),
      fetchReply: true,
    });
    scheduleAutoDelete(replyMsg);
  });
}

async function resolveCoinflipSpin(
  ctx: BotContext,
  userId: string,
  username: string,
  betCents: number,
  choice: 'heads' | 'tails',
) {
  return await ctx.db.withUserLock(userId, async () => {
    const placed = ctx.db.placeBetAtomic(userId, username, betCents);
    const f = deriveFloat(placed.serverSeed, placed.clientSeed, placed.nonce, 0);
    const result: 'heads' | 'tails' = f < 0.5 ? 'heads' : 'tails';
    const won = result === choice;
    const multiplier = won ? 1.96 : 0;
    const payoutCents = won ? Math.floor(betCents * multiplier) : 0;

    const settled = ctx.db.settleBetAtomic({
      userId,
      game: 'coinflip',
      betCents,
      payoutCents,
      multiplier,
      outcome: won ? 'win' : 'loss',
      clientSeed: placed.clientSeed,
      serverSeed: placed.serverSeed,
      serverSeedHash: placed.serverSeedHash,
      nonce: placed.nonce,
      details: { choice, result },
    });

    const png = renderCoinflipImage({ choice, result, betCents, payoutCents, won });
    const attachment = new AttachmentBuilder(png, { name: 'coinflip.png' });
    const embed = new EmbedBuilder()
      .setColor(won ? 0x22c55e : 0xf43f5e)
      .setTitle(`Coinflip • ${result.toUpperCase()}`)
      .setDescription(
        `${won ? `You won **${formatMoney(payoutCents)}**!` : `Landed on **${result.toUpperCase()}**. Better luck next flip!`}\n**Balance:** ${formatMoney(settled.newBalanceCents)} • **Bet ID:** \`${settled.betId}\`${formatRankUnlockNotice(settled.newlyEligibleRanks)}`,
      )
      .setImage('attachment://coinflip.png');

    const components = getEndGameComponents(settled.newlyEligibleRanks, {
      userId,
      game: 'coinflip',
      betCents,
      params: { side: choice },
    });

    return { embeds: [embed], files: [attachment], components };
  });
}

export const coinflipCommand: CommandModule = {
  data: new SlashCommandBuilder()
    .setName('coinflip')
    .setDescription('Flip a provably fair coin (1.96x payout)')
    .addNumberOption((o) => o.setName('bet').setDescription('Bet in Chips').setRequired(true).setMinValue(1))
    .addStringOption((o) =>
      o
        .setName('side')
        .setDescription('Optional: Heads or Tails (leave empty for picker buttons)')
        .addChoices({ name: 'Heads', value: 'heads' }, { name: 'Tails', value: 'tails' }),
    ),
  async execute(interaction, ctx) {
    const disabled = checkGameAllowed(ctx, 'coinflip');
    if (disabled) {
      await interaction.reply({ content: disabled, ephemeral: true });
      return;
    }
    const betCents = parseAmountCents(interaction.options.getNumber('bet', true));
    const betErr = validateBetInput(betCents);
    if (betErr || !betCents) {
      await interaction.reply({ content: betErr ?? 'Invalid bet.', ephemeral: true });
      return;
    }

    const directSide = interaction.options.getString('side')?.toLowerCase() as 'heads' | 'tails' | undefined;
    if (directSide === 'heads' || directSide === 'tails') {
      try {
        const res = await resolveCoinflipSpin(ctx, interaction.user.id, interaction.user.username, betCents, directSide);
        const msg = await interaction.reply({ ...res, fetchReply: true });
        scheduleAutoDelete(msg);
      } catch (err) {
        await interaction.reply({ content: err instanceof Error ? err.message : 'Bet failed.', ephemeral: true });
      }
      return;
    }

    const u = ctx.db.getOrCreateUser(interaction.user.id, interaction.user.username);
    if (u.balance_cents < betCents) {
      await interaction.reply({ content: `Insufficient balance. Available: **${formatMoney(u.balance_cents)}**.`, ephemeral: true });
      return;
    }

    const previewPng = renderCoinflipChooseImage(betCents);
    const previewAtt = new AttachmentBuilder(previewPng, { name: 'coinflip_choose.png' });
    const chooseEmbed = new EmbedBuilder()
      .setColor(0xa855f7)
      .setTitle('HOKAS BET • Coinflip')
      .setDescription(`Wager: **${formatMoney(betCents)}** • Choose **Heads** or **Tails** below!`)
      .setImage('attachment://coinflip_choose.png');
    const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder().setCustomId('cf_pick:heads').setLabel('Heads (1.96x)').setStyle(ButtonStyle.Primary),
      new ButtonBuilder().setCustomId('cf_pick:tails').setLabel('Tails (1.96x)').setStyle(ButtonStyle.Secondary),
      new ButtonBuilder().setCustomId('cf_cancel').setLabel('Cancel').setStyle(ButtonStyle.Danger),
    );

    const msg = await interaction.reply({ embeds: [chooseEmbed], files: [previewAtt], components: [row], fetchReply: true });
    scheduleAutoDelete(msg);
    const collector = msg.createMessageComponentCollector({ componentType: ComponentType.Button, time: 60_000 });

    collector.on('collect', async (btn) => {
      if (btn.user.id !== interaction.user.id) {
        await btn.reply({ content: 'Start your own Coinflip with `.cf <bet>` or `/coinflip`.', ephemeral: true });
        return;
      }
      collector.stop('done');
      if (btn.customId === 'cf_cancel') {
        await btn.update({ content: 'Coinflip cancelled.', embeds: [], files: [], components: [] });
        return;
      }
      const chosen = btn.customId.endsWith('heads') ? 'heads' : 'tails';
      await btn.deferUpdate();
      try {
        const res = await resolveCoinflipSpin(ctx, interaction.user.id, interaction.user.username, betCents, chosen);
        await msg.edit(res);
      } catch (err) {
        await msg.edit({ content: err instanceof Error ? err.message : 'Bet failed.', embeds: [], files: [], components: [] });
      }
    });

    collector.on('end', async (_, reason) => {
      if (reason === 'time') {
        await msg.edit({ components: [] }).catch(() => {});
      }
    });
  },
};

export const diceCommand: CommandModule = {
  data: new SlashCommandBuilder()
    .setName('dice')
    .setDescription('Roll 0.00–100.00 over or under a target')
    .addNumberOption((o) => o.setName('bet').setDescription('Bet in Chips').setRequired(true).setMinValue(1))
    .addStringOption((o) =>
      o
        .setName('direction')
        .setDescription('Roll over or under')
        .setRequired(true)
        .addChoices({ name: 'Under', value: 'under' }, { name: 'Over', value: 'over' }),
    )
    .addNumberOption((o) =>
      o.setName('target').setDescription('Target (2 to 98)').setRequired(true).setMinValue(2).setMaxValue(98),
    ),
  async execute(interaction, ctx) {
    const bet = interaction.options.getNumber('bet', true);
    const direction = interaction.options.getString('direction', true) as 'over' | 'under';
    const target = Number(interaction.options.getNumber('target', true).toFixed(2));
    await runSimpleGame(interaction, ctx, 'dice', bet, (betCents, seeds) => {
      const roll = Number((deriveFloat(seeds.serverSeed, seeds.clientSeed, seeds.nonce, 0) * 100).toFixed(2));
      const chance = direction === 'under' ? target : 100 - target;
      const multiplier = Number((98 / chance).toFixed(4));
      const won = direction === 'under' ? roll < target : roll > target;
      const payoutCents = won ? Math.floor(betCents * multiplier) : 0;
      return {
        payoutCents,
        multiplier: won ? multiplier : 0,
        outcome: won ? 'win' : 'loss',
        png: renderDiceSliderImage({ roll, target, direction, betCents, payoutCents, multiplier, won }),
        title: `Dice • Rolled ${roll.toFixed(2)}`,
        description: won
          ? `Won **${formatMoney(payoutCents)}** (${multiplier.toFixed(2)}x)!`
          : `Missed ${direction} ${target} (rolled **${roll.toFixed(2)}**).`,
        color: won ? 0x22c55e : 0xf43f5e,
        details: { roll, target, direction },
        replayParams: { direction, target },
      };
    });
  },
};

export const slotsCommand: CommandModule = {
  data: new SlashCommandBuilder()
    .setName('slots')
    .setDescription('Spin the 3×3 neon slot machine')
    .addNumberOption((o) => o.setName('bet').setDescription('Bet in Chips').setRequired(true).setMinValue(1)),
  async execute(interaction, ctx) {
    const bet = interaction.options.getNumber('bet', true);
    await runSimpleGame(interaction, ctx, 'slots', bet, (betCents, seeds) => {
      const floats = deriveFloats(seeds.serverSeed, seeds.clientSeed, seeds.nonce, 9);
      const grid: string[][] = [];
      for (let r = 0; r < 3; r++) {
        grid.push([
          pickSlotSymbol(floats[r * 3]),
          pickSlotSymbol(floats[r * 3 + 1]),
          pickSlotSymbol(floats[r * 3 + 2]),
        ]);
      }

      let totalMult = 0;
      const winLines: number[] = [];
      for (let r = 0; r < 3; r++) {
        if (grid[r][0] === grid[r][1] && grid[r][1] === grid[r][2]) {
          winLines.push(r);
          const meta = SLOT_SYMBOLS.find((s) => s.sym === grid[r][0]);
          totalMult += meta?.mult3 ?? 2;
        }
      }
      if (totalMult === 0 && (grid[1][0] === grid[1][1] || grid[1][1] === grid[1][2])) {
        totalMult = 0.5;
        winLines.push(1);
      }

      const payoutCents = Math.floor(betCents * totalMult);
      const won = payoutCents > 0;
      return {
        payoutCents,
        multiplier: totalMult,
        outcome: payoutCents >= betCents ? 'win' : payoutCents > 0 ? 'push' : 'loss',
        png: renderSlotsAnimatedGif({ grid, betCents, payoutCents, multiplier: totalMult, winLines }),
        fileName: 'slots.gif',
        title: `Neon Slots • ${won ? `${totalMult}x Win!` : 'Spin Complete'}`,
        description: won ? `Hit payline(s) for **${formatMoney(payoutCents)}**!` : 'No winning payline this spin.',
        color: won ? 0xfbbf24 : 0x64748b,
        details: { grid, winLines },
      };
    });
  },
};

const VALID_ROULETTE_KEYWORDS = new Set(['red', 'blue', 'black', 'green', 'even', 'odd', 'low', 'high', '1st12', '2nd12', '3rd12']);

function isValidRouletteChoice(choice: string): boolean {
  if (VALID_ROULETTE_KEYWORDS.has(choice)) return true;
  const numPick = /^\d+$/.test(choice) ? Number(choice) : NaN;
  return Number.isInteger(numPick) && numPick >= 0 && numPick <= 36;
}

async function resolveRouletteSpin(
  ctx: BotContext,
  userId: string,
  username: string,
  betCents: number,
  choice: string,
) {
  return await ctx.db.withUserLock(userId, async () => {
    const placed = ctx.db.placeBetAtomic(userId, username, betCents);
    const number = deriveInt(placed.serverSeed, placed.clientSeed, placed.nonce, 37, 0);
    const color: 'red' | 'black' | 'green' = number === 0 ? 'green' : RED_NUMBERS.has(number) ? 'red' : 'black';
    const numPick = /^\d+$/.test(choice) ? Number(choice) : NaN;

    let mult = 0;
    if (!Number.isNaN(numPick) && number === numPick) mult = 36;
    else if (choice === 'green' && number === 0) mult = 36;
    else if (choice === 'red' && color === 'red') mult = 2;
    else if ((choice === 'blue' || choice === 'black') && color === 'black') mult = 2;
    else if (choice === 'even' && number !== 0 && number % 2 === 0) mult = 2;
    else if (choice === 'odd' && number % 2 === 1) mult = 2;
    else if (choice === 'low' && number >= 1 && number <= 18) mult = 2;
    else if (choice === 'high' && number >= 19 && number <= 36) mult = 2;
    else if (choice === '1st12' && number >= 1 && number <= 12) mult = 3;
    else if (choice === '2nd12' && number >= 13 && number <= 24) mult = 3;
    else if (choice === '3rd12' && number >= 25 && number <= 36) mult = 3;

    const payoutCents = Math.floor(betCents * mult);
    const won = payoutCents > 0;
    const settled = ctx.db.settleBetAtomic({
      userId,
      game: 'roulette',
      betCents,
      payoutCents,
      multiplier: mult,
      outcome: won ? 'win' : 'loss',
      clientSeed: placed.clientSeed,
      serverSeed: placed.serverSeed,
      serverSeedHash: placed.serverSeedHash,
      nonce: placed.nonce,
      details: { number, color, choice },
    });

    const gif = renderRouletteWheelAnimatedGif({ number, color, choice, betCents, payoutCents, won });
    const colorLabel = color === 'black' ? 'BLUE' : color.toUpperCase();
    const attachment = new AttachmentBuilder(gif, { name: 'roulette_spin.gif' });
    const embed = new EmbedBuilder()
      .setColor(won ? 0x22c55e : 0xf43f5e)
      .setTitle(`Roulette • ${number} (${colorLabel})`)
      .setDescription(
        `${won ? `Hit **${choice.toUpperCase()}** for **${formatMoney(payoutCents)}** (${mult}x)!` : `Ball landed on **${number} (${colorLabel})**.`}\n**Balance:** ${formatMoney(settled.newBalanceCents)} • **Bet ID:** \`${settled.betId}\`${formatRankUnlockNotice(settled.newlyEligibleRanks)}`,
      )
      .setImage('attachment://roulette_spin.gif');

    const components = getEndGameComponents(settled.newlyEligibleRanks, {
      userId,
      game: 'roulette',
      betCents,
      params: { choice },
    });

    return { embeds: [embed], files: [attachment], components };
  });
}

export const rouletteCommand: CommandModule = {
  data: new SlashCommandBuilder()
    .setName('roulette')
    .setDescription('Play Casino Roulette with interactive betting pad & wheel spin (or pass choice directly)')
    .addNumberOption((o) => o.setName('bet').setDescription('Bet in Chips').setRequired(true).setMinValue(1))
    .addStringOption((o) =>
      o.setName('choice').setDescription('Optional direct pick: red, blue, green, even, odd, 1st12, 0–36'),
    ),
  async execute(interaction, ctx) {
    const disabled = checkGameAllowed(ctx, 'roulette');
    if (disabled) {
      await interaction.reply({ content: disabled, ephemeral: true });
      return;
    }
    const bet = interaction.options.getNumber('bet', true);
    const betCents = parseAmountCents(bet);
    const betErr = validateBetInput(betCents);
    if (betErr || !betCents) {
      await interaction.reply({ content: betErr ?? 'Invalid bet.', ephemeral: true });
      return;
    }

    const directChoice = interaction.options.getString('choice')?.trim().toLowerCase() ?? null;
    if (directChoice) {
      if (!isValidRouletteChoice(directChoice)) {
        await interaction.reply({
          content: 'Invalid choice. Use `red`, `blue`, `black`, `green`, `even`, `odd`, `low`, `high`, `1st12`, `2nd12`, `3rd12`, or `0`–`36`.',
          ephemeral: true,
        });
        return;
      }
      try {
        const res = await resolveRouletteSpin(ctx, interaction.user.id, interaction.user.username, betCents, directChoice);
        const msg = await interaction.reply({ ...res, fetchReply: true });
        scheduleAutoDelete(msg);
      } catch (err) {
        await interaction.reply({ content: err instanceof Error ? err.message : 'Bet failed.', ephemeral: true });
      }
      return;
    }

    const u = ctx.db.getOrCreateUser(interaction.user.id, interaction.user.username);
    if (u.balance_cents < betCents) {
      await interaction.reply({ content: `Insufficient balance. Available: **${formatMoney(u.balance_cents)}**.`, ephemeral: true });
      return;
    }

    let selectedChoice: string | null = null;

    const buildPadPayload = (choice: string | null) => {
      const png = renderRouletteTablePadImage({ betCents, selectedChoice: choice });
      const attachment = new AttachmentBuilder(png, { name: 'roulette_pad.png' });
      const embed = new EmbedBuilder()
        .setColor(choice ? 0xfbbf24 : 0xa855f7)
        .setTitle('HOKAS BET • Roulette Betting Pad')
        .setDescription(
          `Wager: **${formatMoney(betCents)}** • Selected: **${choice ? choice.toUpperCase() : 'None yet'}**\nPick your bet option below, then click the **Red Start** button!`,
        )
        .setImage('attachment://roulette_pad.png');

      const row1 = new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder().setCustomId('rl_pick:red').setLabel('Red (2x)').setStyle(ButtonStyle.Danger),
        new ButtonBuilder().setCustomId('rl_pick:blue').setLabel('Blue (2x)').setStyle(ButtonStyle.Primary),
        new ButtonBuilder().setCustomId('rl_pick:green').setLabel('Green 0 (36x)').setStyle(ButtonStyle.Success),
        new ButtonBuilder().setCustomId('rl_pick:even').setLabel('Even (2x)').setStyle(ButtonStyle.Secondary),
        new ButtonBuilder().setCustomId('rl_pick:odd').setLabel('Odd (2x)').setStyle(ButtonStyle.Secondary),
      );
      const row2 = new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder().setCustomId('rl_pick:low').setLabel('1-18 (2x)').setStyle(ButtonStyle.Secondary),
        new ButtonBuilder().setCustomId('rl_pick:high').setLabel('19-36 (2x)').setStyle(ButtonStyle.Secondary),
        new ButtonBuilder().setCustomId('rl_pick:1st12').setLabel('1st 12 (3x)').setStyle(ButtonStyle.Secondary),
        new ButtonBuilder().setCustomId('rl_pick:2nd12').setLabel('2nd 12 (3x)').setStyle(ButtonStyle.Secondary),
        new ButtonBuilder().setCustomId('rl_pick:3rd12').setLabel('3rd 12 (3x)').setStyle(ButtonStyle.Secondary),
      );
      const row3 = new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder().setCustomId('rl_number').setLabel('Pick Exact Number (0-36)').setStyle(ButtonStyle.Primary),
      );
      const row4 = new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder()
          .setCustomId('rl_start')
          .setLabel('Start')
          .setStyle(ButtonStyle.Danger)
          .setDisabled(!choice),
        new ButtonBuilder().setCustomId('rl_cancel').setLabel('Cancel').setStyle(ButtonStyle.Secondary),
      );

      return { embeds: [embed], files: [attachment], components: [row1, row2, row3, row4] };
    };

    const msg = await interaction.reply({ ...buildPadPayload(null), fetchReply: true });
    scheduleAutoDelete(msg);
    const collector = msg.createMessageComponentCollector({ componentType: ComponentType.Button, time: 90_000 });

    collector.on('collect', async (btn) => {
      if (btn.user.id !== interaction.user.id) {
        await btn.reply({ content: 'Start your own Roulette table with `.rl <bet>` or `/roulette`.', ephemeral: true });
        return;
      }

      if (btn.customId === 'rl_cancel') {
        collector.stop('cancelled');
        await btn.update({ content: 'Roulette round cancelled (no chips deducted).', embeds: [], files: [], components: [] });
        return;
      }

      if (btn.customId === 'rl_number') {
        const modalId = `rl_num_modal_${btn.id}`;
        const modal = new ModalBuilder().setCustomId(modalId).setTitle('Pick Roulette Number (0–36)');
        const numInput = new TextInputBuilder()
          .setCustomId('pocket_num')
          .setLabel('Enter a number from 0 to 36 (Pays 36x)')
          .setPlaceholder('17')
          .setStyle(TextInputStyle.Short)
          .setRequired(true);
        modal.addComponents(new ActionRowBuilder<TextInputBuilder>().addComponents(numInput));
        await btn.showModal(modal);

        try {
          const submit = await btn.awaitModalSubmit({
            time: 45_000,
            filter: (m) => m.customId === modalId && m.user.id === interaction.user.id,
          });
          const rawNum = submit.fields.getTextInputValue('pocket_num').trim();
          const parsed = /^\d+$/.test(rawNum) ? Number(rawNum) : NaN;
          if (!Number.isInteger(parsed) || parsed < 0 || parsed > 36) {
            await submit.reply({ content: 'Enter an integer from `0` to `36`.', ephemeral: true });
            return;
          }
          selectedChoice = String(parsed);
          await submit.deferUpdate();
          await msg.edit(buildPadPayload(selectedChoice));
        } catch {
          // Modal timed out
        }
        return;
      }

      if (btn.customId.startsWith('rl_pick:')) {
        selectedChoice = btn.customId.split(':')[1];
        await btn.update(decorateEmbedPayload(buildPadPayload(selectedChoice)));
        return;
      }

      if (btn.customId === 'rl_start') {
        if (!selectedChoice) {
          await btn.reply({ content: 'Select a bet option first!', ephemeral: true });
          return;
        }
        collector.stop('started');
        await btn.deferUpdate();
        try {
          const res = await resolveRouletteSpin(ctx, interaction.user.id, interaction.user.username, betCents, selectedChoice);
          await msg.edit(res);
        } catch (err) {
          await msg.edit({ content: err instanceof Error ? err.message : 'Bet failed.', embeds: [], files: [], components: [] });
        }
      }
    });

    collector.on('end', async (_, reason) => {
      if (reason === 'time') {
        await msg.edit({ components: [] }).catch(() => {});
      }
    });
  },
};

export const plinkoCommand: CommandModule = {
  data: new SlashCommandBuilder()
    .setName('plinko')
    .setDescription('Drop a ball down the Plinko peg board')
    .addNumberOption((o) => o.setName('bet').setDescription('Bet in Chips').setRequired(true).setMinValue(1))
    .addStringOption((o) =>
      o
        .setName('risk')
        .setDescription('Risk level')
        .addChoices({ name: 'Low', value: 'low' }, { name: 'Medium', value: 'medium' }, { name: 'High', value: 'high' }),
    )
    .addIntegerOption((o) =>
      o.setName('rows').setDescription('Board rows (8 or 12)').addChoices({ name: '8 Rows', value: 8 }, { name: '12 Rows', value: 12 }),
    ),
  async execute(interaction, ctx) {
    const bet = interaction.options.getNumber('bet', true);
    const risk = interaction.options.getString('risk') ?? 'medium';
    const rows = interaction.options.getInteger('rows') ?? 12;

    await runSimpleGame(interaction, ctx, 'plinko', bet, (betCents, seeds) => {
      const floats = deriveFloats(seeds.serverSeed, seeds.clientSeed, seeds.nonce, rows);
      const pathDirs: number[] = floats.map((f) => (f >= 0.5 ? 1 : 0));
      const bucketIndex = pathDirs.reduce<number>((sum, d) => sum + d, 0);
      const multipliers = PLINKO_TABLES[risk][rows];
      const mult = multipliers[bucketIndex] ?? 1;
      const payoutCents = Math.floor(betCents * mult);
      return {
        payoutCents,
        multiplier: mult,
        outcome: payoutCents >= betCents ? 'win' : 'loss',
        png: renderPlinkoBoardImage({ rows, risk, pathDirs, multipliers, bucketIndex, betCents, payoutCents }),
        title: `Plinko • ${mult}x`,
        description: `Ball landed in bucket **${mult}x** for **${formatMoney(payoutCents)}**!`,
        color: mult >= 1 ? 0x22c55e : 0xf43f5e,
        details: { rows, risk, bucketIndex, mult },
        replayParams: { risk, rows },
      };
    });
  },
};

export const limboCommand: CommandModule = {
  data: new SlashCommandBuilder()
    .setName('limbo')
    .setDescription('Pick any target multiplier (1.10x to 50x)')
    .addNumberOption((o) => o.setName('bet').setDescription('Bet in Chips').setRequired(true).setMinValue(1))
    .addNumberOption((o) =>
      o.setName('target').setDescription('Target multiplier (1.10x to 50x)').setRequired(true).setMinValue(1.1).setMaxValue(50),
    ),
  async execute(interaction, ctx) {
    const bet = interaction.options.getNumber('bet', true);
    const target = Number(interaction.options.getNumber('target', true).toFixed(2));
    await runSimpleGame(interaction, ctx, 'limbo', bet, (betCents, seeds) => {
      const f = Math.max(0.005, deriveFloat(seeds.serverSeed, seeds.clientSeed, seeds.nonce, 0));
      const rolled = Math.min(50, Math.max(1, Number((0.95 / Math.pow(f, 0.78)).toFixed(2))));
      const won = rolled >= target;
      const payoutCents = won ? Math.floor(betCents * target) : 0;
      return {
        payoutCents,
        multiplier: won ? target : 0,
        outcome: won ? 'win' : 'loss',
        png: renderLimboImage({ target, rolled, betCents, payoutCents, won }),
        title: `Limbo • Rolled ${rolled.toFixed(2)}x`,
        description: won ? `Hit target **${target.toFixed(2)}x** for **${formatMoney(payoutCents)}**!` : `Rolled **${rolled.toFixed(2)}x** (needed ${target.toFixed(2)}x).`,
        color: won ? 0x22c55e : 0xf43f5e,
        details: { target, rolled },
        replayParams: { target },
      };
    });
  },
};

async function resolveKenoDraw(
  ctx: BotContext,
  userId: string,
  username: string,
  betCents: number,
  picks: number[],
) {
  return await ctx.db.withUserLock(userId, async () => {
    const placed = ctx.db.placeBetAtomic(userId, username, betCents);
    const pool = Array.from({ length: 20 }, (_, i) => i + 1);
    const shuffled = fairShuffle(pool, placed.serverSeed, placed.clientSeed, placed.nonce, 0);
    const drawn = shuffled.slice(0, 8);
    const drawnSet = new Set(drawn);
    const hits = picks.filter((n) => drawnSet.has(n)).length;
    const mult = KENO_PAYOUTS[picks.length]?.[hits] ?? 0;
    const payoutCents = Math.floor(betCents * mult);
    const won = payoutCents > 0;

    const settled = ctx.db.settleBetAtomic({
      userId,
      game: 'keno',
      betCents,
      payoutCents,
      multiplier: mult,
      outcome: won ? 'win' : 'loss',
      clientSeed: placed.clientSeed,
      serverSeed: placed.serverSeed,
      serverSeedHash: placed.serverSeedHash,
      nonce: placed.nonce,
      details: { picks, drawn, hits },
    });

    const gif = renderKenoAnimatedGif({ picks, drawn, betCents, payoutCents, multiplier: mult });
    const attachment = new AttachmentBuilder(gif, { name: 'keno.gif' });
    const embed = new EmbedBuilder()
      .setColor(won ? 0xfacc15 : 0xf43f5e)
      .setTitle(`Keno • ${hits} Hits`)
      .setDescription(
        `${won ? `Matched **${hits}** numbers for **${formatMoney(payoutCents)}** (${mult}x)!` : `Matched ${hits} of ${picks.length} picks.`}\n**Balance:** ${formatMoney(settled.newBalanceCents)} • **Bet ID:** \`${settled.betId}\`${formatRankUnlockNotice(settled.newlyEligibleRanks)}`,
      )
      .setImage('attachment://keno.gif')
      .setFooter({ text: 'HOKAS BET' });

    const components = getEndGameComponents(settled.newlyEligibleRanks, {
      userId,
      game: 'keno',
      betCents,
    });

    return { embeds: [embed], files: [attachment], components };
  });
}

export const kenoCommand: CommandModule = {
  data: new SlashCommandBuilder()
    .setName('keno')
    .setDescription('Pick 1–8 numbers on the 20-ball Keno board and press Green Start')
    .addNumberOption((o) => o.setName('bet').setDescription('Bet in Chips').setRequired(true).setMinValue(1)),
  async execute(interaction, ctx) {
    const disabled = checkGameAllowed(ctx, 'keno');
    if (disabled) {
      await interaction.reply({ content: disabled, ephemeral: true });
      return;
    }
    const betCents = parseAmountCents(interaction.options.getNumber('bet', true));
    const betErr = validateBetInput(betCents);
    if (betErr || !betCents) {
      await interaction.reply({ content: betErr ?? 'Invalid bet.', ephemeral: true });
      return;
    }

    const u = ctx.db.getOrCreateUser(interaction.user.id, interaction.user.username);
    if (u.balance_cents < betCents) {
      await interaction.reply({ content: `Insufficient balance. Available: **${formatMoney(u.balance_cents)}**.`, ephemeral: true });
      return;
    }

    const selected = new Set<number>();

    const buildKenoPickerPayload = () => {
      const picks = Array.from(selected).sort((a, b) => a - b);
      const png = renderKenoBoardImage({ picks, drawn: [], betCents, payoutCents: 0, multiplier: 0 });
      const attachment = new AttachmentBuilder(png, { name: 'keno_board.png' });
      const embed = new EmbedBuilder()
        .setColor(picks.length > 0 ? 0x22c55e : 0xa855f7)
        .setTitle('HOKAS BET • Keno 20-Ball Picker')
        .setDescription(
          `Wager: **${formatMoney(betCents)}** • Selected (**${picks.length}/8**): ${picks.length > 0 ? picks.map((n) => `\`${n}\``).join(', ') : '*Tap numbers below*'}\nSelected numbers turn **green**. Press the **Green Start** button when ready!`,
        )
        .setImage('attachment://keno_board.png');

      const rows: ActionRowBuilder<ButtonBuilder>[] = [];
      for (let r = 0; r < 4; r++) {
        const row = new ActionRowBuilder<ButtonBuilder>();
        for (let c = 0; c < 5; c++) {
          const n = r * 5 + c + 1;
          const isPicked = selected.has(n);
          row.addComponents(
            new ButtonBuilder()
              .setCustomId(`keno_n_${n}`)
              .setLabel(`${n}`)
              .setStyle(isPicked ? ButtonStyle.Success : ButtonStyle.Secondary),
          );
        }
        rows.push(row);
      }

      const ctrlRow = new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder()
          .setCustomId('keno_start')
          .setLabel('Start')
          .setStyle(ButtonStyle.Success)
          .setDisabled(picks.length === 0),
        new ButtonBuilder().setCustomId('keno_quick').setLabel('Quick Pick (5)').setStyle(ButtonStyle.Secondary),
        new ButtonBuilder()
          .setCustomId('keno_clear')
          .setLabel('Clear')
          .setStyle(ButtonStyle.Secondary)
          .setDisabled(picks.length === 0),
        new ButtonBuilder().setCustomId('keno_cancel').setLabel('Cancel').setStyle(ButtonStyle.Danger),
      );
      rows.push(ctrlRow);

      return { embeds: [embed], files: [attachment], components: rows };
    };

    const msg = await interaction.reply({ ...buildKenoPickerPayload(), fetchReply: true });
    scheduleAutoDelete(msg);
    const collector = msg.createMessageComponentCollector({ componentType: ComponentType.Button, time: 90_000 });

    collector.on('collect', async (btn) => {
      if (btn.user.id !== interaction.user.id) {
        await btn.reply({ content: 'Start your own Keno board with `.keno <bet>` or `/keno`.', ephemeral: true });
        return;
      }

      if (btn.customId === 'keno_cancel') {
        collector.stop('cancelled');
        await btn.update({ content: 'Keno round cancelled (no chips deducted).', embeds: [], files: [], components: [] });
        return;
      }

      if (btn.customId === 'keno_clear') {
        selected.clear();
        await btn.update(decorateEmbedPayload(buildKenoPickerPayload()));
        return;
      }

      if (btn.customId === 'keno_quick') {
        selected.clear();
        const pool = Array.from({ length: 20 }, (_, i) => i + 1);
        for (let i = 0; i < 5; i++) {
          const idx = Math.floor(Math.random() * pool.length);
          selected.add(pool.splice(idx, 1)[0]);
        }
        await btn.update(decorateEmbedPayload(buildKenoPickerPayload()));
        return;
      }

      if (btn.customId.startsWith('keno_n_')) {
        const num = Number(btn.customId.split('_').pop());
        if (selected.has(num)) {
          selected.delete(num);
        } else {
          if (selected.size >= 8) {
            await btn.reply({ content: 'Maximum 8 numbers can be picked! Tap a green number to unselect it.', ephemeral: true });
            return;
          }
          selected.add(num);
        }
        await btn.update(decorateEmbedPayload(buildKenoPickerPayload()));
        return;
      }

      if (btn.customId === 'keno_start') {
        const picks = Array.from(selected).sort((a, b) => a - b);
        if (picks.length === 0) {
          await btn.reply({ content: 'Pick at least 1 number first!', ephemeral: true });
          return;
        }
        collector.stop('started');
        await btn.deferUpdate();
        try {
          const res = await resolveKenoDraw(ctx, interaction.user.id, interaction.user.username, betCents, picks);
          await msg.edit(res);
        } catch (err) {
          await msg.edit({ content: err instanceof Error ? err.message : 'Bet failed.', embeds: [], files: [], components: [] });
        }
      }
    });

    collector.on('end', async (_, reason) => {
      if (reason === 'time') {
        await msg.edit({ components: [] }).catch(() => {});
      }
    });
  },
};

export const instantGameCommands: CommandModule[] = [
  coinflipCommand,
  diceCommand,
  slotsCommand,
  rouletteCommand,
  plinkoCommand,
  limboCommand,
  kenoCommand,
];
