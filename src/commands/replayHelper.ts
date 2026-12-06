import crypto from 'node:crypto';
import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonInteraction,
  ButtonStyle,
  type InteractionReplyOptions,
  type Message,
} from 'discord.js';
import { config, formatMoney, type RankTier } from '../config.js';
import { validateBetInput, type BotContext, type CommandModule } from '../types.js';
import { decorateEmbedPayload } from '../utils/embedDecorator.js';
import { buildRankClaimRows } from './rankHelper.js';

export interface ReplaySpec {
  userId: string;
  game: string;
  betCents: number;
  params?: Record<string, string | number>;
}

const replayCache = new Map<string, ReplaySpec>();
const MAX_REPLAY_ENTRIES = 2000;

function storeReplaySpec(spec: ReplaySpec): string {
  const token = crypto.randomBytes(4).toString('hex');
  if (replayCache.size >= MAX_REPLAY_ENTRIES) {
    const oldestKey = replayCache.keys().next().value;
    if (oldestKey) replayCache.delete(oldestKey);
  }
  replayCache.set(token, spec);
  return token;
}

export function buildGameEndComponents(
  unclaimedRanks: RankTier[],
  replay?: ReplaySpec,
): ActionRowBuilder<ButtonBuilder>[] {
  const rows: ActionRowBuilder<ButtonBuilder>[] = [];

  if (replay) {
    const token = storeReplaySpec(replay);
    const doubleBetCents = replay.betCents * 2;
    const replayRow = new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder()
        .setCustomId(`rp:${token}:1`)
        .setLabel(`Play Again (${formatMoney(replay.betCents)})`)
        .setStyle(ButtonStyle.Primary),
      new ButtonBuilder()
        .setCustomId(`rp:${token}:2`)
        .setLabel(`2x Bet (${formatMoney(doubleBetCents)})`)
        .setStyle(ButtonStyle.Secondary)
        .setDisabled(doubleBetCents > config.maxBetCents),
    );
    rows.push(replayRow);
  }

  const rankRows = buildRankClaimRows(unclaimedRanks, replay?.userId ?? '');
  for (const r of rankRows) {
    if (rows.length < 5) rows.push(r);
  }
  return rows;
}

export async function handleReplayButton(
  interaction: ButtonInteraction,
  ctx: BotContext,
  commandMap: Map<string, CommandModule>,
): Promise<void> {
  const [, token, factorStr] = interaction.customId.split(':');
  const spec = replayCache.get(token);
  if (!spec) {
    await interaction.reply({ content: 'This replay button expired. Run the game command again!', ephemeral: true });
    return;
  }
  if (interaction.user.id !== spec.userId) {
    await interaction.reply({ content: 'Only the original player can use these Play Again buttons.', ephemeral: true });
    return;
  }

  const factor = factorStr === '2' ? 2 : 1;
  const nextBetCents = spec.betCents * factor;
  const betErr = validateBetInput(nextBetCents);
  if (betErr) {
    await interaction.reply({ content: betErr, ephemeral: true });
    return;
  }

  const cmd = commandMap.get(spec.game);
  if (!cmd) {
    await interaction.reply({ content: `Unknown game \`${spec.game}\`.`, ephemeral: true });
    return;
  }

  let deferred = false;
  let replied = false;

  const stripEphemeral = (payload: string | InteractionReplyOptions) => {
    if (typeof payload === 'string') return { content: payload };
    const { ephemeral: _e, flags: _f, fetchReply: _fr, ...rest } = payload as InteractionReplyOptions & { flags?: unknown };
    return rest;
  };

  const replayInteraction: any = {
    id: interaction.id,
    commandName: spec.game,
    user: interaction.user,
    member: interaction.member,
    memberPermissions: interaction.memberPermissions,
    guild: interaction.guild,
    channel: interaction.channel,
    get deferred() {
      return deferred;
    },
    get replied() {
      return replied;
    },
    isRepliable: () => true,
    options: {
      getString: (name: string) => {
        const val = spec.params?.[name];
        return typeof val === 'string' ? val : null;
      },
      getNumber: (name: string) => {
        if (name === 'bet') return nextBetCents;
        const val = spec.params?.[name];
        return typeof val === 'number' ? val : null;
      },
      getInteger: (name: string) => {
        const val = spec.params?.[name];
        return typeof val === 'number' ? Math.trunc(val) : null;
      },
      getBoolean: () => null,
      getUser: () => null,
      getRole: () => null,
      getSubcommand: () => '',
    },
    reply: async (payload: string | InteractionReplyOptions) => {
      replied = true;
      const clean = decorateEmbedPayload(stripEphemeral(payload));
      const res = await interaction.reply({ ...clean, fetchReply: true } as any);
      return res as unknown as Message;
    },
    deferReply: async (opts?: { ephemeral?: boolean }) => {
      deferred = true;
      return await interaction.deferReply(opts);
    },
    editReply: async (payload: string | InteractionReplyOptions) => {
      return await interaction.editReply(decorateEmbedPayload(stripEphemeral(payload)) as any);
    },
    followUp: async (payload: string | InteractionReplyOptions) => {
      return await interaction.followUp(decorateEmbedPayload(payload) as any);
    },
  };

  await cmd.execute(replayInteraction, ctx);
}
