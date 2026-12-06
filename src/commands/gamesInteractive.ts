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
import {
  renderBlackjackTableImage,
  renderCrashAnimatedGif,
  renderCrashGraphImage,
  renderHiloImage,
  renderTowersImage,
  type CardSpec,
} from '../graphics/casinoCards.js';
import { deriveFloat, fairShuffle } from '../services/fairness.js';
import { validateBetInput, type BotContext, type CommandModule } from '../types.js';
import { scheduleAutoDelete } from '../utils/autoDelete.js';
import { decorateEmbedPayload } from '../utils/embedDecorator.js';
import { checkGameAllowed, formatRankUnlockNotice, getEndGameComponents } from './gameHelpers.js';

const SUITS: Array<'S' | 'H' | 'D' | 'C'> = ['S', 'H', 'D', 'C'];
const RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];

function buildDeck(): Array<CardSpec & { numVal: number }> {
  const deck: Array<CardSpec & { numVal: number }> = [];
  for (const suit of SUITS) {
    for (let i = 0; i < RANKS.length; i++) {
      deck.push({ rank: RANKS[i], suit, numVal: i + 1 });
    }
  }
  return deck;
}

function evalBlackjack(hand: CardSpec[]): { total: number; soft: boolean } {
  let total = 0;
  let aces = 0;
  for (const c of hand) {
    if (c.rank === 'A') {
      aces++;
      total += 11;
    } else if (['K', 'Q', 'J'].includes(c.rank)) {
      total += 10;
    } else {
      total += Number(c.rank);
    }
  }
  while (total > 21 && aces > 0) {
    total -= 10;
    aces--;
  }
  return { total, soft: aces > 0 };
}

function minesMultiplier(mines: number, revealedCount: number): number {
  if (revealedCount === 0) return 1;
  let prob = 1;
  for (let i = 0; i < revealedCount; i++) {
    prob *= (20 - mines - i) / (20 - i);
  }
  return Math.max(1.02, Number((0.94 * Math.pow(1 / prob, 0.82)).toFixed(2)));
}

export const blackjackCommand: CommandModule = {
  data: new SlashCommandBuilder()
    .setName('blackjack')
    .setDescription('Play interactive Blackjack with live card table visuals')
    .addNumberOption((o) => o.setName('bet').setDescription('Bet in Chips').setRequired(true).setMinValue(1)),
  async execute(interaction, ctx) {
    const disabled = checkGameAllowed(ctx, 'blackjack');
    if (disabled) {
      await interaction.reply({ content: disabled, ephemeral: true });
      return;
    }
    const betCents = parseAmountCents(interaction.options.getNumber('bet', true));
    const err = validateBetInput(betCents);
    if (err || !betCents) {
      await interaction.reply({ content: err ?? 'Invalid bet.', ephemeral: true });
      return;
    }

    let placed!: ReturnType<typeof ctx.db.placeBetAtomic>;
    try {
      placed = await ctx.db.withUserLock(interaction.user.id, async () =>
        ctx.db.placeBetAtomic(interaction.user.id, interaction.user.username, betCents),
      );
    } catch (e) {
      await interaction.reply({ content: e instanceof Error ? e.message : 'Bet failed.', ephemeral: true });
      return;
    }

    const deck = fairShuffle(buildDeck(), placed.serverSeed, placed.clientSeed, placed.nonce, 0);
    let idx = 0;
    const player: CardSpec[] = [deck[idx++], deck[idx++]];
    const dealer: CardSpec[] = [deck[idx++], deck[idx++]];
    let currentBet = betCents;

    const finishGame = async (
      replyTarget: { edit: (opts: any) => Promise<any> },
      statusText: string,
      statusColor: string,
      outcome: 'win' | 'loss' | 'push',
      payoutCents: number,
    ) => {
      const pVal = evalBlackjack(player).total;
      const dVal = evalBlackjack(dealer).total;
      const mult = currentBet > 0 ? Number((payoutCents / currentBet).toFixed(2)) : 0;
      const settled = await ctx.db.withUserLock(interaction.user.id, async () =>
        ctx.db.settleBetAtomic({
          userId: interaction.user.id,
          game: 'blackjack',
          betCents: currentBet,
          payoutCents,
          multiplier: mult,
          outcome,
          clientSeed: placed.clientSeed,
          serverSeed: placed.serverSeed,
          serverSeedHash: placed.serverSeedHash,
          nonce: placed.nonce,
          details: { player, dealer },
        }),
      );

      const png = renderBlackjackTableImage({
        playerCards: player,
        dealerCards: dealer,
        playerValue: pVal,
        dealerValue: dVal,
        betCents: currentBet,
        payoutCents,
        statusText,
        statusColor,
      });
      const att = new AttachmentBuilder(png, { name: 'blackjack.png' });
      const embed = new EmbedBuilder()
        .setColor(statusColor as `#${string}`)
        .setTitle(`Blackjack • ${statusText}`)
        .setDescription(
          `Payout: **${formatMoney(payoutCents)}** • Balance: **${formatMoney(settled.newBalanceCents)}** • Bet ID: \`${settled.betId}\`${formatRankUnlockNotice(settled.newlyEligibleRanks)}`,
        )
        .setImage('attachment://blackjack.png');

      await replyTarget.edit({
        embeds: [embed],
        files: [att],
        components: getEndGameComponents(settled.newlyEligibleRanks, {
          userId: interaction.user.id,
          game: 'blackjack',
          betCents,
        }),
      });
    };

    const pInit = evalBlackjack(player).total;
    const dInit = evalBlackjack(dealer).total;
    if (pInit === 21 || dInit === 21) {
      await interaction.deferReply();
      const outcome: 'win' | 'loss' | 'push' = pInit === 21 && dInit === 21 ? 'push' : pInit === 21 ? 'win' : 'loss';
      const payout = outcome === 'win' ? Math.floor(currentBet * 2.5) : outcome === 'push' ? currentBet : 0;
      const statusText = outcome === 'win' ? 'BLACKJACK!' : outcome === 'push' ? 'PUSH' : 'DEALER BLACKJACK';
      const statusColor = outcome === 'win' ? '#22C55E' : outcome === 'push' ? '#FBBF24' : '#F43F5E';
      await finishGame({ edit: (o) => interaction.editReply(o) }, statusText, statusColor, outcome, payout);
      const natMsg = await interaction.fetchReply().catch(() => null);
      scheduleAutoDelete(natMsg);
      return;
    }

    const renderLive = () => {
      const pVal = evalBlackjack(player).total;
      const shownDealer: CardSpec[] = [dealer[0], { ...dealer[1], hidden: true }];
      const dUp = evalBlackjack([dealer[0]]).total;
      const png = renderBlackjackTableImage({
        playerCards: player,
        dealerCards: shownDealer,
        playerValue: pVal,
        dealerValue: `${dUp} + ?`,
        betCents: currentBet,
        payoutCents: currentBet * 2,
        statusText: 'YOUR TURN',
        statusColor: '#A855F7',
      });
      const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder().setCustomId('bj_hit').setLabel('Hit').setStyle(ButtonStyle.Primary),
        new ButtonBuilder().setCustomId('bj_stand').setLabel('Stand').setStyle(ButtonStyle.Success),
        new ButtonBuilder()
          .setCustomId('bj_double')
          .setLabel('Double Down')
          .setStyle(ButtonStyle.Secondary)
          .setDisabled(player.length > 2),
      );
      return {
        embeds: [new EmbedBuilder().setColor(0xa855f7).setTitle('Blackjack').setImage('attachment://blackjack.png')],
        files: [new AttachmentBuilder(png, { name: 'blackjack.png' })],
        components: [row],
      };
    };

    const msg = await interaction.reply({ ...renderLive(), fetchReply: true });
    scheduleAutoDelete(msg);
    const collector = msg.createMessageComponentCollector({ componentType: ComponentType.Button, time: 60_000 });

    const resolveDealer = async () => {
      collector.stop('resolved');
      while (evalBlackjack(dealer).total < 17) {
        dealer.push(deck[idx++]);
      }
      const pVal = evalBlackjack(player).total;
      const dVal = evalBlackjack(dealer).total;
      if (pVal > 21) {
        await finishGame(msg, 'BUSTED', '#F43F5E', 'loss', 0);
      } else if (dVal > 21 || pVal > dVal) {
        await finishGame(msg, 'YOU WIN!', '#22C55E', 'win', currentBet * 2);
      } else if (pVal === dVal) {
        await finishGame(msg, 'PUSH', '#FBBF24', 'push', currentBet);
      } else {
        await finishGame(msg, 'DEALER WINS', '#F43F5E', 'loss', 0);
      }
    };

    collector.on('collect', async (btn) => {
      if (btn.user.id !== interaction.user.id) {
        await btn.reply({ content: 'This is not your Blackjack table.', ephemeral: true });
        return;
      }

      if (btn.customId === 'bj_hit') {
        await btn.deferUpdate();
        player.push(deck[idx++]);
        if (evalBlackjack(player).total >= 21) {
          await resolveDealer();
        } else {
          await msg.edit(renderLive());
        }
      } else if (btn.customId === 'bj_stand') {
        await btn.deferUpdate();
        await resolveDealer();
      } else if (btn.customId === 'bj_double') {
        try {
          await ctx.db.withUserLock(interaction.user.id, async () => {
            ctx.db.placeBetAtomic(interaction.user.id, interaction.user.username, betCents);
          });
          currentBet += betCents;
        } catch (e) {
          await btn.reply({ content: e instanceof Error ? e.message : 'Insufficient balance to double.', ephemeral: true });
          return;
        }
        await btn.deferUpdate();
        player.push(deck[idx++]);
        await resolveDealer();
      }
    });

    collector.on('end', async (_, reason) => {
      if (reason === 'time') {
        await resolveDealer();
      }
    });
  },
};

