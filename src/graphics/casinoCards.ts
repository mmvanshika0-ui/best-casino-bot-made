import fs from 'node:fs';
import path from 'node:path';
import QRCode from 'qrcode';
import { chipsToUsd, formatChips, formatMoney, formatUsd, formatUsdCents, RANK_TIERS, type RankTier } from '../config.js';
import type { HouseCoinBalance } from '../services/apirone.js';
import {
  drawPlayingCard,
  escapeXml,
  footerBar,
  headerBar,
  renderSvgFramesToGif,
  renderSvgToPng,
  svgShell,
} from './renderer.js';

const ASSET_FILES: Record<string, string> = {
  '777': 'slot_777.jpg',
  DIA: 'slot_dia.jpg',
  CRN: 'slot_crn.jpg',
  BEL: 'slot_bel.jpg',
  STR: 'slot_str.jpg',
  CHR: 'slot_chr.jpg',
  COIN_HEADS: 'coin_heads.jpg',
  COIN_TAILS: 'coin_tails.jpg',
  CHIP_ICON: 'chip.png',
  BOMB: 'bomb.png',
};

const COIN_ICON_FILE: Record<string, string> = {
  ltc: 'ltc.png',
  trx: 'trx.png',
  'usdt@trx': 'usdt.png',
  'usdt@bnb': 'usdt.png',
  'usdt@ton': 'usdt.png',
  doge: 'doge.png',
  btc: 'btc.png',
  eth: 'eth.png',
  bnb: 'bnb.png',
  gram: 'ton.png',
};

export function getCoinIconBuffer(coinCode: string): Buffer | null {
  const file = COIN_ICON_FILE[coinCode.toLowerCase()];
  if (!file) return null;
  const candidates = [
    path.resolve(process.cwd(), 'assets', 'coins', file),
    path.resolve(import.meta.dirname, '..', '..', 'assets', 'coins', file),
  ];
  for (const p of candidates) {
    if (fs.existsSync(p)) return fs.readFileSync(p);
  }
  return null;
}

function getCoinIconUri(coinCode: string): string | null {
  const key = `COIN_${coinCode.toLowerCase()}`;
  const cached = assetUriCache.get(key);
  if (cached) return cached;
  const buf = getCoinIconBuffer(coinCode);
  if (!buf) return null;
  const uri = `data:image/png;base64,${buf.toString('base64')}`;
  assetUriCache.set(key, uri);
  return uri;
}

const assetUriCache = new Map<string, string>();
let cachedDividerLinePng: Buffer | null = null;

