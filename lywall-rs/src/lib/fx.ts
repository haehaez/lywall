// Efeitos de texto. Usado no texto dos tiles e na caixa de aviso.

export const EFFECTS = ['solido', 'gradiente', 'neon', 'desenho', 'pop', 'gummy', 'prism'] as const;
export const EFFECT_LABEL: Record<string, string> = {
  solido: 'Sólido', gradiente: 'Gradiente', neon: 'Neon', desenho: 'Desenho', pop: 'Pop', gummy: 'Gummy', prism: 'Prism',
};
export const RAINBOW = ['#ff6b6b', '#ffd93d', '#6bff95', '#4dd0ff', '#b36bff', '#ff6bd6'];
export const PALETTES = [
  { id: 'sorvete', label: 'Sorvete', colors: ['#e8a8d8', '#a8e4f0', '#a49ce8', '#a8f0c8'] },
  { id: 'algodao', label: 'Algodão-doce', colors: ['#ff9ad5', '#b5a3ff', '#8fd3ff', '#ffe29a'] },
  { id: 'pessego', label: 'Pêssego', colors: ['#ffb199', '#ff8fa3', '#ffd6a5', '#ffadc6'] },
  { id: 'limao', label: 'Limão', colors: ['#c8f26b', '#8fe388', '#e6f59a', '#6bd89f'] },
  { id: 'lago', label: 'Lago', colors: ['#7fd8f6', '#8aa8ff', '#a6f0e0', '#c3b8ff'] },
  { id: 'uva', label: 'Uva', colors: ['#c58bff', '#a06bff', '#e0a8ff', '#8a7bff'] },
  { id: 'framboesa', label: 'Framboesa', colors: ['#e0407f', '#b43bd9', '#ff6b9a', '#8a5bff'] },
];
export const SOLIDS = ['#ffd1e8', '#e8eaed', '#3dff7a', '#2eaaff', '#c01bff', '#ff2a6d', '#ffd23d'];

export const FONTS: Record<string, { label: string; family: string }> = {
  nunito: { label: 'Arredondada (Nunito)', family: 'Nunito' },
  fredoka: { label: 'Bolha (Fredoka)', family: 'Fredoka' },
  playfair: { label: 'Serifada (Playfair)', family: 'Playfair Display' },
  jetbrains: { label: 'Mono (JetBrains)', family: 'JetBrains Mono' },
  bebas: { label: 'Condensada (Bebas)', family: 'Bebas Neue' },
  caveat: { label: 'Manuscrita (Caveat)', family: 'Caveat' },
  pressstart: { label: '8 bits (Press Start)', family: 'Press Start 2P' },
  medieval: { label: 'Medieval', family: 'MedievalSharp' },
  pirata: { label: 'Gótica (Pirata)', family: 'Pirata One' },
  bungee: { label: 'Chamativa (Bungee)', family: 'Bungee' },
  pacifico: { label: 'Script (Pacifico)', family: 'Pacifico' },
};

const isHex = (c: unknown): c is string => typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c);

export interface FxStyle { effect?: string; colors?: string[]; font?: string; speed?: number }

export function colorsOf(st: FxStyle = {}): string[] {
  const eff = (EFFECTS as readonly string[]).includes(st.effect || '') ? st.effect : 'solido';
  let c = (Array.isArray(st.colors) ? st.colors : []).filter(isHex).slice(0, 4);
  if (!c.length) c = [SOLIDS[0]];
  if (eff === 'gradiente' && c.length < 2) c = [c[0], '#ffffff'];
  if (eff === 'prism' && c.length < 2) c = RAINBOW.slice();
  if (eff === 'gummy' && c.length < 2) c = PALETTES[0].colors.slice();
  return c;
}

const dark = (c: string) => {
  const n = parseInt(c.slice(1), 16);
  return 'rgb(' + [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => Math.round(v * 0.45)).join(',') + ')';
};

/** Classes e variáveis CSS de um efeito. */
export function fxVars(st: FxStyle = {}) {
  const effect = (EFFECTS as readonly string[]).includes(st.effect || '') ? (st.effect as string) : 'solido';
  const cols = colorsOf(st);
  const spd = Math.min(10, Math.max(1, Number(st.speed) || 5));
  const vars: Record<string, string> = {
    '--dk': dark(cols[0]),
    '--grad': 'linear-gradient(90deg,' + cols.concat(cols[0]).join(',') + ')',
    '--dur': (14 / spd).toFixed(2) + 's',
    '--bdur': (16 / spd).toFixed(2) + 's',
  };
  for (let i = 0; i < 4; i++) vars['--c' + (i + 1)] = cols[i % cols.length];
  const f = st.font ? FONTS[st.font] : undefined;
  const style = Object.entries(vars).map(([k, v]) => `${k}:${v}`).join(';') + (f ? `;font-family:"${f.family}",system-ui,sans-serif` : '');
  return { effect, colors: cols, cls: 'lyfx lyfx-' + effect, style, letters: effect === 'gummy' };
}

/** Cores usadas por um texto (paleta escolhida ou as duas cores do usuário). */
export function textColors(fx: string, pal: string, c1: string, c2: string): string[] {
  const multi = fx === 'gradiente' || fx === 'gummy' || fx === 'prism';
  if (!multi) return [c1];
  const p = PALETTES.find((x) => x.id === pal);
  return p ? p.colors : [c1, c2];
}
