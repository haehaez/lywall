// Gravar/ler a parede (presets e sessão) e converter o formato do app antigo.
import type { Kind, LayoutMode, MediaTile, PlaceholderTile, Preset, Rect, SavedTile, TextTile, Tile } from './types';
import { EFFECTS, FONTS, PALETTES } from './fx';
import { cleanWith } from './room/presetOffer';
import { GIF_EXT, IMG_EXT, extOf } from './media';

let seq = 0;
export const newId = () => Date.now().toString(36) + '-' + (seq++).toString(36) + '-' + Math.random().toString(36).slice(2, 6);

export function kindOf(name: string, mime = ''): Kind {
  const e = extOf(name);
  if (GIF_EXT.includes(e) || mime === 'image/gif') return 'gif';
  if (IMG_EXT.includes(e) || mime.startsWith('image/')) return 'image';
  return 'video';
}

const num = (v: unknown, d: number) => (Number.isFinite(+(v as number)) ? +(v as number) : d);
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const isHex = (c: unknown) => typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c);

export function cleanRect(r: unknown): Rect | null {
  if (!r || typeof r !== 'object') return null;
  const o = r as Record<string, unknown>;
  // parede infinita: posição pode ficar fora do quadro base (até ±50 quadros)
  const w = clamp(num(o.w, 0.3), 0.02, 20), h = clamp(num(o.h, 0.3), 0.02, 20);
  return { x: clamp(num(o.x, 0), -50, 50), y: clamp(num(o.y, 0), -50, 50), w, h };
}

export const TEXT_DEF: Omit<TextTile, 'id' | 'rect' | 'zi'> = {
  type: 'text', text: '', move: 'beat', part: 'none', color: '#ffd1e8', color2: '#a8e4f0', max: 96, font: 'padrao',
  fx: 'solido', pal: 'custom', link: 'auto', linkTo: null, trail: 'on', bg: 'none', bgColor: '#2a1f3d',
};

export function cleanText(e: Record<string, unknown>, rect: Rect, zi: number, id = newId()): TextTile {
  const t: TextTile = { ...TEXT_DEF, id, rect, zi };
  t.text = String(e.text ?? '').slice(0, 2000);
  if (['beat', 'shake', 'breathe', 'sway', 'glow', 'none'].includes(e.move as string)) t.move = e.move as TextTile['move'];
  if (['none', 'hearts', 'sparks'].includes(e.part as string)) t.part = e.part as TextTile['part'];
  if (isHex(e.color)) t.color = e.color as string;
  if (isHex(e.color2)) t.color2 = e.color2 as string;
  if (typeof e.font === 'string' && (e.font in FONTS || e.font === 'padrao')) t.font = e.font;
  if ((EFFECTS as readonly string[]).includes(e.fx as string)) t.fx = e.fx as string;
  if (e.pal === 'custom' || PALETTES.some((p) => p.id === e.pal)) t.pal = e.pal as string;
  t.max = clamp(num(e.max, 96), 14, 220);
  t.link = ['off', 'auto', 'fix'].includes(e.link as string) ? (e.link as TextTile['link']) : 'off';
  t.trail = e.trail === 'on' ? 'on' : 'off';
  t.linkTo = typeof e.linkTo === 'string' ? e.linkTo : null;
  if (['none', 'dark', 'glass', 'color'].includes(e.bg as string)) t.bg = e.bg as TextTile['bg'];
  if (isHex(e.bgColor)) t.bgColor = e.bgColor as string;
  return t;
}

/** Converte a parede em dados gravados (sem src). */
export function snapshot(mode: LayoutMode, tiles: Tile[]): { mode: LayoutMode; tiles: SavedTile[] } {
  return {
    mode,
    tiles: tiles.map((t) => {
      if (t.type === 'media') { const { src: _src, ...rest } = t; return { ...rest }; }
      return { ...t };
    }),
  };
}

