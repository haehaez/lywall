// Sessão de uma sala de parede: estado compartilhado (última mudança vence),
// arquivos enviados direto entre os PCs e encerramento limpo de tudo.
import type { CloseReason, Link, LinkFactory, SignalMsg, Signaling } from './types';

export const CHUNK = 64 * 1024;
/** quanto ler de cada vez da origem (o disco, pelo Rust); depois vai em pedaços de CHUNK */
export const READ = 16 * CHUNK;

/** De onde vêm os bytes de um arquivo enviado: um Blob ou leitura por pedaços (disco). */
export interface FileSource { size: number; mime: string; read(at: number, len: number): Promise<ArrayBuffer> }
export const blobSource = (b: Blob): FileSource => ({ size: b.size, mime: b.type, read: (at, len) => b.slice(at, at + len).arrayBuffer() });

interface Entry { v: unknown; c: number; by: string }
interface Incoming { fid: string; name: string; mime: string; size: number; parts: ArrayBuffer[]; got: number }
interface Peer { id: string; link: Link; lastSeen: number; incoming?: Incoming; chain: Promise<void> }

export interface SessionOpts {
  me: string;
  host: string;
  signaling: Signaling;
  linkFactory: LinkFactory;
  heartbeatMs?: number;
  timeoutMs?: number;
  onState?(key: string, value: unknown, from: string): void;
  onFile?(fid: string, blob: Blob, meta: { name: string; mime: string }): void;
  /** recebendo arquivo: bytes chegados até agora (got = 0 no começo) */
  onFileProgress?(fid: string, got: number, size: number, from: string): void;
  onPeers?(peers: string[]): void;
  onPeerJoined?(peer: string): void;
  /** Convidado: recebeu o estado do dono (só então deve publicar o próprio). */
  onSynced?(): void;
  onClosed?(reason: CloseReason): void;
}

export class RoomSession {
  readonly me: string;
  readonly host: string;
  private o: SessionOpts;
  private peers = new Map<string, Peer>();
  private state = new Map<string, Entry>();
  private clock = 0;
  private timer: ReturnType<typeof setInterval> | undefined;
  private unsub: (() => void) | undefined;
  private _closed = false;
  private reason: CloseReason | undefined;

  constructor(o: SessionOpts) {
    this.o = o;
    this.me = o.me;
    this.host = o.host;
    this.unsub = o.signaling.onMessage((m) => this.onSignal(m));
    o.signaling.onClose(() => {
      if (this._closed) return;
      const h = this.peers.get(this.host);
      if (this.me !== this.host && !h?.link.open) this.close('signal-lost');
    });
    const hb = o.heartbeatMs ?? 5000;
    this.timer = setInterval(() => this.beat(), hb);
    o.signaling.send({ from: this.me, kind: 'hello' });
  }

  get closed() { return this._closed; }
  get closeReason() { return this.reason; }
  get peerIds() { return [...this.peers.keys()]; }
  /** Participantes com a ligação direta aberta (os únicos que recebem arquivos). */
  openPeers() { return [...this.peers.values()].filter((p) => p.link.open).map((p) => p.id); }
  get(key: string) { return this.state.get(key)?.v; }

  /** Muda um valor compartilhado (posição de tile, timer, BPM, texto…). */
  update(key: string, value: unknown) {
    if (this._closed) return;
    const op = { t: 'op', k: key, v: value, c: ++this.clock, by: this.me };
    // mudança minha: guarda no estado, mas NÃO avisa onState (senão meu próprio tile
    // voltaria como "recebido" e o arquivo não seria enviado)
    this.apply(op, false);
    this.broadcast(JSON.stringify(op));
  }

  /** Envia um arquivo para todos (ou para um participante). */
  async shareFile(fid: string, src: Blob | FileSource, name: string, to?: string) {
    const s = src instanceof Blob ? blobSource(src) : src;
    const targets = [...this.peers.values()].filter((p) => p.link.open && (!to || p.id === to));
    await Promise.all(targets.map((p) => this.queue(p, () => this.sendFile(p, fid, s, name))));
    return targets.length;
  }

  /** Só o dono: encerra a sala para todos. */
  end() {
    if (this._closed) return;
    if (this.me !== this.host) return this.leave();
    this.broadcast(JSON.stringify({ t: 'end' }));
    this.trySignal({ from: this.me, kind: 'end' });
    this.close('ended');
  }

  leave() {
    if (this._closed) return;
    this.broadcast(JSON.stringify({ t: 'bye' }));
    this.trySignal({ from: this.me, kind: 'bye' });
    this.close('left');
  }

  /** Fecha tudo: canais diretos, temporizador, servidor e transferências. Pode ser chamado várias vezes. */
  close(reason: CloseReason) {
    if (this._closed) return;
    this._closed = true;
    this.reason = reason;
    if (this.timer !== undefined) clearInterval(this.timer);
    this.timer = undefined;
    for (const p of this.peers.values()) {
      p.incoming = undefined;
      p.link.onopen = p.link.onmessage = p.link.onclose = undefined;
      p.link.close();
    }
    this.peers.clear();
    this.unsub?.();
    this.unsub = undefined;
    try { this.o.signaling.close(); } catch { /* já fechado */ }
    this.o.onPeers?.([]);
    this.o.onClosed?.(reason);
  }

  // ----- interno -----

  private trySignal(m: SignalMsg) {
    try { this.o.signaling.send(m); } catch { /* servidor fora: os canais diretos já avisaram */ }
  }

