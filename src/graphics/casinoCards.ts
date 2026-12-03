import fs from 'node:fs';
import path from 'node:path';
import { formatMoney, RANK_TIERS, type RankTier } from '../config.js';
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

const SLOT_ASSET_FILES: Record<string, string> = {
  '777': 'slot_777.jpg',
  DIA: 'slot_dia.jpg',
  CRN: 'slot_crn.jpg',
  BEL: 'slot_bel.jpg',
  STR: 'slot_str.jpg',
  CHR: 'slot_chr.jpg',
};

const slotIconCache = new Map<string, string>();

function getSlotIconUri(sym: string): string | null {
  const cached = slotIconCache.get(sym);
  if (cached) return cached;
  const file = SLOT_ASSET_FILES[sym];
  if (!file) return null;

  const candidates = [
    path.resolve(process.cwd(), 'assets', file),
    path.resolve(import.meta.dirname, '..', '..', 'assets', file),
  ];
  for (const p of candidates) {
    if (fs.existsSync(p)) {
      const uri = `data:image/jpeg;base64,${fs.readFileSync(p).toString('base64')}`;
      slotIconCache.set(sym, uri);
      return uri;
    }
  }
  return null;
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

      return `
        <g>
          <rect x="${x}" y="${y}" width="426" height="${cardH}" rx="14" fill="#111A2E" stroke="#1E293B" stroke-width="1.5"/>
          <circle cx="${x + 38}" cy="${y + 46}" r="22" fill="${c.color}" fill-opacity="0.2" stroke="${c.color}" stroke-width="2"/>
          <text x="${x + 38}" y="${y + 52}" text-anchor="middle" fill="#F8FAFC" font-size="13" font-weight="800" font-family="Segoe UI, Arial, sans-serif">${escapeXml(c.symbol)}</text>
          <text x="${x + 74}" y="${y + 38}" fill="#F8FAFC" font-size="17" font-weight="700" font-family="Segoe UI, Arial, sans-serif">${escapeXml(c.symbol)} <tspan fill="#64748B" font-size="13" font-weight="600">• ${escapeXml(c.network)}</tspan></text>
          <text x="${x + 74}" y="${y + 64}" fill="#94A3B8" font-size="15" font-weight="600" font-family="Consolas, monospace">${escapeXml(amtStr)} ${escapeXml(c.symbol)}</text>
          <text x="${x + 408}" y="${y + 39}" text-anchor="end" fill="#F8FAFC" font-size="18" font-weight="800" font-family="Segoe UI, Arial, sans-serif">${escapeXml(formatMoney(c.usdValueCents))}</text>
          <rect x="${x + 318}" y="${y + 52}" width="90" height="22" rx="11" fill="${statusColor}" fill-opacity="0.16" stroke="${statusColor}" stroke-opacity="0.5"/>
          <text x="${x + 363}" y="${y + 67}" text-anchor="middle" fill="${statusColor}" font-size="11" font-weight="700" font-family="Segoe UI, Arial, sans-serif">${statusLabel}</text>
        </g>
      `;
    })
    .join('');

  const body = `
    ${headerBar(width, 'HOUSE LIQUIDITY VAULT', 'Live Apirone balances available for /withdraw', sandbox ? 'SANDBOX MODE' : 'APIRONE LIVE', sandbox ? '#F59E0B' : '#22C55E')}
    <rect x="36" y="106" width="${width - 72}" height="56" rx="14" fill="#0D1526" stroke="#1E293B" stroke-width="1.5"/>
    <text x="58" y="140" fill="#94A3B8" font-size="15" font-weight="600" font-family="Segoe UI, Arial, sans-serif">TOTAL WITHDRAWABLE HOUSE FUNDS</text>
    <text x="${width - 58}" y="142" text-anchor="end" fill="#38BDF8" font-size="26" font-weight="800" font-family="Segoe UI, Arial, sans-serif">${escapeXml(formatMoney(totalUsdCents))}</text>
    ${cards}
    ${footerBar(width, height, 'Powered by Apirone API v2 • Instant Crypto Liquidity', new Date().toUTCString().slice(0, 25))}
  `;

  return renderSvgToPng(svgShell(width, height, '#38BDF8', body));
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