export function getDividerLinePng(): Buffer {
  if (cachedDividerLinePng) return cachedDividerLinePng;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="4" viewBox="0 0 800 4">
    <defs>
      <linearGradient id="lineGrad" x1="0%" y1="0%" x2="100%" y2="0%">
        <stop offset="0%" stop-color="#334155" stop-opacity="0.35"/>
        <stop offset="50%" stop-color="#A855F7" stop-opacity="0.85"/>
        <stop offset="100%" stop-color="#334155" stop-opacity="0.35"/>
      </linearGradient>
    </defs>
    <rect x="0" y="1" width="800" height="2" rx="1" fill="url(#lineGrad)"/>
  </svg>`;
  cachedDividerLinePng = renderSvgToPng(svg, 800);
  return cachedDividerLinePng;
}

export function renderTipCardImage(params: {
  senderName: string;
  recipientName: string;
  amountCents: number;
  senderAvatarUri?: string | null;
  recipientAvatarUri?: string | null;
  timestampLabel?: string;
}): Buffer {
  const width = 760;
  const height = 248;
  const chipsStr = formatChips(params.amountCents);
  const usdStr = `(${formatUsd(chipsToUsd(params.amountCents))} USD)`;
  const dateText =
    params.timestampLabel ??
    new Date().toLocaleString('en-GB', {
      hour: '2-digit',
      minute: '2-digit',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
      hour12: false,
      timeZone: 'UTC',
    });

  const senderInitial = (params.senderName.trim()[0] ?? 'S').toUpperCase();
  const recipientInitial = (params.recipientName.trim()[0] ?? 'R').toUpperCase();

  const renderPfp = (cx: number, cy: number, r: number, uri: string | null | undefined, initial: string, clipId: string) => {
    if (uri) {
      return {
        clip: `<clipPath id="${clipId}"><circle cx="${cx}" cy="${cy}" r="${r}"/></clipPath>`,
        svg: `
          <circle cx="${cx}" cy="${cy}" r="${r + 3}" fill="#A855F7" fill-opacity="0.22" stroke="#C084FC" stroke-width="2.4"/>
          <image href="${uri}" x="${cx - r}" y="${cy - r}" width="${r * 2}" height="${r * 2}" clip-path="url(#${clipId})" preserveAspectRatio="xMidYMid slice"/>
        `,
      };
    }
    return {
      clip: '',
      svg: `
        <circle cx="${cx}" cy="${cy}" r="${r}" fill="#2E1065" stroke="#C084FC" stroke-width="2.4"/>
        <text x="${cx}" y="${cy + 12}" text-anchor="middle" fill="#FAF5FF" font-size="34" font-weight="900" font-family="DejaVu Sans, Segoe UI, Arial, sans-serif">${escapeXml(initial)}</text>
      `,
    };
  };

  const leftPfp = renderPfp(172, 118, 46, params.senderAvatarUri, senderInitial, 'tipSenderClip');
  const rightPfp = renderPfp(588, 118, 46, params.recipientAvatarUri, recipientInitial, 'tipRecipientClip');
  const sName = params.senderName.length > 18 ? `${params.senderName.slice(0, 17)}…` : params.senderName;
  const rName = params.recipientName.length > 18 ? `${params.recipientName.slice(0, 17)}…` : params.recipientName;

  const body = `
    <defs>${leftPfp.clip}${rightPfp.clip}</defs>
    <text x="${width / 2}" y="38" text-anchor="middle" fill="#9CA3AF" font-size="14" font-weight="600" font-family="DejaVu Sans, Segoe UI, Arial, sans-serif">HOKAS BET  |  ${escapeXml(dateText)}</text>

    ${leftPfp.svg}
    <text x="172" y="196" text-anchor="middle" fill="#FAF5FF" font-size="20" font-weight="800" font-family="DejaVu Sans, Segoe UI, Arial, sans-serif">${escapeXml(sName)}</text>

    ${rightPfp.svg}
    <text x="588" y="196" text-anchor="middle" fill="#FAF5FF" font-size="20" font-weight="800" font-family="DejaVu Sans, Segoe UI, Arial, sans-serif">${escapeXml(rName)}</text>

    <text x="${width / 2}" y="94" text-anchor="middle" fill="#FAF5FF" font-size="28" font-weight="900" font-family="DejaVu Sans, Segoe UI, Arial, sans-serif">${escapeXml(chipsStr)}</text>
    <!-- Green transfer arrow -->
    <polygon points="274,116 446,116 446,102 486,123 446,144 446,130 274,130" fill="#22C55E"/>
    <text x="${width / 2}" y="170" text-anchor="middle" fill="#94A3B8" font-size="17" font-weight="600" font-family="DejaVu Sans, Segoe UI, Arial, sans-serif">${escapeXml(usdStr)}</text>
  `;

  return renderSvgToPng(svgShell(width, height, '#22C55E', body), width);
}

function getSlotIconUri(key: string): string | null {
  const cached = assetUriCache.get(key);
  if (cached) return cached;
  const file = ASSET_FILES[key];
  if (!file) return null;

  const candidates = [
    path.resolve(process.cwd(), 'assets', file),
    path.resolve(import.meta.dirname, '..', '..', 'assets', file),
  ];
  for (const p of candidates) {
    if (fs.existsSync(p)) {
      const mime = file.endsWith('.png') ? 'image/png' : 'image/jpeg';
      const uri = `data:${mime};base64,${fs.readFileSync(p).toString('base64')}`;
      assetUriCache.set(key, uri);
      return uri;
    }
  }
  return null;
}

export function renderDepositInvoiceCardImage(params: {
  coinSymbol: string;
  coinNetwork: string;
  coinColor: string;
  cryptoAmount: string;
  amountChips: number;
  invoiceId: string;
  address: string;
}): Buffer {
  const width = 820;
  const height = 304;
  const usdStr = formatUsd(chipsToUsd(params.amountChips));
  const chipsStr = formatChips(params.amountChips);
  const shortAddr =
    params.address.length > 46 ? `${params.address.slice(0, 22)}...${params.address.slice(-20)}` : params.address;

  const body = `
    ${headerBar(width, `VIP CRYPTO CASHIER • ${params.coinSymbol}`, `${params.coinNetwork} • Auto-Credit On Confirmation`, '0% DEPOSIT FEE', params.coinColor)}

    <!-- Send Box -->
    <rect x="36" y="106" width="364" height="106" rx="16" fill="#120724" stroke="${params.coinColor}" stroke-opacity="0.7" stroke-width="2"/>
    <circle cx="74" cy="159" r="22" fill="${params.coinColor}" fill-opacity="0.22" stroke="${params.coinColor}" stroke-width="2"/>
    <text x="74" y="165" text-anchor="middle" fill="#FAF5FF" font-size="13" font-weight="900" font-family="DejaVu Sans, Segoe UI, Arial, sans-serif">${escapeXml(params.coinSymbol)}</text>
    <text x="110" y="138" fill="#C4B5FD" font-size="12" font-weight="800" letter-spacing="1" font-family="DejaVu Sans, Segoe UI, Arial, sans-serif">SEND EXACT AMOUNT</text>
    <text x="110" y="172" fill="#FAF5FF" font-size="24" font-weight="900" font-family="DejaVu Sans, Segoe UI, Arial, sans-serif">${escapeXml(params.cryptoAmount)} ${escapeXml(params.coinSymbol)}</text>
    <text x="110" y="196" fill="#94A3B8" font-size="13" font-weight="700" font-family="DejaVu Sans, Segoe UI, Arial, sans-serif">≈ ${escapeXml(usdStr)} USD</text>

    <!-- Receive Chips Box -->
    <rect x="420" y="106" width="364" height="106" rx="16" fill="#120724" stroke="#22C55E" stroke-opacity="0.7" stroke-width="2"/>
    <text x="444" y="138" fill="#C4B5FD" font-size="12" font-weight="800" letter-spacing="1" font-family="DejaVu Sans, Segoe UI, Arial, sans-serif">YOU RECEIVE</text>
    <text x="444" y="175" fill="#22C55E" font-size="28" font-weight="900" font-family="DejaVu Sans, Segoe UI, Arial, sans-serif">+${escapeXml(chipsStr)}</text>
    <text x="444" y="198" fill="#94A3B8" font-size="13" font-weight="700" font-family="DejaVu Sans, Segoe UI, Arial, sans-serif">Rate: $0.01 = 2 Chips • 10x Wager</text>

    <!-- Address Pill -->
    <rect x="36" y="226" width="748" height="44" rx="12" fill="#0B0418" stroke="#2E1065" stroke-width="1.5"/>
    <text x="54" y="253" fill="#A855F7" font-size="12" font-weight="800" font-family="DejaVu Sans, Segoe UI, Arial, sans-serif">ADDRESS</text>
    <text x="132" y="253" fill="#E2E8F0" font-size="14" font-weight="700" font-family="DejaVu Sans Mono, Consolas, monospace">${escapeXml(shortAddr)}</text>
    <text x="${width - 52}" y="253" text-anchor="end" fill="#9CA3AF" font-size="12" font-weight="700" font-family="DejaVu Sans Mono, Consolas, monospace">ID: ${escapeXml(params.invoiceId)}</text>
  `;

  return renderSvgToPng(svgShell(width, height, params.coinColor, body), width);
}

export async function renderDepositQrCardImage(params: {
  coinCode: string;
  coinSymbol: string;
  coinNetwork: string;
  coinColor: string;
  cryptoAmount: string;
  amountChips: number;
  invoiceId: string;
  address: string;
}): Promise<Buffer> {
  const width = 820;
  const height = 350;
  const usdStr = formatUsd(chipsToUsd(params.amountChips));
  const chipsStr = formatChips(params.amountChips);
  const coinUri = getCoinIconUri(params.coinCode);

  const qrUri = await QRCode.toDataURL(params.address, {
    width: 220,
    margin: 2,
    color: { dark: '#0B0418', light: '#FFFFFF' },
  });

  const coinBadge = coinUri
    ? `<circle cx="326" cy="161" r="28" fill="${params.coinColor}" fill-opacity="0.16" stroke="${params.coinColor}" stroke-opacity="0.65" stroke-width="1.6"/>
       <image href="${coinUri}" x="302" y="137" width="48" height="48" preserveAspectRatio="xMidYMid meet"/>`
    : `<circle cx="326" cy="161" r="25" fill="${params.coinColor}" fill-opacity="0.22" stroke="${params.coinColor}" stroke-width="2"/>
       <text x="326" y="167" text-anchor="middle" fill="#FAF5FF" font-size="14" font-weight="900" font-family="DejaVu Sans, Segoe UI, Arial, sans-serif">${escapeXml(params.coinSymbol)}</text>`;

  const body = `
    ${headerBar(width, `VIP DEPOSIT • ${params.coinSymbol} (${params.coinNetwork})`, `Scan QR Code or copy wallet address below`, 'AUTO-CREDIT', params.coinColor)}

    <!-- White rounded QR Code Container -->
    <rect x="44" y="110" width="212" height="212" rx="18" fill="#FFFFFF" stroke="${params.coinColor}" stroke-width="3"/>
    <image href="${qrUri}" x="52" y="118" width="196" height="196" preserveAspectRatio="xMidYMid meet"/>

    <!-- Right Info Cards -->
    <rect x="280" y="110" width="504" height="102" rx="16" fill="#120724" stroke="${params.coinColor}" stroke-opacity="0.7" stroke-width="1.8"/>
    ${coinBadge}
    <text x="372" y="138" fill="#C4B5FD" font-size="12" font-weight="800" letter-spacing="1" font-family="DejaVu Sans, Segoe UI, Arial, sans-serif">SEND EXACT AMOUNT</text>
    <text x="372" y="170" fill="#FAF5FF" font-size="25" font-weight="900" font-family="DejaVu Sans, Segoe UI, Arial, sans-serif">${escapeXml(params.cryptoAmount)} ${escapeXml(params.coinSymbol)}</text>
    <text x="372" y="196" fill="#94A3B8" font-size="13.5" font-weight="700" font-family="DejaVu Sans, Segoe UI, Arial, sans-serif">≈ ${escapeXml(usdStr)} USD • ${escapeXml(params.coinNetwork)}</text>

    <rect x="280" y="226" width="504" height="96" rx="16" fill="#120724" stroke="#22C55E" stroke-opacity="0.7" stroke-width="1.8"/>
    <text x="304" y="256" fill="#C4B5FD" font-size="12" font-weight="800" letter-spacing="1" font-family="DejaVu Sans, Segoe UI, Arial, sans-serif">CHIPS CREDITED</text>
    <text x="304" y="294" fill="#22C55E" font-size="28" font-weight="900" font-family="DejaVu Sans, Segoe UI, Arial, sans-serif">+${escapeXml(chipsStr)}</text>
    <text x="762" y="264" text-anchor="end" fill="#9CA3AF" font-size="12" font-weight="700" font-family="DejaVu Sans Mono, Consolas, monospace">ID: ${escapeXml(params.invoiceId)}</text>
    <text x="762" y="292" text-anchor="end" fill="#C4B5FD" font-size="12.5" font-weight="700" font-family="DejaVu Sans, Segoe UI, Arial, sans-serif">$0.01 = 2 Chips • 10x Wager</text>
  `;

  return renderSvgToPng(svgShell(width, height, params.coinColor, body), width);
}

export function renderHouseBalanceImage(coins: HouseCoinBalance[], totalUsdCents: number, sandbox: boolean): Buffer {
  const width = 940;
  const cols = 2;
  const rows = Math.max(1, Math.ceil(coins.length / cols));
  const cardH = 92;
  const gap = 14;
  const startY = 178;
  const height = startY + rows * (cardH + gap) + 58;

  const cards = coins
    .map((c, idx) => {
      const col = idx % cols;
      const row = Math.floor(idx / cols);
      const x = 36 + col * 442;
      const y = startY + row * (cardH + gap);
      const statusColor = c.status === 'online' ? '#22C55E' : c.status === 'low' ? '#F59E0B' : '#EF4444';
      const statusLabel = c.status === 'online' ? 'AVAILABLE' : c.status === 'low' ? 'LOW FUNDS' : 'EMPTY';
      const amtStr = c.cryptoAmount >= 100 ? c.cryptoAmount.toFixed(2) : c.cryptoAmount.toFixed(5);
      const coinUri = getCoinIconUri(c.coin);
      const iconSvg = coinUri
        ? `<circle cx="${x + 38}" cy="${y + 46}" r="24" fill="${c.color}" fill-opacity="0.16" stroke="${c.color}" stroke-opacity="0.7" stroke-width="1.6"/>
           <image href="${coinUri}" x="${x + 17}" y="${y + 25}" width="42" height="42" preserveAspectRatio="xMidYMid meet"/>`
        : `<circle cx="${x + 38}" cy="${y + 46}" r="22" fill="${c.color}" fill-opacity="0.2" stroke="${c.color}" stroke-width="2"/>
           <text x="${x + 38}" y="${y + 52}" text-anchor="middle" fill="#F8FAFC" font-size="13" font-weight="800" font-family="Segoe UI, Arial, sans-serif">${escapeXml(c.symbol)}</text>`;

      return `
        <g>
          <rect x="${x}" y="${y}" width="426" height="${cardH}" rx="14" fill="#120724" stroke="#2E1065" stroke-width="1.5"/>
          ${iconSvg}
          <text x="${x + 74}" y="${y + 38}" fill="#F8FAFC" font-size="17" font-weight="700" font-family="DejaVu Sans, Segoe UI, Arial, sans-serif">${escapeXml(c.symbol)} <tspan fill="#A78BFA" font-size="13" font-weight="600">• ${escapeXml(c.network)}</tspan></text>
          <text x="${x + 74}" y="${y + 64}" fill="#94A3B8" font-size="15" font-weight="600" font-family="DejaVu Sans Mono, Consolas, monospace">${escapeXml(amtStr)} ${escapeXml(c.symbol)}</text>
          <text x="${x + 408}" y="${y + 39}" text-anchor="end" fill="#F8FAFC" font-size="18" font-weight="800" font-family="DejaVu Sans, Segoe UI, Arial, sans-serif">${escapeXml(formatUsdCents(c.usdValueCents))}</text>
          <rect x="${x + 318}" y="${y + 52}" width="90" height="22" rx="11" fill="${statusColor}" fill-opacity="0.16" stroke="${statusColor}" stroke-opacity="0.5"/>
          <text x="${x + 363}" y="${y + 67}" text-anchor="middle" fill="${statusColor}" font-size="11" font-weight="700" font-family="DejaVu Sans, Segoe UI, Arial, sans-serif">${statusLabel}</text>
        </g>
      `;
    })
    .join('');

  const body = `
    ${headerBar(width, 'HOUSE LIQUIDITY VAULT', 'Live Apirone balances available for /withdraw', sandbox ? 'SANDBOX MODE' : 'APIRONE LIVE', sandbox ? '#F59E0B' : '#22C55E')}
    <rect x="36" y="106" width="${width - 72}" height="56" rx="14" fill="#120724" stroke="#2E1065" stroke-width="1.5"/>
    <text x="58" y="140" fill="#C4B5FD" font-size="15" font-weight="700" font-family="DejaVu Sans, Segoe UI, Arial, sans-serif">TOTAL WITHDRAWABLE HOUSE FUNDS</text>
    <text x="${width - 58}" y="142" text-anchor="end" fill="#38BDF8" font-size="26" font-weight="800" font-family="DejaVu Sans, Segoe UI, Arial, sans-serif">${escapeXml(formatUsdCents(totalUsdCents))}</text>
    ${cards}
    ${footerBar(width, height, 'Powered by Apirone API v2 • Instant Crypto Liquidity', new Date().toUTCString().slice(0, 25))}
  `;

  return renderSvgToPng(svgShell(width, height, '#A855F7', body));
}

export function renderRankProgressImage(params: {
  username: string;
  wageredCents: number;
  currentRank: RankTier | null;
  nextRank: RankTier | null;
  unclaimedRanks: RankTier[];
}): Buffer {
  const width = 920;
  const height = 430;
  const accent = params.currentRank?.color ?? '#38BDF8';
  const curName = params.currentRank ? params.currentRank.name.toUpperCase() : 'UNRANKED';
  const nextName = params.nextRank ? params.nextRank.name.toUpperCase() : 'MAX RANK';

  const floorCents = params.currentRank?.wagerRequiredCents ?? 0;
  const ceilCents = params.nextRank?.wagerRequiredCents ?? (params.currentRank?.wagerRequiredCents || 1);
  const progress = params.nextRank
    ? Math.max(0, Math.min(1, (params.wageredCents - floorCents) / Math.max(1, ceilCents - floorCents)))
    : 1;
  const pct = (progress * 100).toFixed(1);
  const remainingCents = params.nextRank ? Math.max(0, params.nextRank.wagerRequiredCents - params.wageredCents) : 0;

  const barX = 48;
  const barY = 212;
  const barW = width - 96;
  const fillW = Math.max(12, Math.round(barW * progress));

  // Milestone nodes for all rank tiers along a secondary timeline
  const stepX = (width - 140) / (RANK_TIERS.length - 1);
  const milestones = RANK_TIERS.map((t, i) => {
    const cx = 70 + i * stepX;
    const cy = 315;
    const unlocked = params.wageredCents >= t.wagerRequiredCents;
    return `
      <circle cx="${cx}" cy="${cy}" r="11" fill="${unlocked ? t.color : '#1E293B'}" stroke="${unlocked ? '#F8FAFC' : '#334155'}" stroke-width="2"/>
      <text x="${cx}" y="${cy + 28}" text-anchor="middle" fill="${unlocked ? '#F8FAFC' : '#64748B'}" font-size="12" font-weight="700" font-family="Segoe UI, Arial, sans-serif">${escapeXml(t.name)}</text>
      <text x="${cx}" y="${cy + 44}" text-anchor="middle" fill="#64748B" font-size="10" font-family="Consolas, monospace">${escapeXml(formatMoney(t.wagerRequiredCents).replace('.00', ''))}</text>
    `;
  }).join('');

  const claimReady = params.unclaimedRanks.length > 0;
  const badgeText = claimReady ? `CLAIMABLE: ${params.unclaimedRanks[0].name.toUpperCase()}` : `${pct}% TO ${nextName}`;
  const badgeColor = claimReady ? '#22C55E' : accent;

  const body = `
    ${headerBar(width, `${params.username} • VIP RANK`, 'Wager to unlock automated Discord roles, rakeback & rank bonuses', badgeText, badgeColor)}

    <rect x="36" y="108" width="268" height="72" rx="14" fill="#111A2E" stroke="${accent}" stroke-opacity="0.5"/>
    <text x="56" y="133" fill="#94A3B8" font-size="12" font-weight="700" font-family="Segoe UI, Arial, sans-serif">CURRENT RANK</text>
    <text x="56" y="162" fill="${accent}" font-size="22" font-weight="800" font-family="Segoe UI, Arial, sans-serif">${escapeXml(curName)}</text>

    <rect x="326" y="108" width="268" height="72" rx="14" fill="#111A2E" stroke="#1E293B"/>
    <text x="346" y="133" fill="#94A3B8" font-size="12" font-weight="700" font-family="Segoe UI, Arial, sans-serif">TOTAL WAGERED</text>
    <text x="346" y="162" fill="#F8FAFC" font-size="22" font-weight="800" font-family="Segoe UI, Arial, sans-serif">${escapeXml(formatMoney(params.wageredCents))}</text>

    <rect x="616" y="108" width="268" height="72" rx="14" fill="#111A2E" stroke="#1E293B"/>
    <text x="636" y="133" fill="#94A3B8" font-size="12" font-weight="700" font-family="Segoe UI, Arial, sans-serif">${params.nextRank ? 'WAGER REMAINING' : 'RAKEBACK BOOST'}</text>
    <text x="636" y="162" fill="#38BDF8" font-size="22" font-weight="800" font-family="Segoe UI, Arial, sans-serif">${escapeXml(params.nextRank ? formatMoney(remainingCents) : `${((params.currentRank?.rakebackBps ?? 25) / 100).toFixed(2)}%`)}</text>

    <!-- Glowing Progress Line -->
    <text x="${barX}" y="${barY - 12}" fill="#CBD5E1" font-size="14" font-weight="700" font-family="Segoe UI, Arial, sans-serif">PROGRESSION LINE (${escapeXml(curName)} → ${escapeXml(nextName)})</text>
    <text x="${barX + barW}" y="${barY - 12}" text-anchor="end" fill="${badgeColor}" font-size="15" font-weight="800" font-family="Consolas, monospace">${pct}%</text>
    <rect x="${barX}" y="${barY}" width="${barW}" height="22" rx="11" fill="#0F172A" stroke="#334155" stroke-width="1.5"/>
    <rect x="${barX + 2}" y="${barY + 2}" width="${Math.max(8, fillW - 4)}" height="18" rx="9" fill="${badgeColor}"/>
    <circle cx="${barX + fillW}" cy="${barY + 11}" r="11" fill="#F8FAFC" stroke="${badgeColor}" stroke-width="4"/>

    <!-- Tier Roadmap Line -->
    <line x1="70" y1="315" x2="${width - 70}" y2="315" stroke="#1E293B" stroke-width="4"/>
    ${milestones}

    ${footerBar(width, height, claimReady ? 'Click "Claim Rank" below to claim your bonus & auto-assign Discord role!' : 'Every bet advances your rank line automatically', `Rakeback: ${((params.currentRank?.rakebackBps ?? 25) / 100).toFixed(2)}%`)}
  `;

  return renderSvgToPng(svgShell(width, height, badgeColor, body));
}

function buildBalanceCardSvg(
  params: {
    username: string;
    balanceCents: number;
    avatarDataUri?: string | null;
  },
  frame: number,
  totalFrames: number,
): string {
  const width = 720;
  const height = 286;
  const initial = (params.username.trim()[0] ?? 'H').toUpperCase();
  const chipsLabel = formatChips(params.balanceCents);
  const usdLabel = `≈ ${formatUsd(chipsToUsd(params.balanceCents))} USD`;
  const chipFontSize = chipsLabel.length > 16 ? 28 : chipsLabel.length > 12 ? 32 : 38;

  const phase = (frame / Math.max(1, totalFrames)) * Math.PI * 2;
  const cos = Math.cos(phase);
  const sin = Math.sin(phase);
  const scaleX = Math.max(0.18, Math.abs(cos));
  const rxOuter = Number((40 * scaleX).toFixed(2));
  const rxInner = Number((30 * scaleX).toFixed(2));
  const rxCore = Number((17 * scaleX).toFixed(2));
  const depthDx = Number((sin * 6).toFixed(2));
  const shimmerX = Math.round(-120 + (frame / Math.max(1, totalFrames)) * 840);
  const sparkleAlpha = (0.35 + 0.65 * Math.abs(Math.sin(phase * 2))).toFixed(2);
  const sparkle2Alpha = (0.35 + 0.65 * Math.abs(Math.cos(phase * 2))).toFixed(2);

  const avatarSvg = params.avatarDataUri
    ? `
      <defs>
        <clipPath id="balPfpClip">
          <circle cx="80" cy="70" r="38"/>
        </clipPath>
        <clipPath id="balBoxClip">
          <rect x="34" y="132" width="652" height="122" rx="20"/>
        </clipPath>
      </defs>
      <circle cx="80" cy="70" r="42" fill="#A855F7" fill-opacity="0.25" stroke="#C084FC" stroke-width="2.6"/>
      <image href="${params.avatarDataUri}" x="42" y="32" width="76" height="76" clip-path="url(#balPfpClip)" preserveAspectRatio="xMidYMid slice"/>
    `
    : `
      <defs>
        <clipPath id="balBoxClip">
          <rect x="34" y="132" width="652" height="122" rx="20"/>
        </clipPath>
      </defs>
      <circle cx="80" cy="70" r="40" fill="#2E1065" stroke="#C084FC" stroke-width="2.6"/>
      <text x="80" y="83" text-anchor="middle" fill="#FAF5FF" font-size="34" font-weight="900" font-family="DejaVu Sans, Segoe UI, Arial, sans-serif">${escapeXml(initial)}</text>
    `;

  const chipX = 606;
  const chipY = 193;

  const body = `
    ${avatarSvg}
    <!-- Upper section: PFP + Username + Rate badge -->
    <text x="136" y="56" fill="#C4B5FD" font-size="13" font-weight="800" letter-spacing="1.4" font-family="DejaVu Sans, Segoe UI, Arial, sans-serif">HOKAS BET • CHIP WALLET</text>
    <text x="136" y="92" fill="#FAF5FF" font-size="30" font-weight="900" font-family="DejaVu Sans, Segoe UI, Arial, sans-serif">${escapeXml(params.username)}</text>
    <rect x="498" y="42" width="188" height="34" rx="17" fill="#A855F7" fill-opacity="0.18" stroke="#A855F7" stroke-opacity="0.75" stroke-width="1.5"/>
    <text x="592" y="64" text-anchor="middle" fill="#E9D5FF" font-size="13" font-weight="800" font-family="DejaVu Sans, Segoe UI, Arial, sans-serif">$0.01 = 2 Chips</text>

    <!-- Downside Balance Box -->
    <rect x="34" y="132" width="652" height="122" rx="20" fill="#120724" fill-opacity="0.94" stroke="#A855F7" stroke-opacity="0.68" stroke-width="2"/>
    <g clip-path="url(#balBoxClip)">
      <polygon points="${shimmerX},132 ${shimmerX + 70},132 ${shimmerX + 10},254 ${shimmerX - 60},254" fill="#FFFFFF" fill-opacity="0.045"/>
    </g>
    <text x="64" y="166" fill="#C4B5FD" font-size="13" font-weight="800" letter-spacing="1.2" font-family="DejaVu Sans, Segoe UI, Arial, sans-serif">AVAILABLE BALANCE</text>
    <text x="64" y="212" fill="#22C55E" font-size="${chipFontSize}" font-weight="900" font-family="DejaVu Sans, Segoe UI, Arial, sans-serif">${escapeXml(chipsLabel)}</text>
    <text x="64" y="238" fill="#94A3B8" font-size="14" font-weight="700" font-family="DejaVu Sans, Segoe UI, Arial, sans-serif">${escapeXml(usdLabel)}</text>

    <!-- Static Internet Casino Chip Icon -->
    ${(() => {
      const chipUri = getSlotIconUri('CHIP_ICON');
      if (chipUri) {
        return `
          <circle cx="${chipX}" cy="${chipY}" r="44" fill="#A855F7" fill-opacity="0.16" stroke="#C084FC" stroke-opacity="0.45" stroke-width="1.5"/>
          <image href="${chipUri}" x="${chipX - 40}" y="${chipY - 40}" width="80" height="80" preserveAspectRatio="xMidYMid meet"/>
        `;
      }
      return `
        <circle cx="${chipX}" cy="${chipY}" r="38" fill="#F59E0B" stroke="#FDE047" stroke-width="2.4"/>
        <circle cx="${chipX}" cy="${chipY}" r="28" fill="#4C1D95" stroke="#FEF08A" stroke-dasharray="8 5" stroke-width="2.2"/>
        <text x="${chipX}" y="${chipY + 6}" text-anchor="middle" fill="#FEF08A" font-size="15" font-weight="900" font-family="DejaVu Sans, Segoe UI, Arial, sans-serif">HB</text>
      `;
    })()}
  `;

  return svgShell(width, height, '#A855F7', body);
}

export function renderBalanceCardImage(params: {
  username: string;
  balanceCents: number;
  avatarDataUri?: string | null;
}): Buffer {
  return renderSvgToPng(buildBalanceCardSvg(params, 0, 12), 1000);
}

export function renderBalanceCardAnimatedGif(params: {
  username: string;
  balanceCents: number;
  avatarDataUri?: string | null;
}): Buffer {
  const frames: string[] = [];
  const totalFrames = 12;
  for (let i = 0; i < totalFrames; i++) {
    frames.push(buildBalanceCardSvg(params, i, totalFrames));
  }
  return renderSvgFramesToGif(frames, 720, 286, 85, 0);
}

export interface LeaderboardRowInput {
  userId: string;
  username: string;
  wageredCents: number;
  avatarDataUri?: string | null;
}

export function renderLeaderboardImage(params: {
  period: 'daily' | 'weekly' | 'monthly';
  rows: LeaderboardRowInput[];
  dateLabel: string;
}): Buffer {
  const width = 820;
  const rowsCount = Math.max(1, params.rows.length);
  const rowH = 56;
  const gap = 8;
  const startY = 82;
  const height = startY + rowsCount * (rowH + gap) + 56;
  const periodTitle = params.period === 'daily' ? 'Daily' : params.period === 'weekly' ? 'Weekly' : 'Monthly';

  const clipDefs: string[] = [];
  const rowsSvg =
    params.rows.length === 0
      ? `
        <rect x="30" y="${startY}" width="${width - 60}" height="74" rx="12" fill="#120824" stroke="#2E1065" stroke-width="1.5"/>
        <text x="${width / 2}" y="${startY + 44}" text-anchor="middle" fill="#C4B5FD" font-size="16" font-weight="700" font-family="DejaVu Sans, Segoe UI, Arial, sans-serif">No wagers recorded for this period yet.</text>
      `
      : params.rows
          .map((row, idx) => {
            const rank = idx + 1;
            const y = startY + idx * (rowH + gap);
            const cy = y + rowH / 2;

            const fill =
              rank === 1 ? '#312812' : rank === 2 ? '#232034' : rank === 3 ? '#2B1B15' : '#120824';
            const stroke =
              rank === 1 ? '#B45309' : rank === 2 ? '#64748B' : rank === 3 ? '#9A3412' : '#2E1065';
            const rankColor =
              rank === 1 ? '#FACC15' : rank === 2 ? '#E2E8F0' : rank === 3 ? '#FDBA74' : '#E9D5FF';
            const nameColor =
              rank === 1 ? '#FDE047' : rank === 2 ? '#F1F5F9' : rank === 3 ? '#FED7AA' : '#FAF5FF';

            const initial = (row.username.trim()[0] ?? 'P').toUpperCase();
            const clipId = `lbClip_${idx}`;
            let avatarEl = `
              <circle cx="104" cy="${cy}" r="18" fill="#2E1065" stroke="${stroke}" stroke-width="1.5"/>
              <text x="104" y="${cy + 6}" text-anchor="middle" fill="#FAF5FF" font-size="15" font-weight="800" font-family="DejaVu Sans, Segoe UI, Arial, sans-serif">${escapeXml(initial)}</text>
            `;
            if (row.avatarDataUri) {
              clipDefs.push(`<clipPath id="${clipId}"><circle cx="104" cy="${cy}" r="18"/></clipPath>`);
              avatarEl = `
                <circle cx="104" cy="${cy}" r="19" fill="none" stroke="${stroke}" stroke-width="1.5"/>
                <image href="${row.avatarDataUri}" x="86" y="${cy - 18}" width="36" height="36" clip-path="url(#${clipId})" preserveAspectRatio="xMidYMid slice"/>
              `;
            }

            const safeName = row.username.length > 22 ? `${row.username.slice(0, 21)}…` : row.username;

            return `
              <g>
                <rect x="30" y="${y}" width="${width - 60}" height="${rowH}" rx="11" fill="${fill}" stroke="${stroke}" stroke-opacity="0.72" stroke-width="1.4"/>
                <text x="58" y="${cy + 6}" text-anchor="middle" fill="${rankColor}" font-size="18" font-weight="900" font-family="DejaVu Sans, Segoe UI, Arial, sans-serif">${rank}</text>
                ${avatarEl}
                <text x="136" y="${y + 25}" fill="${nameColor}" font-size="16" font-weight="800" font-family="DejaVu Sans, Segoe UI, Arial, sans-serif">${escapeXml(safeName)}</text>
                <text x="136" y="${y + 43}" fill="#94A3B8" font-size="11.5" font-weight="600" font-family="DejaVu Sans Mono, Consolas, monospace">ID: ${escapeXml(row.userId)}</text>
                <text x="${width - 48}" y="${cy + 6}" text-anchor="end" fill="#22C55E" font-size="17" font-weight="900" font-family="DejaVu Sans, Segoe UI, Arial, sans-serif">${escapeXml(formatChips(row.wageredCents))}</text>
              </g>
            `;
          })
          .join('');

  const body = `
    <defs>${clipDefs.join('')}</defs>
    <text x="32" y="50" fill="#FAF5FF" font-size="24" font-weight="900" font-family="DejaVu Sans, Segoe UI, Arial, sans-serif">HOKAS BET Top Wagers: ${escapeXml(periodTitle)}</text>
    <text x="${width - 32}" y="49" text-anchor="end" fill="#9CA3AF" font-size="15" font-weight="600" font-family="DejaVu Sans, Segoe UI, Arial, sans-serif">${escapeXml(params.dateLabel)}</text>
    ${rowsSvg}
    <circle cx="48" cy="${height - 26}" r="14" fill="#2E1065" stroke="#A855F7" stroke-width="2"/>
    <text x="48" y="${height - 21}" text-anchor="middle" fill="#FDE047" font-size="12" font-weight="900" font-family="DejaVu Sans, Segoe UI, Arial, sans-serif">HB</text>
    <text x="72" y="${height - 20}" fill="#E9D5FF" font-size="16" font-weight="800" font-family="DejaVu Sans, Segoe UI, Arial, sans-serif">HOKAS BET</text>
    <text x="${width - 32}" y="${height - 20}" text-anchor="end" fill="#9CA3AF" font-size="12.5" font-weight="600" font-family="DejaVu Sans, Segoe UI, Arial, sans-serif">$0.01 = 2 Chips</text>
  `;

  return renderSvgToPng(svgShell(width, height, '#A855F7', body), width);
}

export function renderProfileCardImage(params: {
  username: string;
  balanceCents: number;
  vaultCents: number;
  wageredCents: number;
  wonCents: number;
  rakebackCents: number;
  rankName: string;
  rankColor: string;
}): Buffer {
  const width = 900;
  const height = 340;
  const net = params.wonCents - params.wageredCents;
  const netColor = net >= 0 ? '#22C55E' : '#F43F5E';

  const boxes = [
    { label: 'CHIP BALANCE', val: formatMoney(params.balanceCents), color: '#38BDF8' },
    { label: 'VAULT (SAFE)', val: formatMoney(params.vaultCents), color: '#A855F7' },
    { label: 'TOTAL WAGERED', val: formatMoney(params.wageredCents), color: '#F8FAFC' },
    { label: 'NET PROFIT', val: `${net >= 0 ? '+' : ''}${formatMoney(net)}`, color: netColor },
    { label: 'UNCLAIMED RAKEBACK', val: formatMoney(params.rakebackCents), color: '#FBBF24' },
    { label: 'VIP TIER', val: params.rankName, color: params.rankColor },
  ];

  const boxSvg = boxes
    .map((b, i) => {
      const col = i % 3;
      const row = Math.floor(i / 3);
      const x = 36 + col * 282;
      const y = 114 + row * 88;
      return `
        <rect x="${x}" y="${y}" width="264" height="74" rx="14" fill="#111A2E" stroke="#1E293B" stroke-width="1.5"/>
        <text x="${x + 18}" y="${y + 27}" fill="#94A3B8" font-size="12" font-weight="700" font-family="Segoe UI, Arial, sans-serif">${escapeXml(b.label)}</text>
        <text x="${x + 18}" y="${y + 56}" fill="${b.color}" font-size="22" font-weight="800" font-family="Segoe UI, Arial, sans-serif">${escapeXml(b.val)}</text>
      `;
    })
    .join('');

  const body = `
    ${headerBar(width, `${params.username} • CASINO WALLET`, 'Instant chips, safe vault & live player statistics', params.rankName.toUpperCase(), params.rankColor)}
    ${boxSvg}
    ${footerBar(width, height, 'Use /deposit to fund via Apirone • /withdraw to cash out', 'Provably Fair Verified')}
  `;

  return renderSvgToPng(svgShell(width, height, params.rankColor, body));
}

export interface CardSpec {
  rank: string;
  suit: 'S' | 'H' | 'D' | 'C';
  hidden?: boolean;
}

function buildBlackjackSvg(params: {
  playerCards: CardSpec[];
  dealerCards: CardSpec[];
  playerValue: number | string;
  dealerValue: number | string;
  betCents: number;
  payoutCents: number;
  statusText: string;
  statusColor: string;
  slidingCard?: { card: CardSpec; x: number; y: number } | null;
  shufflingPulse?: number;
}): string {
  const width = 900;
  const height = 490;
  const renderHand = (cards: CardSpec[], y: number) => {
    const step = cards.length > 1 ? Math.min(108, Math.floor((760 - 88) / (cards.length - 1))) : 108;
    const totalW = (cards.length - 1) * step + 88;
    const startX = Math.max(54, Math.round((width - totalW) / 2));
    return cards.map((c, i) => drawPlayingCard(startX + i * step, y, 88, 124, c.rank, c.suit, Boolean(c.hidden))).join('');
  };

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
    <defs>
      <linearGradient id="bjOuterBg" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stop-color="#031D12"/>
        <stop offset="50%" stop-color="#063822"/>
        <stop offset="100%" stop-color="#02170E"/>
      </linearGradient>
      <radialGradient id="bjFelt" cx="50%" cy="48%" r="72%">
        <stop offset="0%" stop-color="#0F6B43"/>
        <stop offset="65%" stop-color="#09482C"/>
        <stop offset="100%" stop-color="#042919"/>
      </radialGradient>
      <linearGradient id="bjRailBorder" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stop-color="#22C55E" stop-opacity="0.72"/>
        <stop offset="50%" stop-color="#FBBF24" stop-opacity="0.65"/>
        <stop offset="100%" stop-color="#10B981" stop-opacity="0.72"/>
      </linearGradient>
    </defs>
    <rect width="${width}" height="${height}" rx="24" fill="url(#bjOuterBg)"/>
    <rect x="1.5" y="1.5" width="${width - 3}" height="${height - 3}" rx="22.5" fill="none" stroke="url(#bjRailBorder)" stroke-width="2.4"/>

    ${headerBar(width, 'HOKAS BET • BLACKJACK', `Wager: ${formatMoney(params.betCents)}`, params.statusText, params.statusColor)}

    <rect x="30" y="102" width="${width - 60}" height="332" rx="26" fill="url(#bjFelt)" stroke="#D97706" stroke-opacity="0.62" stroke-width="2.4"/>
    <ellipse cx="${width / 2}" cy="272" rx="330" ry="128" fill="none" stroke="#FEF08A" stroke-opacity="0.16" stroke-width="2" stroke-dasharray="10 7"/>

    <text x="${width / 2}" y="128" text-anchor="middle" fill="#D1FAE5" font-size="14" font-weight="800" letter-spacing="1" font-family="DejaVu Sans, Segoe UI, Arial, sans-serif">DEALER HAND (${escapeXml(String(params.dealerValue))})</text>
    ${renderHand(params.dealerCards, 138)}

    <line x1="90" y1="276" x2="${width - 90}" y2="276" stroke="#FBBF24" stroke-opacity="0.28" stroke-width="1.4" stroke-dasharray="6 5"/>
    <text x="${width / 2}" y="294" text-anchor="middle" fill="#FDE68A" fill-opacity="0.78" font-size="11.5" font-weight="800" letter-spacing="1.6" font-family="DejaVu Sans, Segoe UI, Arial, sans-serif">BLACKJACK PAYS 3 TO 2 • DEALER STANDS ON ALL 17s</text>

    <text x="${width / 2}" y="316" text-anchor="middle" fill="#D1FAE5" font-size="14" font-weight="800" letter-spacing="1" font-family="DejaVu Sans, Segoe UI, Arial, sans-serif">YOUR HAND (${escapeXml(String(params.playerValue))})</text>
    ${renderHand(params.playerCards, 326)}

    ${params.slidingCard ? drawPlayingCard(params.slidingCard.x, params.slidingCard.y, 88, 124, params.slidingCard.card.rank, params.slidingCard.card.suit, Boolean(params.slidingCard.card.hidden)) : ''}

    ${footerBar(width, height, 'Provably Fair 52-Card Shoe • Emerald Casino Table', 'Blackjack 21')}
  </svg>`;
}

