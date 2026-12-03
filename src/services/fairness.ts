import crypto from 'node:crypto';

export function hmacSha256Hex(serverSeed: string, message: string): string {
  return crypto.createHmac('sha256', serverSeed).update(message).digest('hex');
}

/**
 * Generates a deterministic uniform float in [0, 1) from HMAC-SHA256(serverSeed, `${clientSeed}:${nonce}:${cursor}`).
 */
export function deriveFloat(serverSeed: string, clientSeed: string, nonce: number, cursor = 0): number {
  const digest = hmacSha256Hex(serverSeed, `${clientSeed}:${nonce}:${cursor}`);
  // Use first 52 bits (13 hex chars) for full IEEE-754 mantissa precision
  const slice = digest.slice(0, 13);
  const intVal = parseInt(slice, 16);
  return intVal / 0x10000000000000;
}

export function deriveFloats(serverSeed: string, clientSeed: string, nonce: number, count: number): number[] {
  const out: number[] = [];
  for (let i = 0; i < count; i++) {
    out.push(deriveFloat(serverSeed, clientSeed, nonce, i));
  }
  return out;
}

export function deriveInt(serverSeed: string, clientSeed: string, nonce: number, maxExclusive: number, cursor = 0): number {
  return Math.floor(deriveFloat(serverSeed, clientSeed, nonce, cursor) * maxExclusive);
}

/**
 * Fisher-Yates deterministic shuffle using provably fair cursor floats.
 */
export function fairShuffle<T>(items: readonly T[], serverSeed: string, clientSeed: string, nonce: number, cursorOffset = 0): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = deriveInt(serverSeed, clientSeed, nonce, i + 1, cursorOffset + (arr.length - 1 - i));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}
