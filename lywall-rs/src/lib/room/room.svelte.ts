// Controle da sala de parede: convites e amigos, sessão P2P e sincronização da parede.
import { RoomSession } from './session';
import { RealtimeSignaling, okTicket, type Ticket } from './realtime';
import { ICE, iceFrom, webrtcFactory } from './webrtc';
import { applyAsp, applyOrder, applyTile, fileArrived, mergeGuest, roundAsp, wallKeys } from './sync';
import type { CloseReason } from './types';
import { app, currentAsPreset, savePresets, toast } from '../state.svelte';
import { accountProfile, inTauri, keepCopy, keepWrite, log, mediaChunk, mediaSize, roomCall } from '../api';
import { putPreset, uniqueName } from '../presets';
import { blobSource, type FileSource } from './session';
import { mimeOf } from '../media';
import { throttle } from '../throttle';
import { markTogether, okOffer, type PresetOffer } from './presetOffer';
import type { LayoutMode, Tile } from '../types';

export interface Person { id: string; username: string; display_name: string | null; avatar_url: string | null }
export interface Friend extends Person {
  online_lywall?: boolean;
  /** foto já baixada pelo Rust (data:), porque a tela não carrega imagens da internet */
  avatar?: string | null;
}
export interface Invite { room_id: string; from: Person; created_at: string }

const FILE_MAX = 1536 * 1024 * 1024;

export const room = $state({
  status: 'off' as 'off' | 'joining' | 'on',
  roomId: '',
  me: '',
  host: '',
  peers: [] as string[],
  /** quando entrei na sala (ms) */
  since: 0,
  friends: [] as Friend[],
  invites: [] as Invite[],
  /** convites que ainda não vi (selo no botão) */
  unseen: 0,
  /** recebendo arquivo de alguém */
  waiting: 0,
  /** arquivos da sala esperados: id do tile -> progresso (0–100) e de quem vem; null = ainda não começou */
  recv: {} as Record<string, { pct: number; from: string } | null>,
  /** tiles que outra pessoa está movendo agora (animação curta, sem atraso) */
  moving: {} as Record<string, true>,
  /** convites para salvar um preset em conjunto */
  offers: [] as (PresetOffer & { by: string })[],
});

let session: RoomSession | null = null;
let sig: RealtimeSignaling | null = null;
let timers: ReturnType<typeof setInterval>[] = [];
let joinT: ReturnType<typeof setTimeout> | undefined;
let synced = false;
let stash: { mode: LayoutMode; tiles: Tile[] } | null = null;
let prevIds = new Set<string>();
const last = new Map<string, string>();
const pending = new Set<string>();
const received = new Set<string>();
const announced = new Set<string>();
const files = new Map<string, string>();
const aspOf = new Map<string, unknown>();
/** de quem veio cada arquivo recebido (id do tile -> id da pessoa) */
const ownerOf = new Map<string, string>();
const handlers = new Map<string, (v: unknown) => void>();
const seenInv = new Set<string>();
const seenOffer = new Set<string>();
/** convites de preset que eu fiz: id -> nome do preset */
const myOffers = new Map<string, string>();
let myName = '';

export const inRoom = () => room.status === 'on';
export const isHost = () => room.status === 'on' && room.me === room.host;
export const nameOf = (id: string) => {
  const f = room.friends.find((x) => x.id === id);
  return f ? f.display_name || f.username : id === room.host ? 'dono da sala' : 'convidado';
};

/** O App registra aqui o que fazer quando o timer/BPM mudar do outro lado. */
export function onShared(key: string, cb: (v: unknown) => void) { handlers.set(key, cb); }

/** Publica um valor compartilhado (ignora se igual ao último enviado ou recebido). */
export function publish(key: string, value: unknown) {
  if (!session || session.closed || !synced) return;
  const j = JSON.stringify(value);
  if (last.get(key) === j) return;
  last.set(key, j);
  session.update(key, value);
}

/** Chamado pelo App a cada mudança da parede. */
export function wallChanged() {
  if (!session) return;
  pushSoon();
}
// no máximo 1 envio a cada ~33 ms (30 por segundo) e SEM reiniciar o relógio:
// reiniciando, nada sairia enquanto arrasta
const pushSoon = throttle(() => pushWall(), 33);

