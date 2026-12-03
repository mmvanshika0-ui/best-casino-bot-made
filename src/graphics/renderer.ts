import { Resvg } from '@resvg/resvg-js';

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

export function svgShell(width: number, height: number, accentHex: string, body: string): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
  <defs>
    <linearGradient id="bgGrad" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#070B14"/>
      <stop offset="55%" stop-color="#0E1628"/>
      <stop offset="100%" stop-color="#090F1D"/>
    </linearGradient>
    <radialGradient id="topGlow" cx="20%" cy="0%" r="75%">
      <stop offset="0%" stop-color="${accentHex}" stop-opacity="0.22"/>
      <stop offset="100%" stop-color="${accentHex}" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="accentLine" x1="0%" y1="0%" x2="100%" y2="0%">
      <stop offset="0%" stop-color="${accentHex}" stop-opacity="0"/>
      <stop offset="50%" stop-color="${accentHex}" stop-opacity="0.95"/>
      <stop offset="100%" stop-color="${accentHex}" stop-opacity="0"/>
    </linearGradient>
    <pattern id="dots" width="24" height="24" patternUnits="userSpaceOnUse">
      <circle cx="2" cy="2" r="1" fill="#94A3B8" fill-opacity="0.08"/>
    </pattern>
  </defs>
  <rect width="${width}" height="${height}" rx="22" fill="url(#bgGrad)"/>
  <rect width="${width}" height="${height}" rx="22" fill="url(#dots)"/>
  <rect width="${width}" height="${height}" rx="22" fill="url(#topGlow)"/>
  <rect x="1.5" y="1.5" width="${width - 3}" height="${height - 3}" rx="21" fill="none" stroke="#1E293B" stroke-width="2"/>
  <rect x="40" y="0" width="${width - 80}" height="3" fill="url(#accentLine)"/>
  ${body}
</svg>`;
}

export function headerBar(width: number, title: string, subtitle: string, badgeText: string, badgeColor: string): string {
  const bw = Math.max(120, badgeText.length * 10 + 34);
  const bx = width - 36 - bw;
  return `
    <g>
      <circle cx="48" cy="44" r="10" fill="${badgeColor}" fill-opacity="0.22"/>
      <circle cx="48" cy="44" r="5" fill="${badgeColor}"/>
      <text x="70" y="49" fill="#F8FAFC" font-size="24" font-weight="800" font-family="Segoe UI, Arial, sans-serif">${escapeXml(title)}</text>
      <text x="70" y="72" fill="#94A3B8" font-size="14" font-weight="500" font-family="Segoe UI, Arial, sans-serif">${escapeXml(subtitle)}</text>
      <rect x="${bx}" y="28" width="${bw}" height="32" rx="16" fill="${badgeColor}" fill-opacity="0.16" stroke="${badgeColor}" stroke-opacity="0.55" stroke-width="1.5"/>
      <text x="${bx + bw / 2}" y="49" text-anchor="middle" fill="${badgeColor}" font-size="13" font-weight="700" font-family="Segoe UI, Arial, sans-serif">${escapeXml(badgeText)}</text>
      <line x1="36" y1="90" x2="${width - 36}" y2="90" stroke="#1E293B" stroke-width="1.5"/>
    </g>
  `;
}

export function footerBar(width: number, height: number, leftText: string, rightText: string): string {
  const y = height - 22;
  return `
    <line x1="36" y1="${height - 46}" x2="${width - 36}" y2="${height - 46}" stroke="#1E293B" stroke-width="1"/>
    <text x="36" y="${y}" fill="#64748B" font-size="13" font-weight="500" font-family="Segoe UI, Arial, sans-serif">${escapeXml(leftText)}</text>
    <text x="${width - 36}" y="${y}" text-anchor="end" fill="#64748B" font-size="13" font-weight="600" font-family="Consolas, Segoe UI, monospace">${escapeXml(rightText)}</text>
  `;
}

export function drawPlayingCard(x: number, y: number, w: number, h: number, rank: string, suit: 'S' | 'H' | 'D' | 'C', hidden = false): string {
  if (hidden) {
    return `
      <g>
        <rect x="${x}" y="${y}" width="${w}" height="${h}" rx="12" fill="#1E293B" stroke="#38BDF8" stroke-width="2"/>
        <rect x="${x + 8}" y="${y + 8}" width="${w - 16}" height="${h - 16}" rx="8" fill="#0F172A" stroke="#334155" stroke-dasharray="4 4"/>
        <circle cx="${x + w / 2}" cy="${y + h / 2}" r="18" fill="#38BDF8" fill-opacity="0.18" stroke="#38BDF8" stroke-width="1.5"/>
        <text x="${x + w / 2}" y="${y + h / 2 + 7}" text-anchor="middle" fill="#38BDF8" font-size="22" font-weight="800" font-family="Segoe UI, Arial, sans-serif">?</text>
      </g>
    `;
  }
  const isRed = suit === 'H' || suit === 'D';
  const color = isRed ? '#EF4444' : '#0F172A';
  const suitChar = suit === 'S' ? '♠' : suit === 'H' ? '♥' : suit === 'D' ? '♦' : '♣';
  return `
    <g>
      <rect x="${x}" y="${y}" width="${w}" height="${h}" rx="12" fill="#F8FAFC" stroke="#CBD5E1" stroke-width="2"/>
      <text x="${x + 12}" y="${y + 28}" fill="${color}" font-size="22" font-weight="800" font-family="Segoe UI, Arial, sans-serif">${escapeXml(rank)}</text>
      <text x="${x + 13}" y="${y + 49}" fill="${color}" font-size="19" font-family="Segoe UI Symbol, Segoe UI, Arial, sans-serif">${suitChar}</text>
      <text x="${x + w / 2}" y="${y + h / 2 + 16}" text-anchor="middle" fill="${color}" font-size="42" font-family="Segoe UI Symbol, Segoe UI, Arial, sans-serif">${suitChar}</text>
      <text x="${x + w - 12}" y="${y + h - 12}" text-anchor="end" fill="${color}" font-size="20" font-weight="800" font-family="Segoe UI, Arial, sans-serif">${escapeXml(rank)}</text>
    </g>
  `;
}