export function renderBlackjackTableImage(params: {
  playerCards: CardSpec[];
  dealerCards: CardSpec[];
  playerValue: number;
  dealerValue: number | string;
  betCents: number;
  payoutCents: number;
  statusText: string;
  statusColor: string;
}): Buffer {
  return renderSvgToPng(buildBlackjackSvg(params));
}

export function renderBlackjackAnimatedDealGif(params: {
  playerCards: CardSpec[];
  dealerCards: CardSpec[];
  playerValue: number | string;
  dealerValue: number | string;
  betCents: number;
  payoutCents: number;
  statusText: string;
  statusColor: string;
}): Buffer {
  const shoeX = 534;
  const shoeY = 134;
  const p0 = params.playerCards[0];
  const p1 = params.playerCards[1];
  const d0 = params.dealerCards[0];
  const d1 = params.dealerCards[1];

  const svgs: string[] = [];
  // Frames 0..2: Shuffling pulse in deck shoe
  for (let i = 0; i < 3; i++) {
    svgs.push(
      buildBlackjackSvg({
        playerCards: [],
        dealerCards: [],
        playerValue: '...',
        dealerValue: '...',
        betCents: params.betCents,
        payoutCents: params.payoutCents,
        statusText: 'SHUFFLING...',
        statusColor: '#C084FC',
        shufflingPulse: i % 2 === 0 ? 5 : -5,
      }),
    );
  }

  // Frames 3..6: Dealing cards sequentially from shoe -> player/dealer slots
  const dealSteps: Array<{
    pCards: CardSpec[];
    dCards: CardSpec[];
    slide: { card: CardSpec; x: number; y: number } | null;
  }> = [
    { pCards: [], dCards: [], slide: { card: p0, x: Math.round((shoeX + 50) / 2), y: 215 } },
    { pCards: [p0], dCards: [], slide: { card: d0, x: Math.round((shoeX + 50) / 2), y: 138 } },
    { pCards: [p0], dCards: [d0], slide: { card: p1, x: Math.round((shoeX + 146) / 2), y: 225 } },
    { pCards: [p0, p1], dCards: [d0], slide: { card: d1, x: Math.round((shoeX + 146) / 2), y: 138 } },
  ];

  for (const step of dealSteps) {
    svgs.push(
      buildBlackjackSvg({
        playerCards: step.pCards,
        dealerCards: step.dCards,
        playerValue: '...',
        dealerValue: '...',
        betCents: params.betCents,
        payoutCents: params.payoutCents,
        statusText: 'DEALING...',
        statusColor: '#A855F7',
        slidingCard: step.slide,
      }),
    );
  }

  // Final frames: cards landed cleanly
  for (let k = 0; k < 2; k++) {
    svgs.push(buildBlackjackSvg(params));
  }

  return renderSvgFramesToGif(svgs, 720, 376, 110, -1);
}