let warnedSync = false;
function pushWall() {
  if (!session || session.closed) return;
  if (!synced) {
    if (!warnedSync) { warnedSync = true; log('sala: parede ainda não sincronizada com o dono; mudanças esperando'); }
    return;
  }
  const tiles = $state.snapshot(app.tiles) as Tile[];
  const { out, ids } = wallKeys(tiles, app.mode, pending, prevIds);
  prevIds = ids;
  for (const [k, v] of out) publish(k, v);
  // o formato da parede é o do dono
  if (room.me === room.host && app.W > 0 && app.H > 0) publish('stage', Math.round((app.W / app.H) * 1000) / 1000);
  for (const t of tiles) {
    if (t.type === 'media' && !received.has(t.id) && t.asp > 0) publish('asp:' + t.id, roundAsp(t.asp));
  }
  for (const t of tiles) {
    if (t.type === 'media' && !received.has(t.id) && !announced.has(t.id)) {
      announced.add(t.id);
      sendFile(t.id);
    }
  }
}

export { mimeOf } from '../media';
const mb = (n: number) => (n / 1048576).toFixed(1) + ' MB';

/**
 * Envia um arquivo meu. Com caminho, lê o ORIGINAL direto do disco pelo Rust, aos pedaços
 * (ler pela tela seria lento e falha com vídeo em conversão).
 * Sem caminho (colado/recebido), usa o que está na tela.
 */
async function sendFile(id: string, to?: string) {
  const t = app.tiles.find((x) => x.id === id);
  if (!t || t.type !== 'media' || !session) { log('sala: envio de ' + id + ' ignorado (' + (!session ? 'sem sessão' : !t ? 'tile sumiu' : 'não é mídia') + ')'); return; }
  const t0 = Date.now();
  log(`sala: preparando ${t.name} (${t.path ? 'do disco' : 'da tela'}) para ${to ? nameOf(to) : 'todos'}; conectados: ${session.openPeers().length}`);
  try {
    let src: FileSource;
    if (t.path) {
      const path = t.path;
      src = { size: await mediaSize(path), mime: mimeOf(t.name), read: (at, len) => mediaChunk(path, at, len) };
    } else {
      src = blobSource(await (await fetch(t.src)).blob());
    }
    if (src.size > FILE_MAX) { toast(t.name + ' é grande demais para enviar (máx. 1,5 GB).', 4000); return; }
    log(`sala: enviando ${t.name} (${mb(src.size)})`);
    const n = await session?.shareFile(id, src, t.name, to);
    if (n) log(`sala: enviado ${t.name} (${mb(src.size)}) para ${n} pessoa(s) em ${((Date.now() - t0) / 1000).toFixed(1)} s`);
    else log(`sala: ${t.name} não enviado: ninguém com a ligação aberta (vai quando alguém conectar)`);
  } catch (e) {
    log('sala: falha ao enviar ' + t.name + ': ' + e);
    toast('Não foi possível enviar ' + t.name + ' para a sala.', 4000);
  }
}

function onState(k: string, v: unknown) {
  last.set(k, JSON.stringify(v));
  if (k.startsWith('tile:')) {
    const id = k.slice(5);
    // tile meu mexido por outra pessoa continua meu (quem entrar depois recebe o arquivo de mim)
    if (v && (v as { type?: string }).type === 'media' && !announced.has(id)) received.add(id);
    markMoving(id);
    app.tiles = applyTile(app.tiles as Tile[], id, v, pending, (x) => files.get(x));
    room.waiting = pending.size;
    if (pending.has(id)) { if (!(id in room.recv)) room.recv[id] = null; }
    else delete room.recv[id];
    const a = aspOf.get(id);
    if (a !== undefined) applyAsp(app.tiles as Tile[], id, a);
  } else if (k.startsWith('asp:')) {
    aspOf.set(k.slice(4), v);
    applyAsp(app.tiles as Tile[], k.slice(4), v);
  } else if (k === 'stage') {
    const s = Number(v);
    if (room.me !== room.host && s > 0.2 && s < 6) app.stage = s;
  } else if (k === 'order') app.tiles = applyOrder(app.tiles as Tile[], v);
  else if (k === 'preset-offer') gotOffer(v);
  else if (k === 'preset-ok') gotOk(v);
  else if (k === 'mode') { if (v === 'fill' || v === 'grid' || v === 'free') app.mode = v; }
  else handlers.get(k)?.(v);
}