export const minesCommand: CommandModule = {
  data: new SlashCommandBuilder()
    .setName('mines')
    .setDescription('Play 5×4 Mines with numbered tile buttons (1–20)')
    .addNumberOption((o) => o.setName('bet').setDescription('Bet in Chips').setRequired(true).setMinValue(1))
    .addIntegerOption((o) => o.setName('mines').setDescription('Number of mines (1–16)').setRequired(true).setMinValue(1).setMaxValue(16)),
  async execute(interaction, ctx) {
    const disabled = checkGameAllowed(ctx, 'mines');
    if (disabled) {
      await interaction.reply({ content: disabled, ephemeral: true });
      return;
    }
    const betCents = parseAmountCents(interaction.options.getNumber('bet', true));
    const minesCount = Math.min(16, Math.max(1, interaction.options.getInteger('mines', true)));
    const err = validateBetInput(betCents);
    if (err || !betCents) {
      await interaction.reply({ content: err ?? 'Invalid bet.', ephemeral: true });
      return;
    }

    let placed!: ReturnType<typeof ctx.db.placeBetAtomic>;
    try {
      placed = await ctx.db.withUserLock(interaction.user.id, async () =>
        ctx.db.placeBetAtomic(interaction.user.id, interaction.user.username, betCents),
      );
    } catch (e) {
      await interaction.reply({ content: e instanceof Error ? e.message : 'Bet failed.', ephemeral: true });
      return;
    }

    const totalTiles = 20;
    const indices = Array.from({ length: totalTiles }, (_, i) => i);
    const mines = fairShuffle(indices, placed.serverSeed, placed.clientSeed, placed.nonce, 0).slice(0, minesCount);
    const mineSet = new Set(mines);
    const revealed: number[] = [];

    const buildTileRows = () => {
      const rows: ActionRowBuilder<ButtonBuilder>[] = [];
      for (let r = 0; r < 4; r++) {
        const row = new ActionRowBuilder<ButtonBuilder>();
        for (let c = 0; c < 5; c++) {
          const idx = r * 5 + c;
          const isSafe = revealed.includes(idx);
          row.addComponents(
            new ButtonBuilder()
              .setCustomId(`mines_tile_${idx}`)
              .setLabel(isSafe ? `💎 ${idx + 1}` : `${idx + 1}`)
              .setStyle(isSafe ? ButtonStyle.Success : ButtonStyle.Secondary)
              .setDisabled(isSafe),
          );
        }
        rows.push(row);
      }

      const mult = minesMultiplier(minesCount, revealed.length);
      const cashVal = Math.floor(betCents * mult);
      const ctrlRow = new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder().setCustomId('mines_random').setLabel('Random Tile').setStyle(ButtonStyle.Primary),
        new ButtonBuilder()
          .setCustomId('mines_cashout')
          .setLabel(`Cash Out (${formatMoney(cashVal)})`)
          .setStyle(ButtonStyle.Success)
          .setDisabled(revealed.length === 0),
      );
      rows.push(ctrlRow);
      return rows;
    };

    const renderEmojiBoard = (boomIndex: number | null) => {
      const lines: string[] = [];
      for (let r = 0; r < 4; r++) {
        const cols: string[] = [];
        for (let c = 0; c < 5; c++) {
          const idx = r * 5 + c;
          if (idx === boomIndex) cols.push('💥');
          else if (mineSet.has(idx)) cols.push('💣');
          else if (revealed.includes(idx)) cols.push('💎');
          else cols.push('⬛');
        }
        lines.push(cols.join(' '));
      }
      return lines.join('\n');
    };

    const buildLiveEmbed = () => {
      const mult = minesMultiplier(minesCount, revealed.length);
      const cashVal = Math.floor(betCents * mult);
      return new EmbedBuilder()
        .setColor(0xa855f7)
        .setTitle(`Mines 5×4 • ${minesCount} Mines`)
        .setDescription(
          [
            `Click any numbered tile (**1–20**) to reveal a gem!`,
            `**Wager:** ${formatMoney(betCents)} • **Safe Found:** ${revealed.length}/${totalTiles - minesCount}`,
            `**Current Multiplier:** **${mult.toFixed(2)}x** (${formatMoney(cashVal)})`,
          ].join('\n'),
        );
    };

    const msg = await interaction.reply({ embeds: [buildLiveEmbed()], components: buildTileRows(), fetchReply: true });
    scheduleAutoDelete(msg);
    const collector = msg.createMessageComponentCollector({ componentType: ComponentType.Button, time: 90_000 });

    const finishMines = async (boomIndex: number | null) => {
      collector.stop('done');
      const mult = boomIndex !== null ? 0 : minesMultiplier(minesCount, revealed.length);
      const payoutCents = boomIndex !== null ? 0 : Math.floor(betCents * mult);
      const settled = await ctx.db.withUserLock(interaction.user.id, async () =>
        ctx.db.settleBetAtomic({
          userId: interaction.user.id,
          game: 'mines',
          betCents,
          payoutCents,
          multiplier: mult,
          outcome: payoutCents > 0 ? 'win' : 'loss',
          clientSeed: placed.clientSeed,
          serverSeed: placed.serverSeed,
          serverSeedHash: placed.serverSeedHash,
          nonce: placed.nonce,
          details: { mines, revealed },
        }),
      );

      const embed = new EmbedBuilder()
        .setColor(boomIndex !== null ? 0xf43f5e : 0x22c55e)
        .setTitle(`Mines 5×4 • ${boomIndex !== null ? 'BOOM!' : 'CASHED OUT'}`)
        .setDescription(
          [
            renderEmojiBoard(boomIndex),
            '',
            boomIndex !== null
              ? `Hit a mine on Tile **#${boomIndex + 1}**!`
              : `Cashed out **${formatMoney(payoutCents)}** (**${mult.toFixed(2)}x**)!`,
            `Balance: **${formatMoney(settled.newBalanceCents)}** • Bet ID: \`${settled.betId}\`${formatRankUnlockNotice(settled.newlyEligibleRanks)}`,
          ].join('\n'),
        );

      await msg.edit(
        decorateEmbedPayload({
          embeds: [embed],
          files: [],
          components: getEndGameComponents(settled.newlyEligibleRanks, {
            userId: interaction.user.id,
            game: 'mines',
            betCents,
            params: { mines: minesCount },
          }),
        }),
      );
    };

    collector.on('collect', async (btn) => {
      if (btn.user.id !== interaction.user.id) {
        await btn.reply({ content: 'Not your Mines game.', ephemeral: true });
        return;
      }

      if (btn.customId === 'mines_cashout') {
        await btn.deferUpdate();
        await finishMines(null);
        return;
      }

      let tileIdx: number;
      if (btn.customId === 'mines_random') {
        const unrevealed = indices.filter((i) => !revealed.includes(i));
        tileIdx = unrevealed[Math.floor(Math.random() * unrevealed.length)];
      } else {
        tileIdx = Number(btn.customId.split('_').pop());
      }

      await btn.deferUpdate();
      if (mineSet.has(tileIdx)) {
        await finishMines(tileIdx);
        return;
      }
      if (!revealed.includes(tileIdx)) revealed.push(tileIdx);

      if (revealed.length >= totalTiles - minesCount) {
        await finishMines(null);
      } else {
        await msg.edit({ embeds: [buildLiveEmbed()], components: buildTileRows() });
      }
    });

    collector.on('end', async (_, reason) => {
      if (reason === 'time') {
        await finishMines(revealed.length === 0 ? mines[0] : null);
      }
    });
  },
};

