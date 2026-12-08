// Conversões de cor para o seletor próprio (HSV <-> hex).
export interface HSV { h: number; s: number; v: number }

export const isHex = (c: unknown): c is string => typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c);

/** Aceita "abc", "#abc", "aabbcc", "#aabbcc"; devolve "#aabbcc" minúsculo ou null. */
export function normHex(s: string): string | null {
  let t = s.trim().replace(/^#/, '').toLowerCase();
  if (/^[0-9a-f]{3}$/.test(t)) t = t.split('').map((c) => c + c).join('');
  return /^[0-9a-f]{6}$/.test(t) ? '#' + t : null;
}

export function hexToHsv(hex: string): HSV {
  const n = parseInt((normHex(hex) || '#000000').slice(1), 16);
  const r = (n >> 16) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
  let h = 0;
  if (d) h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return { h: (h * 60 + 360) % 360, s: mx ? d / mx : 0, v: mx };
}

export function hsvToHex({ h, s, v }: HSV): string {
  const f = (k: number) => {
    const x = (k + h / 60) % 6;
    return Math.round((v - v * s * Math.max(0, Math.min(x, 4 - x, 1))) * 255);
  };
  return '#' + [f(5), f(3), f(1)].map((c) => c.toString(16).padStart(2, '0')).join('');
}

/** Lista de cores recentes: a nova na frente, sem repetir, no máximo `max`. */
export function pushRecent(list: string[], c: string, max = 8): string[] {
  const h = normHex(c);
  if (!h) return list;
  return [h, ...list.filter((x) => x !== h)].slice(0, max);
}
