import 'dotenv/config';
import path from 'node:path';

export interface RankTier {
  id: string;
  name: string;
  wagerRequiredCents: number;
  bonusCents: number;
  rakebackBps: number;
  color: string;
  accentColor: string;
  envRoleKey: string;
}

export const CHIPS_PER_USD = 200; // $0.01 = 2 Chips ($1.00 = 200 Chips)

export const RANK_TIERS: RankTier[] = [
  {
    id: 'bronze',
    name: 'Bronze',
    wagerRequiredCents: 20_000, // $100 (20,000 Chips)
    bonusCents: 500,
    rakebackBps: 100, // 1.0%
    color: '#CD7F32',
    accentColor: '#F59E0B',
    envRoleKey: 'RANK_ROLE_BRONZE',
  },
  {
    id: 'silver',
    name: 'Silver',
    wagerRequiredCents: 100_000, // $500 (100,000 Chips)
    bonusCents: 2_000,
    rakebackBps: 100, // 1.0%
    color: '#CBD5E1',
    accentColor: '#94A3B8',
    envRoleKey: 'RANK_ROLE_SILVER',
  },
  {
    id: 'gold',
    name: 'Gold',
    wagerRequiredCents: 500_000, // $2,500 (500,000 Chips)
    bonusCents: 7_000,
    rakebackBps: 150, // 1.5%
    color: '#FBBF24',
    accentColor: '#FDE047',
    envRoleKey: 'RANK_ROLE_GOLD',
  },
  {
    id: 'platinum',
    name: 'Platinum',
    wagerRequiredCents: 2_000_000, // $10,000 (2,000,000 Chips)
    bonusCents: 20_000,
    rakebackBps: 200, // 2.0%
    color: '#38BDF8',
    accentColor: '#7DD3FC',
    envRoleKey: 'RANK_ROLE_PLATINUM',
  },
  {
    id: 'diamond',
    name: 'Diamond',
    wagerRequiredCents: 10_000_000, // $50,000 (10,000,000 Chips)
    bonusCents: 70_000,
    rakebackBps: 300, // 3.0%
    color: '#818CF8',
    accentColor: '#A5B4FC',
    envRoleKey: 'RANK_ROLE_DIAMOND',
  },
  {
    id: 'ruby',
    name: 'Ruby',
    wagerRequiredCents: 30_000_000, // $150,000 (30,000,000 Chips)
    bonusCents: 200_000,
    rakebackBps: 400, // 4.0%
    color: '#F43F5E',
    accentColor: '#FB7185',
    envRoleKey: 'RANK_ROLE_RUBY',
  },
  {
    id: 'obsidian',
    name: 'Obsidian',
    wagerRequiredCents: 100_000_000, // $500,000 (100,000,000 Chips)
    bonusCents: 600_000,
    rakebackBps: 500, // 5.0%
    color: '#A855F7',
    accentColor: '#D8B4FE',
    envRoleKey: 'RANK_ROLE_OBSIDIAN',
  },
];

export interface CoinMeta {
  code: string;
  symbol: string;
  network: string;
  name: string;
  color: string;
  decimals: number;
  coingeckoId: string;
  addressRegex: RegExp;
}