export function renderMinesBoardImage(params: {
  revealed: number[];
  mines: number[];
  boomIndex: number | null;
  minesCount: number;
  betCents: number;
  multiplier: number;
  payoutCents: number;
  finished: boolean;
}): Buffer {
  const width = 900;
  const height = 470;
  const revealedSet = new Set(params.revealed);
  const mineSet = new Set(params.mines);
  const accent = params.boomIndex !== null ? '#F43F5E' : params.finished ? '#22C55E' : '#38BDF8';

  const tiles: string[] = [];
  for (let i = 0; i < 25; i++) {
    const col = i % 5;
    const row = Math.floor(i / 5);
    const x = 56 + col * 68;
    const y = 112 + row * 60;
    const isHitMine = params.boomIndex === i || (params.finished && mineSet.has(i));
    const isGem = revealedSet.has(i) && !mineSet.has(i);

    let fill = '#16223A';
    let stroke = '#334155';
    let icon = `<text x="${x + 30}" y="${y + 33}" text-anchor="middle" fill="#475569" font-size="13" font-weight="700" font-family="Consolas, monospace">${i + 1}</text>`;

    if (isHitMine) {
      fill = params.boomIndex === i ? '#4C0519' : '#2A121B';
      stroke = '#F43F5E';
      icon = `
        <circle cx="${x + 30}" cy="${y + 27}" r="12" fill="#F43F5E"/>
        <circle cx="${x + 26}" cy="${y + 23}" r="3" fill="#FDA4AF"/>
      `;
    } else if (isGem) {
      fill = '#064E3B';
      stroke = '#10B981';
      icon = `<polygon points="${x + 30},${y + 12} ${x + 44},${y + 26} ${x + 30},${y + 42} ${x + 16},${y + 26}" fill="#34D399" stroke="#A7F3D0" stroke-width="1.5"/>`;
    }

    tiles.push(`<rect x="${x}" y="${y}" width="60" height="52" rx="10" fill="${fill}" stroke="${stroke}" stroke-width="2"/>${icon}`);
  }

  const statusText = params.boomIndex !== null ? 'BOOM! BUSTED' : params.finished ? 'CASHED OUT' : 'LIVE BOARD';
  const body = `
    ${headerBar(width, 'MINES FIELD', `${params.minesCount} Mines hidden across 25 tiles`, statusText, accent)}
    ${tiles.join('')}
    <rect x="440" y="114" width="416" height="292" rx="16" fill="#111A2E" stroke="#1E293B" stroke-width="1.5"/>
    <text x="468" y="156" fill="#94A3B8" font-size="13" font-weight="700" font-family="Segoe UI, Arial, sans-serif">CURRENT MULTIPLIER</text>
    <text x="468" y="202" fill="${accent}" font-size="40" font-weight="800" font-family="Segoe UI, Arial, sans-serif">${params.multiplier.toFixed(2)}x</text>
    <text x="468" y="250" fill="#94A3B8" font-size="13" font-weight="700" font-family="Segoe UI, Arial, sans-serif">BET AMOUNT</text>
    <text x="468" y="280" fill="#F8FAFC" font-size="22" font-weight="800" font-family="Segoe UI, Arial, sans-serif">${escapeXml(formatMoney(params.betCents))}</text>
    <text x="468" y="330" fill="#94A3B8" font-size="13" font-weight="700" font-family="Segoe UI, Arial, sans-serif">CASH-OUT VALUE</text>
    <text x="468" y="362" fill="#22C55E" font-size="26" font-weight="800" font-family="Segoe UI, Arial, sans-serif">${escapeXml(formatMoney(params.payoutCents))}</text>
    ${footerBar(width, height, `Safe tiles found: ${params.revealed.length} / ${25 - params.minesCount}`, 'Provably Fair 5x5')}
  `;
  return renderSvgToPng(svgShell(width, height, accent, body));
}

function buildCrashSvg(params: {
  currentMultiplier: number;
  crashPoint: number;
  betCents: number;
  payoutCents: number;
  state: 'running' | 'cashed' | 'crashed';
  flamePulse?: number;
}): string {
  const width = 900;
  const height = 430;
  const accent = params.state === 'crashed' ? '#F43F5E' : params.state === 'cashed' ? '#22C55E' : '#38BDF8';
  const badge =
    params.state === 'crashed'
      ? `CRASHED @ ${params.crashPoint.toFixed(2)}x`
      : params.state === 'cashed'
        ? 'CASHED OUT!'
        : 'ROCKET LAUNCHING';

  const gx = 46;
  const gy = 112;
  const gw = 548;
  const gh = 246;

  const progress = Math.min(1, Math.log(Math.max(1, params.currentMultiplier)) / Math.log(10));
  const startX = gx + 22;
  const startY = gy + gh - 20;
  const endX = startX + progress * (gw - 68);
  const endY = startY - Math.pow(progress, 0.82) * (gh - 52);
  const ctrlX = startX + (endX - startX) * 0.65;
  const ctrlY = startY - 4;

  // Tangent angle at t=1 of quadratic Bezier is vector (end - ctrl)
  const dx = Math.max(1, endX - ctrlX);
  const dy = endY - ctrlY;
  const angleDeg = (Math.atan2(dy, dx) * 180) / Math.PI;
  const flameScale = 0.85 + 0.3 * (params.flamePulse ?? 0.5);

  //Deterministic space starfield inside chart
  const stars = Array.from({ length: 28 }, (_, i) => {
    const sx = gx + 16 + ((i * 97 + 23) % (gw - 32));
    const sy = gy + 16 + ((i * 53 + 17) % (gh - 32));
    const sr = i % 4 === 0 ? 1.8 : 1.0;
    const op = i % 3 === 0 ? 0.75 : 0.35;
    return `<circle cx="${sx}" cy="${sy}" r="${sr}" fill="#E2E8F0" fill-opacity="${op}"/>`;
  }).join('');

  const rocketOrBoom =
    params.state === 'crashed'
      ? `
        <g transform="translate(${endX}, ${endY})">
          <circle r="34" fill="#F43F5E" fill-opacity="0.22"/>
          <polygon points="0,-32 8,-10 30,-16 14,2 28,22 6,12 -4,32 -12,10 -32,16 -14,-4 -26,-24 -6,-12" fill="#F59E0B" stroke="#FEF08A" stroke-width="2"/>
          <circle r="11" fill="#FEF2F2"/>
        </g>
      `
      : `
        <g transform="translate(${endX}, ${endY}) rotate(${angleDeg})">
          <!-- Thruster Exhaust Plume -->
          <polygon points="-16,-7 -${Math.round(38 * flameScale)},0 -16,7" fill="#F59E0B" fill-opacity="0.92"/>
          <polygon points="-16,-4 -${Math.round(28 * flameScale)},0 -16,4" fill="#FEF08A"/>
          <!-- Side Fins -->
          <polygon points="-14,-8 -22,-16 -6,-8" fill="${accent}"/>
          <polygon points="-14,8 -22,16 -6,8" fill="${accent}"/>
          <!-- Rocket Fuselage -->
          <path d="M -16,-9 L 10,-9 Q 24,-7 30,0 Q 24,7 10,9 L -16,9 Z" fill="#F8FAFC" stroke="#94A3B8" stroke-width="1.2"/>
          <!-- Nosecone Accent -->
          <path d="M 14,-8.5 Q 24,-6.5 30,0 Q 24,6.5 14,8.5 Z" fill="${accent}"/>
          <!-- Cockpit Glass -->
          <circle cx="4" cy="0" r="4.8" fill="#0F172A" stroke="#38BDF8" stroke-width="1.8"/>
          <circle cx="5.2" cy="-1.2" r="1.4" fill="#BAE6FD"/>
        </g>
      `;

  const body = `
    <defs>
      <linearGradient id="spaceBg" x1="0%" y1="100%" x2="100%" y2="0%">
        <stop offset="0%" stop-color="#050816"/>
        <stop offset="60%" stop-color="#0B132B"/>
        <stop offset="100%" stop-color="#141838"/>
      </linearGradient>
      <linearGradient id="crashArea" x1="0%" y1="0%" x2="0%" y2="100%">
        <stop offset="0%" stop-color="${accent}" stop-opacity="0.34"/>
        <stop offset="100%" stop-color="${accent}" stop-opacity="0.02"/>
      </linearGradient>
    </defs>
    ${headerBar(width, 'CRASH SPACEFLIGHT', `Wager: ${formatMoney(params.betCents)} • Live Multiplier Trajectory`, badge, accent)}
    <rect x="${gx}" y="${gy}" width="${gw}" height="${gh}" rx="16" fill="url(#spaceBg)" stroke="#1E293B" stroke-width="1.8"/>
    ${stars}
    <line x1="${gx}" y1="${gy + 62}" x2="${gx + gw}" y2="${gy + 62}" stroke="#1E293B" stroke-dasharray="4 5"/>
    <line x1="${gx}" y1="${gy + 124}" x2="${gx + gw}" y2="${gy + 124}" stroke="#1E293B" stroke-dasharray="4 5"/>
    <line x1="${gx}" y1="${gy + 186}" x2="${gx + gw}" y2="${gy + 186}" stroke="#1E293B" stroke-dasharray="4 5"/>
    <text x="${gx + 12}" y="${gy + 58}" fill="#475569" font-size="11" font-weight="700" font-family="DejaVu Sans Mono, Consolas, monospace">5.00x</text>
    <text x="${gx + 12}" y="${gy + 120}" fill="#475569" font-size="11" font-weight="700" font-family="DejaVu Sans Mono, Consolas, monospace">2.50x</text>
    <text x="${gx + 12}" y="${gy + 182}" fill="#475569" font-size="11" font-weight="700" font-family="DejaVu Sans Mono, Consolas, monospace">1.50x</text>

    <!-- Glowing Area Fill & Curve -->
    <path d="M ${startX} ${startY} Q ${ctrlX} ${ctrlY} ${endX} ${endY} L ${endX} ${startY} Z" fill="url(#crashArea)"/>
    <path d="M ${startX} ${startY} Q ${ctrlX} ${ctrlY} ${endX} ${endY}" fill="none" stroke="${accent}" stroke-width="6" stroke-opacity="0.28" stroke-linecap="round"/>
    <path d="M ${startX} ${startY} Q ${ctrlX} ${ctrlY} ${endX} ${endY}" fill="none" stroke="${accent}" stroke-width="3.5" stroke-linecap="round"/>

    <text x="${gx + gw / 2}" y="${gy + 138}" text-anchor="middle" fill="${accent}" font-size="62" font-weight="900" font-family="DejaVu Sans, Segoe UI, Arial, sans-serif">${params.currentMultiplier.toFixed(2)}x</text>
    ${rocketOrBoom}

    <rect x="614" y="112" width="250" height="246" rx="16" fill="#0D1528" fill-opacity="0.92" stroke="#1E293B" stroke-width="1.5"/>
    <text x="638" y="154" fill="#94A3B8" font-size="12" font-weight="700" font-family="DejaVu Sans, Segoe UI, Arial, sans-serif">BET AMOUNT</text>
    <text x="638" y="186" fill="#F8FAFC" font-size="24" font-weight="800" font-family="DejaVu Sans, Segoe UI, Arial, sans-serif">${escapeXml(formatMoney(params.betCents))}</text>
    <line x1="638" y1="208" x2="840" y2="208" stroke="#1E293B"/>
    <text x="638" y="238" fill="#94A3B8" font-size="12" font-weight="700" font-family="DejaVu Sans, Segoe UI, Arial, sans-serif">PAYOUT</text>
    <text x="638" y="272" fill="${accent}" font-size="28" font-weight="900" font-family="DejaVu Sans, Segoe UI, Arial, sans-serif">${escapeXml(formatMoney(params.payoutCents))}</text>
    <rect x="638" y="298" width="202" height="36" rx="10" fill="${accent}" fill-opacity="0.14" stroke="${accent}" stroke-opacity="0.4"/>
    <text x="739" y="321" text-anchor="middle" fill="${accent}" font-size="12.5" font-weight="700" font-family="DejaVu Sans, Segoe UI, Arial, sans-serif">${params.state === 'running' ? 'CASH OUT BEFORE CRASH!' : `CRASH POINT: ${params.crashPoint.toFixed(2)}x`}</text>
    ${footerBar(width, height, 'Provably Fair Exponential Crash Engine', '98% RTP Rocket')}
  `;
  return svgShell(width, height, accent, body);
}

