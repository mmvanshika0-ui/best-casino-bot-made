import type { RankTier } from '../config.js';
import type { BotContext } from '../types.js';
import { buildGameEndComponents, type ReplaySpec } from './replayHelper.js';

export function checkGameAllowed(ctx: BotContext, game: string): string | null {
  if (!ctx.db.isGameEnabled(game)) {
    return `The game **${game}** is currently disabled by admins.`;
  }
  return null;
}

export function formatRankUnlockNotice(ranks: RankTier[]): string {
  if (ranks.length === 0) return '';
  const names = ranks.map((r) => `**${r.name}**`).join(', ');
  return `\n**Rank Unlocked!** You reached ${names} — click the button below to claim your bonus & Discord role!`;
}

export function getRankClaimComponents(ranks: RankTier[], userId: string, replay?: ReplaySpec) {
  return buildGameEndComponents(ranks, replay ?? { userId, game: 'slots', betCents: 0 });
}

export function getEndGameComponents(ranks: RankTier[], replay: ReplaySpec) {
  return buildGameEndComponents(ranks, replay);
}