export const crashCommand: CommandModule = {
  data: new SlashCommandBuilder()
    .setName('crash')
    .setDescription('Ride the live Crash rocket multiplier and Cash Out before it explodes')
    .addNumberOption((o) => o.setName('bet').setDescription('Bet in Chips').setRequired(true).setMinValue(1))
    .addNumberOption((o) => o.setName('auto_cashout').setDescription('Optional auto-cashout multiplier (e.g. 2.0)').setMinValue(1.05).setMaxValue(100)),
  async execute(interaction, ctx) {
    const disabled = checkGameAllowed(ctx, 'crash');
    if (disabled) {
      await interaction.reply({ content: disabled, ephemeral: true });
      return;
    }
    const betCents = parseAmountCents(interaction.options.getNumber('bet', true));
    const autoCashout = interaction.options.getNumber('auto_cashout');
    const err = validateBetInput(betCents);
    if (err || !betCents) {
      await interaction.reply({ content: err ?? 'Invalid bet.', ephemeral: true });
      return;
    }

    let placed!: ReturnType<typeof ctx.db.placeBetAtomic>;
    try {
      placed = await ctx.db.withUserLock(interaction.user.id, async () =>
        ctx.db.placeBetAtomic(interaction.user.id, interaction.user.username, betCents),
      );
    } catch (e) {
      await interaction.reply({ content: e instanceof Error ? e.message : 'Bet failed.', ephemeral: true });
      return;
    }

    const r = deriveFloat(placed.serverSeed, placed.clientSeed, placed.nonce, 0);
    const crashPoint = r < 0.02 ? 1.0 : Number(Math.min(100, Math.max(1.01, 0.98 / (1 - r))).toFixed(2));
    let currentMult = 1.0;
    let settledDone = false;

    const cashBtn = new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder().setCustomId('crash_cashout').setLabel('CASH OUT NOW').setStyle(ButtonStyle.Success),
    );

    const makePayload = (state: 'running' | 'cashed' | 'crashed', mult: number) => {
      const payout = state === 'crashed' ? 0 : Math.floor(betCents * mult);
      if (state === 'running') {
        const png = renderCrashGraphImage({
          currentMultiplier: mult,
          crashPoint,
          betCents,
          payoutCents: payout,
          state,
        });
        return {
          embeds: [new EmbedBuilder().setColor(0x38bdf8).setTitle('Crash • Rocket Launching').setImage('attachment://crash.png')],
          files: [new AttachmentBuilder(png, { name: 'crash.png' })],
        };
      }
      const gif = renderCrashAnimatedGif({
        finalMultiplier: mult,
        crashPoint,
        betCents,
        payoutCents: payout,
        state,
      });
      return {
        embeds: [new EmbedBuilder().setColor(state === 'crashed' ? 0xf43f5e : 0x22c55e).setTitle('Crash').setImage('attachment://crash.gif')],
        files: [new AttachmentBuilder(gif, { name: 'crash.gif' })],
      };
    };

    const msg = await interaction.reply({ ...makePayload('running', 1.0), components: [cashBtn], fetchReply: true });
    scheduleAutoDelete(msg);
    const collector = msg.createMessageComponentCollector({ componentType: ComponentType.Button, time: 40_000 });

    const finalize = async (cashed: boolean, mult: number) => {
      if (settledDone) return;
      settledDone = true;
      clearInterval(timer);
      collector.stop('done');
      const payoutCents = cashed ? Math.floor(betCents * mult) : 0;
      const settled = await ctx.db.withUserLock(interaction.user.id, async () =>
        ctx.db.settleBetAtomic({
          userId: interaction.user.id,
          game: 'crash',
          betCents,
          payoutCents,
          multiplier: cashed ? mult : 0,
          outcome: cashed ? 'win' : 'loss',
          clientSeed: placed.clientSeed,
          serverSeed: placed.serverSeed,
          serverSeedHash: placed.serverSeedHash,
          nonce: placed.nonce,
          details: { crashPoint, cashoutMult: cashed ? mult : null },
        }),
      );
      const payload = makePayload(cashed ? 'cashed' : 'crashed', cashed ? mult : crashPoint);
      payload.embeds[0].setDescription(
        `${cashed ? `Cashed out at **${mult.toFixed(2)}x** for **${formatMoney(payoutCents)}**!` : `Crashed at **${crashPoint.toFixed(2)}x**!`}\nBalance: **${formatMoney(settled.newBalanceCents)}** • Bet ID: \`${settled.betId}\`${formatRankUnlockNotice(settled.newlyEligibleRanks)}`,
      );
      await msg.edit({
        ...payload,
        components: getEndGameComponents(settled.newlyEligibleRanks, {
          userId: interaction.user.id,
          game: 'crash',
          betCents,
          params: autoCashout ? { auto_cashout: autoCashout } : undefined,
        }),
      });
    };

    collector.on('collect', async (btn) => {
      if (btn.user.id !== interaction.user.id) {
        await btn.reply({ content: 'Not your Crash round.', ephemeral: true });
        return;
      }
      await btn.deferUpdate();
      await finalize(true, currentMult);
    });

    const timer = setInterval(async () => {
      if (settledDone) return;
      currentMult = Number((currentMult * 1.11 + 0.03).toFixed(2));
      if (autoCashout && currentMult >= autoCashout && autoCashout <= crashPoint) {
        await finalize(true, autoCashout);
        return;
      }
      if (currentMult >= crashPoint) {
        await finalize(false, crashPoint);
        return;
      }
      try {
        await msg.edit({ ...makePayload('running', currentMult), components: [cashBtn] });
      } catch {
        clearInterval(timer);
      }
    }, 900);
  },
};

