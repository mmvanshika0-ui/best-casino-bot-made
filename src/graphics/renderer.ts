import { Resvg } from '@resvg/resvg-js';
import GIFEncoder from 'gif-encoder-2';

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
  encoder.setRepeat(repeat); // -1 = play once and stop cleanly on final outcome frame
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
      <stop offset="0%" stop-color="#050812"/>
      <stop offset="45%" stop-color="#0B1326"/>
      <stop offset="100%" stop-color="#060A16"/>
    </linearGradient>
    <radialGradient id="topGlow" cx="18%" cy="0%" r="80%">
      <stop offset="0%" stop-color="${accentHex}" stop-opacity="0.30"/>
      <stop offset="55%" stop-color="${accentHex}" stop-opacity="0.06"/>
      <stop offset="100%" stop-color="${accentHex}" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="bottomGlow" cx="85%" cy="100%" r="65%">
      <stop offset="0%" stop-color="#6366F1" stop-opacity="0.20"/>
      <stop offset="100%" stop-color="#6366F1" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="accentLine" x1="0%" y1="0%" x2="100%" y2="0%">
      <stop offset="0%" stop-color="${accentHex}" stop-opacity="0"/>
      <stop offset="50%" stop-color="${accentHex}" stop-opacity="1"/>
      <stop offset="100%" stop-color="${accentHex}" stop-opacity="0"/>
    </linearGradient>
    <linearGradient id="frameBorder" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="${accentHex}" stop-opacity="0.55"/>
      <stop offset="50%" stop-color="#334155" stop-opacity="0.35"/>
      <stop offset="100%" stop-color="#818CF8" stop-opacity="0.5"/>
    </linearGradient>
    <pattern id="cyberGrid" width="36" height="36" patternUnits="userSpaceOnUse">
      <path d="M 36 0 L 0 0 0 36" fill="none" stroke="#94A3B8" stroke-opacity="0.05" stroke-width="1"/>
      <circle cx="0" cy="0" r="1.3" fill="${accentHex}" fill-opacity="0.16"/>
    </pattern>
  </defs>
  <rect width="${width}" height="${height}" rx="24" fill="url(#bgGrad)"/>
  <rect width="${width}" height="${height}" rx="24" fill="url(#cyberGrid)"/>
  <rect width="${width}" height="${height}" rx="24" fill="url(#topGlow)"/>
  <rect width="${width}" height="${height}" rx="24" fill="url(#bottomGlow)"/>
  <!-- Subtle diagonal luxury sheen -->
  <polygon points="0,0 ${Math.round(width * 0.42)},0 ${Math.round(width * 0.16)},${height} 0,${height}" fill="#FFFFFF" fill-opacity="0.018"/>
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
      <circle cx="48" cy="44" r="12" fill="${badgeColor}" fill-opacity="0.22"/>
      <circle cx="48" cy="44" r="5.5" fill="${badgeColor}"/>
      <text x="72" y="49" fill="#F8FAFC" font-size="24" font-weight="800" letter-spacing="0.5" font-family="DejaVu Sans, Segoe UI, Arial, sans-serif">${escapeXml(title)}</text>
      <text x="72" y="72" fill="#94A3B8" font-size="13.5" font-weight="500" font-family="DejaVu Sans, Segoe UI, Arial, sans-serif">${escapeXml(subtitle)}</text>
      <rect x="${bx}" y="26" width="${bw}" height="34" rx="17" fill="${badgeColor}" fill-opacity="0.16" stroke="${badgeColor}" stroke-opacity="0.7" stroke-width="1.6"/>
      <text x="${bx + bw / 2}" y="48" text-anchor="middle" fill="${badgeColor}" font-size="13" font-weight="800" font-family="DejaVu Sans, Segoe UI, Arial, sans-serif">${escapeXml(badgeText)}</text>
      <line x1="36" y1="90" x2="${width - 36}" y2="90" stroke="#1E293B" stroke-width="1.5"/>
    </g>
  `;
}

export function footerBar(width: number, height: number, leftText: string, rightText: string): string {
  const y = height - 22;
  return `
    <line x1="36" y1="${height - 46}" x2="${width - 36}" y2="${height - 46}" stroke="#1E293B" stroke-width="1"/>
    <text x="36" y="${y}" fill="#64748B" font-size="13" font-weight="500" font-family="DejaVu Sans, Segoe UI, Arial, sans-serif">${escapeXml(leftText)}</text>
    <text x="${width - 36}" y="${y}" text-anchor="end" fill="#64748B" font-size="13" font-weight="600" font-family="DejaVu Sans Mono, Consolas, monospace">${escapeXml(rightText)}</text>
  `;
}

export function drawPlayingCard(x: number, y: number, w: number, h: number, rank: string, suit: 'S' | 'H' | 'D' | 'C', hidden = false): string {
  if (hidden) {
    return `
      <g>
        <rect x="${x}" y="${y}" width="${w}" height="${h}" rx="12" fill="#1E293B" stroke="#38BDF8" stroke-width="2"/>
        <rect x="${x + 8}" y="${y + 8}" width="${w - 16}" height="${h - 16}" rx="8" fill="#0F172A" stroke="#334155" stroke-dasharray="4 4"/>
        <circle cx="${x + w / 2}" cy="${y + h / 2}" r="18" fill="#38BDF8" fill-opacity="0.18" stroke="#38BDF8" stroke-width="1.5"/>
        <text x="${x + w / 2}" y="${y + h / 2 + 7}" text-anchor="middle" fill="#38BDF8" font-size="22" font-weight="800" font-family="DejaVu Sans, Segoe UI, Arial, sans-serif">?</text>
      </g>
    `;
  }
  const isRed = suit === 'H' || suit === 'D';
  const color = isRed ? '#EF4444' : '#0F172A';
  const suitChar = suit === 'S' ? '♠' : suit === 'H' ? '♥' : suit === 'D' ? '♦' : '♣';
  return `
    <g>
      <rect x="${x}" y="${y}" width="${w}" height="${h}" rx="12" fill="#F8FAFC" stroke="#CBD5E1" stroke-width="2"/>
      <text x="${x + 12}" y="${y + 28}" fill="${color}" font-size="22" font-weight="800" font-family="DejaVu Sans, Segoe UI, Arial, sans-serif">${escapeXml(rank)}</text>
      <text x="${x + 13}" y="${y + 49}" fill="${color}" font-size="19" font-family="DejaVu Sans, Segoe UI Symbol, Arial, sans-serif">${suitChar}</text>
      <text x="${x + w / 2}" y="${y + h / 2 + 16}" text-anchor="middle" fill="${color}" font-size="42" font-family="DejaVu Sans, Segoe UI Symbol, Arial, sans-serif">${suitChar}</text>
      <text x="${x + w - 12}" y="${y + h - 12}" text-anchor="end" fill="${color}" font-size="20" font-weight="800" font-family="DejaVu Sans, Segoe UI, Arial, sans-serif">${escapeXml(rank)}</text>
    </g>
  `;
}