export const COIN_CATALOG: Record<string, CoinMeta> = {
  ltc: {
    code: 'ltc',
    symbol: 'LTC',
    network: 'Litecoin',
    name: 'Litecoin',
    color: '#345D9D',
    decimals: 8,
    coingeckoId: 'litecoin',
    addressRegex: /^(ltc1[a-z0-9]{39,59}|[LM3][a-km-zA-HJ-NP-Z1-9]{26,33})$/,
  },
  trx: {
    code: 'trx',
    symbol: 'TRX',
    network: 'TRON',
    name: 'TRON',
    color: '#EF0027',
    decimals: 6,
    coingeckoId: 'tron',
    addressRegex: /^T[A-Za-z1-9]{33}$/,
  },
  'usdt@trx': {
    code: 'usdt@trx',
    symbol: 'USDT',
    network: 'TRC-20',
    name: 'Tether (TRC-20)',
    color: '#26A17B',
    decimals: 6,
    coingeckoId: 'tether',
    addressRegex: /^T[A-Za-z1-9]{33}$/,
  },
  'usdt@bnb': {
    code: 'usdt@bnb',
    symbol: 'USDT',
    network: 'BEP-20',
    name: 'Tether (BEP-20)',
    color: '#26A17B',
    decimals: 18,
    coingeckoId: 'tether',
    addressRegex: /^0x[a-fA-F0-9]{40}$/,
  },
  'usdt@ton': {
    code: 'usdt@ton',
    symbol: 'USDT',
    network: 'TON',
    name: 'Tether (TON)',
    color: '#0098EA',
    decimals: 6,
    coingeckoId: 'tether',
    addressRegex: /^[EUk0][Qqf][A-Za-z0-9_-]{46}$/,
  },
  doge: {
    code: 'doge',
    symbol: 'DOGE',
    network: 'Dogecoin',
    name: 'Dogecoin',
    color: '#C2A633',
    decimals: 8,
    coingeckoId: 'dogecoin',
    addressRegex: /^D{1}[5-9A-HJ-NP-U]{1}[1-9A-HJ-NP-Za-km-z]{32}$/,
  },
  btc: {
    code: 'btc',
    symbol: 'BTC',
    network: 'Bitcoin',
    name: 'Bitcoin',
    color: '#F7931A',
    decimals: 8,
    coingeckoId: 'bitcoin',
    addressRegex: /^(bc1[a-z0-9]{39,59}|[13][a-km-zA-HJ-NP-Z1-9]{25,34})$/,
  },
  eth: {
    code: 'eth',
    symbol: 'ETH',
    network: 'Ethereum',
    name: 'Ethereum',
    color: '#627EEA',
    decimals: 18,
    coingeckoId: 'ethereum',
    addressRegex: /^0x[a-fA-F0-9]{40}$/,
  },
  bnb: {
    code: 'bnb',
    symbol: 'BNB',
    network: 'BSC',
    name: 'BNB Smart Chain',
    color: '#F3BA2F',
    decimals: 18,
    coingeckoId: 'binancecoin',
    addressRegex: /^0x[a-fA-F0-9]{40}$/,
  },
  gram: {
    code: 'gram',
    symbol: 'TON',
    network: 'TON',
    name: 'Toncoin',
    color: '#0098EA',
    decimals: 9,
    coingeckoId: 'the-open-network',
    addressRegex: /^[EUk0][Qqf][A-Za-z0-9_-]{46}$/,
  },
};

function usdEnvToChips(raw: string | undefined, fallbackUsd: number): number {
  const n = Number(raw);
  const usd = Number.isFinite(n) && n >= 0 ? n : fallbackUsd;
  return Math.max(1, Math.round(usd * CHIPS_PER_USD));
}

function normalizeWebhookBaseUrl(): string {
  const raw =
    process.env.PUBLIC_WEBHOOK_BASE_URL?.trim() ||
    (process.env.RAILWAY_PUBLIC_DOMAIN ? `https://${process.env.RAILWAY_PUBLIC_DOMAIN.trim()}` : 'http://localhost:8787');
  const withScheme = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
  return withScheme.replace(/\/+$/, '');
}

function resolveDbPath(): string {
  const volumePath = process.env.RAILWAY_VOLUME_MOUNT_PATH?.trim();
  const envDbPath = process.env.DB_PATH?.trim();
  if (volumePath) {
    // If a Railway Volume is attached, always store SQLite inside it unless DB_PATH already points inside it
    if (!envDbPath || envDbPath.startsWith('./') || !envDbPath.startsWith(volumePath)) {
      return path.join(volumePath, 'casino.sqlite');
    }
    return envDbPath;
  }
  return envDbPath || './data/casino.sqlite';
}