export function renderBalanceCardImage(params: {
  username: string;
  balanceCents: number;
  avatarDataUri?: string | null;
}): Buffer {
  const width = 820;
  const height = 230;
  const initial = (params.username.trim()[0] ?? 'H').toUpperCase();

  const avatarSvg = params.avatarDataUri
    ? `
      <defs>
        <clipPath id="pfpClip">
          <circle cx="110" cy="115" r="56"/>
        </clipPath>
      </defs>
      <circle cx="110" cy="115" r="62" fill="#A855F7" fill-opacity="0.25" stroke="#C084FC" stroke-width="3"/>
      <image href="${params.avatarDataUri}" x="54" y="59" width="112" height="112" clip-path="url(#pfpClip)" preserveAspectRatio="xMidYMid slice"/>
    `
    : `
      <circle cx="110" cy="115" r="60" fill="#2E1065" stroke="#A855F7" stroke-width="3"/>
      <text x="110" y="132" text-anchor="middle" fill="#FAF5FF" font-size="48" font-weight="900" font-family="DejaVu Sans, Segoe UI, Arial, sans-serif">${escapeXml(initial)}</text>
    `;

  const body = `
    ${avatarSvg}
    <text x="200" y="92" fill="#C4B5FD" font-size="16" font-weight="700" letter-spacing="1.2" font-family="DejaVu Sans, Segoe UI, Arial, sans-serif">HOKAS BET • WALLET</text>
    <text x="200" y="128" fill="#FAF5FF" font-size="34" font-weight="900" font-family="DejaVu Sans, Segoe UI, Arial, sans-serif">${escapeXml(params.username)}</text>
    <rect x="498" y="54" width="286" height="122" rx="18" fill="#130826" fill-opacity="0.92" stroke="#A855F7" stroke-opacity="0.65" stroke-width="2"/>
    <text x="524" y="92" fill="#C4B5FD" font-size="13" font-weight="800" letter-spacing="1" font-family="DejaVu Sans, Segoe UI, Arial, sans-serif">BALANCE</text>
    <text x="524" y="144" fill="#22C55E" font-size="40" font-weight="900" font-family="DejaVu Sans, Segoe UI, Arial, sans-serif">${escapeXml(formatMoney(params.balanceCents))}</text>
  `;

  return renderSvgToPng(svgShell(width, height, '#A855F7', body));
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
  const height = 470;
  const renderHand = (cards: CardSpec[], y: number) =>
    cards.map((c, i) => drawPlayingCard(50 + i * 96, y, 86, 122, c.rank, c.suit, Boolean(c.hidden))).join('');

  // Luxury stacked deck shoe on the felt
  const pulse = params.shufflingPulse ?? 0;
  const deckShoe = `
    <g transform="translate(534, 134)">
      <rect x="${4 + pulse}" y="8" width="76" height="106" rx="11" fill="#120524" stroke="#7E22CE" stroke-width="1.5"/>
      <rect x="${2 - pulse}" y="4" width="76" height="106" rx="11" fill="#1B0933" stroke="#9333EA" stroke-width="1.5"/>
      ${drawPlayingCard(0, 0, 76, 106, 'A', 'S', true)}
    </g>
  `;

  const body = `
    <defs>
      <radialGradient id="bjFelt" cx="45%" cy="45%" r="75%">
        <stop offset="0%" stop-color="#220D42"/>
        <stop offset="65%" stop-color="#130628"/>
        <stop offset="100%" stop-color="#090314"/>
      </radialGradient>
    </defs>
    ${headerBar(width, 'HOKAS BET • BLACKJACK', `Wager: ${formatMoney(params.betCents)} • Pays 3:2 on Natural Blackjack`, params.statusText, params.statusColor)}
    <rect x="34" y="104" width="${width - 68}" height="308" rx="22" fill="url(#bjFelt)" stroke="#A855F7" stroke-opacity="0.55" stroke-width="2.2"/>
    <path d="M 60 258 Q 330 226 610 258" fill="none" stroke="#FBBF24" stroke-opacity="0.28" stroke-width="1.6" stroke-dasharray="6 5"/>
    <text x="335" y="250" text-anchor="middle" fill="#FBBF24" fill-opacity="0.45" font-size="11" font-weight="800" letter-spacing="1.5" font-family="DejaVu Sans, Segoe UI, Arial, sans-serif">BLACKJACK PAYS 3 TO 2 • DEALER STANDS ON ALL 17s</text>

    <text x="50" y="128" fill="#E9D5FF" font-size="13" font-weight="800" font-family="DejaVu Sans, Segoe UI, Arial, sans-serif">DEALER HAND (${escapeXml(String(params.dealerValue))})</text>
    ${renderHand(params.dealerCards, 138)}

    <text x="50" y="288" fill="#E9D5FF" font-size="13" font-weight="800" font-family="DejaVu Sans, Segoe UI, Arial, sans-serif">YOUR HAND (${escapeXml(String(params.playerValue))})</text>
    ${renderHand(params.playerCards, 298)}

    ${deckShoe}
    ${params.slidingCard ? drawPlayingCard(params.slidingCard.x, params.slidingCard.y, 86, 122, params.slidingCard.card.rank, params.slidingCard.card.suit, Boolean(params.slidingCard.card.hidden)) : ''}

    <rect x="644" y="126" width="206" height="264" rx="16" fill="#0B0418" fill-opacity="0.88" stroke="#A855F7" stroke-opacity="0.45" stroke-width="1.5"/>
    <text x="747" y="168" text-anchor="middle" fill="#C4B5FD" font-size="12" font-weight="700" font-family="DejaVu Sans, Segoe UI, Arial, sans-serif">TOTAL WAGER</text>
    <text x="747" y="200" text-anchor="middle" fill="#FAF5FF" font-size="25" font-weight="900" font-family="DejaVu Sans, Segoe UI, Arial, sans-serif">${escapeXml(formatMoney(params.betCents))}</text>
    <line x1="668" y1="226" x2="826" y2="226" stroke="#2E1065"/>
    <text x="747" y="260" text-anchor="middle" fill="#C4B5FD" font-size="12" font-weight="700" font-family="DejaVu Sans, Segoe UI, Arial, sans-serif">PAYOUT</text>
    <text x="747" y="296" text-anchor="middle" fill="${params.statusColor}" font-size="28" font-weight="900" font-family="DejaVu Sans, Segoe UI, Arial, sans-serif">${escapeXml(formatMoney(params.payoutCents))}</text>
    <rect x="668" y="324" width="158" height="36" rx="10" fill="${params.statusColor}" fill-opacity="0.16" stroke="${params.statusColor}" stroke-opacity="0.5"/>
    <text x="747" y="347" text-anchor="middle" fill="${params.statusColor}" font-size="12.5" font-weight="800" font-family="DejaVu Sans, Segoe UI, Arial, sans-serif">${escapeXml(params.statusText)}</text>
    ${footerBar(width, height, 'Provably Fair 52-Card Shoe • Royal Velvet Table', 'Blackjack 21')}
  `;
  return svgShell(width, height, params.statusColor, body);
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
  const coinColor = params.result === 'heads' ? '#FBBF24' : '#94A3B8';
  const body = `
    ${headerBar(width, 'COINFLIP 50/50', `Your Pick: ${params.choice.toUpperCase()} • Wager: ${formatMoney(params.betCents)}`, params.won ? 'YOU WON 1.96x' : 'YOU LOST', accent)}
    <circle cx="176" cy="204" r="74" fill="${coinColor}" fill-opacity="0.16" stroke="${coinColor}" stroke-width="6"/>
    <circle cx="176" cy="204" r="56" fill="none" stroke="${coinColor}" stroke-dasharray="6 4" stroke-width="2"/>
    <text x="176" y="216" text-anchor="middle" fill="${coinColor}" font-size="30" font-weight="900" font-family="Segoe UI, Arial, sans-serif">${params.result.toUpperCase()}</text>
    <rect x="300" y="130" width="516" height="148" rx="16" fill="#111A2E" stroke="#1E293B"/>
    <text x="330" y="172" fill="#94A3B8" font-size="14" font-weight="700" font-family="Segoe UI, Arial, sans-serif">COIN LANDED ON</text>
    <text x="330" y="208" fill="#F8FAFC" font-size="28" font-weight="800" font-family="Segoe UI, Arial, sans-serif">${params.result.toUpperCase()}</text>
    <text x="580" y="172" fill="#94A3B8" font-size="14" font-weight="700" font-family="Segoe UI, Arial, sans-serif">PAYOUT</text>
    <text x="580" y="208" fill="${accent}" font-size="28" font-weight="800" font-family="Segoe UI, Arial, sans-serif">${escapeXml(formatMoney(params.payoutCents))}</text>
    <text x="330" y="250" fill="#64748B" font-size="13" font-family="Segoe UI, Arial, sans-serif">2% House Edge • Instant Settlement</text>
    ${footerBar(width, height, 'Provably Fair Binary Outcome', '1.96x Multiplier')}
  `;
  return renderSvgToPng(svgShell(width, height, accent, body));
}

