// Ponte com o programa em Rust. Fora do Tauri (navegador comum, testes) usa substitutos simples.
import { Channel, invoke, convertFileSrc } from '@tauri-apps/api/core';
import { listen, type UnlistenFn } from '@tauri-apps/api/event';
import type { RemoteConfig } from './types';

export const inTauri = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;

export interface MediaFile { path: string; name: string; size: number; kind: 'video' | 'image' | 'gif' }
export interface ProxyResult { ok: boolean; path?: string; error?: string; cached?: boolean; same?: boolean; cancelled?: boolean; encoder?: string }
export interface AppInfo { version: string; data_dir: string; ffmpeg: boolean }

export const fileSrc = (p: string) => (inTauri ? convertFileSrc(p) : 'file:///' + encodeURI(p.replace(/\\/g, '/')));

export async function appInfo(): Promise<AppInfo> {
  if (!inTauri) return { version: 'navegador', data_dir: '', ffmpeg: false };
  return invoke('app_info');
}

export function log(msg: string) {
  if (inTauri) invoke('log_line', { msg }).catch(() => {});
}

export async function storeGet<T>(key: string): Promise<T | null> {
  if (!inTauri) {
    try { return JSON.parse(localStorage.getItem('ly2:' + key) || 'null'); } catch { return null; }
  }
  return invoke('store_get', { key });
}

export async function storeSet(key: string, value: unknown): Promise<void> {
  if (!inTauri) {
    try { localStorage.setItem('ly2:' + key, JSON.stringify(value)); } catch {}
    return;
  }
  return invoke('store_set', { key, value });
}

export async function cfgGet(): Promise<RemoteConfig | null> {
  return inTauri ? invoke('cfg_get') : null;
}
export async function cfgRefresh(): Promise<RemoteConfig | null> {
  return inTauri ? invoke('cfg_refresh') : null;
}
export function onConfig(cb: (c: RemoteConfig) => void): Promise<UnlistenFn> {
  return inTauri ? listen<RemoteConfig>('cfg:changed', (e) => cb(e.payload)) : Promise.resolve(() => {});
}

export async function mediaExpand(paths: string[]): Promise<MediaFile[]> {
  return inTauri ? invoke('media_expand', { paths }) : [];
}
export async function findInFolder(dir: string, names: string[]): Promise<Record<string, string>> {
  return inTauri ? invoke('find_in_folder', { dir, names }) : {};
}
export async function pathsExist(paths: string[]): Promise<boolean[]> {
  return inTauri ? invoke('paths_exist', { paths }) : paths.map(() => false);
}

export async function makeProxy(id: string, path: string, height: number): Promise<ProxyResult> {
  return inTauri ? invoke('proxy_start', { a: { id, path, height } }) : { ok: false, error: 'Só no app.' };
}
export async function cancelProxy(id: string): Promise<boolean> {
  return inTauri ? invoke('proxy_cancel', { id }) : false;
}
export function onProxyProgress(cb: (d: { id: string; pct: number }) => void): Promise<UnlistenFn> {
  return inTauri ? listen<{ id: string; pct: number }>('proxy:progress', (e) => cb(e.payload)) : Promise.resolve(() => {});
}
export async function shrinkImage(path: string, width: number): Promise<ProxyResult> {
  return inTauri ? invoke('img_shrink', { path, width }) : { ok: false };
}

export async function importOld(): Promise<{ done: boolean; keys?: Record<string, number>; reason?: string }> {
  return inTauri ? invoke('import_old') : { done: false, reason: 'navegador' };
}