export const config = {
  discordToken: process.env.DISCORD_TOKEN ?? '',
  discordClientId: process.env.DISCORD_CLIENT_ID ?? '',
  discordGuildId: process.env.DISCORD_GUILD_ID ?? '',
  ownerIds: (process.env.OWNER_IDS ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),
  adminRoleId: process.env.ADMIN_ROLE_ID ?? '',
  dbPath: resolveDbPath(),
  backupChannelId: (process.env.BACKUP_CHANNEL_ID ?? '').trim(),
  webhookHost: process.env.WEBHOOK_HOST ?? '0.0.0.0',
  webhookPort: Number(process.env.PORT ?? process.env.WEBHOOK_PORT ?? 8787),
  publicWebhookBaseUrl: normalizeWebhookBaseUrl(),
  autoDeployCommands: (process.env.AUTO_DEPLOY_COMMANDS ?? 'true').toLowerCase() === 'true',
  apironeSandbox: (process.env.APIRONE_SANDBOX ?? 'true').toLowerCase() === 'true',
  apironeAccountId: process.env.APIRONE_ACCOUNT_ID ?? '',
  apironeTransferKey: process.env.APIRONE_TRANSFER_KEY ?? '',
  apironeCallbackSecret: process.env.APIRONE_CALLBACK_SECRET ?? 'dev-callback-secret',
  supportedCoins: (process.env.APIRONE_SUPPORTED_COINS ?? 'ltc,trx,usdt@trx,usdt@bnb,usdt@ton,doge,btc,eth')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter((c) => c in COIN_CATALOG),
  minBetCents: usdEnvToChips(process.env.MIN_BET_USD, 0.005), // 1 Chip ($0.005)
  maxBetCents: usdEnvToChips(process.env.MAX_BET_USD, 2500), // 500,000 Chips ($2,500)
  minDepositCents: usdEnvToChips(process.env.MIN_DEPOSIT_USD, 1), // 200 Chips ($1.00)
  minWithdrawCents: usdEnvToChips(process.env.MIN_WITHDRAW_USD, 2), // 400 Chips ($2.00)
  autoWithdrawMaxCents: usdEnvToChips(process.env.AUTO_WITHDRAW_MAX_USD, 50), // 10,000 Chips ($50)
  userDailyWithdrawLimitCents: usdEnvToChips(process.env.USER_DAILY_WITHDRAW_LIMIT_USD, 500),
  globalDailyWithdrawLimitCents: usdEnvToChips(process.env.GLOBAL_DAILY_WITHDRAW_LIMIT_USD, 5000),
  playthroughMultiplier: Math.max(0, Number(process.env.PLAYTHROUGH_MULTIPLIER ?? 10) || 10),
  rankRoleIds: Object.fromEntries(
    RANK_TIERS.map((t) => [t.id, process.env[t.envRoleKey] ?? '']),
  ) as Record<string, string>,
};

export function chipsToUsd(chips: number): number {
  return chips / CHIPS_PER_USD;
}

export function usdToChips(usd: number): number {
  return Math.round(usd * CHIPS_PER_USD);
}

export function formatUsd(usd: number): string {
  const sign = usd < 0 ? '-' : '';
  return `${sign}$${Math.abs(usd).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function formatUsdCents(usdCents: number): string {
  return formatUsd(usdCents / 100);
}

export function formatChips(chips: number): string {
  const sign = chips < 0 ? '-' : '';
  return `${sign}${Math.abs(Math.round(chips)).toLocaleString('en-US')} Chips`;
}

export function formatMoney(chips: number): string {
  return formatChips(chips);
}

export function parseAmountCents(input: number): number | null {
  if (!Number.isFinite(input) || input <= 0) return null;
  const chips = Math.round(input);
  return chips > 0 ? chips : null;
}

export function parseUsdToChips(usdInput: number): number | null {
  if (!Number.isFinite(usdInput) || usdInput <= 0) return null;
  const chips = Math.round(usdInput * CHIPS_PER_USD);
  return chips > 0 ? chips : null;
}