export const hiloCommand: CommandModule = {
  data: new SlashCommandBuilder()
    .setName('hilo')
    .setDescription('Guess if the next card is Higher or Lower to build a multiplier streak')
    .addNumberOption((o) => o.setName('bet').setDescription('Bet in Chips').setRequired(true).setMinValue(1)),
  async execute(interaction, ctx) {
    const disabled = checkGameAllowed(ctx, 'hilo');
    if (disabled) {
      await interaction.reply({ content: disabled, ephemeral: true });
      return;
    }
    const betCents = parseAmountCents(interaction.options.getNumber('bet', true));
    const err = validateBetInput(betCents);
    if (err || !betCents) {
      await interaction.reply({ content: err ?? 'Invalid bet.', ephemeral: true });
      return;
    }

    let placed!: ReturnType<typeof ctx.db.placeBetAtomic>;
    try {
      placed = await ctx.db.withUserLock(interaction.user.id, async () =>
        ctx.db.placeBetAtomic(interaction.user.id, interaction.user.username, betCents),
      );
    } catch (e) {
      await interaction.reply({ content: e instanceof Error ? e.message : 'Bet failed.', ephemeral: true });
      return;
    }

    const deck = fairShuffle(buildDeck(), placed.serverSeed, placed.clientSeed, placed.nonce, 0);
    let idx = 0;
    let current = deck[idx++];
    let prev: CardSpec | null = null;
    let streak = 0;
    let mult = 1.0;

    const buildRow = () =>
      new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder().setCustomId('hilo_high').setLabel('Higher').setStyle(ButtonStyle.Primary),
        new ButtonBuilder().setCustomId('hilo_low').setLabel('Lower').setStyle(ButtonStyle.Secondary),
        new ButtonBuilder()
          .setCustomId('hilo_cash')
          .setLabel(`Cash Out (${formatMoney(Math.floor(betCents * mult))})`)
          .setStyle(ButtonStyle.Success)
          .setDisabled(streak === 0),
      );

    const makePayload = (status: 'active' | 'won' | 'lost') => {
      const payout = status === 'lost' ? 0 : Math.floor(betCents * mult);
      const png = renderHiloImage({
        currentCard: current,
        previousCard: prev,
        streak,
        multiplier: status === 'lost' ? 0 : mult,
        betCents,
        payoutCents: payout,
        status,
      });
      return {
        embeds: [new EmbedBuilder().setColor(status === 'lost' ? 0xf43f5e : status === 'won' ? 0x22c55e : 0x38bdf8).setTitle('Hi-Lo Streak').setImage('attachment://hilo.png')],
        files: [new AttachmentBuilder(png, { name: 'hilo.png' })],
      };
    };

    const msg = await interaction.reply({ ...makePayload('active'), components: [buildRow()], fetchReply: true });
    scheduleAutoDelete(msg);
    const collector = msg.createMessageComponentCollector({ componentType: ComponentType.Button, time: 60_000 });

    const endHilo = async (won: boolean) => {
      collector.stop('done');
      const finalMult = won ? mult : 0;
      const payoutCents = won ? Math.floor(betCents * finalMult) : 0;
      const settled = await ctx.db.withUserLock(interaction.user.id, async () =>
        ctx.db.settleBetAtomic({
          userId: interaction.user.id,
          game: 'hilo',
          betCents,
          payoutCents,
          multiplier: finalMult,
          outcome: won ? 'win' : 'loss',
          clientSeed: placed.clientSeed,
          serverSeed: placed.serverSeed,
          serverSeedHash: placed.serverSeedHash,
          nonce: placed.nonce,
          details: { streak, finalMult },
        }),
      );
      const payload = makePayload(won ? 'won' : 'lost');
      payload.embeds[0].setDescription(
        `${won ? `Cashed out **${formatMoney(payoutCents)}** (${finalMult.toFixed(2)}x)!` : `Wrong guess on **${current.rank}**!`}\nBalance: **${formatMoney(settled.newBalanceCents)}** • Bet ID: \`${settled.betId}\`${formatRankUnlockNotice(settled.newlyEligibleRanks)}`,
      );
      await msg.edit({
        ...payload,
        components: getEndGameComponents(settled.newlyEligibleRanks, {
          userId: interaction.user.id,
          game: 'hilo',
          betCents,
        }),
      });
    };

    collector.on('collect', async (btn) => {
      if (btn.user.id !== interaction.user.id) {
        await btn.reply({ content: 'Not your Hi-Lo game.', ephemeral: true });
        return;
      }
      await btn.deferUpdate();
      if (btn.customId === 'hilo_cash') {
        await endHilo(true);
        return;
      }
      const next = deck[idx++];
      const guessHigh = btn.customId === 'hilo_high';
      prev = current;
      const curVal = current.numVal;
      current = next;

      if (next.numVal === curVal) {
        // Tie pushes cleanly without breaking streak
        await msg.edit({ ...makePayload('active'), components: [buildRow()] });
        return;
      }

      const ok = guessHigh ? next.numVal > curVal : next.numVal < curVal;
      if (!ok) {
        await endHilo(false);
        return;
      }

      streak++;
      const winProb = guessHigh ? Math.max(1, 13 - curVal) / 12 : Math.max(1, curVal - 1) / 12;
      mult = Number((mult * (0.97 / winProb)).toFixed(2));
      if (idx >= deck.length - 1) {
        await endHilo(true);
      } else {
        await msg.edit({ ...makePayload('active'), components: [buildRow()] });
      }
    });

    collector.on('end', async (_, reason) => {
      if (reason === 'time') await endHilo(streak > 0);
    });
  },
};