const movingT = new Map<string, ReturnType<typeof setTimeout>>();
/** Mudança vinda de outra pessoa: por 250 ms o tile acompanha sem a animação lenta de layout. */
function markMoving(id: string) {
  room.moving[id] = true;
  clearTimeout(movingT.get(id));
  movingT.set(id, setTimeout(() => { delete room.moving[id]; movingT.delete(id); }, 250));
}

function onFileProgress(fid: string, got: number, size: number, from: string) {
  ownerOf.set(fid, from);
  if (got === 0) log('sala: recebendo ' + fid + ' (' + mb(size) + ') de ' + nameOf(from));
  if (got > 0 && !(fid in room.recv)) return; // tile já removido
  room.recv[fid] = { pct: size ? Math.min(99, Math.floor((got / size) * 100)) : 0, from };
}

function onFile(fid: string, blob: Blob) {
  delete room.recv[fid];
  log('sala: recebido ' + fid + ' (' + mb(blob.size) + ')' + (received.has(fid) ? '' : ' — ignorado, tile desconhecido'));
  if (!received.has(fid) || files.has(fid)) return;
  const url = URL.createObjectURL(blob);
  files.set(fid, url);
  fileArrived(app.tiles as Tile[], fid, url, pending);
  room.waiting = pending.size;
}

const BYE: Record<CloseReason, string> = {
  ended: 'A sala foi encerrada.',
  left: 'Você saiu da sala.',
  'host-left': 'O dono saiu da sala.',
  'host-lost': 'Sem conexão com o dono da sala.',
  'signal-lost': 'Não foi possível entrar na sala.',
};

function onClosed(reason: CloseReason) {
  const wasHost = room.me === room.host;
  timers.forEach(clearInterval);
  timers = [];
  clearTimeout(joinT);
  pushSoon.cancel();
  session = null;
  sig = null;
  if (stash) {
    // convidado volta para a própria parede
    app.mode = stash.mode;
    app.tiles = stash.tiles;
    stash = null;
    for (const u of files.values()) URL.revokeObjectURL(u);
  } else if (wasHost) {
    app.tiles = app.tiles.filter((t) => !pending.has(t.id));
  }
  for (const s of [pending, received, announced, last, files, aspOf, myOffers, ownerOf]) s.clear();
  room.offers = [];
  room.recv = {};
  app.stage = null;
  prevIds = new Set();
  synced = false;
  Object.assign(room, { status: 'off', roomId: '', me: '', host: '', peers: [], waiting: 0 });
  log('sala: fechada (' + reason + ')');
  toast(BYE[reason], 3500);
}

async function ticket(roomId: string): Promise<Ticket> {
  const t = await roomCall('app-room-ticket', { room_id: roomId });
  if (!okTicket(t)) throw 'Resposta inválida do serviço.';
  return t;
}