/**
 * Converte um tile gravado em tile vivo. Mídia com caminho vira mídia (o caminho é conferido
 * depois); sem caminho vira "arquivo aguardando".
 */
export function restoreTile(e: Record<string, unknown>, toSrc: (p: string) => string): Tile | null {
  const id = typeof e.id === 'string' ? e.id : newId();
  const zi = num(e.zi, 0);
  if (e.type === 'text') return cleanText(e, cleanRect(e.rect) || { x: 0.3, y: 0.3, w: 0.4, h: 0.3 }, zi, id);
  const name = String(e.name || 'arquivo');
  const st = (e.type === 'ph' ? e.state : e) as Record<string, unknown> || {};
  const state = {
    px: clamp(num(st.px, 50), 0, 100), py: clamp(num(st.py, 50), 0, 100), z: clamp(num(st.z, 1), 1, 8),
    asp: num(st.asp, 0) > 0 ? num(st.asp, 16 / 9) : 16 / 9, rate: clamp(num(st.rate, 1), 0.25, 4),
    vol: clamp(num(st.vol, 0.35), 0, 1), muted: st.muted !== false,
  };
  const kind: Kind = ['video', 'image', 'gif'].includes(e.kind as string) ? (e.kind as Kind) : kindOf(name);
  const path = typeof e.path === 'string' && e.path ? e.path : null;
  const copy = typeof e.copy === 'string' && e.copy ? e.copy : null;
  const rect = cleanRect(e.rect);
  if (e.type === 'media' && path) {
    const m: MediaTile = {
      id, type: 'media', kind, name, size: num(e.size, 0), path, src: toSrc(path), ...state,
      quality: 0, rect, zi,
    };
    if (copy) m.copy = copy;
    if (Array.isArray(e.links)) { const l = e.links.filter((v): v is string => typeof v === 'string'); if (l.length) m.links = l; }
    return m;
  }
  if (e.type === 'media' || e.type === 'ph') {
    const ph: PlaceholderTile = { id, type: 'ph', kind, name, size: num(e.size, 0), path, state, rect, zi };
    if (copy) ph.copy = copy;
    return ph;
  }
  return null;
}

/**
 * Preset em conjunto: se o original não existe mais (apagado/movido) e a cópia guardada existe,
 * o tile passa a usar a cópia. `exists` diz se um caminho existe no disco.
 */
export function useCopies(tiles: Record<string, unknown>[], exists: (p: string) => boolean): { tiles: Record<string, unknown>[]; used: number } {
  let used = 0;
  const out = tiles.map((e) => {
    if (e.type !== 'media' && e.type !== 'ph') return e;
    const path = typeof e.path === 'string' ? e.path : '';
    const copy = typeof e.copy === 'string' ? e.copy : '';
    if (!copy || (path && exists(path)) || !exists(copy)) return e;
    used++;
    // ph guarda o enquadramento em `state`; como mídia ele vai para o próprio tile
    const st = e.type === 'ph' && e.state && typeof e.state === 'object' ? (e.state as Record<string, unknown>) : {};
    return { ...st, ...e, type: 'media', path: copy };
  });
  return { tiles: out, used };
}

/** Caminhos que precisam ser conferidos no disco antes de `useCopies`. */
export function pathsToCheck(tiles: Record<string, unknown>[]): string[] {
  const s = new Set<string>();
  for (const e of tiles) {
    if (e.type !== 'media' && e.type !== 'ph') continue;
    if (typeof e.copy !== 'string' || !e.copy) continue;
    if (typeof e.path === 'string' && e.path) s.add(e.path);
    s.add(e.copy);
  }
  return [...s];
}

/** Nome único dentro da pasta de uma pessoa: "a.mp4", "a (2).mp4"… */
export function uniqueName(name: string, used: Set<string>): string {
  const dot = name.lastIndexOf('.');
  const base = dot > 0 ? name.slice(0, dot) : name, ext = dot > 0 ? name.slice(dot) : '';
  let n = name, i = 2;
  while (used.has(n.toLowerCase())) n = `${base} (${i++})${ext}`;
  used.add(n.toLowerCase());
  return n;
}