export function renderRouletteResultImage(params: {
  number: number;
  color: 'red' | 'black' | 'green';
  choice: string;
  betCents: number;
  payoutCents: number;
  won: boolean;
}): Buffer {
  const width = 900;
  const height = 370;
  const pocketHex = params.color === 'red' ? '#EF4444' : params.color === 'green' ? '#22C55E' : '#1E293B';
  const accent = params.won ? '#22C55E' : '#F43F5E';

  // Wheel ring segments around center
  const segs: string[] = [];
  const totalSegs = 18;
  for (let i = 0; i < totalSegs; i++) {
    const a1 = (i / totalSegs) * Math.PI * 2;
    const a2 = ((i + 1) / totalSegs) * Math.PI * 2;
    const rOuter = 94;
    const rInner = 64;
    const x1 = 164 + Math.cos(a1) * rOuter;
    const y1 = 214 + Math.sin(a1) * rOuter;
    const x2 = 164 + Math.cos(a2) * rOuter;
    const y2 = 214 + Math.sin(a2) * rOuter;
    const x3 = 164 + Math.cos(a2) * rInner;
    const y3 = 214 + Math.sin(a2) * rInner;
    const x4 = 164 + Math.cos(a1) * rInner;
    const y4 = 214 + Math.sin(a1) * rInner;
    const segFill = i === 0 ? '#22C55E' : i % 2 === 0 ? '#EF4444' : '#0F172A';
    segs.push(`<path d="M ${x1} ${y1} A ${rOuter} ${rOuter} 0 0 1 ${x2} ${y2} L ${x3} ${y3} A ${rInner} ${rInner} 0 0 0 ${x4} ${y4} Z" fill="${segFill}" stroke="#334155" stroke-width="1"/>`);
  }

  const body = `
    ${headerBar(width, 'EUROPEAN ROULETTE', `Your Bet: ${params.choice.toUpperCase()} • Wager: ${formatMoney(params.betCents)}`, params.won ? `WIN +${formatMoney(params.payoutCents)}` : 'NO HIT', accent)}
    ${segs.join('')}
    <circle cx="164" cy="214" r="54" fill="${pocketHex}" stroke="#FBBF24" stroke-width="3"/>
    <text x="164" y="229" text-anchor="middle" fill="#F8FAFC" font-size="42" font-weight="900" font-family="Segoe UI, Arial, sans-serif">${params.number}</text>

    <rect x="304" y="128" width="556" height="172" rx="16" fill="#111A2E" stroke="#1E293B"/>
    <text x="334" y="170" fill="#94A3B8" font-size="13" font-weight="700" font-family="Segoe UI, Arial, sans-serif">WINNING POCKET</text>
    <text x="334" y="206" fill="#F8FAFC" font-size="28" font-weight="800" font-family="Segoe UI, Arial, sans-serif">${params.number} (${params.color.toUpperCase()})</text>
    <text x="610" y="170" fill="#94A3B8" font-size="13" font-weight="700" font-family="Segoe UI, Arial, sans-serif">PAYOUT</text>
    <text x="610" y="206" fill="${accent}" font-size="28" font-weight="800" font-family="Segoe UI, Arial, sans-serif">${escapeXml(formatMoney(params.payoutCents))}</text>
    <text x="334" y="262" fill="#64748B" font-size="13" font-family="Segoe UI, Arial, sans-serif">Red/Black/Even/Odd/1-18/19-36 pay 2x • Dozens pay 3x • Straight number pays 36x</text>
    ${footerBar(width, height, 'Single-Zero European Wheel (0–36)', 'Provably Fair Spin')}
  `;
  return renderSvgToPng(svgShell(width, height, accent, body));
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

export function renderKenoBoardImage(params: {
  picks: number[];
  drawn: number[];
  betCents: number;
  payoutCents: number;
  multiplier: number;
}): Buffer {
  const width = 900;
  const height = 450;
  const pickSet = new Set(params.picks);
  const drawnSet = new Set(params.drawn);
  const hits = params.picks.filter((n) => drawnSet.has(n)).length;
  const accent = params.payoutCents > 0 ? '#22C55E' : '#F43F5E';

  const cells: string[] = [];
  for (let n = 1; n <= 40; n++) {
    const col = (n - 1) % 8;
    const row = Math.floor((n - 1) / 8);
    const x = 44 + col * 68;
    const y = 114 + row * 56;
    const isPick = pickSet.has(n);
    const isDrawn = drawnSet.has(n);
    const fill = isPick && isDrawn ? '#065F46' : isPick ? '#1E3A8A' : isDrawn ? '#334155' : '#0F172A';
    const stroke = isPick && isDrawn ? '#22C55E' : isPick ? '#38BDF8' : isDrawn ? '#F59E0B' : '#1E293B';
    cells.push(`
      <rect x="${x}" y="${y}" width="60" height="48" rx="9" fill="${fill}" stroke="${stroke}" stroke-width="2"/>
      <text x="${x + 30}" y="${y + 30}" text-anchor="middle" fill="#F8FAFC" font-size="17" font-weight="800" font-family="Consolas, monospace">${n}</text>
    `);
  }

  const body = `
    ${headerBar(width, 'KENO 40-BALL', `Picked ${params.picks.length} numbers • 10 balls drawn`, `${hits} HITS • ${params.multiplier.toFixed(2)}x`, accent)}
    ${cells.join('')}
    <rect x="604" y="114" width="260" height="272" rx="16" fill="#111A2E" stroke="#1E293B"/>
    <text x="628" y="156" fill="#94A3B8" font-size="12" font-weight="700" font-family="Segoe UI, Arial, sans-serif">MATCHES</text>
    <text x="628" y="198" fill="${accent}" font-size="38" font-weight="900" font-family="Segoe UI, Arial, sans-serif">${hits} / ${params.picks.length}</text>
    <text x="628" y="246" fill="#94A3B8" font-size="12" font-weight="700" font-family="Segoe UI, Arial, sans-serif">WAGER</text>
    <text x="628" y="274" fill="#F8FAFC" font-size="22" font-weight="800" font-family="Segoe UI, Arial, sans-serif">${escapeXml(formatMoney(params.betCents))}</text>
    <text x="628" y="320" fill="#94A3B8" font-size="12" font-weight="700" font-family="Segoe UI, Arial, sans-serif">PAYOUT</text>
    <text x="628" y="352" fill="${accent}" font-size="26" font-weight="800" font-family="Segoe UI, Arial, sans-serif">${escapeXml(formatMoney(params.payoutCents))}</text>
    ${footerBar(width, height, 'Green = Hit • Blue = Your Pick • Amber = Drawn', 'Provably Fair Keno')}
  `;
  return renderSvgToPng(svgShell(width, height, accent, body));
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
  const accent = params.busted ? '#F43F5E' : params.finished ? '#22C55E' : '#38BDF8';

  const rowsSvg: string[] = [];
  for (let f = params.floors - 1; f >= 0; f--) {
    const visualRow = params.floors - 1 - f;
    const y = 110 + visualRow * 40;
    const isCurrent = !params.finished && f === params.currentFloor;
    const pickedCol = params.picks[f];
    const bombCol = params.bombsPerFloor[f];

    rowsSvg.push(`<text x="48" y="${y + 24}" fill="${isCurrent ? '#38BDF8' : '#64748B'}" font-size="13" font-weight="800" font-family="Consolas, monospace">F${f + 1}</text>`);

    for (let c = 0; c < params.cols; c++) {
      const x = 94 + c * 92;
      const reveal = params.finished || f < params.currentFloor;
      const isBomb = reveal && c === bombCol;
      const isSafePick = pickedCol === c && c !== bombCol;
      const fill = isBomb ? '#4C0519' : isSafePick ? '#064E3B' : isCurrent ? '#172554' : '#0F172A';
      const stroke = isBomb ? '#F43F5E' : isSafePick ? '#22C55E' : isCurrent ? '#38BDF8' : '#1E293B';
      const label = isBomb ? 'BOMB' : isSafePick ? 'SAFE' : isCurrent ? `TILE ${c + 1}` : '—';
      const txtCol = isBomb ? '#FDA4AF' : isSafePick ? '#6EE7B7' : isCurrent ? '#93C5FD' : '#475569';
      rowsSvg.push(`
        <rect x="${x}" y="${y}" width="84" height="32" rx="8" fill="${fill}" stroke="${stroke}" stroke-width="1.8"/>
        <text x="${x + 42}" y="${y + 21}" text-anchor="middle" fill="${txtCol}" font-size="12" font-weight="800" font-family="Segoe UI, Arial, sans-serif">${label}</text>
      `);
    }
  }

  const body = `
    ${headerBar(width, 'DRAGON TOWERS', `Climb ${params.floors} floors avoiding the hidden bomb`, params.busted ? 'BUSTED' : params.finished ? 'CASHED OUT' : `FLOOR ${params.currentFloor + 1}`, accent)}
    ${rowsSvg.join('')}
    <rect x="496" y="114" width="368" height="312" rx="16" fill="#111A2E" stroke="#1E293B"/>
    <text x="524" y="160" fill="#94A3B8" font-size="13" font-weight="700" font-family="Segoe UI, Arial, sans-serif">CURRENT MULTIPLIER</text>
    <text x="524" y="210" fill="${accent}" font-size="44" font-weight="900" font-family="Segoe UI, Arial, sans-serif">${params.multiplier.toFixed(2)}x</text>
    <text x="524" y="264" fill="#94A3B8" font-size="13" font-weight="700" font-family="Segoe UI, Arial, sans-serif">BET AMOUNT</text>
    <text x="524" y="294" fill="#F8FAFC" font-size="22" font-weight="800" font-family="Segoe UI, Arial, sans-serif">${escapeXml(formatMoney(params.betCents))}</text>
    <text x="524" y="346" fill="#94A3B8" font-size="13" font-weight="700" font-family="Segoe UI, Arial, sans-serif">CASH-OUT VALUE</text>
    <text x="524" y="382" fill="#22C55E" font-size="28" font-weight="800" font-family="Segoe UI, Arial, sans-serif">${escapeXml(formatMoney(params.payoutCents))}</text>
    ${footerBar(width, height, 'Pick a safe tile or Cash Out anytime', 'Provably Fair Tower')}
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
