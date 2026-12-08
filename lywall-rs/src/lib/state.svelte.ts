// Estado central da interface (runas do Svelte 5).
import type { LayoutMode, MediaTile, PlaceholderTile, Preset, RemoteConfig, TextTile, Tile } from './types';
import { cleanText, kindOf, newId, parsePresets, pathsToCheck, restoreTile, snapshot, TEXT_DEF, useCopies } from './presets';
import { fileSrc, pathsExist, storeGet, storeSet, type MediaFile } from './api';
import { fitRect, freeSpot } from './layout';
import { CAM0, viewRect, type Cam } from './camera';
export { fitRect };

/** Pedaço da parede que está na tela (frações do quadro base). */
export const viewArea = () => viewRect(app.cam, app.SW, app.SH);

export type Panel = 'metro' | 'presets' | 'settings' | 'room' | null;

export interface Profile { remind: number; planned: number; forget: boolean; restore: boolean }

export const app = $state({
  mode: 'free' as LayoutMode,
  tiles: [] as Tile[],
  cfg: null as RemoteConfig | null,
  panel: null as Panel,
  /** sub-aba aberta em Configurações */
  settingsTab: 'geral' as 'geral' | 'perfil' | 'atalhos',
  selected: null as string | null,
  /** id do texto que está escolhendo o alvo da linha */
  picking: null as string | null,
  /** id do arquivo que está ligando linhas a outros (modo "Ligar a outro arquivo") */
  linking: null as string | null,
  profile: { remind: 0, planned: 0, forget: false, restore: true } as Profile,
  presets: [] as Preset[],
  /** nome do preset que está na parede (para atualizar ou criar variante) */
  loadedPreset: null as string | null,
  toast: { msg: '', key: 0 },
  zTop: 1,
  /** tamanho da parede em px (atualizado pelo componente) */
  W: 0, H: 0,
  /** na sala (convidado): formato da parede do dono (largura/altura); null = a janela inteira */
  stage: null as number | null,
  /** tamanho do quadro base em px (a parede, ou o formato do dono na sala) */
  SW: 0, SH: 0,
  /** câmera da parede infinita (só no Livre; cada pessoa tem a sua, não vai para a sala) */
  cam: { ...CAM0 } as Cam,
  fullscreen: false,
  /** progresso das cópias leves por id de tile */
  proxyPct: {} as Record<string, number>,
});

/* ---------- configuração remota ---------- */
export const NUM = (k: string, d: number) => {
  const v = app.cfg?.numbers?.[k];
  return typeof v === 'number' && Number.isFinite(v) ? v : d;
};
export const TXT = (k: string, d: string) => {
  const v = app.cfg?.texts?.[k];
  return typeof v === 'string' && v.trim() ? v : d;
};
export const featOff = (k: string) => app.cfg?.features?.[k]?.on === false;
export const featMsg = (k: string) => app.cfg?.features?.[k]?.msg || 'Indisponível no momento';

/* ---------- avisos rápidos ---------- */
let toastT = 0;
export function toast(msg: string, ms?: number) {
  app.toast = { msg, key: app.toast.key + 1 };
  clearTimeout(toastT);
  toastT = window.setTimeout(() => (app.toast = { msg: '', key: app.toast.key }), ms || NUM('toastMs', 2200));
}

/** Executa só se a feature estiver ligada; senão mostra a mensagem do painel. */
export function guard(k: string): boolean {
  if (featOff(k)) { toast(featMsg(k), 3000); return false; }
  return true;
}

/* ---------- desfazer / refazer ---------- */
type Snap = { mode: LayoutMode; tiles: Tile[] };
const undoS: Snap[] = [], redoS: Snap[] = [];
const snap = (): Snap => ({ mode: app.mode, tiles: $state.snapshot(app.tiles) as Tile[] });
/** Guarda o estado atual antes de uma mudança. */
export function record() {
  undoS.push(snap());
  while (undoS.length > NUM('historyMax', 50)) undoS.shift();
  redoS.length = 0;
}
function swap(from: Snap[], to: Snap[], label: string) {
  if (featOff('desfazer')) { toast(featMsg('desfazer')); return; }
  const s = from.pop();
  if (!s) { toast(label === 'Desfeito' ? 'Nada para desfazer' : 'Nada para refazer', 1400); return; }
  to.push(snap());
  app.mode = s.mode; app.tiles = s.tiles;
  toast(label, 1400);
}
export const undo = () => swap(undoS, redoS, 'Desfeito');
export const redo = () => swap(redoS, undoS, 'Refeito');

/* ---------- tiles ---------- */
export const media = () => app.tiles.filter((t): t is MediaTile | PlaceholderTile => t.type !== 'text');
export const texts = () => app.tiles.filter((t): t is TextTile => t.type === 'text');
export const byId = (id: string | null) => (id ? app.tiles.find((t) => t.id === id) ?? null : null);

export function patch(id: string, p: Partial<Tile>, rec = false) {
  const t = app.tiles.find((x) => x.id === id);
  if (!t) return;
  if (rec) record();
  Object.assign(t, p);
}