/**
 * Formato do app antigo -> novo. Lá: x/w em fração da largura, y/h em pixels de uma tela
 * de altura variável; text/media com campos soltos; linkTo = índice na lista.
 */
export function fromLegacy(list: unknown[]): { mode: LayoutMode; tiles: Record<string, unknown>[] } {
  const raw = (Array.isArray(list) ? list : []).filter((e): e is Record<string, unknown> => !!e && typeof e === 'object');
  const bottom = Math.max(600, ...raw.map((e) => num(e.y, 0) + num(e.h, 0)));
  const ids = raw.map(() => newId());
  const tiles = raw.map((e, i) => {
    const rect = cleanRect({ x: num(e.x, 0), y: num(e.y, 0) / bottom, w: num(e.w, 0.3), h: num(e.h, 200) / bottom });
    const base = { id: ids[i], rect, zi: num(e.zi, i) };
    if (e.type === 'text') {
      const linkTo = Number.isInteger(e.linkTo) && ids[e.linkTo as number] ? ids[e.linkTo as number] : null;
      return { ...e, ...base, type: 'text', linkTo, link: e.link === 'fix' && !linkTo ? 'auto' : e.link };
    }
    const st = (e.state || {}) as Record<string, unknown>;
    return {
      ...base, type: e.path ? 'media' : 'ph', kind: kindOf(String(e.name || '')), name: e.name, size: e.size, path: e.path || null,
      px: st.px, py: st.py, z: st.z, asp: st.asp, rate: st.rate, vol: st.vol, muted: st.muted, state: st,
    };
  });
  return { mode: 'free', tiles };
}

/** Lê uma lista de presets (novo ou antigo). Usado ao importar arquivo e ao migrar. */
export function parsePresets(data: unknown): Preset[] {
  const arr = Array.isArray(data) ? data : data && typeof data === 'object' && Array.isArray((data as { presets?: unknown[] }).presets) ? (data as { presets: unknown[] }).presets : null;
  if (!arr) return [];
  const out: Preset[] = [];
  for (const q of arr) {
    if (!q || typeof q !== 'object') continue;
    const o = q as Record<string, unknown>;
    if (typeof o.name !== 'string' || !Array.isArray(o.tiles)) continue;
    const legacy = !o.mode;
    const conv = legacy ? fromLegacy(o.tiles) : { mode: o.mode as LayoutMode, tiles: o.tiles as Record<string, unknown>[] };
    const mode: LayoutMode = ['fill', 'grid', 'free'].includes(conv.mode) ? conv.mode : 'fill';
    const p: Preset = { name: o.name.slice(0, 40), saved: num(o.saved, Date.now()), mode, tiles: conv.tiles as unknown as SavedTile[] };
    const w = cleanWith(o.with);
    if (w) p.with = w;
    if (typeof o.variantOf === 'string' && o.variantOf) p.variantOf = o.variantOf.slice(0, 40);
    out.push(p);
  }
  return out;
}

/* ---------- variantes ---------- */
/** Grava na lista: mesmo nome substitui (mantendo de quem é variante e com quem foi salvo). */
export function putPreset(list: Preset[], p: Preset): boolean {
  const i = list.findIndex((x) => x.name === p.name);
  if (i < 0) { list.unshift(p); return false; }
  const old = list[i];
  list[i] = { ...p, ...(old.variantOf ? { variantOf: old.variantOf } : {}), ...(old.with && !p.with ? { with: old.with } : {}) };
  return true;
}

/** Principal de um preset: ele mesmo, ou o preset de que é variante (se ainda existir). */
export function rootName(list: Preset[], name: string): string {
  const v = list.find((x) => x.name === name)?.variantOf;
  return v && list.some((x) => x.name === v) ? v : name;
}

