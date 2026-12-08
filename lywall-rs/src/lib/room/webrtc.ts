// Canal direto entre dois PCs com WebRTC (DataChannel ordenado).
import type { Link, LinkFactory } from './types';

const HIGH = 4 * 1024 * 1024; // espera esvaziar acima de 4 MB na fila
export const ICE: RTCIceServer[] = [
  { urls: ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478'] },
];

type PCCtor = new (cfg: RTCConfiguration) => RTCPeerConnection;
export type LinkLog = (peer: string, msg: string) => void;

/** `ice` pode ser uma função: é chamada a cada conexão nova (credenciais TURN temporárias). */
export function webrtcFactory(
  ice: RTCIceServer[] | (() => RTCIceServer[]) = ICE,
  PC: PCCtor = RTCPeerConnection,
  onlog?: LinkLog,
): LinkFactory {
  return (peer, initiator, sendSignal) => {
    const iceServers = typeof ice === 'function' ? ice() : ice;
    const relay = iceServers.some((s) => [s.urls].flat().some((u) => /^turns?:/.test(u)));
    onlog?.(peer, `conectando (${initiator ? 'eu chamo' : 'espero'}${relay ? ', com TURN' : ', sem TURN'})`);
    return new RtcLink(new PC({ iceServers }), initiator, sendSignal, onlog ? (m) => onlog(peer, m) : undefined);
  };
}

/**
 * Lê a resposta de `app-room-turn` do serviço: `{ ice_servers: [{ urls, username, credential }] }`.
 * Aceita só stun:/turn:/turns:; devolve os servidores públicos + os recebidos (ou só os públicos).
 */
export function iceFrom(v: unknown): RTCIceServer[] {
  const list = (v as { ice_servers?: unknown })?.ice_servers;
  if (!Array.isArray(list)) return ICE;
  const out: RTCIceServer[] = [];
  for (const s of list.slice(0, 8)) {
    const urls = [(s as any)?.urls].flat().filter((u): u is string => typeof u === 'string' && /^(stun|turns?):[^\s]{3,200}$/.test(u));
    if (!urls.length) continue;
    const it: RTCIceServer = { urls };
    if (typeof (s as any).username === 'string') it.username = (s as any).username.slice(0, 300);
    if (typeof (s as any).credential === 'string') it.credential = (s as any).credential.slice(0, 300);
    if (urls.some((u) => u.startsWith('turn')) && (!it.username || !it.credential)) continue;
    out.push(it);
  }
  return out.length ? [...ICE, ...out] : ICE;
}

/** Resume os candidatos: "host 2, srflx 1, relay 0". */
export function candSummary(types: string[]): string {
  const n = (t: string) => types.filter((x) => x === t).length;
  return `host ${n('host')}, srflx ${n('srflx')}, relay ${n('relay')}`;
}

export class RtcLink implements Link {
  onopen?: () => void;
  onmessage?: (d: string | ArrayBuffer) => void;
  onclose?: () => void;
  private dc: RTCDataChannel | undefined;
  private pending: RTCIceCandidateInit[] = [];
  private _closed = false;
  private drains: Array<() => void> = [];

  private mine: string[] = [];
  private theirs: string[] = [];

  constructor(
    private pc: RTCPeerConnection,
    initiator: boolean,
    private sendSignal: (d: unknown) => void,
    private log?: (m: string) => void,
  ) {
    pc.onicecandidate = (e) => {
      if (e.candidate) { this.mine.push(e.candidate.type || '?'); sendSignal({ ice: e.candidate.toJSON() }); }
      else this.log?.(`meus caminhos: ${candSummary(this.mine)}`);
    };
    pc.onconnectionstatechange = () => {
      const s = pc.connectionState;
      if (s === 'connected') this.logRoute();
      else if (s === 'failed') this.log?.(`falhou (caminhos dele: ${candSummary(this.theirs)}; meus: ${candSummary(this.mine)})`);
      else this.log?.(s);
      if (s === 'failed' || s === 'closed') this.close();
    };
    if (initiator) {
      this.attach(pc.createDataChannel('ly', { ordered: true }));
      this.negotiate().catch(() => this.close());
    } else {
      pc.ondatachannel = (e) => this.attach(e.channel);
    }
  }

  get open() { return !this._closed && this.dc?.readyState === 'open'; }
  get closed() { return this._closed; }

  private async negotiate() {
    const offer = await this.pc.createOffer();
    await this.pc.setLocalDescription(offer);
    this.sendSignal({ sdp: this.pc.localDescription?.toJSON?.() ?? offer });
  }

  private attach(dc: RTCDataChannel) {
    this.dc = dc;
    dc.binaryType = 'arraybuffer';
    dc.bufferedAmountLowThreshold = HIGH / 4;
    dc.onopen = () => this.onopen?.();
    dc.onmessage = (e) => this.onmessage?.(e.data);
    dc.onclose = () => this.close();
    dc.onbufferedamountlow = () => { const d = this.drains; this.drains = []; d.forEach((f) => f()); };
  }

  async handleSignal(data: any) {
    if (this._closed || !data) return;
    try {
      if (data.sdp) {
        await this.pc.setRemoteDescription(data.sdp);
        for (const c of this.pending.splice(0)) await this.pc.addIceCandidate(c);
        if (data.sdp.type === 'offer') {
          const ans = await this.pc.createAnswer();
          await this.pc.setLocalDescription(ans);
          this.sendSignal({ sdp: this.pc.localDescription?.toJSON?.() ?? ans });
        }
      } else if (data.ice) {
        const m = /typ (\w+)/.exec(String(data.ice.candidate || ''));
        this.theirs.push(m ? m[1] : '?');
        if (this.pc.remoteDescription) await this.pc.addIceCandidate(data.ice);
        else this.pending.push(data.ice);
      }
    } catch (e) { this.log?.('erro na negociação: ' + e); this.close(); }
  }

  /** Diz se a ligação ficou direta (host/srflx) ou repassada por TURN (relay). */
  private async logRoute() {
    try {
      const st = await this.pc.getStats();
      let pair: any, loc: any;
      st.forEach((r: any) => { if (r.type === 'candidate-pair' && r.nominated && r.state === 'succeeded') pair = r; });
      if (pair) st.forEach((r: any) => { if (r.id === pair.localCandidateId) loc = r; });
      const t = loc?.candidateType;
      this.log?.('conectado ' + (t === 'relay' ? '(repassado pelo TURN)' : t ? `(direto, ${t})` : ''));
    } catch { this.log?.('conectado'); }
  }

  async send(data: string | ArrayBuffer) {
    const dc = this.dc;
    if (!dc || !this.open) throw new Error('canal fechado');
    if (dc.bufferedAmount > HIGH) await new Promise<void>((r) => this.drains.push(r));
    if (!this.open) throw new Error('canal fechado');
    dc.send(data as any);
  }

  close() {
    if (this._closed) return;
    this._closed = true;
    const d = this.drains; this.drains = []; d.forEach((f) => f());
    if (this.dc) {
      this.dc.onopen = this.dc.onmessage = this.dc.onclose = this.dc.onbufferedamountlow = null;
      try { this.dc.close(); } catch { /* ok */ }
    }
    this.pc.onicecandidate = this.pc.onconnectionstatechange = this.pc.ondatachannel = null;
    try { this.pc.close(); } catch { /* ok */ }
    this.pending = [];
    const cb = this.onclose;
    this.onopen = this.onmessage = this.onclose = undefined;
    cb?.();
  }
}
