// Tradução entre a parede local e as chaves compartilhadas da sala.
// Chaves: "tile:<id>" (tile ou null = removido), "order" (ids), "mode".
// Não vão para a sala: caminho do arquivo, volume/mudo (são de cada um), qualidade e proporção
// (cada PC mede no próprio arquivo; mandar isso faria os dois corrigirem um ao outro sem fim).
import type { LayoutMode, MediaTile, Tile } from '../types';
import { restoreTile } from '../presets';

export function wire(t: Tile): Record<string, unknown> | null {
  if (t.type === 'text') {
    const { id, type, text, move, part, color, color2, max, font, fx, pal, link, linkTo, trail, rect, zi } = t;
    return { id, type, text, move, part, color, color2, max, font, fx, pal, link, linkTo, trail, rect, zi };
  }
  if (t.type === 'media') {
    return { id: t.id, type: 'media', kind: t.kind, name: t.name, size: t.size, px: t.px, py: t.py, z: t.z, rate: t.rate, rect: t.rect, zi: t.zi };
  }
  return null; // arquivo de preset ainda não achado: fica só aqui
}

/**
 * Convidado entrando: junta as mídias/textos que ele já tinha abertos à parede da sala.
 * Ids que a sala já tem ficam de fora (reentrada). No modo livre, os dele vão para a direita
 * do que já existe, para não cobrir nada.
 */
export function mergeGuest(roomTiles: Tile[], mine: Tile[]): Tile[] {
  const have = new Set(roomTiles.map((t) => t.id));
  const add = mine.filter((t) => (t.type === 'media' || t.type === 'text') && !have.has(t.id));
  if (!add.length) return roomTiles;
  const right = Math.max(0, ...roomTiles.map((t) => (t.rect ? t.rect.x + t.rect.w : 0)));
  const left = Math.min(...add.map((t) => (t.rect ? t.rect.x : Infinity)));
  const dx = roomTiles.some((t) => t.rect) && Number.isFinite(left) ? right + 0.03 - left : 0;
  const z0 = Math.max(0, ...roomTiles.map((t) => t.zi ?? 0));
  return [
    ...roomTiles,
    ...add.map((t) => ({ ...t, rect: t.rect ? { ...t.rect, x: t.rect.x + dx } : t.rect, zi: z0 + (t.zi ?? 0) + 1 }) as Tile),
  ];
}

/** O que publicar agora. `pending` = tiles recebidos que ainda esperam o arquivo. */
export function wallKeys(tiles: Tile[], mode: LayoutMode, pending: Set<string>, prevIds: Set<string>) {
  const out: Array<[string, unknown]> = [];
  const ids: string[] = [];
  for (const t of tiles) {
    if (pending.has(t.id)) { ids.push(t.id); continue; }
    const w = wire(t);
    if (!w) continue;
    ids.push(t.id);
    out.push(['tile:' + t.id, w]);
  }
  const now = new Set(ids);
  for (const id of prevIds) if (!now.has(id)) out.push(['tile:' + id, null]);
  out.push(['order', ids], ['mode', mode]);
  return { out, ids: now };
}

/**
 * Aplica um tile recebido na lista (sem guardar no desfazer).
 * Mídia nova vira "aguardando arquivo" até o arquivo chegar (`fileUrl`).
 */
export function applyTile(tiles: Tile[], id: string, v: unknown, pending: Set<string>, fileUrl: (id: string) => string | undefined): Tile[] {
  const i = tiles.findIndex((t) => t.id === id);
  if (v === null) {
    pending.delete(id);
    return i < 0 ? tiles : tiles.filter((t) => t.id !== id);
  }
  if (!v || typeof v !== 'object') return tiles;
  const t = restoreTile({ ...(v as Record<string, unknown>), id, path: null }, () => '');
  if (!t) return tiles;
  const cur = i >= 0 ? tiles[i] : null;
  if (t.type === 'text') {
    if (cur) tiles[i] = t; else tiles.push(t);
    return tiles;
  }
  if (t.type !== 'ph') return tiles;
  if (cur?.type === 'media') {
    // já tenho o arquivo: só posição, enquadramento, zoom e velocidade
    const s = t.state;
    Object.assign(cur, { px: s.px, py: s.py, z: s.z, rate: s.rate, rect: t.rect, zi: t.zi });
    return tiles;
  }
  if (cur?.type === 'ph' && !pending.has(id)) return tiles; // é um arquivo de preset meu
  const url = fileUrl(id);
  if (url) {
    const m: MediaTile = { id, type: 'media', kind: t.kind, name: t.name, size: t.size, path: null, src: url, ...t.state, quality: 0, rect: t.rect, zi: t.zi };
    pending.delete(id);
    if (cur) tiles[i] = m; else tiles.push(m);
    return tiles;
  }
  pending.add(id);
  if (cur) tiles[i] = t; else tiles.push(t);
  return tiles;
}

/** Arquivo chegou: troca o "aguardando" pela mídia. */
export function fileArrived(tiles: Tile[], id: string, url: string, pending: Set<string>): boolean {
  const i = tiles.findIndex((t) => t.id === id);
  const t = tiles[i];
  if (!t || t.type !== 'ph' || !pending.has(id)) return false;
  pending.delete(id);
  tiles[i] = { id, type: 'media', kind: t.kind, name: t.name, size: t.size, path: null, src: url, ...t.state, quality: 0, rect: t.rect, zi: t.zi };
  return true;
}

/**
 * Proporção da mídia: só quem tem o arquivo original publica (chave "asp:<id>"), e quem recebe nunca
 * devolve. Assim todos montam "preencher"/"grade" com os mesmos números, sem um corrigir o outro.
 */
export const roundAsp = (a: number) => Math.round(a * 1e4) / 1e4;

export function applyAsp(tiles: Tile[], id: string, v: unknown): boolean {
  const a = Number(v);
  if (!(a > 0.05 && a < 20)) return false;
  const t = tiles.find((x) => x.id === id);
  if (!t || t.type === 'text') return false;
  if (t.type === 'media') t.asp = a; else t.state.asp = a;
  return true;
}

/** Reordena pela ordem do outro; tiles que só existem aqui vão para o fim. */
export function applyOrder(tiles: Tile[], ids: unknown): Tile[] {
  if (!Array.isArray(ids)) return tiles;
  const pos = new Map(ids.map((id, i) => [id, i]));
  const known = tiles.filter((t) => pos.has(t.id)).sort((a, b) => pos.get(a.id)! - pos.get(b.id)!);
  return [...known, ...tiles.filter((t) => !pos.has(t.id))];
}