export function renderCrashGraphImage(params: {
  currentMultiplier: number;
  crashPoint: number;
  betCents: number;
  payoutCents: number;
  state: 'running' | 'cashed' | 'crashed';
}): Buffer {
  return renderSvgToPng(buildCrashSvg(params));
}

export function renderCrashAnimatedGif(params: {
  finalMultiplier: number;
  crashPoint: number;
  betCents: number;
  payoutCents: number;
  state: 'cashed' | 'crashed';
}): Buffer {
  const frameCount = 10;
  const svgs: string[] = [];
  for (let f = 0; f < frameCount; f++) {
    const isLast = f === frameCount - 1;
    const t = f / (frameCount - 1);
    const mult = isLast
      ? params.finalMultiplier
      : Number((1 + (params.finalMultiplier - 1) * Math.pow(t, 1.35)).toFixed(2));
    svgs.push(
      buildCrashSvg({
        currentMultiplier: mult,
        crashPoint: params.crashPoint,
        betCents: params.betCents,
        payoutCents: isLast ? params.payoutCents : Math.floor(params.betCents * mult),
        state: isLast ? params.state : 'running',
        flamePulse: (f % 2) * 0.8 + 0.2,
      }),
    );
  }
  return renderSvgFramesToGif(svgs, 720, 344, 85, -1);
}

const ALL_SLOT_SYMS = ['777', 'DIA', 'CRN', 'BEL', 'STR', 'CHR'];

function buildSlotsSvg(params: {
  grid: string[][];
  betCents: number;
  payoutCents: number;
  multiplier: number;
  winLines: number[];
  lockedCols?: number; // 0..3; 3 = final frame
  spinTick?: number;
}): string {
  const width = 900;
  const height = 440;
  const lockedCols = params.lockedCols ?? 3;
  const isFinal = lockedCols >= 3;
  const isWin = isFinal && params.payoutCents > 0;
  const accent = !isFinal ? '#38BDF8' : isWin ? '#FBBF24' : '#64748B';
  const symbolColors: Record<string, string> = {
    '777': '#F43F5E',
    DIA: '#38BDF8',
    CRN: '#FBBF24',
    BEL: '#F59E0B',
    STR: '#A855F7',
    CHR: '#EF4444',
  };

  const cells: string[] = [];
  const tick = params.spinTick ?? 0;

  for (let c = 0; c < 3; c++) {
    const spinning = c >= lockedCols;
    for (let r = 0; r < 3; r++) {
      const sym = spinning ? ALL_SLOT_SYMS[(tick * 2 + c * 3 + r) % ALL_SLOT_SYMS.length] : params.grid[r][c];
      const lineHit = isFinal && params.winLines.includes(r);
      const x = 68 + c * 154;
      const y = 118 + r * 84;
      const cellW = 140;
      const cellH = 74;
      const col = symbolColors[sym] ?? '#F8FAFC';
      const iconUri = getSlotIconUri(sym);
      const blurShift = spinning ? ((tick % 2 === 0 ? -4 : 4)) : 0;

      const art = iconUri
        ? `<image href="${iconUri}" x="${x + 36}" y="${y + 4 + blurShift}" width="68" height="66" preserveAspectRatio="xMidYMid meet"/>`
        : `<text x="${x + 70}" y="${y + 47 + blurShift}" text-anchor="middle" fill="${col}" font-size="28" font-weight="900" font-family="DejaVu Sans, Segoe UI, Arial, sans-serif">${escapeXml(sym)}</text>`;

      const motionLines = spinning
        ? `<line x1="${x + 18}" y1="${y + 10}" x2="${x + 18}" y2="${y + 64}" stroke="#38BDF8" stroke-opacity="0.32" stroke-width="2" stroke-dasharray="6 6"/>
           <line x1="${x + cellW - 18}" y1="${y + 10}" x2="${x + cellW - 18}" y2="${y + 64}" stroke="#38BDF8" stroke-opacity="0.32" stroke-width="2" stroke-dasharray="6 6"/>`
        : '';

      cells.push(`
        <rect x="${x}" y="${y}" width="${cellW}" height="${cellH}" rx="13" fill="${lineHit ? '#1B253B' : '#0B1222'}" stroke="${lineHit ? '#FBBF24' : spinning ? '#38BDF8' : '#24324B'}" stroke-width="${lineHit ? 2.8 : 1.5}"/>
        ${art}
        ${motionLines}
      `);
    }
  }

  // Winning payline laser line across winning rows
  const paylineLasers = isFinal
    ? params.winLines
        .map((r) => {
          const ly = 118 + r * 84 + 37;
          return `<line x1="56" y1="${ly}" x2="528" y2="${ly}" stroke="#FBBF24" stroke-opacity="0.55" stroke-width="4" stroke-linecap="round"/>`;
        })
        .join('')
    : '';

  const badge = !isFinal ? 'SPINNING REELS...' : isWin ? `WIN ${params.multiplier}x` : 'NO MATCH';
  const body = `
    ${headerBar(width, 'NEON JACKPOT SLOTS', `Wager: ${formatMoney(params.betCents)} • 3 Horizontal Paylines`, badge, accent)}
    <rect x="48" y="106" width="490" height="274" rx="20" fill="#0B1222" stroke="${accent}" stroke-opacity="0.65" stroke-width="2.2"/>
    ${cells.join('')}
    ${paylineLasers}

    <rect x="560" y="106" width="304" height="274" rx="20" fill="#0D1528" stroke="#1E293B" stroke-width="1.5"/>
    <text x="584" y="142" fill="#94A3B8" font-size="12.5" font-weight="700" font-family="DejaVu Sans, Segoe UI, Arial, sans-serif">PAYOUT TABLE</text>
    <text x="584" y="174" fill="#F43F5E" font-size="15" font-weight="800" font-family="DejaVu Sans Mono, Consolas, monospace">777 × 3  →  15.0x</text>
    <text x="584" y="200" fill="#38BDF8" font-size="15" font-weight="800" font-family="DejaVu Sans Mono, Consolas, monospace">DIA × 3  →  8.0x</text>
    <text x="584" y="226" fill="#FBBF24" font-size="15" font-weight="800" font-family="DejaVu Sans Mono, Consolas, monospace">CRN × 3  →  5.0x</text>
    <text x="584" y="252" fill="#A855F7" font-size="15" font-weight="800" font-family="DejaVu Sans Mono, Consolas, monospace">BEL/STR  →  3.0x</text>
    <text x="584" y="278" fill="#EF4444" font-size="15" font-weight="800" font-family="DejaVu Sans Mono, Consolas, monospace">CHR × 3  →  2.0x</text>
    <line x1="584" y1="300" x2="838" y2="300" stroke="#1E293B"/>
    <text x="584" y="328" fill="#94A3B8" font-size="12" font-weight="700" font-family="DejaVu Sans, Segoe UI, Arial, sans-serif">${isFinal ? 'TOTAL PAYOUT' : 'SPINNING...'}</text>
    <text x="584" y="358" fill="${isWin ? '#22C55E' : '#F8FAFC'}" font-size="26" font-weight="900" font-family="DejaVu Sans, Segoe UI, Arial, sans-serif">${isFinal ? escapeXml(formatMoney(params.payoutCents)) : '???'}</text>
    ${footerBar(width, height, 'Any 2 matching symbols on middle row refunds 0.5x', 'Provably Fair Reels')}
  `;
  return svgShell(width, height, accent, body);
}

export function renderSlotsMachineImage(params: {
  grid: string[][]; // 3 rows x 3 cols
  betCents: number;
  payoutCents: number;
  multiplier: number;
  winLines: number[];
}): Buffer {
  return renderSvgToPng(buildSlotsSvg({ ...params, lockedCols: 3 }));
}

export function renderSlotsAnimatedGif(params: {
  grid: string[][];
  betCents: number;
  payoutCents: number;
  multiplier: number;
  winLines: number[];
}): Buffer {
  const frames: string[] = [];
  // Frames 0..4: all 3 reels spinning; 5..7: col 1 locked; 8..10: col 2 locked; 11..13: final hold
  for (let i = 0; i < 14; i++) {
    const lockedCols = i < 5 ? 0 : i < 8 ? 1 : i < 11 ? 2 : 3;
    frames.push(buildSlotsSvg({ ...params, lockedCols, spinTick: i }));
  }
  return renderSvgFramesToGif(frames, 720, 352, 90, -1);
}

export function renderDiceSliderImage(params: {
  roll: number;
  target: number;
  direction: 'over' | 'under';
  betCents: number;
  payoutCents: number;
  multiplier: number;
  won: boolean;
}): Buffer {
  const width = 900;
  const height = 340;
  const accent = params.won ? '#22C55E' : '#F43F5E';
  const barX = 54;
  const barW = width - 108;
  const barY = 178;
  const targetPx = barX + (params.target / 100) * barW;
  const rollPx = barX + (params.roll / 100) * barW;
  const winX = params.direction === 'under' ? barX : targetPx;
  const winW = params.direction === 'under' ? targetPx - barX : barX + barW - targetPx;

  const body = `
    ${headerBar(width, `DICE • ROLL ${params.direction.toUpperCase()} ${params.target}`, `Multiplier: ${params.multiplier.toFixed(2)}x • Wager: ${formatMoney(params.betCents)}`, params.won ? `WIN +${formatMoney(params.payoutCents)}` : 'LOST', accent)}
    <text x="${barX}" y="142" fill="#94A3B8" font-size="14" font-weight="700" font-family="Segoe UI, Arial, sans-serif">ROLLED NUMBER</text>
    <text x="${barX + 140}" y="146" fill="${accent}" font-size="30" font-weight="900" font-family="Consolas, monospace">${params.roll.toFixed(2)}</text>
    <rect x="${barX}" y="${barY}" width="${barW}" height="28" rx="14" fill="#1E293B"/>
    <rect x="${winX}" y="${barY}" width="${Math.max(4, winW)}" height="28" rx="10" fill="#22C55E" fill-opacity="0.45" stroke="#22C55E" stroke-width="1.5"/>
    <line x1="${targetPx}" y1="${barY - 12}" x2="${targetPx}" y2="${barY + 40}" stroke="#FBBF24" stroke-width="3"/>
    <text x="${targetPx}" y="${barY + 58}" text-anchor="middle" fill="#FBBF24" font-size="12" font-weight="700" font-family="Consolas, monospace">TARGET ${params.target}</text>
    <circle cx="${rollPx}" cy="${barY + 14}" r="14" fill="#F8FAFC" stroke="${accent}" stroke-width="4"/>
    ${footerBar(width, height, `Win condition: ${params.direction} ${params.target}`, `Payout: ${formatMoney(params.payoutCents)}`)}
  `;
  return renderSvgToPng(svgShell(width, height, accent, body));
}

export function renderCoinflipChooseImage(betCents: number): Buffer {
  const width = 860;
  const height = 340;
  const headsUri = getSlotIconUri('COIN_HEADS');
  const tailsUri = getSlotIconUri('COIN_TAILS');

  const coinBlock = (cx: number, uri: string | null, label: string, sub: string, color: string, clipId: string) =>
    uri
      ? `
        <defs><clipPath id="${clipId}"><circle cx="${cx}" cy="196" r="68"/></clipPath></defs>
        <circle cx="${cx}" cy="196" r="74" fill="${color}" fill-opacity="0.16" stroke="${color}" stroke-width="3"/>
        <image href="${uri}" x="${cx - 70}" y="126" width="140" height="140" clip-path="url(#${clipId})" preserveAspectRatio="xMidYMid slice"/>
        <text x="${cx}" y="286" text-anchor="middle" fill="${color}" font-size="16" font-weight="900" font-family="DejaVu Sans, Segoe UI, Arial, sans-serif">${label} <tspan fill="#9CA3AF" font-size="12">(${sub})</tspan></text>
      `
      : `<circle cx="${cx}" cy="196" r="68" fill="#1E0B36" stroke="${color}" stroke-width="3"/>
         <text x="${cx}" y="202" text-anchor="middle" fill="${color}" font-size="24" font-weight="900">${label}</text>`;

  const body = `
    ${headerBar(width, 'HOKAS BET • COINFLIP 50/50', `Wager: ${formatMoney(betCents)} • Choose Heads or Tails below`, 'PICK A SIDE', '#A855F7')}
    ${coinBlock(225, headsUri, 'HEADS', '1.96x', '#FBBF24', 'cfHeadClip')}
    <circle cx="430" cy="196" r="26" fill="#2E1065" stroke="#A855F7" stroke-width="2"/>
    <text x="430" y="203" text-anchor="middle" fill="#FAF5FF" font-size="16" font-weight="900" font-family="DejaVu Sans, Segoe UI, Arial, sans-serif">VS</text>
    ${coinBlock(635, tailsUri, 'TAILS', '1.96x', '#C084FC', 'cfTailClip')}
    ${footerBar(width, height, 'Click Heads or Tails below to flip immediately', 'Provably Fair 50/50')}
  `;
  return renderSvgToPng(svgShell(width, height, '#A855F7', body));
}