export const towersCommand: CommandModule = {
  data: new SlashCommandBuilder()
    .setName('towers')
    .setDescription('Climb 8 floors avoiding the hidden bomb')
    .addNumberOption((o) => o.setName('bet').setDescription('Bet in Chips').setRequired(true).setMinValue(1))
    .addStringOption((o) =>
      o
        .setName('difficulty')
        .setDescription('Difficulty level (leave empty to choose with buttons)')
        .addChoices(
          { name: 'Easy (4 tiles)', value: 'easy' },
          { name: 'Medium (3 tiles)', value: 'medium' },
          { name: 'Hard (2 tiles)', value: 'hard' },
        ),
    ),
  async execute(interaction, ctx) {
    const disabled = checkGameAllowed(ctx, 'towers');
    if (disabled) {
      await interaction.reply({ content: disabled, ephemeral: true });
      return;
    }
    const betCents = parseAmountCents(interaction.options.getNumber('bet', true));
    const explicitDiff = interaction.options.getString('difficulty');
    const err = validateBetInput(betCents);
    if (err || !betCents) {
      await interaction.reply({ content: err ?? 'Invalid bet.', ephemeral: true });
      return;
    }

    const userRecord = ctx.db.getOrCreateUser(interaction.user.id, interaction.user.username);
    if (userRecord.balance_cents < betCents) {
      await interaction.reply({
        content: `Insufficient balance. Available: **${formatMoney(userRecord.balance_cents)}**.`,
        ephemeral: true,
      });
      return;
    }

    const startTowersGame = async (
      diff: 'easy' | 'medium' | 'hard',
      existingMsg?: any,
    ) => {
      const cols = diff === 'easy' ? 4 : diff === 'hard' ? 2 : 3;
      const floors = 8;

      let placed!: ReturnType<typeof ctx.db.placeBetAtomic>;
      try {
        placed = await ctx.db.withUserLock(interaction.user.id, async () =>
          ctx.db.placeBetAtomic(interaction.user.id, interaction.user.username, betCents),
        );
      } catch (e) {
        const msgText = e instanceof Error ? e.message : 'Bet failed.';
        if (existingMsg && 'edit' in existingMsg) {
          await existingMsg.edit({ content: msgText, embeds: [], files: [], components: [] });
        } else {
          await interaction.reply({ content: msgText, ephemeral: true });
        }
        return;
      }

      const bombsPerFloor = Array.from({ length: floors }, (_, f) =>
        Math.floor(deriveFloat(placed.serverSeed, placed.clientSeed, placed.nonce, f) * cols),
      );
      const picks: number[] = [];
      let currentFloor = 0;

      const floorMult = (floorCount: number) =>
        floorCount === 0 ? 1 : Number((0.97 * Math.pow(cols / (cols - 1), floorCount)).toFixed(2));

      const buildRow = () => {
        const mult = floorMult(currentFloor);
        const row = new ActionRowBuilder<ButtonBuilder>();
        for (let c = 0; c < cols; c++) {
          row.addComponents(new ButtonBuilder().setCustomId(`tw_c_${c}`).setLabel(`Tile ${c + 1}`).setStyle(ButtonStyle.Primary));
        }
        row.addComponents(
          new ButtonBuilder()
            .setCustomId('tw_cash')
            .setLabel(`Cash Out (${formatMoney(Math.floor(betCents * mult))})`)
            .setStyle(ButtonStyle.Success)
            .setDisabled(currentFloor === 0),
        );
        return [row];
      };

      const makePayload = (busted: boolean, finished: boolean) => {
        const mult = busted ? 0 : floorMult(currentFloor);
        const payout = busted ? 0 : Math.floor(betCents * mult);
        const png = renderTowersImage({
          floors,
          cols,
          bombsPerFloor,
          picks,
          currentFloor,
          busted,
          finished,
          betCents,
          multiplier: mult,
          payoutCents: payout,
        });
        return {
          embeds: [
            new EmbedBuilder()
              .setColor(busted ? 0xf43f5e : finished ? 0x22c55e : 0xa855f7)
              .setTitle(`Dragon Towers • ${diff.toUpperCase()}`)
              .setImage('attachment://towers.png'),
          ],
          files: [new AttachmentBuilder(png, { name: 'towers.png' })],
        };
      };

      let msg: any;
      if (existingMsg && 'edit' in existingMsg) {
        msg = await existingMsg.edit(decorateEmbedPayload({ ...makePayload(false, false), components: buildRow() }));
      } else {
        msg = await interaction.reply({ ...makePayload(false, false), components: buildRow(), fetchReply: true });
        scheduleAutoDelete(msg);
      }

      const collector = msg.createMessageComponentCollector({ componentType: ComponentType.Button, time: 60_000 });

      const endTowers = async (busted: boolean) => {
        collector.stop('done');
        const mult = busted ? 0 : floorMult(currentFloor);
        const payoutCents = busted ? 0 : Math.floor(betCents * mult);
        const settled = await ctx.db.withUserLock(interaction.user.id, async () =>
          ctx.db.settleBetAtomic({
            userId: interaction.user.id,
            game: 'towers',
            betCents,
            payoutCents,
            multiplier: mult,
            outcome: payoutCents > 0 ? 'win' : 'loss',
            clientSeed: placed.clientSeed,
            serverSeed: placed.serverSeed,
            serverSeedHash: placed.serverSeedHash,
            nonce: placed.nonce,
            details: { bombsPerFloor, picks, difficulty: diff },
          }),
        );
        const payload = makePayload(busted, true);
        payload.embeds[0].setDescription(
          `${busted ? `Hit a bomb on Floor ${currentFloor + 1}!` : `Climbed to **${mult.toFixed(2)}x** for **${formatMoney(payoutCents)}**!`}\nBalance: **${formatMoney(settled.newBalanceCents)}** • Bet ID: \`${settled.betId}\`${formatRankUnlockNotice(settled.newlyEligibleRanks)}`,
        );
        await msg.edit(
          decorateEmbedPayload({
            ...payload,
            components: getEndGameComponents(settled.newlyEligibleRanks, {
              userId: interaction.user.id,
              game: 'towers',
              betCents,
              params: { difficulty: diff },
            }),
          }),
        );
      };

      collector.on('collect', async (btn: any) => {
        if (btn.user.id !== interaction.user.id) {
          await btn.reply({ content: 'Not your Towers game.', ephemeral: true });
          return;
        }
        await btn.deferUpdate();
        if (btn.customId === 'tw_cash') {
          await endTowers(false);
          return;
        }
        const col = Number(btn.customId.split('_').pop());
        picks[currentFloor] = col;
        if (col === bombsPerFloor[currentFloor]) {
          await endTowers(true);
          return;
        }
        currentFloor++;
        if (currentFloor >= floors) {
          await endTowers(false);
        } else {
          await msg.edit(decorateEmbedPayload({ ...makePayload(false, false), components: buildRow() }));
        }
      });

      collector.on('end', async (_: unknown, reason: string) => {
        if (reason === 'time') await endTowers(currentFloor === 0);
      });
    };

    if (explicitDiff) {
      const normalized: 'easy' | 'medium' | 'hard' =
        explicitDiff === 'easy' ? 'easy' : explicitDiff === 'hard' ? 'hard' : 'medium';
      await startTowersGame(normalized);
      return;
    }

    // Show 3-button level picker when `.tower <amount>` is run without explicit difficulty
    const pickerEmbed = new EmbedBuilder()
      .setColor(0xa855f7)
      .setTitle('🗼 Dragon Towers • Choose Difficulty')
      .setDescription(
        [
          `Wager: **${formatMoney(betCents)}**`,
          'Select your risk level below to climb 8 floors:',
          '',
          '🟢 **Easy (4 Tiles)** — 3 safe spots per floor (`1.29x` → `9.67x`)',
          '🟡 **Medium (3 Tiles)** — 2 safe spots per floor (`1.45x` → `24.86x`)',
          '🔴 **Hard (2 Tiles)** — 1 safe spot per floor (`1.94x` → `248.32x`)',
        ].join('\n'),
      );

    const pickerRow = new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder().setCustomId('tw_lvl:easy').setLabel('Easy (4 Tiles)').setStyle(ButtonStyle.Success),
      new ButtonBuilder().setCustomId('tw_lvl:medium').setLabel('Medium (3 Tiles)').setStyle(ButtonStyle.Primary),
      new ButtonBuilder().setCustomId('tw_lvl:hard').setLabel('Hard (2 Tiles)').setStyle(ButtonStyle.Danger),
      new ButtonBuilder().setCustomId('tw_lvl:cancel').setLabel('Cancel').setStyle(ButtonStyle.Secondary),
    );

    const pickerMsg = await interaction.reply({
      embeds: [pickerEmbed],
      components: [pickerRow],
      fetchReply: true,
    });
    scheduleAutoDelete(pickerMsg);

    const lvlCollector = pickerMsg.createMessageComponentCollector({ componentType: ComponentType.Button, time: 60_000 });
    lvlCollector.on('collect', async (btn) => {
      if (btn.user.id !== interaction.user.id) {
        await btn.reply({ content: 'Start your own Towers game with `.tower <bet>`.', ephemeral: true });
        return;
      }
      const chosen = btn.customId.split(':')[1];
      if (chosen === 'cancel') {
        lvlCollector.stop('cancelled');
        await btn.update({ content: 'Towers round cancelled (no chips deducted).', embeds: [], files: [], components: [] });
        return;
      }
      lvlCollector.stop('picked');
      await btn.deferUpdate();
      const diff = chosen === 'easy' ? 'easy' : chosen === 'hard' ? 'hard' : 'medium';
      await startTowersGame(diff, pickerMsg);
    });

    lvlCollector.on('end', async (_, reason) => {
      if (reason === 'time') {
        await pickerMsg.edit({ components: [] }).catch(() => {});
      }
    });
  },
};