/* ---------- conta online: o token fica só no Rust ---------- */
export interface Badge { id: string; name: string; level: number; icon?: string | null }
export type AccountStatusName = 'online' | 'idle' | 'dnd' | 'offline';
export interface AccountProfile {
  username: string; display_name: string | null; bio: string | null;
  theme_primary: string | null; theme_accent: string | null; created_at: string | null;
  badges: Badge[]; avatar: string | null; banner: string | null;
  status?: AccountStatusName | null;
  about?: string | null;
}
export interface AccountStatus { connected: boolean; profile: AccountProfile | null; offline: boolean }
const noAcc: AccountStatus = { connected: false, profile: null, offline: false };
export const accountProfile = (): Promise<AccountStatus> => (inTauri ? invoke('account_profile') : Promise.resolve(noAcc));
export const accountConnect = (): Promise<AccountStatus> => (inTauri ? invoke('account_connect') : Promise.reject('Só no app.'));
export const accountCancel = (): Promise<void> => (inTauri ? invoke('account_cancel') : Promise.resolve());
export const accountReopen = (): Promise<void> => (inTauri ? invoke('account_reopen') : Promise.resolve());
export const accountDisconnect = (): Promise<void> => (inTauri ? invoke('account_disconnect') : Promise.resolve());
export const accountOpenSite = (): Promise<void> => (inTauri ? invoke('account_open_site') : Promise.resolve());
/**
 * Vídeo que o WebView2 não toca (ex.: HEVC): o Rust converte para H.264 e manda MP4 fragmentado em pedaços
 * enquanto converte. `onAudio` vem antes do primeiro pedaço. Resolve no fim (com a cópia guardada no cache).
 */
export function videoLive(id: string, path: string, onAudio: (a: boolean) => void, onChunk: (b: ArrayBuffer) => void): Promise<ProxyResult> {
  if (!inTauri) return Promise.resolve({ ok: false, error: 'Só no app.' });
  const ch = new Channel<unknown>();
  ch.onmessage = (m) => {
    if (m instanceof ArrayBuffer) onChunk(m);
    else if (ArrayBuffer.isView(m)) onChunk(m.buffer.slice(m.byteOffset, m.byteOffset + m.byteLength) as ArrayBuffer);
    else if (Array.isArray(m)) onChunk(new Uint8Array(m).buffer);
    else if (m && typeof m === 'object' && 'audio' in m) onAudio(!!(m as { audio: unknown }).audio);
  };
  return invoke('video_live', { id, path, on: ch });
}

/** Relatório de diagnóstico (fim do ly.log sem caminhos, e-mails nem chaves). */
export const diagReport = (): Promise<string> =>
  inTauri ? invoke('diag_report') : Promise.resolve('Relatório do LY(wall)\n(só no app)\n');

/** Chamada da sala de parede (o token fica no Rust). Erro vem em texto. */
export const roomCall = <T = Record<string, unknown>>(name: string, body?: unknown): Promise<T> =>
  inTauri ? invoke('room_call', { name, body: body ?? null }) : Promise.reject('Só no app.');

/** Sala: tamanho e pedaços de um arquivo de mídia lidos direto do disco pelo Rust. */
export const mediaSize = (path: string): Promise<number> => invoke('media_size', { path });
export const mediaChunk = (path: string, offset: number, len: number): Promise<ArrayBuffer> =>
  invoke('media_chunk', { path, offset, len });

/* ---------- cópias dos presets em conjunto ---------- */
export const keepCopy = (src: string, preset: string, owner: string, name: string): Promise<string> =>
  invoke('keep_copy', { src, preset, owner, name });
/** Grava bytes recebidos pela sala como cópia; devolve o caminho no último pedaço. */
export async function keepWrite(preset: string, owner: string, name: string, blob: Blob): Promise<string> {
  const STEP = 4 * 1024 * 1024;
  const h = { 'ly-preset': encodeURIComponent(preset), 'ly-owner': encodeURIComponent(owner), 'ly-name': encodeURIComponent(name) };
  let out: string | null = null;
  for (let at = 0; at < blob.size || at === 0; at += STEP) {
    const part = new Uint8Array(await blob.slice(at, at + STEP).arrayBuffer());
    const last = at + STEP >= blob.size;
    out = await invoke<string | null>('keep_write', part, { headers: { ...h, 'ly-offset': String(at), 'ly-last': last ? '1' : '0' } });
    if (last) break;
  }
  if (!out) throw 'cópia incompleta';
  return out;
}
export const keepDelete = (paths: string[]): Promise<number> => (inTauri ? invoke('keep_delete', { paths }) : Promise.resolve(0));

export async function readTextFile(path: string): Promise<string> {
  return invoke('read_json_file', { path });
}
export async function writeTextFile(path: string, text: string): Promise<void> {
  return invoke('write_json_file', { path, text });
}