export function renderCoinflipImage(params: {
  choice: 'heads' | 'tails';
  result: 'heads' | 'tails';
  betCents: number;
  payoutCents: number;
  won: boolean;
}): Buffer {
  const width = 860;
  const height = 340;
  const accent = params.won ? '#22C55E' : '#F43F5E';
  const coinColor = params.result === 'heads' ? '#FBBF24' : '#C084FC';
  const coinUri = getSlotIconUri(params.result === 'heads' ? 'COIN_HEADS' : 'COIN_TAILS');

  const coinArt = coinUri
    ? `
      <defs>
        <clipPath id="coinClip">
          <circle cx="176" cy="204" r="76"/>
        </clipPath>
      </defs>
      <circle cx="176" cy="204" r="82" fill="${coinColor}" fill-opacity="0.2" stroke="${coinColor}" stroke-width="3.5"/>
      <image href="${coinUri}" x="98" y="126" width="156" height="156" clip-path="url(#coinClip)" preserveAspectRatio="xMidYMid slice"/>
    `
    : `
      <circle cx="176" cy="204" r="74" fill="${coinColor}" fill-opacity="0.16" stroke="${coinColor}" stroke-width="6"/>
      <circle cx="176" cy="204" r="56" fill="none" stroke="${coinColor}" stroke-dasharray="6 4" stroke-width="2"/>
      <text x="176" y="216" text-anchor="middle" fill="${coinColor}" font-size="30" font-weight="900" font-family="DejaVu Sans, Segoe UI, Arial, sans-serif">${params.result.toUpperCase()}</text>
    `;

  const body = `
    ${headerBar(width, 'HOKAS BET • COINFLIP 50/50', `Your Pick: ${params.choice.toUpperCase()} • Wager: ${formatMoney(params.betCents)}`, params.won ? 'YOU WON 1.96x' : 'YOU LOST', accent)}
    ${coinArt}
    <rect x="300" y="128" width="516" height="152" rx="18" fill="#100622" stroke="#2E1065" stroke-width="1.8"/>
    <text x="330" y="170" fill="#C4B5FD" font-size="13" font-weight="700" font-family="DejaVu Sans, Segoe UI, Arial, sans-serif">COIN LANDED ON</text>
    <text x="330" y="208" fill="#FAF5FF" font-size="30" font-weight="900" font-family="DejaVu Sans, Segoe UI, Arial, sans-serif">${params.result.toUpperCase()}</text>
    <text x="580" y="170" fill="#C4B5FD" font-size="13" font-weight="700" font-family="DejaVu Sans, Segoe UI, Arial, sans-serif">PAYOUT</text>
    <text x="580" y="208" fill="${accent}" font-size="30" font-weight="900" font-family="DejaVu Sans, Segoe UI, Arial, sans-serif">${escapeXml(formatMoney(params.payoutCents))}</text>
    <text x="330" y="252" fill="#9CA3AF" font-size="13" font-family="DejaVu Sans, Segoe UI, Arial, sans-serif">2% House Edge • Instant Provably Fair Settlement</text>
    ${footerBar(width, height, 'Provably Fair Binary Outcome', '1.96x Multiplier')}
  `;
  return renderSvgToPng(svgShell(width, height, accent, body));
}

const ROULETTE_RED = new Set([1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36]);
const EURO_WHEEL_ORDER = [
  0, 32, 15, 19, 4, 21, 2, 25, 17, 34, 6, 27, 13, 36, 11, 30, 8, 23, 10, 5, 24, 16, 33, 1, 20, 14, 31, 9, 22, 18, 29, 7,
  28, 12, 35, 3, 26,
];

function isNumberCoveredByChoice(n: number, choice: string | null): boolean {
  if (!choice) return false;
  const c = choice.toLowerCase();
  if (/^\d+$/.test(c)) return Number(c) === n;
  if (c === 'green') return n === 0;
  if (n === 0) return false;
  if (c === 'red') return ROULETTE_RED.has(n);
  if (c === 'blue' || c === 'black') return !ROULETTE_RED.has(n);
  if (c === 'even') return n % 2 === 0;
  if (c === 'odd') return n % 2 === 1;
  if (c === 'low') return n >= 1 && n <= 18;
  if (c === 'high') return n >= 19 && n <= 36;
  if (c === '1st12') return n >= 1 && n <= 12;
  if (c === '2nd12') return n >= 13 && n <= 24;
  if (c === '3rd12') return n >= 25 && n <= 36;
  return false;
}

export function renderRouletteTablePadImage(params: {
  betCents: number;
  selectedChoice: string | null;
}): Buffer {
  const width = 960;
  const height = 456;
  const sel = params.selectedChoice?.toLowerCase() ?? null;
  const accent = sel ? '#FBBF24' : '#A855F7';

  const startX = 112;
  const startY = 116;
  const cellW = 64;
  const cellH = 56;
  const gap = 4;

  // Green 0 tall pad
  const zeroHit = isNumberCoveredByChoice(0, sel);
  const zeroSvg = `
    <rect x="44" y="${startY}" width="60" height="${cellH * 3 + gap * 2}" rx="12" fill="${zeroHit ? '#16A34A' : '#15803D'}" stroke="${zeroHit ? '#FBBF24' : '#4ADE80'}" stroke-width="${zeroHit ? 3.2 : 1.6}"/>
    <text x="74" y="${startY + 95}" text-anchor="middle" fill="#FAF5FF" font-size="28" font-weight="900" font-family="DejaVu Sans, Segoe UI, Arial, sans-serif">0</text>
    ${zeroHit ? `<circle cx="74" cy="${startY + 132}" r="11" fill="#FBBF24" stroke="#78350F" stroke-width="2"/>` : ''}
  `;

  // 1..36 grid (12 columns x 3 rows)
  const numCells: string[] = [];
  for (let col = 0; col < 12; col++) {
    for (let row = 0; row < 3; row++) {
      const n = col * 3 + (3 - row);
      const x = startX + col * (cellW + gap);
      const y = startY + row * (cellH + gap);
      const isRed = ROULETTE_RED.has(n);
      const covered = isNumberCoveredByChoice(n, sel);
      const fill = isRed ? (covered ? '#EF4444' : '#991B1B') : covered ? '#2563EB' : '#1E3A8A';
      numCells.push(`
        <rect x="${x}" y="${y}" width="${cellW}" height="${cellH}" rx="9" fill="${fill}" fill-opacity="${sel && !covered ? '0.45' : '1'}" stroke="${covered ? '#FBBF24' : '#475569'}" stroke-width="${covered ? 2.8 : 1.2}"/>
        <text x="${x + cellW / 2}" y="${y + 36}" text-anchor="middle" fill="#FAF5FF" font-size="21" font-weight="900" font-family="DejaVu Sans, Segoe UI, Arial, sans-serif">${n}</text>
      `);
    }
  }

  // Dozens row
  const dozenW = (cellW * 12 + gap * 11 - gap * 2) / 3;
  const dozenY = startY + cellH * 3 + gap * 3 + 6;
  const dozens = [
    { id: '1st12', label: '1st 12 (3x)' },
    { id: '2nd12', label: '2nd 12 (3x)' },
    { id: '3rd12', label: '3rd 12 (3x)' },
  ]
    .map((d, i) => {
      const x = startX + i * (dozenW + gap);
      const active = sel === d.id;
      return `
        <rect x="${x}" y="${dozenY}" width="${dozenW}" height="46" rx="10" fill="${active ? '#4C1D95' : '#150826'}" stroke="${active ? '#FBBF24' : '#6B21A8'}" stroke-width="${active ? 3 : 1.5}"/>
        <text x="${x + dozenW / 2}" y="${dozenY + 29}" text-anchor="middle" fill="${active ? '#FBBF24' : '#FAF5FF'}" font-size="16" font-weight="800" font-family="DejaVu Sans, Segoe UI, Arial, sans-serif">${d.label}</text>
      `;
    })
    .join('');

  // Even-money row
  const outsideW = (cellW * 12 + gap * 11 - gap * 5) / 6;
  const outsideY = dozenY + 54;
  const outsidePads = [
    { id: 'low', label: '1–18', bg: '#150826' },
    { id: 'even', label: 'EVEN', bg: '#150826' },
    { id: 'red', label: 'RED', bg: '#991B1B' },
    { id: 'blue', label: 'BLUE', bg: '#1E3A8A' },
    { id: 'odd', label: 'ODD', bg: '#150826' },
    { id: 'high', label: '19–36', bg: '#150826' },
  ]
    .map((p, i) => {
      const x = startX + i * (outsideW + gap);
      const active = sel === p.id || (p.id === 'blue' && sel === 'black');
      return `
        <rect x="${x}" y="${outsideY}" width="${outsideW}" height="48" rx="10" fill="${p.bg}" stroke="${active ? '#FBBF24' : '#6B21A8'}" stroke-width="${active ? 3 : 1.5}"/>
        <text x="${x + outsideW / 2}" y="${outsideY + 30}" text-anchor="middle" fill="${active ? '#FBBF24' : '#FAF5FF'}" font-size="16" font-weight="900" font-family="DejaVu Sans, Segoe UI, Arial, sans-serif">${p.label}</text>
      `;
    })
    .join('');

  const statusBadge = sel ? `PICKED: ${sel.toUpperCase()}` : 'CHOOSE YOUR BET';
  const body = `
    ${headerBar(width, 'HOKAS BET • ROULETTE CASINO PAD', `Wager: ${formatMoney(params.betCents)} • Select Red, Blue, Odd, Even, Dozens or Exact Number`, statusBadge, accent)}
    ${zeroSvg}
    ${numCells.join('')}
    ${dozens}
    ${outsidePads}
    ${footerBar(width, height, sel ? `Selected: ${sel.toUpperCase()} — Click the RED Start button below to spin!` : 'Click a button below to choose your bet, then press Start', 'European 0–36')}
  `;
  return renderSvgToPng(svgShell(width, height, accent, body));
}

function buildRouletteWheelSvg(params: {
  number: number;
  color: 'red' | 'black' | 'green';
  choice: string;
  betCents: number;
  payoutCents: number;
  won: boolean;
  wheelAngleDeg: number;
  ballAngleDeg: number;
  ballRadius: number;
  spinning: boolean;
  previewNum: number;
}): string {
  const width = 900;
  const height = 400;
  const cx = 196;
  const cy = 224;
  const accent = params.spinning ? '#A855F7' : params.won ? '#22C55E' : '#F43F5E';
  const displayColor = params.color === 'black' ? 'BLUE' : params.color.toUpperCase();
  const pocketHex = params.color === 'red' ? '#DC2626' : params.color === 'green' ? '#16A34A' : '#1D4ED8';

  const segs: string[] = [];
  const total = EURO_WHEEL_ORDER.length;
  for (let i = 0; i < total; i++) {
    const n = EURO_WHEEL_ORDER[i];
    const a1 = ((i / total) * 360 + params.wheelAngleDeg) * (Math.PI / 180);
    const a2 = (((i + 1) / total) * 360 + params.wheelAngleDeg) * (Math.PI / 180);
    const rOut = 118;
    const rIn = 74;
    const x1 = cx + Math.cos(a1) * rOut;
    const y1 = cy + Math.sin(a1) * rOut;
    const x2 = cx + Math.cos(a2) * rOut;
    const y2 = cy + Math.sin(a2) * rOut;
    const x3 = cx + Math.cos(a2) * rIn;
    const y3 = cy + Math.sin(a2) * rIn;
    const x4 = cx + Math.cos(a1) * rIn;
    const y4 = cy + Math.sin(a1) * rIn;
    const segFill = n === 0 ? '#16A34A' : ROULETTE_RED.has(n) ? '#DC2626' : '#1E3A8A';
    const isWinPocket = !params.spinning && n === params.number;
    segs.push(
      `<path d="M ${x1} ${y1} A ${rOut} ${rOut} 0 0 1 ${x2} ${y2} L ${x3} ${y3} A ${rIn} ${rIn} 0 0 0 ${x4} ${y4} Z" fill="${segFill}" stroke="${isWinPocket ? '#FBBF24' : '#090314'}" stroke-width="${isWinPocket ? 2.8 : 1.2}"/>`,
    );
  }

  const ballRad = (params.ballAngleDeg * Math.PI) / 180;
  const bx = cx + Math.cos(ballRad) * params.ballRadius;
  const by = cy + Math.sin(ballRad) * params.ballRadius;

  const badge = params.spinning ? 'WHEEL SPINNING...' : params.won ? `WIN +${formatMoney(params.payoutCents)}` : 'NO HIT';
  const centerNum = params.spinning ? params.previewNum : params.number;
  const centerFill = params.spinning ? '#2E1065' : pocketHex;

  const body = `
    ${headerBar(width, 'HOKAS BET • ROULETTE WHEEL', `Your Bet: ${params.choice.toUpperCase()} • Wager: ${formatMoney(params.betCents)}`, badge, accent)}
    <circle cx="${cx}" cy="${cy}" r="134" fill="#130626" stroke="#FBBF24" stroke-opacity="0.7" stroke-width="5"/>
    <circle cx="${cx}" cy="${cy}" r="123" fill="none" stroke="#A855F7" stroke-opacity="0.5" stroke-width="2"/>
    ${segs.join('')}
    <circle cx="${cx}" cy="${cy}" r="66" fill="${centerFill}" stroke="#FBBF24" stroke-width="3.2"/>
    <text x="${cx}" y="${cy + 15}" text-anchor="middle" fill="#FAF5FF" font-size="44" font-weight="900" font-family="DejaVu Sans, Segoe UI, Arial, sans-serif">${centerNum}</text>
    <!-- Ivory Roulette Ball -->
    <circle cx="${bx}" cy="${by}" r="8.5" fill="#FFFFFF" stroke="#E2E8F0" stroke-width="1.5"/>

    <rect x="364" y="120" width="498" height="214" rx="18" fill="#100622" stroke="#2E1065" stroke-width="1.8"/>
    <text x="394" y="162" fill="#C4B5FD" font-size="13" font-weight="700" font-family="DejaVu Sans, Segoe UI, Arial, sans-serif">${params.spinning ? 'SPIN STATUS' : 'WINNING POCKET'}</text>
    <text x="394" y="204" fill="#FAF5FF" font-size="32" font-weight="900" font-family="DejaVu Sans, Segoe UI, Arial, sans-serif">${params.spinning ? 'BALL ROLLING...' : `${params.number} (${displayColor})`}</text>
    <text x="394" y="248" fill="#C4B5FD" font-size="13" font-weight="700" font-family="DejaVu Sans, Segoe UI, Arial, sans-serif">YOUR PICK: <tspan fill="#FBBF24">${escapeXml(params.choice.toUpperCase())}</tspan></text>
    <text x="640" y="162" fill="#C4B5FD" font-size="13" font-weight="700" font-family="DejaVu Sans, Segoe UI, Arial, sans-serif">PAYOUT</text>
    <text x="640" y="204" fill="${accent}" font-size="32" font-weight="900" font-family="DejaVu Sans, Segoe UI, Arial, sans-serif">${params.spinning ? '???' : escapeXml(formatMoney(params.payoutCents))}</text>
    <text x="394" y="294" fill="#9CA3AF" font-size="12.5" font-family="DejaVu Sans, Segoe UI, Arial, sans-serif">Red / Blue / Even / Odd / Low / High pay 2x • Dozens 3x • Straight 36x</text>
    ${footerBar(width, height, 'Single-Zero European Wheel (0–36)', 'Provably Fair Spin')}
  `;
  return svgShell(width, height, accent, body);
}