export const rpsCommand: CommandModule = {
  data: new SlashCommandBuilder()
    .setName('rps')
    .setDescription('Play Rock-Paper-Scissors vs the House (1.96x)')
    .addNumberOption((o) => o.setName('bet').setDescription('Bet in Chips').setRequired(true).setMinValue(1))
    .addStringOption((o) =>
      o
        .setName('move')
        .setDescription('Your move')
        .setRequired(true)
        .addChoices({ name: 'Rock', value: 'rock' }, { name: 'Paper', value: 'paper' }, { name: 'Scissors', value: 'scissors' }),
    ),
  async execute(interaction, ctx) {
    const disabled = checkGameAllowed(ctx, 'rps');
    if (disabled) {
      await interaction.reply({ content: disabled, ephemeral: true });
      return;
    }
    const betCents = parseAmountCents(interaction.options.getNumber('bet', true));
    const move = interaction.options.getString('move', true) as 'rock' | 'paper' | 'scissors';
    const err = validateBetInput(betCents);
    if (err || !betCents) {
      await interaction.reply({ content: err ?? 'Invalid bet.', ephemeral: true });
      return;
    }

    await ctx.db.withUserLock(interaction.user.id, async () => {
      let placed;
      try {
        placed = ctx.db.placeBetAtomic(interaction.user.id, interaction.user.username, betCents);
      } catch (e) {
        await interaction.reply({ content: e instanceof Error ? e.message : 'Bet failed.', ephemeral: true });
        return;
      }
      const moves = ['rock', 'paper', 'scissors'] as const;
      const botMove = moves[Math.floor(deriveFloat(placed.serverSeed, placed.clientSeed, placed.nonce, 0) * 3)];
      const tie = move === botMove;
      const won =
        (move === 'rock' && botMove === 'scissors') ||
        (move === 'paper' && botMove === 'rock') ||
        (move === 'scissors' && botMove === 'paper');
      const mult = tie ? 1 : won ? 1.96 : 0;
      const payoutCents = Math.floor(betCents * mult);
      const settled = ctx.db.settleBetAtomic({
        userId: interaction.user.id,
        game: 'rps',
        betCents,
        payoutCents,
        multiplier: mult,
        outcome: tie ? 'push' : won ? 'win' : 'loss',
        clientSeed: placed.clientSeed,
        serverSeed: placed.serverSeed,
        serverSeedHash: placed.serverSeedHash,
        nonce: placed.nonce,
        details: { move, botMove },
      });

      const rpsMsg = await interaction.reply({
        embeds: [
          new EmbedBuilder()
            .setColor(tie ? 0xfbbf24 : won ? 0x22c55e : 0xf43f5e)
            .setTitle(`RPS • ${tie ? 'DRAW' : won ? 'YOU WIN!' : 'HOUSE WINS'}`)
            .setDescription(
              `You: **${move.toUpperCase()}** vs House: **${botMove.toUpperCase()}**\nPayout: **${formatMoney(payoutCents)}** • Balance: **${formatMoney(settled.newBalanceCents)}** • Bet ID: \`${settled.betId}\`${formatRankUnlockNotice(settled.newlyEligibleRanks)}`,
            ),
        ],
        components: getEndGameComponents(settled.newlyEligibleRanks, {
          userId: interaction.user.id,
          game: 'rps',
          betCents,
          params: { move },
        }),
        fetchReply: true,
      });
      scheduleAutoDelete(rpsMsg);
    });
  },
};