function newMedia(f: { name: string; size: number; kind?: MediaTile['kind']; path: string | null; src: string }): MediaTile {
  return {
    id: newId(), type: 'media', kind: f.kind || kindOf(f.name), name: f.name, size: f.size, path: f.path, src: f.src,
    asp: 0, px: 50, py: 50, z: 1, rate: 1, vol: NUM('volDefault', 35) / 100, muted: true, quality: 0, rect: null, zi: ++app.zTop,
  };
}

/** Coloca a mídia nova no modo livre sem cobrir as outras. */
function placeFree(t: MediaTile) {
  if (app.mode !== 'free') return;
  const taken = app.tiles.filter((x) => x.type !== 'text' && x.rect).map((x) => x.rect!);
  // parede infinita: nasce no pedaço que está na tela
  t.rect = freeSpot(taken, 0.3, 0.32, viewArea());
  autoFit.add(t.id);
}

/** Mídias novas no livre: a caixa ganha o formato da mídia quando ela carregar. */
export const autoFit = new Set<string>();

/** Arquivo do disco: primeiro tenta completar um "arquivo aguardando" do preset. */
export function addFiles(files: MediaFile[]) {
  if (!files.length) return;
  record();
  let linked = 0;
  for (const f of files) {
    const ph = app.tiles.find((t): t is PlaceholderTile => t.type === 'ph' && t.name.toLowerCase() === f.name.toLowerCase() && (!t.size || t.size === f.size))
      || app.tiles.find((t): t is PlaceholderTile => t.type === 'ph' && t.name.toLowerCase() === f.name.toLowerCase());
    if (ph) { linkPlaceholder(ph, f.path); linked++; continue; }
    const m = newMedia({ name: f.name, size: f.size, kind: f.kind, path: f.path, src: fileSrc(f.path) });
    placeFree(m);
    app.tiles.push(m);
  }
  if (linked) toast(linked + ' arquivo(s) do preset encontrado(s).');
}

/** Mídia sem arquivo (colada ou arrastada do navegador). */
export function addBlob(file: File) {
  record();
  const m = newMedia({ name: file.name || 'colado', size: file.size, kind: kindOf(file.name, file.type), path: null, src: URL.createObjectURL(file) });
  placeFree(m);
  app.tiles.push(m);
}

export function linkPlaceholder(ph: PlaceholderTile, path: string) {
  const i = app.tiles.indexOf(ph);
  if (i < 0) return;
  const m: MediaTile = {
    id: ph.id, type: 'media', kind: ph.kind, name: ph.name, size: ph.size, path, src: fileSrc(path),
    ...ph.state, quality: 0, rect: ph.rect, zi: ph.zi,
  };
  app.tiles[i] = m;
}

export function addText() {
  if (!guard('texto')) return;
  record();
  const taken = app.tiles.filter((t) => t.type === 'text').map((t) => t.rect);
  // primeira caixa no centro; as seguintes onde houver espaço entre as outras caixas
  const area = app.mode === 'free' ? viewArea() : undefined;
  const rect = taken.length || area ? freeSpot(taken, 0.34, 0.26, area) : { x: 0.33, y: 0.37, w: 0.34, h: 0.26 };
  const t = cleanText({ ...TEXT_DEF }, rect, ++app.zTop);
  t.link = 'auto'; t.trail = 'on';
  app.tiles.push(t);
  app.selected = t.id;
  return t.id;
}

export function removeTile(id: string) {
  const t = byId(id);
  if (!t) return;
  record();
  app.tiles = app.tiles.filter((x) => x.id !== id);
  // linhas presas a este tile seguem o mais próximo
  for (const x of app.tiles) if (x.type === 'text' && x.linkTo === id) x.linkTo = null;
  for (const x of app.tiles) if (x.type === 'media' && x.links?.includes(id)) x.links = x.links.filter((l) => l !== id);
  if (app.linking === id) app.linking = null;
  if (app.selected === id) app.selected = null;
}

/** Liga dois arquivos com uma linha (vale nos dois sentidos). 'exists' = já estavam ligados. */
export function linkMedia(a: string, b: string): 'added' | 'exists' | 'invalid' {
  const x = byId(a), y = byId(b);
  if (a === b || !x || !y || x.type !== 'media' || y.type !== 'media') return 'invalid';
  if (x.links?.includes(b) || y.links?.includes(a)) return 'exists';
  record();
  x.links = [...(x.links || []), b];
  return 'added';
}

/** Tira todas as linhas que passam por este arquivo. */
export function unlinkMedia(id: string) {
  const x = byId(id);
  if (!x || x.type !== 'media') return;
  record();
  x.links = [];
  for (const t of app.tiles) if (t.type === 'media' && t.links?.includes(id)) t.links = t.links.filter((l) => l !== id);
}

export function hasLinks(id: string): boolean {
  const x = byId(id);
  return !!x && x.type === 'media' && (!!x.links?.length || app.tiles.some((t) => t.type === 'media' && !!t.links?.includes(id)));
}

export function clearWall() {
  if (!app.tiles.length) return;
  record();
  app.tiles = [];
  app.selected = null;
  toast('Parede limpa. Ctrl+Z desfaz.', 2600);
}