export function renderRouletteWheelAnimatedGif(params: {
  number: number;
  color: 'red' | 'black' | 'green';
  choice: string;
  betCents: number;
  payoutCents: number;
  won: boolean;
}): Buffer {
  const pocketIdx = Math.max(0, EURO_WHEEL_ORDER.indexOf(params.number));
  const total = EURO_WHEEL_ORDER.length;
  const finalPocketAngle = ((pocketIdx + 0.5) / total) * 360;
  const frameCount = 14;
  const svgs: string[] = [];

  for (let f = 0; f < frameCount; f++) {
    const isFinal = f >= frameCount - 3;
    const t = Math.min(1, f / (frameCount - 3));
    const wheelAngleDeg = t * 360;
    const targetBallAngle = finalPocketAngle + wheelAngleDeg;
    const ballAngleDeg = isFinal ? targetBallAngle : targetBallAngle - (1 - t) * 540;
    const ballRadius = isFinal ? 96 : Math.round(124 - t * 28);
    const previewNum = EURO_WHEEL_ORDER[(pocketIdx + f * 5) % total];

    svgs.push(
      buildRouletteWheelSvg({
        ...params,
        wheelAngleDeg,
        ballAngleDeg,
        ballRadius,
        spinning: !isFinal,
        previewNum,
      }),
    );
  }
  return renderSvgFramesToGif(svgs, 720, 320, 95, -1);
}

export function renderRouletteResultImage(params: {
  number: number;
  color: 'red' | 'black' | 'green';
  choice: string;
  betCents: number;
  payoutCents: number;
  won: boolean;
}): Buffer {
  const pocketIdx = Math.max(0, EURO_WHEEL_ORDER.indexOf(params.number));
  const pocketAngle = ((pocketIdx + 0.5) / EURO_WHEEL_ORDER.length) * 360;
  return renderSvgToPng(
    buildRouletteWheelSvg({
      ...params,
      wheelAngleDeg: 0,
      ballAngleDeg: pocketAngle,
      ballRadius: 96,
      spinning: false,
      previewNum: params.number,
    }),
  );
}

export function renderPlinkoBoardImage(params: {
  rows: number;
  risk: string;
  pathDirs: number[]; // 0 left, 1 right
  multipliers: number[];
  bucketIndex: number;
  betCents: number;
  payoutCents: number;
}): Buffer {
  const width = 900;
  const height = 470;
  const mult = params.multipliers[params.bucketIndex] ?? 1;
  const accent = mult >= 2 ? '#22C55E' : mult >= 1 ? '#38BDF8' : '#F43F5E';

  const startX = 300;
  const startY = 122;
  const dx = 32;
  const dy = Math.min(24, Math.floor(220 / params.rows));
  const pegs: string[] = [];

  for (let r = 0; r < params.rows; r++) {
    const count = r + 3;
    const rowY = startY + r * dy;
    const rowStartX = startX - ((count - 1) * dx) / 2;
    for (let c = 0; c < count; c++) {
      pegs.push(`<circle cx="${rowStartX + c * dx}" cy="${rowY}" r="3.5" fill="#94A3B8"/>`);
    }
  }

  // Ball path polyline
  let bx = startX;
  const pts: string[] = [`${bx},${startY - 12}`];
  for (let r = 0; r < params.rows; r++) {
    bx += params.pathDirs[r] === 1 ? dx / 2 : -dx / 2;
    pts.push(`${bx},${startY + r * dy + 10}`);
  }

  const buckets = params.multipliers
    .map((m, i) => {
      const bw = 30;
      const totalW = params.multipliers.length * (bw + 4);
      const x = startX - totalW / 2 + i * (bw + 4);
      const y = startY + params.rows * dy + 14;
      const hit = i === params.bucketIndex;
      const bg = hit ? accent : m >= 5 ? '#7C2D12' : m >= 1.5 ? '#1E3A8A' : '#1E293B';
      return `
        <rect x="${x}" y="${y}" width="${bw}" height="28" rx="6" fill="${bg}" stroke="${hit ? '#F8FAFC' : '#334155'}" stroke-width="${hit ? 2 : 1}"/>
        <text x="${x + bw / 2}" y="${y + 18}" text-anchor="middle" fill="#F8FAFC" font-size="10" font-weight="800" font-family="Consolas, monospace">${m}x</text>
      `;
    })
    .join('');

  const body = `
    ${headerBar(width, `PLINKO • ${params.risk.toUpperCase()} (${params.rows} ROWS)`, `Wager: ${formatMoney(params.betCents)}`, `LANDED ${mult}x`, accent)}
    ${pegs.join('')}
    <polyline points="${pts.join(' ')}" fill="none" stroke="#FBBF24" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>
    <circle cx="${bx}" cy="${startY + params.rows * dy + 2}" r="7" fill="#FBBF24" stroke="#F8FAFC" stroke-width="2"/>
    ${buckets}
    <rect x="596" y="122" width="268" height="260" rx="16" fill="#111A2E" stroke="#1E293B"/>
    <text x="622" y="164" fill="#94A3B8" font-size="12" font-weight="700" font-family="Segoe UI, Arial, sans-serif">HIT MULTIPLIER</text>
    <text x="622" y="210" fill="${accent}" font-size="44" font-weight="900" font-family="Segoe UI, Arial, sans-serif">${mult}x</text>
    <text x="622" y="264" fill="#94A3B8" font-size="12" font-weight="700" font-family="Segoe UI, Arial, sans-serif">PAYOUT</text>
    <text x="622" y="300" fill="#F8FAFC" font-size="28" font-weight="800" font-family="Segoe UI, Arial, sans-serif">${escapeXml(formatMoney(params.payoutCents))}</text>
    ${footerBar(width, height, 'Provably Fair Binomial Peg Path', `${params.rows} Rows • ${params.risk}`)}
  `;
  return renderSvgToPng(svgShell(width, height, accent, body));
}

export function renderLimboImage(params: {
  target: number;
  rolled: number;
  betCents: number;
  payoutCents: number;
  won: boolean;
}): Buffer {
  const width = 860;
  const height = 340;
  const accent = params.won ? '#22C55E' : '#F43F5E';
  const body = `
    ${headerBar(width, 'LIMBO MULTIPLIER', `Target: ${params.target.toFixed(2)}x • Wager: ${formatMoney(params.betCents)}`, params.won ? `HIT ${params.target.toFixed(2)}x` : 'MISSED', accent)}
    <rect x="44" y="120" width="374" height="156" rx="16" fill="#111A2E" stroke="${accent}" stroke-width="2"/>
    <text x="231" y="162" text-anchor="middle" fill="#94A3B8" font-size="13" font-weight="700" font-family="Segoe UI, Arial, sans-serif">ROLLED MULTIPLIER</text>
    <text x="231" y="226" text-anchor="middle" fill="${accent}" font-size="56" font-weight="900" font-family="Segoe UI, Arial, sans-serif">${params.rolled.toFixed(2)}x</text>

    <rect x="442" y="120" width="374" height="156" rx="16" fill="#111A2E" stroke="#1E293B"/>
    <text x="470" y="164" fill="#94A3B8" font-size="13" font-weight="700" font-family="Segoe UI, Arial, sans-serif">TARGET NEEDED</text>
    <text x="470" y="198" fill="#F8FAFC" font-size="26" font-weight="800" font-family="Segoe UI, Arial, sans-serif">${params.target.toFixed(2)}x</text>
    <text x="660" y="164" fill="#94A3B8" font-size="13" font-weight="700" font-family="Segoe UI, Arial, sans-serif">PAYOUT</text>
    <text x="660" y="198" fill="${accent}" font-size="26" font-weight="800" font-family="Segoe UI, Arial, sans-serif">${escapeXml(formatMoney(params.payoutCents))}</text>
    <text x="470" y="246" fill="#64748B" font-size="13" font-family="Segoe UI, Arial, sans-serif">Win chance: ${(98 / params.target).toFixed(2)}%</text>
    ${footerBar(width, height, '98% RTP Provably Fair Limbo', 'Instant Outcome')}
  `;
  return renderSvgToPng(svgShell(width, height, accent, body));
}

function buildKenoSvg(
  params: {
    picks: number[];
    drawn: number[];
    betCents: number;
    payoutCents: number;
    multiplier: number;
  },
  revealedCount: number,
  phase = 0,
): string {
  const width = 920;
  const height = 456;
  const pickSet = new Set(params.picks);
  const isSelecting = params.drawn.length === 0;
  const activeDrawn = isSelecting ? [] : params.drawn.slice(0, revealedCount);
  const activeDrawnSet = new Set(activeDrawn);
  const fullReveal = !isSelecting && revealedCount >= params.drawn.length;
  const hits = params.picks.filter((n) => activeDrawnSet.has(n)).length;
  const accent = isSelecting
    ? '#22C55E'
    : !fullReveal
      ? '#A855F7'
      : params.payoutCents > 0
        ? '#FACC15'
        : '#F43F5E';

  const goldDefs = `
    <defs>
      <linearGradient id="goldBrickGrad" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stop-color="#FEF08A"/>
        <stop offset="45%" stop-color="#FACC15"/>
        <stop offset="100%" stop-color="#B45309"/>
      </linearGradient>
      <linearGradient id="goldBrickInner" x1="0%" y1="0%" x2="0%" y2="100%">
        <stop offset="0%" stop-color="#FDE047"/>
        <stop offset="100%" stop-color="#D97706"/>
      </linearGradient>
    </defs>
  `;

  const cells: string[] = [];
  for (let n = 1; n <= 20; n++) {
    const col = (n - 1) % 5;
    const row = Math.floor((n - 1) / 5);
    const x = 44 + col * 94;
    const y = 114 + row * 72;
    const isPick = pickSet.has(n);
    const isDrawn = activeDrawnSet.has(n);

    if (isSelecting) {
      const fill = isPick ? '#14532D' : '#130726';
      const stroke = isPick ? '#22C55E' : '#3B1D6A';
      const textCol = isPick ? '#FFFFFF' : '#E9D5FF';
      const badge = isPick ? `<circle cx="${x + 70}" cy="${y + 14}" r="4.5" fill="#4ADE80"/>` : '';
      cells.push(`
        <rect x="${x}" y="${y}" width="84" height="62" rx="13" fill="${fill}" stroke="${stroke}" stroke-width="${isPick ? 2.6 : 1.5}"/>
        <text x="${x + 42}" y="${y + 39}" text-anchor="middle" fill="${textCol}" font-size="24" font-weight="900" font-family="DejaVu Sans, Segoe UI, Arial, sans-serif">${n}</text>
        ${badge}
      `);
      continue;
    }

    if (isPick && isDrawn) {
      // Matched Hit -> Shiny 3D Gold Brick!
      const sparkleOffset = (phase % 2) * 0.35 + 0.65;
      cells.push(`
        <rect x="${x + 2}" y="${y + 4}" width="84" height="62" rx="12" fill="#451A03" fill-opacity="0.85"/>
        <rect x="${x}" y="${y}" width="84" height="62" rx="12" fill="url(#goldBrickGrad)" stroke="#FEF9C3" stroke-width="2.4"/>
        <rect x="${x + 6}" y="${y + 6}" width="72" height="50" rx="8" fill="url(#goldBrickInner)" stroke="#92400E" stroke-width="1.2"/>
        <polygon points="${x + 10},${y + 8} ${x + 36},${y + 8} ${x + 20},${y + 54} ${x + 8},${y + 54}" fill="#FFFFFF" fill-opacity="0.22"/>
        <text x="${x + 42}" y="${y + 40}" text-anchor="middle" fill="#271202" font-size="25" font-weight="900" font-family="DejaVu Sans, Segoe UI, Arial, sans-serif">${n}</text>
        <circle cx="${x + 71}" cy="${y + 14}" r="4" fill="#FFFFFF" fill-opacity="${sparkleOffset.toFixed(2)}"/>
      `);
      continue;
    }

    if (isDrawn) {
      // Drawn number (not picked by user)
      cells.push(`
        <rect x="${x}" y="${y}" width="84" height="62" rx="13" fill="#431407" stroke="#F59E0B" stroke-width="2.4"/>
        <text x="${x + 42}" y="${y + 39}" text-anchor="middle" fill="#FDE68A" font-size="24" font-weight="900" font-family="DejaVu Sans, Segoe UI, Arial, sans-serif">${n}</text>
      `);
      continue;
    }

    if (isPick && !fullReveal) {
      // Waiting pick during draw animation
      cells.push(`
        <rect x="${x}" y="${y}" width="84" height="62" rx="13" fill="#2E1065" stroke="#A855F7" stroke-width="2.2"/>
        <text x="${x + 42}" y="${y + 39}" text-anchor="middle" fill="#E9D5FF" font-size="24" font-weight="900" font-family="DejaVu Sans, Segoe UI, Arial, sans-serif">${n}</text>
      `);
      continue;
    }

    // Empty / non-hit blocks go black progressively during draw and stay black at end
    const progress = revealedCount / Math.max(1, params.drawn.length);
    const tileThreshold = (n / 20) * 0.85;
    const isBlacked = fullReveal || progress >= tileThreshold;
    const fill = isPick ? '#1A0B2E' : isBlacked ? '#050209' : '#130726';
    const stroke = isPick ? '#581C87' : isBlacked ? '#141020' : '#3B1D6A';
    const textCol = isPick ? '#9333EA' : isBlacked ? '#2D2A3E' : '#8B5CF6';

    cells.push(`
      <rect x="${x}" y="${y}" width="84" height="62" rx="13" fill="${fill}" stroke="${stroke}" stroke-width="${isPick ? 2 : 1.3}"/>
      <text x="${x + 42}" y="${y + 39}" text-anchor="middle" fill="${textCol}" font-size="22" font-weight="800" font-family="DejaVu Sans, Segoe UI, Arial, sans-serif">${n}</text>
    `);
  }

  const ballsSvg = activeDrawn
    .slice(0, 8)
    .map((num, idx) => {
      const col = idx % 4;
      const row = Math.floor(idx / 4);
      const bx = 576 + col * 72;
      const by = 216 + row * 44;
      const isHit = pickSet.has(num);
      return `
        <circle cx="${bx}" cy="${by}" r="18" fill="${isHit ? '#F59E0B' : '#1E0B36'}" stroke="${isHit ? '#FEF08A' : '#A855F7'}" stroke-width="2.2"/>
        <text x="${bx}" y="${by + 6}" text-anchor="middle" fill="${isHit ? '#271202' : '#FAF5FF'}" font-size="14" font-weight="900" font-family="DejaVu Sans, Segoe UI, Arial, sans-serif">${num}</text>
      `;
    })
    .join('');

  const badgeText = isSelecting
    ? `SELECTED: ${params.picks.length}/8`
    : !fullReveal
      ? `DRAWING: ${revealedCount}/${params.drawn.length}`
      : `${hits} HITS • ${params.multiplier.toFixed(2)}x`;

  const body = `
    ${goldDefs}
    ${headerBar(width, 'HOKAS BET • KENO 20-BALL', isSelecting ? `Wager: ${formatMoney(params.betCents)} • Tap numbers (1–8), then press Green Start!` : !fullReveal ? `Drawing winning balls (${revealedCount}/8)...` : `Picked ${params.picks.length} numbers • 8 winning balls drawn`, badgeText, accent)}
    ${cells.join('')}
    <rect x="530" y="114" width="354" height="278" rx="18" fill="#100622" stroke="#2E1065" stroke-width="1.8"/>
    <text x="556" y="152" fill="#C4B5FD" font-size="12" font-weight="700" font-family="DejaVu Sans, Segoe UI, Arial, sans-serif">${isSelecting ? 'SELECTED NUMBERS' : 'MATCHES &amp; BALLS DRAWN'}</text>
    <text x="556" y="186" fill="${accent}" font-size="28" font-weight="900" font-family="DejaVu Sans, Segoe UI, Arial, sans-serif">${isSelecting ? `${params.picks.length} / 8 Picks` : `${hits} / ${params.picks.length} Hits`}</text>
    ${isSelecting ? `<text x="556" y="226" fill="#E9D5FF" font-size="14" font-weight="700" font-family="DejaVu Sans, Segoe UI, Arial, sans-serif">${params.picks.length > 0 ? escapeXml(params.picks.slice().sort((a, b) => a - b).join(', ')) : 'No numbers selected yet'}</text>` : ballsSvg}
    <line x1="556" y1="290" x2="858" y2="290" stroke="#2E1065"/>
    <text x="556" y="324" fill="#C4B5FD" font-size="12" font-weight="700" font-family="DejaVu Sans, Segoe UI, Arial, sans-serif">WAGER</text>
    <text x="556" y="356" fill="#FAF5FF" font-size="22" font-weight="800" font-family="DejaVu Sans, Segoe UI, Arial, sans-serif">${escapeXml(formatMoney(params.betCents))}</text>
    <text x="720" y="324" fill="#C4B5FD" font-size="12" font-weight="700" font-family="DejaVu Sans, Segoe UI, Arial, sans-serif">${isSelecting || !fullReveal ? 'STATUS' : 'PAYOUT'}</text>
    <text x="720" y="356" fill="${accent}" font-size="24" font-weight="900" font-family="DejaVu Sans, Segoe UI, Arial, sans-serif">${isSelecting ? 'READY' : !fullReveal ? 'LIVE...' : escapeXml(formatMoney(params.payoutCents))}</text>
    ${footerBar(width, height, isSelecting ? 'Selected numbers turn GREEN • Click Green Start to draw 8 balls' : 'Gold Brick = Matched Hit • Black = Empty • Amber = Drawn', 'Provably Fair Keno')}
  `;
  return svgShell(width, height, accent, body);
}