export const duelCommand: CommandModule = {
  data: new SlashCommandBuilder()
    .setName('duel')
    .setDescription('Challenge another player to an escrowed PvP Coinflip or Dice duel (2% house rake)')
    .addUserOption((o) => o.setName('opponent').setDescription('Player to challenge').setRequired(true))
    .addNumberOption((o) => o.setName('bet').setDescription('Bet per player (Chips)').setRequired(true).setMinValue(1))
    .addStringOption((o) =>
      o
        .setName('game')
        .setDescription('Duel mode')
        .addChoices({ name: 'Coinflip', value: 'coinflip' }, { name: 'Dice High-Roll', value: 'dice' }),
    ),
  async execute(interaction, ctx) {
    const disabled = checkGameAllowed(ctx, 'duel');
    if (disabled) {
      await interaction.reply({ content: disabled, ephemeral: true });
      return;
    }
    const opponent = interaction.options.getUser('opponent', true);
    const betCents = parseAmountCents(interaction.options.getNumber('bet', true));
    const mode = interaction.options.getString('game') ?? 'coinflip';
    if (opponent.bot || opponent.id === interaction.user.id) {
      await interaction.reply({ content: 'Pick another human player to duel.', ephemeral: true });
      return;
    }
    const err = validateBetInput(betCents);
    if (err || !betCents) {
      await interaction.reply({ content: err ?? 'Invalid bet.', ephemeral: true });
      return;
    }

    const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder().setCustomId(`duel_accept_${interaction.id}`).setLabel(`Accept (${formatMoney(betCents)})`).setStyle(ButtonStyle.Success),
      new ButtonBuilder().setCustomId(`duel_decline_${interaction.id}`).setLabel('Decline').setStyle(ButtonStyle.Danger),
    );

    const msg = await interaction.reply({
      content: `<@${opponent.id}>, <@${interaction.user.id}> challenged you to a **${formatMoney(betCents)} ${mode.toUpperCase()}** PvP duel!`,
      components: [row],
      fetchReply: true,
    });
    scheduleAutoDelete(msg);

    const collector = msg.createMessageComponentCollector({ componentType: ComponentType.Button, time: 30_000 });
    collector.on('collect', async (btn) => {
      if (btn.user.id !== opponent.id) {
        await btn.reply({ content: 'Only the challenged player can respond.', ephemeral: true });
        return;
      }
      collector.stop('responded');
      if (btn.customId.startsWith('duel_decline')) {
        await btn.update({ content: `<@${opponent.id}> declined the duel.`, components: [] });
        return;
      }

      // Lock both users in deterministic ID order to avoid deadlocks
      const [firstId, secondId] = [interaction.user.id, opponent.id].sort();
      let winnerId = interaction.user.id;
      let summary = '';

      try {
        await ctx.db.withUserLock(firstId, async () =>
          ctx.db.withUserLock(secondId, async () => {
            const p1 = ctx.db.placeBetAtomic(interaction.user.id, interaction.user.username, betCents);
            const p2 = ctx.db.placeBetAtomic(opponent.id, opponent.username, betCents);
            const pot = Math.floor(betCents * 2 * 0.98);

            const roll1 = deriveFloat(p1.serverSeed, p1.clientSeed, p1.nonce, 0);
            const roll2 = deriveFloat(p2.serverSeed, p2.clientSeed, p2.nonce, 0);
            winnerId = mode === 'coinflip' ? (roll1 < 0.5 ? interaction.user.id : opponent.id) : roll1 >= roll2 ? interaction.user.id : opponent.id;
            const loserId = winnerId === interaction.user.id ? opponent.id : interaction.user.id;
            const winSeeds = winnerId === interaction.user.id ? p1 : p2;
            const loseSeeds = winnerId === interaction.user.id ? p2 : p1;

            ctx.db.settleBetAtomic({
              userId: winnerId,
              game: 'duel',
              betCents,
              payoutCents: pot,
              multiplier: 1.96,
              outcome: 'win',
              clientSeed: winSeeds.clientSeed,
              serverSeed: winSeeds.serverSeed,
              serverSeedHash: winSeeds.serverSeedHash,
              nonce: winSeeds.nonce,
            });
            ctx.db.settleBetAtomic({
              userId: loserId,
              game: 'duel',
              betCents,
              payoutCents: 0,
              multiplier: 0,
              outcome: 'loss',
              clientSeed: loseSeeds.clientSeed,
              serverSeed: loseSeeds.serverSeed,
              serverSeedHash: loseSeeds.serverSeedHash,
              nonce: loseSeeds.nonce,
            });

            summary =
              mode === 'coinflip'
                ? `PvP Coinflip finished! <@${winnerId}> won **${formatMoney(pot)}**!`
                : `PvP Dice Roll-off: <@${interaction.user.id}> rolled **${(roll1 * 100).toFixed(2)}** vs <@${opponent.id}> rolled **${(roll2 * 100).toFixed(2)}** → <@${winnerId}> wins **${formatMoney(pot)}**!`;
          }),
        );
        await btn.update({ content: summary, components: [] });
      } catch (e) {
        await btn.update({ content: `Duel cancelled: ${e instanceof Error ? e.message : 'Balance error'}`, components: [] });
      }
    });

    collector.on('end', async (_, reason) => {
      if (reason === 'time') {
        await msg.edit({ content: 'Duel challenge expired.', components: [] });
      }
    });
  },
};