/** Nome livre para uma variante nova: o digitado, ou "Base v2", "Base v3"… */
export function variantName(list: Preset[], base: string, typed = ''): string {
  const used = new Set(list.map((p) => p.name));
  const t = typed.trim().slice(0, 40);
  if (t && !used.has(t)) return t;
  const stem = t || base;
  for (let i = 2; ; i++) {
    const n = `${stem.slice(0, 40 - ` v${i}`.length)} v${i}`;
    if (!used.has(n)) return n;
  }
}

/** Principais, cada um com as suas variantes. Variante sem principal aparece sozinha. */
export function groupPresets(list: Preset[]): { p: Preset; variants: Preset[] }[] {
  const roots = list.filter((p) => rootName(list, p.name) === p.name);
  return roots.map((p) => ({ p, variants: list.filter((v) => v !== p && v.variantOf === p.name).sort((a, b) => a.name.localeCompare(b.name, 'pt-BR', { numeric: true })) }));
}

/** Exclui um preset (as variantes dele viram presets soltos). Devolve as cópias que ninguém mais usa. */
export function removePreset(list: Preset[], name: string): string[] {
  const i = list.findIndex((x) => x.name === name);
  if (i < 0) return [];
  const copiesOf = (p: Preset) => p.tiles.map((t) => ('copy' in t ? t.copy : null)).filter((c): c is string => !!c);
  const [gone] = list.splice(i, 1);
  for (const p of list) if (p.variantOf === name) delete p.variantOf;
  const kept = new Set(list.flatMap(copiesOf));
  return copiesOf(gone).filter((c) => !kept.has(c));
}

export function renameInList(list: Preset[], from: string, to: string): boolean {
  const p = list.find((x) => x.name === from);
  if (!p || list.some((x) => x.name === to)) return false;
  p.name = to;
  for (const v of list) if (v.variantOf === from) v.variantOf = to;
  return true;
}

/* ---------- painel ---------- */
/** Resumo do que está num preset: itens e, no Livre, posição. Serve para saber se há mudança não salva. */
export function signature(mode: LayoutMode, tiles: SavedTile[]): string {
  const n = (v: number) => v.toFixed(2);
  const rows = tiles.map((t) => {
    const what = t.type === 'text' ? 't:' + t.text : 'm:' + t.name;
    const r = mode === 'free' && t.rect ? [t.rect.x, t.rect.y, t.rect.w, t.rect.h].map(n).join(',') : '';
    return what + '@' + r;
  });
  return mode + '|' + (mode === 'free' ? rows.sort() : rows).join(';');
}

/** Retângulos (0..1) para a miniatura do preset. Sem posições salvas, desenha uma grade. */
export function miniRects(p: Preset): { x: number; y: number; w: number; h: number; text: boolean }[] {
  const list = p.tiles.slice(0, 24);
  if (p.mode === 'free' && list.length && list.every((t) => t.rect)) {
    const rs = list.map((t) => ({ ...t.rect!, text: t.type === 'text' }));
    const x0 = Math.min(...rs.map((a) => a.x)), y0 = Math.min(...rs.map((a) => a.y));
    const s = Math.max(Math.max(...rs.map((a) => a.x + a.w)) - x0, Math.max(...rs.map((a) => a.y + a.h)) - y0) || 1;
    const ox = (1 - (Math.max(...rs.map((a) => a.x + a.w)) - x0) / s) / 2, oy = (1 - (Math.max(...rs.map((a) => a.y + a.h)) - y0) / s) / 2;
    return rs.map((a) => ({ x: ox + (a.x - x0) / s, y: oy + (a.y - y0) / s, w: a.w / s, h: a.h / s, text: a.text }));
  }
  const cols = Math.max(1, Math.ceil(Math.sqrt(list.length))), rows = Math.max(1, Math.ceil(list.length / cols));
  return list.map((t, i) => ({ x: (i % cols) / cols, y: Math.floor(i / cols) / rows, w: 0.9 / cols, h: 0.9 / rows, text: t.type === 'text' }));
}