async function enter(roomId: string) {
  if (room.status !== 'off') leave();
  room.status = 'joining';
  accountProfile().then((a) => { myName = a.profile?.display_name || a.profile?.username || ''; }).catch(() => {});
  let t: Ticket;
  try { t = await ticket(roomId); }
  catch (e) { room.status = 'off'; toast(String(e), 4000); return; }
  room.roomId = roomId;
  room.me = t.me;
  room.host = t.host;
  const guest = t.me !== t.host;
  if (guest) {
    stash = { mode: app.mode, tiles: $state.snapshot(app.tiles) as Tile[] };
    app.tiles = [];
  }
  synced = !guest;
  warnedSync = false;
  // TURN (repasse quando a ligação direta não abre); sem resposta do serviço, só STUN
  let iceServers: RTCIceServer[] = ICE;
  try {
    const r = await Promise.race([roomCall('app-room-turn', { room_id: roomId }), new Promise((_, no) => setTimeout(() => no('tempo esgotado'), 5000))]);
    iceServers = iceFrom(r);
    log('sala: TURN ' + (iceServers.length > ICE.length ? 'recebido' : 'não veio na resposta'));
  } catch (e) { log('sala: sem TURN (' + e + ')'); }
  sig = new RealtimeSignaling(t);
  session = new RoomSession({
    me: t.me, host: t.host, signaling: sig, linkFactory: webrtcFactory(iceServers, undefined, (p, m) => log('sala: ligação com ' + nameOf(p) + ': ' + m)),
    onState, onFile, onFileProgress,
    onPeers: (p) => (room.peers = p),
    onPeerJoined: (peer) => {
      // quem chega recebe os arquivos que são meus
      const mine = app.tiles.filter((x) => x.type === 'media' && !received.has(x.id));
      log(`sala: ${nameOf(peer)} conectou; meus arquivos para mandar: ${mine.length} (de ${app.tiles.filter((x) => x.type === 'media').length} mídias)`);
      for (const x of mine) sendFile(x.id, peer);
    },
    onSynced: () => {
      synced = true;
      // o que o convidado já tinha aberto entra na sala (e o arquivo vai para os outros pelo pushWall)
      if (stash) {
        const before = app.tiles.length;
        app.tiles = mergeGuest(app.tiles as Tile[], stash.tiles);
        log(`sala: parede sincronizada com o dono; ${app.tiles.length - before} item(ns) meu(s) levado(s) para a sala`);
      } else log('sala: parede sincronizada com o dono');
      wallChanged();
    },
    onClosed,
  });
  room.status = 'on';
  room.since = Date.now();
  log('sala: entrei como ' + (guest ? 'convidado' : 'dono'));
  const ping = () => roomCall('app-ping', { room_id: roomId }).catch(() => {});
  ping();
  timers.push(setInterval(ping, 60_000));
  timers.push(setInterval(async () => {
    try { sig?.refresh((await ticket(roomId)).access_token); } catch (e) { log('sala: ticket novo falhou: ' + e); }
  }, 50 * 60_000));
  if (guest) joinT = setTimeout(() => { if (session && !room.peers.includes(room.host)) session.close('host-lost'); }, 30_000);
  wallChanged();
}

/* ---------- preset salvo em conjunto ---------- */

const who = () => myName || (room.me === room.host ? 'dono da sala' : 'convidado');

/** Depois de salvar um preset na sala: chama os outros para salvar a mesma parede. */
export function offerPreset(name: string) {
  if (!inRoom() || !room.peers.length) return false;
  const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  myOffers.set(id, name);
  publish('preset-offer', { id, name, from: room.me, by: who(), at: Date.now() });
  return true;
}

function gotOffer(v: unknown) {
  const o = okOffer(v, room.me, Date.now(), seenOffer);
  if (!o) return;
  seenOffer.add(o.id);
  const by = String((v as { by?: unknown }).by || '').slice(0, 40) || nameOf(o.from);
  room.offers = [...room.offers, { ...o, by }];
  toast(by + ' salvou o preset "' + o.name + '" e te chamou para salvar também.', 5000);
}

function gotOk(v: unknown) {
  const o = v as { id?: unknown; by?: unknown; from?: unknown };
  if (typeof o?.id !== 'string' || o.from === room.me) return;
  const name = myOffers.get(o.id);
  if (!name) return;
  const by = String(o.by || '').slice(0, 40) || nameOf(String(o.from));
  const i = app.presets.findIndex((p) => p.name === name);
  if (i >= 0) { app.presets[i] = markTogether(app.presets[i], [by]); savePresets(); }
  toast(by + ' salvou o preset "' + name + '" também.', 3500);
  keepCopies(name);
}

/**
 * Preset em conjunto: guarda uma cópia de cada vídeo/imagem da parede em
 * "Copias dos presets\<preset>\<pessoa>\", para carregar mesmo se o original sumir.
 * Meus arquivos saem do disco; os recebidos pela sala saem do que chegou (não há original aqui).
 */