interface JackpotState {
  active: boolean;
  endsAt: number;
  entries: Map<string, number>;
}
const jackpotState: JackpotState = { active: false, endsAt: 0, entries: new Map() };

export const jackpotCommand: CommandModule = {
  data: new SlashCommandBuilder()
    .setName('jackpot')
    .setDescription('Join or view the live community Jackpot pot')
    .addNumberOption((o) => o.setName('bet').setDescription('Amount in Chips to enter pot').setMinValue(1)),
  async execute(interaction, ctx) {
    const disabled = checkGameAllowed(ctx, 'jackpot');
    if (disabled) {
      await interaction.reply({ content: disabled, ephemeral: true });
      return;
    }
    const rawBet = interaction.options.getNumber('bet');
    if (rawBet === null) {
      const total = Array.from(jackpotState.entries.values()).reduce((a, b) => a + b, 0);
      await interaction.reply({
        ephemeral: true,
        content: jackpotState.active
          ? `Active Jackpot: **${formatMoney(total)}** (${jackpotState.entries.size} players) • Draws <t:${Math.floor(jackpotState.endsAt / 1000)}:R>`
          : 'No active jackpot right now. Run `/jackpot bet:5` to start a 45-second round!',
      });
      return;
    }

    const betCents = parseAmountCents(rawBet);
    const err = validateBetInput(betCents);
    if (err || !betCents) {
      await interaction.reply({ content: err ?? 'Invalid bet.', ephemeral: true });
      return;
    }

    let placed!: ReturnType<typeof ctx.db.placeBetAtomic>;
    try {
      placed = await ctx.db.withUserLock(interaction.user.id, async () =>
        ctx.db.placeBetAtomic(interaction.user.id, interaction.user.username, betCents),
      );
    } catch (e) {
      await interaction.reply({ content: e instanceof Error ? e.message : 'Bet failed.', ephemeral: true });
      return;
    }

    jackpotState.entries.set(interaction.user.id, (jackpotState.entries.get(interaction.user.id) ?? 0) + betCents);
    const startingNew = !jackpotState.active;
    if (startingNew) {
      jackpotState.active = true;
      jackpotState.endsAt = Date.now() + 45_000;
      const channel = interaction.channel;
      setTimeout(async () => {
        const entries = Array.from(jackpotState.entries.entries());
        jackpotState.entries.clear();
        jackpotState.active = false;
        const totalPot = entries.reduce((s, [, c]) => s + c, 0);
        if (entries.length === 0 || totalPot === 0) return;
        const payout = Math.floor(totalPot * 0.96);
        let pick = Math.random() * totalPot;
        let winnerId = entries[0][0];
        for (const [uid, amt] of entries) {
          pick -= amt;
          if (pick <= 0) {
            winnerId = uid;
            break;
          }
        }
        ctx.db.adjustBalance(winnerId, payout, 'rain', 'Community Jackpot Winner');
        if (channel && 'send' in channel) {
          await (channel as any).send(`**JACKPOT WINNER:** <@${winnerId}> took the **${formatMoney(payout)}** pot!`);
        }
      }, 45_000);
    }

    // Record bet entry cleanly
    ctx.db.settleBetAtomic({
      userId: interaction.user.id,
      game: 'jackpot',
      betCents,
      payoutCents: 0,
      multiplier: 0,
      outcome: 'push',
      clientSeed: placed.clientSeed,
      serverSeed: placed.serverSeed,
      serverSeedHash: placed.serverSeedHash,
      nonce: placed.nonce,
    });

    const total = Array.from(jackpotState.entries.values()).reduce((a, b) => a + b, 0);
    const jpMsg = await interaction.reply({
      content: `<@${interaction.user.id}> added **${formatMoney(betCents)}** to the Jackpot! Pot is now **${formatMoney(total)}** • Drawing <t:${Math.floor(jackpotState.endsAt / 1000)}:R>!`,
      fetchReply: true,
    });
    scheduleAutoDelete(jpMsg);
  },
};

export const interactiveGameCommands: CommandModule[] = [
  blackjackCommand,
  minesCommand,
  crashCommand,
  hiloCommand,
  towersCommand,
  rpsCommand,
  duelCommand,
  jackpotCommand,
];
