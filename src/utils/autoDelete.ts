import type { Message } from 'discord.js';

export const ONE_HOUR_MS = 60 * 60 * 1000;

export function scheduleAutoDelete(
  target: Message | { delete?: () => Promise<unknown> } | null | undefined,
  delayMs: number = ONE_HOUR_MS,
): void {
  if (!target || typeof target.delete !== 'function') return;
  const timer = setTimeout(() => {
    void target.delete?.().catch(() => {});
  }, delayMs);
  if (typeof timer.unref === 'function') {
    timer.unref();
  }
}
