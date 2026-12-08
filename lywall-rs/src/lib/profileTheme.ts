// Cálculo das cores do tema do perfil.
// Entrada: theme_primary e theme_accent do /app-profile ('#rrggbb').
// Saída: `top`/`bottom` (fundo), `light` (tema claro?) e `tokens` (hex) com os papéis de cor usados no cartão.
// Sem tema (um dos dois ausente/ inválido) o cartão usa o fundo padrão (tokens DEFAULT_TOKENS abaixo).

type RGB = [number, number, number];
const HEX_RE = /^#[0-9a-f]{6}$/;

const hexToRgb = (hex: string): RGB => {
  const h = hex.replace('#', '');
  const f = h.length === 3 ? h.split('').map((c) => c + c).join('') : h;
  return [0, 2, 4].map((i) => parseInt(f.slice(i, i + 2), 16)) as RGB;
};
const rgbToHex = ([r, g, b]: RGB) =>
  '#' + [r, g, b].map((c) => Math.round(Math.min(255, Math.max(0, c))).toString(16).padStart(2, '0')).join('');
const lin = (c: number) => {
  const s = c / 255;
  return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
};
const luminance = (hex: string) => {
  const [r, g, b] = hexToRgb(hex);
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
};
const contrast = (a: string, b: string) => {
  const [x, y] = [luminance(a), luminance(b)].sort((m, n) => n - m);
  return (x + 0.05) / (y + 0.05);
};
const mix = (a: string, b: string, t: number) => {
  const [x, y] = [hexToRgb(a), hexToRgb(b)];
  return rgbToHex([0, 1, 2].map((i) => x[i] + (y[i] - x[i]) * t) as RGB);
};

const minContrast = (fg: string, bgs: string[]) => Math.min(...bgs.map((b) => contrast(fg, b)));
// Puxa `color` em direção a `toward` até passar `min` contra todos os fundos
function legible(color: string, toward: string, bgs: string[], min: number): string {
  for (let i = 0; i <= 20; i++) {
    const c = mix(color, toward, i / 20);
    if (minContrast(c, bgs) >= min) return c;
  }
  return toward;
}
/** Texto (branco ou quase preto) que contrasta mais sobre `bg` */
export const inkOn = (bg: string) => (contrast('#ffffff', bg) >= contrast('#121214', bg) ? '#ffffff' : '#121214');

export interface ProfileTheme {
  light: boolean;
  top: string;
  bottom: string;
  /** Papéis de cor (hex): surface-0..9, fg, fg-2, fg-3, fg-muted, fg-subtle, fg-faint, accent*, primary, primary-fg */
  tokens: Record<string, string>;
}

/** Cores do cartão padrão (tema escuro "Cromado LY", sem tema de perfil). */
export const DEFAULT_TOKENS: Record<string, string> = {
  'surface-1': '#111111', 'surface-3': '#1a1a1a', 'surface-4': '#1c1c1c',
  fg: '#f4f4f5', 'fg-2': '#e4e4e7', 'fg-muted': '#a1a1aa', 'fg-subtle': '#71717a', 'fg-faint': '#52525b',
};

export function profileTheme(primary?: string | null, accent?: string | null): ProfileTheme | null {
  if (!primary || !accent || !HEX_RE.test(primary) || !HEX_RE.test(accent)) return null;
  const p = primary;
  const a = accent;
  // O modo (claro/escuro) vem da cor PRINCIPAL; véu fixo de 60% (preto no escuro, branco no claro) por cima.
  // Só sobe se o texto não passar 4,5:1 contra as duas pontas.
  const light = contrast('#121214', p) > contrast('#ffffff', p);
  const veil = light ? '#ffffff' : '#000000';
  const ink = light ? '#121214' : '#ffffff';
  let o = 0.6;
  while (o < 0.9 && minContrast(ink, [mix(p, veil, o), mix(a, veil, o)]) < 4.5) o += 0.04;
  const top = mix(p, veil, o);
  const bottom = mix(a, veil, o);
  const mid = mix(top, bottom, 0.5);

  const deep = '#000000';
  const s: Record<string, string> = light
    ? {
        'surface-0': mix(top, deep, 0.06), 'surface-1': top, 'surface-2': mix(mid, '#ffffff', 0.35),
        'surface-3': mix(mid, '#ffffff', 0.5), 'surface-4': mix(mid, '#ffffff', 0.55), 'surface-5': mix(mid, '#ffffff', 0.6),
        'surface-6': mix(mid, '#ffffff', 0.3), 'surface-7': mix(mid, '#ffffff', 0.22),
        'surface-8': mix(mid, deep, 0.12), 'surface-9': mix(mid, deep, 0.2),
      }
    : {
        'surface-0': mix(top, deep, 0.45), 'surface-1': top, 'surface-2': mix(mid, deep, 0.4),
        'surface-3': mix(mid, deep, 0.32), 'surface-4': mix(mid, deep, 0.28), 'surface-5': mix(mid, deep, 0.2),
        'surface-6': mix(mid, '#ffffff', 0.08), 'surface-7': mix(mid, '#ffffff', 0.14),
        'surface-8': mix(mid, '#ffffff', 0.2), 'surface-9': mix(mid, '#ffffff', 0.3),
      };
  const textBgs = [top, bottom, s['surface-3'], s['surface-6']];

  const tk: Record<string, string> = { ...s };
  tk.fg = legible(mix(ink, mid, 0.04), ink, textBgs, 7);
  tk['fg-2'] = legible(mix(ink, mid, 0.1), ink, textBgs, 6);
  tk['fg-3'] = legible(mix(ink, mid, 0.18), ink, textBgs, 5);
  tk['fg-muted'] = legible(mix(ink, mid, 0.38), ink, textBgs, 4.5);
  tk['fg-subtle'] = legible(mix(ink, mid, 0.52), ink, textBgs, 3);
  tk['fg-faint'] = mix(ink, mid, 0.65);

  const vivid = luminance(a) > luminance(p) === !light ? a : p;
  const acc = legible(vivid, ink, textBgs, 4.5);
  tk.accent = acc;
  tk['accent-soft'] = legible(mix(acc, ink, 0.3), ink, textBgs, 4.5);
  tk['accent-fg'] = inkOn(acc);
  tk.primary = light ? mix(mid, '#000000', 0.55) : mix(mid, '#ffffff', 0.78);
  tk['primary-fg'] = inkOn(tk.primary);
  return { light, top, bottom, tokens: tk };
}

/**
 * Fundo do cartão: a cor principal SÓLIDA atrás do banner (até `bannerH` px) e depois desce em linha reta até a de destaque:
 *   background: linear-gradient(180deg, top 0, top bannerH, bottom 100%)
 * (no cartão de 312 px, bannerH = 110; no perfil detalhado, 120.)
 */
export const themeBackground = (t: ProfileTheme, bannerH: number) =>
  `linear-gradient(180deg, ${t.top} 0, ${t.top} ${bannerH}px, ${t.bottom} 100%)`;
