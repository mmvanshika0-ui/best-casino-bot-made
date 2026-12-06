import fs from 'node:fs';
import path from 'node:path';
import { Resvg } from '@resvg/resvg-js';
import GIFEncoder from 'gif-encoder-2';

const cardUriCache = new Map<string, string>();

function getCardImageUri(code: string): string | null {
  const cached = cardUriCache.get(code);
  if (cached) return cached;

  const candidates = [
    path.resolve(process.cwd(), 'assets', 'cards', `${code}.png`),
    path.resolve(import.meta.dirname, '..', '..', 'assets', 'cards', `${code}.png`),
  ];
  for (const p of candidates) {
    if (fs.existsSync(p)) {
      const uri = `data:image/png;base64,${fs.readFileSync(p).toString('base64')}`;
      cardUriCache.set(code, uri);
      return uri;
    }
  }
  return null;
}

export function escapeXml(input: string): string {
  return String(input)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function renderSvgToPng(svg: string, width = 1200): Buffer {
  const resvg = new Resvg(svg, {
    fitTo: { mode: 'width', value: width },
    font: {
      loadSystemFonts: true,
      defaultFontFamily: 'Segoe UI',
    },
  });
  const rendered = resvg.render();
  return Buffer.from(rendered.asPng());
}

export function renderSvgFramesToGif(svgs: string[], width: number, height: number, delayMs = 95, repeat = -1): Buffer {
  const encoder = new GIFEncoder(width, height, 'neuquant', false);
  encoder.setRepeat(repeat);
  encoder.setDelay(delayMs);
  encoder.setQuality(12);
  encoder.start();

  for (const svg of svgs) {
    const resvg = new Resvg(svg, {
      fitTo: { mode: 'width', value: width },
      font: {
        loadSystemFonts: true,
        defaultFontFamily: 'Segoe UI',
      },
    });
    const rendered = resvg.render();
    encoder.addFrame(rendered.pixels as unknown as Uint8ClampedArray);
  }

  encoder.finish();
  return encoder.out.getData();
}

export function svgShell(width: number, height: number, accentHex: string, body: string): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
  <defs>
    <linearGradient id="bgGrad" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#05030B"/>
      <stop offset="50%" stop-color="#140928"/>
      <stop offset="100%" stop-color="#080312"/>
    </linearGradient>
    <radialGradient id="topGlow" cx="18%" cy="0%" r="82%">
      <stop offset="0%" stop-color="#9333EA" stop-opacity="0.34"/>
      <stop offset="55%" stop-color="${accentHex}" stop-opacity="0.10"/>
      <stop offset="100%" stop-color="#000000" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="bottomGlow" cx="86%" cy="100%" r="72%">
      <stop offset="0%" stop-color="#A855F7" stop-opacity="0.26"/>
      <stop offset="100%" stop-color="#000000" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="accentLine" x1="0%" y1="0%" x2="100%" y2="0%">
      <stop offset="0%" stop-color="#9333EA" stop-opacity="0"/>
      <stop offset="50%" stop-color="${accentHex}" stop-opacity="1"/>
      <stop offset="100%" stop-color="#C084FC" stop-opacity="0"/>
    </linearGradient>
    <linearGradient id="frameBorder" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#A855F7" stop-opacity="0.72"/>
      <stop offset="50%" stop-color="${accentHex}" stop-opacity="0.45"/>
      <stop offset="100%" stop-color="#7E22CE" stop-opacity="0.65"/>
    </linearGradient>
    <pattern id="cyberGrid" width="36" height="36" patternUnits="userSpaceOnUse">
      <path d="M 36 0 L 0 0 0 36" fill="none" stroke="#C084FC" stroke-opacity="0.06" stroke-width="1"/>
      <circle cx="0" cy="0" r="1.2" fill="#A855F7" fill-opacity="0.22"/>
    </pattern>
  </defs>
  <rect width="${width}" height="${height}" rx="24" fill="url(#bgGrad)"/>
  <rect width="${width}" height="${height}" rx="24" fill="url(#cyberGrid)"/>
  <rect width="${width}" height="${height}" rx="24" fill="url(#topGlow)"/>
  <rect width="${width}" height="${height}" rx="24" fill="url(#bottomGlow)"/>
  <polygon points="0,0 ${Math.round(width * 0.44)},0 ${Math.round(width * 0.14)},${height} 0,${height}" fill="#FFFFFF" fill-opacity="0.022"/>
  <rect x="1.5" y="1.5" width="${width - 3}" height="${height - 3}" rx="22.5" fill="none" stroke="url(#frameBorder)" stroke-width="2.2"/>
  <rect x="60" y="0" width="${width - 120}" height="3.5" rx="2" fill="url(#accentLine)"/>
  ${body}
</svg>`;
}

export function headerBar(width: number, title: string, subtitle: string, badgeText: string, badgeColor: string): string {
  const bw = Math.max(130, badgeText.length * 10 + 38);
  const bx = width - 36 - bw;
  return `
    <g>
      <circle cx="48" cy="44" r="12" fill="${badgeColor}" fill-opacity="0.24"/>
      <circle cx="48" cy="44" r="5.5" fill="${badgeColor}"/>
      <text x="72" y="49" fill="#FAF5FF" font-size="24" font-weight="800" letter-spacing="0.5" font-family="DejaVu Sans, Segoe UI, Arial, sans-serif">${escapeXml(title)}</text>
      <text x="72" y="72" fill="#A78BFA" font-size="13.5" font-weight="500" font-family="DejaVu Sans, Segoe UI, Arial, sans-serif">${escapeXml(subtitle)}</text>
      <rect x="${bx}" y="26" width="${bw}" height="34" rx="17" fill="${badgeColor}" fill-opacity="0.18" stroke="${badgeColor}" stroke-opacity="0.75" stroke-width="1.6"/>
      <text x="${bx + bw / 2}" y="48" text-anchor="middle" fill="${badgeColor}" font-size="13" font-weight="800" font-family="DejaVu Sans, Segoe UI, Arial, sans-serif">${escapeXml(badgeText)}</text>
      <line x1="36" y1="90" x2="${width - 36}" y2="90" stroke="#2E1065" stroke-width="1.5"/>
    </g>
  `;
}

export function footerBar(width: number, height: number, leftText: string, rightText: string): string {
  const y = height - 22;
  return `
    <line x1="36" y1="${height - 46}" x2="${width - 36}" y2="${height - 46}" stroke="#2E1065" stroke-width="1"/>
    <text x="36" y="${y}" fill="#9CA3AF" font-size="13" font-weight="500" font-family="DejaVu Sans, Segoe UI, Arial, sans-serif">${escapeXml(leftText)}</text>
    <text x="${width - 36}" y="${y}" text-anchor="end" fill="#C4B5FD" font-size="13" font-weight="600" font-family="DejaVu Sans Mono, Consolas, monospace">${escapeXml(rightText)}</text>
  `;
}

export function drawPlayingCard(x: number, y: number, w: number, h: number, rank: string, suit: 'S' | 'H' | 'D' | 'C', hidden = false): string {
  const normRank = rank === '10' ? '0' : rank.toUpperCase();
  const code = hidden ? 'back' : `${normRank}${suit}`;
  const cardUri = getCardImageUri(code);

  if (cardUri) {
    const clipId = `cardClip_${Math.round(x)}_${Math.round(y)}_${code}`;
    return `
      <g>
        <defs>
          <clipPath id="${clipId}">
            <rect x="${x}" y="${y}" width="${w}" height="${h}" rx="8"/>
          </clipPath>
        </defs>
        <rect x="${x + 4}" y="${y + 6}" width="${w}" height="${h}" rx="8" fill="#000000" fill-opacity="0.5"/>
        <image href="${cardUri}" x="${x}" y="${y}" width="${w}" height="${h}" clip-path="url(#${clipId})" preserveAspectRatio="xMidYMid meet"/>
        <rect x="${x}" y="${y}" width="${w}" height="${h}" rx="8" fill="none" stroke="${hidden ? '#A855F7' : '#E2E8F0'}" stroke-opacity="0.4" stroke-width="1.2"/>
      </g>
    `;
  }

  const cx = x + w / 2;
  const cy = y + h / 2;

  if (hidden) {
    return `
      <g>
        <rect x="${x + 4}" y="${y + 6}" width="${w}" height="${h}" rx="13" fill="#000000" fill-opacity="0.48"/>
        <rect x="${x}" y="${y}" width="${w}" height="${h}" rx="13" fill="#1E0B36" stroke="#A855F7" stroke-width="2.2"/>
        <rect x="${x + 7}" y="${y + 7}" width="${w - 14}" height="${h - 14}" rx="9" fill="#0D051A" stroke="#FBBF24" stroke-opacity="0.55" stroke-width="1.4"/>
        <polygon points="${cx},${y + 20} ${x + w - 18},${cy} ${cx},${y + h - 20} ${x + 18},${cy}" fill="#7E22CE" fill-opacity="0.32" stroke="#C084FC" stroke-opacity="0.65" stroke-width="1.2"/>
        <circle cx="${cx}" cy="${cy}" r="16" fill="#2E1065" stroke="#FBBF24" stroke-width="1.6"/>
        <text x="${cx}" y="${cy + 6}" text-anchor="middle" fill="#FBBF24" font-size="16" font-weight="900" font-family="DejaVu Sans, Segoe UI, Arial, sans-serif">HB</text>
      </g>
    `;
  }

  const isRed = suit === 'H' || suit === 'D';
  const color = isRed ? '#E11D48' : '#0F172A';
  const suitChar = suit === 'S' ? '♠' : suit === 'H' ? '♥' : suit === 'D' ? '♦' : '♣';
  const isFace = rank === 'J' || rank === 'Q' || rank === 'K';
  const isAce = rank === 'A';
  const cornerSize = rank === '10' ? Math.max(14, Math.round(w * 0.19)) : Math.max(16, Math.round(w * 0.21));
  const suitCornerSize = Math.max(13, Math.round(w * 0.17));

  const centerArt = isFace
    ? `
      <rect x="${x + 22}" y="${y + 26}" width="${w - 44}" height="${h - 52}" rx="8" fill="${color}" fill-opacity="0.06" stroke="#D97706" stroke-opacity="0.55" stroke-width="1.2"/>
      <polygon points="${cx - 14},${cy - 2} ${cx - 11},${cy - 20} ${cx - 4},${cy - 10} ${cx},${cy - 24} ${cx + 4},${cy - 10} ${cx + 11},${cy - 20} ${cx + 14},${cy - 2}" fill="#F59E0B" stroke="#B45309" stroke-width="1"/>
      <text x="${cx}" y="${cy + 20}" text-anchor="middle" fill="${color}" font-size="${Math.round(w * 0.2)}" font-weight="900" font-family="DejaVu Sans, Segoe UI, Arial, sans-serif">${escapeXml(rank)}${suitChar}</text>
    `
    : isAce
      ? `
        <circle cx="${cx}" cy="${cy}" r="${Math.round(w * 0.24)}" fill="${color}" fill-opacity="0.08" stroke="#D97706" stroke-opacity="0.45" stroke-width="1.2"/>
        <text x="${cx}" y="${cy + Math.round(w * 0.16)}" text-anchor="middle" fill="${color}" font-size="${Math.round(w * 0.48)}" font-family="DejaVu Sans, Segoe UI Symbol, Arial, sans-serif">${suitChar}</text>
      `
      : `
        <text x="${cx}" y="${cy + Math.round(w * 0.15)}" text-anchor="middle" fill="${color}" font-size="${Math.round(w * 0.44)}" font-family="DejaVu Sans, Segoe UI Symbol, Arial, sans-serif">${suitChar}</text>
      `;

  return `
    <g>
      <rect x="${x + 4}" y="${y + 6}" width="${w}" height="${h}" rx="13" fill="#000000" fill-opacity="0.48"/>
      <rect x="${x}" y="${y}" width="${w}" height="${h}" rx="13" fill="#FFFFFF" stroke="#E2E8F0" stroke-width="2"/>
      <rect x="${x + 4}" y="${y + 4}" width="${w - 8}" height="${h - 8}" rx="10" fill="none" stroke="#CBD5E1" stroke-opacity="0.7" stroke-width="1"/>
      <text x="${x + 9}" y="${y + cornerSize + 3}" fill="${color}" font-size="${cornerSize}" font-weight="900" font-family="DejaVu Sans, Segoe UI, Arial, sans-serif">${escapeXml(rank)}</text>
      <text x="${x + 10}" y="${y + cornerSize + suitCornerSize + 3}" fill="${color}" font-size="${suitCornerSize}" font-family="DejaVu Sans, Segoe UI Symbol, Arial, sans-serif">${suitChar}</text>
      ${centerArt}
      <text x="${x + w - 9}" y="${y + h - 9}" text-anchor="end" fill="${color}" font-size="${cornerSize}" font-weight="900" font-family="DejaVu Sans, Segoe UI, Arial, sans-serif">${escapeXml(rank)}</text>
    </g>
  `;
}