  private broadcast(data: string) {
    for (const p of this.peers.values()) if (p.link.open) p.link.send(data).catch(() => {});
  }

  private onSignal(m: SignalMsg) {
    if (this._closed || m.from === this.me || (m.to && m.to !== this.me)) return;
    switch (m.kind) {
      case 'hello':
        if (!this.peers.has(m.from)) {
          this.ensurePeer(m.from);
          if (!m.to) this.trySignal({ from: this.me, to: m.from, kind: 'hello' });
        }
        break;
      case 'rtc':
        this.ensurePeer(m.from).link.handleSignal(m.data);
        break;
      case 'end':
        if (m.from === this.host) this.close('ended');
        break;
      case 'bye':
        this.dropPeer(m.from);
        if (m.from === this.host) this.close('host-left');
        break;
    }
  }

  private ensurePeer(id: string): Peer {
    const had = this.peers.get(id);
    if (had) return had;
    const link = this.o.linkFactory(id, this.me < id, (data) => this.trySignal({ from: this.me, to: id, kind: 'rtc', data }));
    const p: Peer = { id, link, lastSeen: Date.now(), chain: Promise.resolve() };
    this.peers.set(id, p);
    link.onopen = () => {
      p.lastSeen = Date.now();
      if (this.me === this.host) {
        const ops = [...this.state].map(([k, e]) => ({ k, v: e.v, c: e.c, by: e.by }));
        link.send(JSON.stringify({ t: 'snap', ops })).catch(() => {});
      }
      this.o.onPeers?.(this.peerIds);
      this.o.onPeerJoined?.(id);
    };
    link.onmessage = (d) => this.onLink(p, d);
    link.onclose = () => {
      if (this._closed) return;
      this.dropPeer(id);
      if (id === this.host) this.close('host-lost');
    };
    return p;
  }

  private dropPeer(id: string) {
    const p = this.peers.get(id);
    if (!p) return;
    this.peers.delete(id);
    p.incoming = undefined;
    p.link.onopen = p.link.onmessage = p.link.onclose = undefined;
    p.link.close();
    this.o.onPeers?.(this.peerIds);
  }

  private beat() {
    if (this._closed) return;
    const limit = this.o.timeoutMs ?? 15000;
    const now = Date.now();
    for (const p of [...this.peers.values()]) {
      if (now - p.lastSeen > limit) {
        this.dropPeer(p.id);
        if (p.id === this.host) return this.close('host-lost');
      } else if (p.link.open) p.link.send('{"t":"ping"}').catch(() => {});
    }
  }

  private onLink(p: Peer, d: string | ArrayBuffer) {
    if (this._closed || !this.peers.has(p.id)) return;
    p.lastSeen = Date.now();
    if (typeof d !== 'string') {
      const inc = p.incoming;
      if (inc) {
        inc.parts.push(d);
        const before = inc.got;
        inc.got += d.byteLength;
        // avisa o progresso a cada ~1 MB (não a cada pedaço)
        if (Math.floor(before / READ) !== Math.floor(inc.got / READ)) this.o.onFileProgress?.(inc.fid, inc.got, inc.size, p.id);
      }
      return;
    }
    let m: any;
    try { m = JSON.parse(d); } catch { return; }
    switch (m.t) {
      case 'op': this.apply(m); break;
      case 'snap':
        if (p.id !== this.host) break;
        for (const op of m.ops ?? []) this.apply(op);
        this.o.onSynced?.();
        break;
      case 'end': if (p.id === this.host) this.close('ended'); break;
      case 'bye':
        this.dropPeer(p.id);
        if (p.id === this.host) this.close('host-left');
        break;
      case 'fs':
        p.incoming = { fid: m.fid, name: m.name, mime: m.mime, size: m.size, parts: [], got: 0 };
        this.o.onFileProgress?.(m.fid, 0, m.size, p.id);
        break;
      case 'fe': {
        const inc = p.incoming;
        p.incoming = undefined;
        if (inc && inc.fid === m.fid && inc.got === inc.size) {
          this.o.onFile?.(inc.fid, new Blob(inc.parts, { type: inc.mime }), { name: inc.name, mime: inc.mime });
        }
        break;
      }
    }
  }

  private apply(op: { k: string; v: unknown; c: number; by: string }, notify = true) {
    if (typeof op?.k !== 'string' || typeof op.c !== 'number') return;
    this.clock = Math.max(this.clock, op.c);
    const e = this.state.get(op.k);
    if (e && (op.c < e.c || (op.c === e.c && op.by <= e.by))) return;
    this.state.set(op.k, { v: op.v, c: op.c, by: op.by });
    if (notify) this.o.onState?.(op.k, op.v, op.by);
  }

  private queue(p: Peer, job: () => Promise<void>) {
    p.chain = p.chain.then(job, job);
    return p.chain;
  }

  private async sendFile(p: Peer, fid: string, src: FileSource, name: string) {
    const alive = () => !this._closed && this.peers.get(p.id) === p && p.link.open;
    if (!alive()) return;
    await p.link.send(JSON.stringify({ t: 'fs', fid, name, mime: src.mime, size: src.size }));
    for (let at = 0; at < src.size; at += READ) {
      if (!alive()) return; // sala encerrada: para de enviar no meio
      const block = await src.read(at, Math.min(READ, src.size - at));
      for (let o = 0; o < block.byteLength; o += CHUNK) {
        if (!alive()) return;
        await p.link.send(block.slice(o, o + CHUNK));
      }
    }
    if (alive()) await p.link.send(JSON.stringify({ t: 'fe', fid }));
  }
}