async function keepCopies(preset: string) {
  if (!inTauri) return;
  const me = myName || 'Eu';
  const used = new Map<string, Set<string>>();
  const out: Record<string, string> = {};
  let fail = 0;
  for (const t of app.tiles) {
    if (t.type !== 'media') continue;
    const owner = received.has(t.id) ? nameOf(ownerOf.get(t.id) || '') : me;
    if (!used.has(owner)) used.set(owner, new Set());
    const name = uniqueName(t.name, used.get(owner)!);
    try {
      if (t.path && !received.has(t.id)) out[t.id] = await keepCopy(t.path, preset, owner, name);
      else {
        const url = files.get(t.id) || t.src;
        out[t.id] = await keepWrite(preset, owner, name, await (await fetch(url)).blob());
      }
    } catch (e) { fail++; log('preset: cópia de ' + t.name + ' falhou: ' + e); }
  }
  const i = app.presets.findIndex((p) => p.name === preset);
  if (i < 0) return;
  app.presets[i] = { ...app.presets[i], tiles: app.presets[i].tiles.map((t) => (t.id in out && t.type !== 'text' ? { ...t, copy: out[t.id] } : t)) };
  savePresets();
  const n = Object.keys(out).length;
  log(`preset: ${n} cópia(s) guardada(s) para "${preset}"` + (fail ? `, ${fail} falha(s)` : ''));
  if (n) toast(`Cópias de ${n} arquivo(s) guardadas para o preset "${preset}".`, 3000);
  if (fail) toast(`${fail} arquivo(s) do preset "${preset}" não puderam ser copiados.`, 4000);
}

/** Aceitar: salva a parede atual com o mesmo nome, marcada como em conjunto. */
export function acceptOffer(id: string) {
  const o = room.offers.find((x) => x.id === id);
  room.offers = room.offers.filter((x) => x.id !== id);
  if (!o) return;
  const p = markTogether(currentAsPreset(o.name), [o.by]);
  putPreset(app.presets, p);
  savePresets();
  publish('preset-ok', { id: o.id, from: room.me, by: who() });
  toast('Preset "' + o.name + '" salvo em conjunto com ' + o.by + '.', 3000);
  keepCopies(o.name);
}

export function dismissOffer(id: string) { room.offers = room.offers.filter((x) => x.id !== id); }

/* ---------- ações do painel ---------- */

export async function createRoom() {
  try {
    const r = await roomCall<{ room_id: string }>('app-room-create', {});
    await enter(r.room_id);
  } catch (e) { toast(String(e), 4000); }
}

export async function invite(f: Friend) {
  if (!isHost()) return;
  try { await roomCall('app-room-invite', { room_id: room.roomId, friend_id: f.id }); toast('Convite enviado para ' + (f.display_name || f.username) + '.', 2500); }
  catch (e) { toast(String(e), 4000); }
}

export async function answer(inv: Invite, accept: boolean) {
  room.invites = room.invites.filter((i) => i.room_id !== inv.room_id);
  try {
    await roomCall('app-room-answer', { room_id: inv.room_id, accept });
    if (accept) await enter(inv.room_id);
  } catch (e) { toast(String(e), 4000); }
}

export function leave() {
  if (!session) { room.status = 'off'; return; }
  if (isHost()) return endRoom();
  session.leave();
}

export function endRoom() {
  if (!session) return;
  roomCall('app-room-close', { room_id: room.roomId }).catch(() => {});
  session.end();
}

export async function loadFriends() {
  try { room.friends = (await roomCall<{ friends: Friend[] }>('app-friends')).friends ?? []; }
  catch (e) { toast(String(e), 3500); }
}

/** Convites pendentes + presença. O App chama a cada 30 s (só com conta conectada). */
export async function poll() {
  if (room.status === 'off') roomCall('app-ping', {}).catch(() => {});
  try {
    const inv = (await roomCall<{ invites: Invite[] }>('app-room-invites')).invites ?? [];
    room.invites = inv.filter((i) => i.room_id !== room.roomId);
    for (const i of room.invites) {
      if (seenInv.has(i.room_id)) continue;
      seenInv.add(i.room_id);
      room.unseen++;
      toast((i.from.display_name || i.from.username) + ' te chamou para uma parede.', 5000);
    }
  } catch { /* sem conta ou sem rede */ }
}