export function setMode(m: LayoutMode, rects?: Record<string, { x: number; y: number; w: number; h: number }>) {
  if (app.mode === m) return;
  record();
  // memória do livre: quem já tinha lugar no livre volta para ele; só mídias novas pegam a posição atual
  if (m === 'free' && rects) for (const t of app.tiles) if (t.type !== 'text' && !t.rect && rects[t.id]) t.rect = rects[t.id];
  app.mode = m;
  storeSet('mode', m);
}

/** Troca a ordem de duas mídias (modos preencher e grade). */
export function swapOrder(a: string, b: string) {
  const i = app.tiles.findIndex((t) => t.id === a), j = app.tiles.findIndex((t) => t.id === b);
  if (i < 0 || j < 0 || i === j) return;
  record();
  const arr = app.tiles.slice();
  [arr[i], arr[j]] = [arr[j], arr[i]];
  app.tiles = arr;
}

export function bringFront(id: string) {
  const t = byId(id);
  if (t) t.zi = ++app.zTop;
}

/* ---------- presets e sessão ---------- */
export async function loadPresets() {
  const s = await storeGet<unknown>('presets');
  // migração: { legacy: true, data: [...] } vem do app antigo
  const raw = s && typeof s === 'object' && 'legacy' in (s as object) ? (s as { data: unknown }).data : s;
  app.presets = parsePresets(raw);
  const last = await storeGet<unknown>('loaded_preset');
  app.loadedPreset = typeof last === 'string' ? last : null;
  if (s && typeof s === 'object' && 'legacy' in (s as object)) await savePresets();
}
export const savePresets = () => storeSet('presets', $state.snapshot(app.presets));

export function setLoadedPreset(name: string | null) {
  app.loadedPreset = name;
  void storeSet('loaded_preset', name);
}

export function currentAsPreset(name: string): Preset {
  const s = snapshot(app.mode, $state.snapshot(app.tiles) as Tile[]);
  return { name: name.slice(0, 40), saved: Date.now(), mode: s.mode, tiles: s.tiles };
}

export function applyPreset(p: { mode: LayoutMode; tiles: unknown[] }) {
  record();
  const tiles: Tile[] = [];
  for (const e of p.tiles) {
    const t = restoreTile(e as Record<string, unknown>, fileSrc);
    if (t) tiles.push(t);
  }
  app.mode = p.mode;
  app.tiles = tiles;
  app.zTop = Math.max(1, ...tiles.map((t) => t.zi || 0)) + 1;
  app.selected = null;
}

/** Carrega um preset usando as cópias guardadas no lugar dos originais que sumiram. Devolve quantas cópias usou. */
export async function loadPreset(p: Preset): Promise<number> {
  const raw = p.tiles as unknown as Record<string, unknown>[];
  const check = pathsToCheck(raw);
  if (!check.length) { applyPreset(p); return 0; }
  const ok = await pathsExist(check);
  const has = new Set(check.filter((_, i) => ok[i]));
  const r = useCopies(raw, (x) => has.has(x));
  applyPreset({ mode: p.mode, tiles: r.tiles });
  return r.used;
}

export async function saveSession() {
  if (app.profile.forget) { await storeSet('session', null); return; }
  const s = snapshot(app.mode, $state.snapshot(app.tiles) as Tile[]);
  // mídia colada (sem arquivo) não sobrevive ao fechar
  s.tiles = s.tiles.filter((t) => t.type !== 'media' || t.path);
  await storeSet('session', s.tiles.length ? { saved: Date.now(), ...s } : null);
}

export async function restoreSession(): Promise<number> {
  if (featOff('restaurar') || app.profile.forget || !app.profile.restore) return 0;
  let s = await storeGet<Record<string, unknown>>('session');
  if (s && s.legacy) {
    const d = s.data as { tiles?: unknown[] };
    const conv = parsePresets([{ name: 's', tiles: d?.tiles || [] }])[0];
    s = conv ? { mode: conv.mode, tiles: conv.tiles } : null;
  }
  if (!s || !Array.isArray(s.tiles) || !s.tiles.length) return 0;
  applyPreset({ mode: (s.mode as LayoutMode) || 'fill', tiles: s.tiles });
  undoS.length = 0;
  return app.tiles.length;
}

export async function loadProfile() {
  let s = await storeGet<Record<string, unknown>>('profile');
  if (s && s.legacy) s = s.data as Record<string, unknown>;
  if (s && typeof s === 'object') {
    for (const k of ['remind', 'planned'] as const) if (Number.isFinite(+(s[k] as number))) app.profile[k] = Math.min(1440, Math.max(0, +(s[k] as number)));
    if (typeof s.forget === 'boolean') app.profile.forget = s.forget;
    if (typeof s.restore === 'boolean') app.profile.restore = s.restore;
  }
  const r = await storeGet<{ legacy?: boolean; data?: unknown }>('opt_restore');
  if (r && r.legacy) { app.profile.restore = r.data !== false; await storeSet('opt_restore', null); await saveProfile(); }
}
export const saveProfile = () => storeSet('profile', $state.snapshot(app.profile));