export function renderKenoBoardImage(params: {
  picks: number[];
  drawn: number[];
  betCents: number;
  payoutCents: number;
  multiplier: number;
}): Buffer {
  return renderSvgToPng(buildKenoSvg(params, params.drawn.length, 0));
}

export function renderKenoAnimatedGif(params: {
  picks: number[];
  drawn: number[];
  betCents: number;
  payoutCents: number;
  multiplier: number;
}): Buffer {
  const svgs: string[] = [];
  const total = params.drawn.length;
  for (let r = 0; r <= total; r++) {
    svgs.push(buildKenoSvg(params, r, r));
  }
  svgs.push(buildKenoSvg(params, total, total + 1));
  svgs.push(buildKenoSvg(params, total, total + 2));
  return renderSvgFramesToGif(svgs, 920, 456, 175, -1);
}

export function renderTowersImage(params: {
  floors: number;
  cols: number;
  bombsPerFloor: number[];
  picks: number[];
  currentFloor: number;
  busted: boolean;
  finished: boolean;
  betCents: number;
  multiplier: number;
  payoutCents: number;
}): Buffer {
  const width = 900;
  const height = 490;
  const accent = params.busted ? '#F43F5E' : params.finished ? '#22C55E' : '#A855F7';
  const bombUri = getSlotIconUri('BOMB');

  const rowsSvg: string[] = [];
  for (let f = params.floors - 1; f >= 0; f--) {
    const visualRow = params.floors - 1 - f;
    const y = 110 + visualRow * 40;
    const isCurrent = !params.finished && f === params.currentFloor;
    const pickedCol = params.picks[f];
    const bombCol = params.bombsPerFloor[f];

    rowsSvg.push(`<text x="48" y="${y + 24}" fill="${isCurrent ? '#C084FC' : '#64748B'}" font-size="13" font-weight="800" font-family="DejaVu Sans Mono, Consolas, monospace">F${f + 1}</text>`);

    for (let c = 0; c < params.cols; c++) {
      const x = 94 + c * 92;
      const reveal = params.finished || f < params.currentFloor;
      const isBomb = reveal && c === bombCol;
      const isSafePick = pickedCol === c && c !== bombCol;
      const fill = isBomb ? '#4C0519' : isSafePick ? '#064E3B' : isCurrent ? '#2E1065' : '#120724';
      const stroke = isBomb ? '#F43F5E' : isSafePick ? '#22C55E' : isCurrent ? '#A855F7' : '#2E1065';

      let cellContent = '';
      if (isBomb) {
        cellContent = bombUri
          ? `<image href="${bombUri}" x="${x + 28}" y="${y + 2}" width="28" height="28" preserveAspectRatio="xMidYMid meet"/>`
          : `<text x="${x + 42}" y="${y + 21}" text-anchor="middle" fill="#FDA4AF" font-size="12" font-weight="800" font-family="DejaVu Sans, Segoe UI, Arial, sans-serif">BOMB</text>`;
      } else if (isSafePick) {
        const cx = x + 42;
        const cy = y + 16;
        cellContent = `
          <polygon points="${cx - 10},${cy - 4} ${cx - 5},${cy - 10} ${cx + 5},${cy - 10} ${cx + 10},${cy - 4} ${cx},${cy + 10}" fill="#10B981" stroke="#A7F3D0" stroke-width="1.3"/>
          <polygon points="${cx - 5},${cy - 10} ${cx + 5},${cy - 10} ${cx},${cy - 3}" fill="#6EE7B7"/>
          <polygon points="${cx - 10},${cy - 4} ${cx + 10},${cy - 4} ${cx},${cy + 10}" fill="#059669" fill-opacity="0.7"/>
        `;
      } else {
        const label = isCurrent ? `TILE ${c + 1}` : '—';
        const txtCol = isCurrent ? '#E9D5FF' : '#475569';
        cellContent = `<text x="${x + 42}" y="${y + 21}" text-anchor="middle" fill="${txtCol}" font-size="12" font-weight="800" font-family="DejaVu Sans, Segoe UI, Arial, sans-serif">${label}</text>`;
      }

      rowsSvg.push(`
        <rect x="${x}" y="${y}" width="84" height="32" rx="8" fill="${fill}" stroke="${stroke}" stroke-width="1.8"/>
        ${cellContent}
      `);
    }
  }

  const body = `
    ${headerBar(width, 'DRAGON TOWERS', `Climb ${params.floors} floors avoiding the hidden bomb`, params.busted ? 'BUSTED' : params.finished ? 'CASHED OUT' : `FLOOR ${params.currentFloor + 1}`, accent)}
    ${rowsSvg.join('')}
    <rect x="496" y="114" width="368" height="312" rx="16" fill="#120724" stroke="#2E1065"/>
    <text x="524" y="160" fill="#C4B5FD" font-size="13" font-weight="700" font-family="DejaVu Sans, Segoe UI, Arial, sans-serif">CURRENT MULTIPLIER</text>
    <text x="524" y="210" fill="${accent}" font-size="44" font-weight="900" font-family="DejaVu Sans, Segoe UI, Arial, sans-serif">${params.multiplier.toFixed(2)}x</text>
    <text x="524" y="264" fill="#C4B5FD" font-size="13" font-weight="700" font-family="DejaVu Sans, Segoe UI, Arial, sans-serif">BET AMOUNT</text>
    <text x="524" y="294" fill="#FAF5FF" font-size="22" font-weight="800" font-family="DejaVu Sans, Segoe UI, Arial, sans-serif">${escapeXml(formatMoney(params.betCents))}</text>
    <text x="524" y="346" fill="#C4B5FD" font-size="13" font-weight="700" font-family="DejaVu Sans, Segoe UI, Arial, sans-serif">CASH-OUT VALUE</text>
    <text x="524" y="382" fill="#22C55E" font-size="28" font-weight="800" font-family="DejaVu Sans, Segoe UI, Arial, sans-serif">${escapeXml(formatMoney(params.payoutCents))}</text>
    ${footerBar(width, height, 'Green Diamond = Safe • Pick a tile or Cash Out anytime', 'Provably Fair Tower')}
  `;
  return renderSvgToPng(svgShell(width, height, accent, body));
}

export function renderHiloImage(params: {
  currentCard: CardSpec;
  previousCard: CardSpec | null;
  streak: number;
  multiplier: number;
  betCents: number;
  payoutCents: number;
  status: 'active' | 'won' | 'lost';
}): Buffer {
  const width = 900;
  const height = 420;
  const accent = params.status === 'lost' ? '#F43F5E' : params.status === 'won' ? '#22C55E' : '#A855F7';
  const rankMap: Record<string, number> = { A: 1, '2': 2, '3': 3, '4': 4, '5': 5, '6': 6, '7': 7, '8': 8, '9': 9, '10': 10, J: 11, Q: 12, K: 13 };
  const val = rankMap[params.currentCard.rank] ?? 7;
  const hiChance = ((Math.max(0, 13 - val) / 12) * 100).toFixed(0);
  const loChance = ((Math.max(0, val - 1) / 12) * 100).toFixed(0);

  const body = `
    <defs>
      <radialGradient id="hiloFelt" cx="35%" cy="50%" r="75%">
        <stop offset="0%" stop-color="#220D42"/>
        <stop offset="100%" stop-color="#0A0416"/>
      </radialGradient>
    </defs>
    ${headerBar(width, 'HOKAS BET • HI-LO STREAK', `Wager: ${formatMoney(params.betCents)} • Streak: ${params.streak}`, params.status === 'lost' ? 'WRONG GUESS' : params.status === 'won' ? 'CASHED OUT' : `${params.multiplier.toFixed(2)}x LIVE`, accent)}
    <rect x="36" y="108" width="440" height="248" rx="18" fill="url(#hiloFelt)" stroke="#A855F7" stroke-opacity="0.45" stroke-width="2"/>
    ${params.previousCard ? drawPlayingCard(62, 146, 114, 166, params.previousCard.rank, params.previousCard.suit) : drawPlayingCard(62, 146, 114, 166, 'A', 'S', true)}
    <circle cx="212" cy="229" r="20" fill="#2E1065" stroke="#A855F7" stroke-width="1.8"/>
    <text x="212" y="236" text-anchor="middle" fill="#E9D5FF" font-size="22" font-weight="900" font-family="DejaVu Sans, Segoe UI, Arial, sans-serif">→</text>
    ${drawPlayingCard(252, 134, 136, 196, params.currentCard.rank, params.currentCard.suit)}
    <text x="119" y="338" text-anchor="middle" fill="#A78BFA" font-size="11.5" font-weight="700" font-family="DejaVu Sans, Segoe UI, Arial, sans-serif">${params.previousCard ? 'PREVIOUS' : 'DECK SHOE'}</text>
    <text x="320" y="346" text-anchor="middle" fill="#FAF5FF" font-size="12" font-weight="800" font-family="DejaVu Sans, Segoe UI, Arial, sans-serif">ACTIVE CARD</text>

    <rect x="498" y="108" width="366" height="248" rx="18" fill="#100622" stroke="#2E1065" stroke-width="1.8"/>
    <text x="526" y="148" fill="#C4B5FD" font-size="12" font-weight="700" font-family="DejaVu Sans, Segoe UI, Arial, sans-serif">CURRENT MULTIPLIER</text>
    <text x="526" y="196" fill="${accent}" font-size="46" font-weight="900" font-family="DejaVu Sans, Segoe UI, Arial, sans-serif">${params.multiplier.toFixed(2)}x</text>
    <text x="526" y="238" fill="#C4B5FD" font-size="12" font-weight="700" font-family="DejaVu Sans, Segoe UI, Arial, sans-serif">CASH-OUT VALUE</text>
    <text x="526" y="274" fill="#22C55E" font-size="28" font-weight="900" font-family="DejaVu Sans, Segoe UI, Arial, sans-serif">${escapeXml(formatMoney(params.payoutCents))}</text>
    <rect x="526" y="296" width="148" height="38" rx="10" fill="#1E0B36" stroke="#A855F7" stroke-opacity="0.5"/>
    <text x="600" y="320" text-anchor="middle" fill="#E9D5FF" font-size="13" font-weight="800" font-family="DejaVu Sans, Segoe UI, Arial, sans-serif">HIGHER: ${hiChance}%</text>
    <rect x="688" y="296" width="148" height="38" rx="10" fill="#1E0B36" stroke="#A855F7" stroke-opacity="0.5"/>
    <text x="762" y="320" text-anchor="middle" fill="#E9D5FF" font-size="13" font-weight="800" font-family="DejaVu Sans, Segoe UI, Arial, sans-serif">LOWER: ${loChance}%</text>
    ${footerBar(width, height, 'Ace is low (1), King is high (13) • Ties push safely', `Streak: ${params.streak}`)}
  `;
  return renderSvgToPng(svgShell(width, height, accent, body));
}
