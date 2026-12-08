// Sinalização da sala: canal privado do Supabase Realtime (broadcast "signal").
// Só passam mensagens curtas de conexão; vídeos e mudanças vão direto entre os PCs.
import { RealtimeClient } from '@supabase/realtime-js';
import type { SignalMsg, Signaling } from './types';

export interface Ticket {
  me: string;
  host: string;
  realtime_url: string;
  anon_key: string;
  access_token: string;
  channel: string;
  expires_at?: string;
}

/** Partes do cliente usadas aqui (permite trocar nos testes). */
export interface RtClient {
  setAuth(t: string): unknown;
  channel(topic: string, opts: unknown): RtChannel;
  removeChannel(ch: RtChannel): unknown;
  disconnect(): unknown;
}
export interface RtChannel {
  on(type: 'broadcast', filter: { event: string }, cb: (m: { payload: unknown }) => void): RtChannel;
  subscribe(cb: (status: string) => void): RtChannel;
  send(m: { type: 'broadcast'; event: string; payload: unknown }): unknown;
}

// o endereço do serviço vem do ambiente na hora de compilar
const HOST: string = import.meta.env?.VITE_LY_REALTIME_HOST ?? 'api.conta.example';

export const okTicket = (t: unknown): t is Ticket => {
  const x = t as Ticket;
  return !!x && [x.me, x.host, x.anon_key, x.access_token, x.channel].every((s) => typeof s === 'string' && s.length > 0)
    && typeof x.realtime_url === 'string' && x.realtime_url.startsWith(`wss://${HOST}/`);
};

const validMsg = (m: unknown): m is SignalMsg => {
  const x = m as SignalMsg;
  return !!x && typeof x.from === 'string' && ['hello', 'rtc', 'end', 'bye'].includes(x.kind) && (x.to === undefined || typeof x.to === 'string');
};

export class RealtimeSignaling implements Signaling {
  private client: RtClient;
  private ch: RtChannel;
  private cb?: (m: SignalMsg) => void;
  private closeCb?: () => void;
  private ready = false;
  private queue: SignalMsg[] = [];
  closed = false;

  constructor(t: Ticket, make: (url: string, key: string) => RtClient = (u, k) => new RealtimeClient(u, { params: { apikey: k } }) as unknown as RtClient) {
    this.client = make(t.realtime_url, t.anon_key);
    this.client.setAuth(t.access_token);
    this.ch = this.client.channel(t.channel, { config: { private: true, broadcast: { self: false } } });
    this.ch.on('broadcast', { event: 'signal' }, ({ payload }) => { if (!this.closed && validMsg(payload)) this.cb?.(payload); });
    this.ch.subscribe((status) => {
      if (this.closed) return;
      if (status === 'SUBSCRIBED') {
        this.ready = true;
        for (const m of this.queue.splice(0)) this.push(m);
      } else if (status === 'CLOSED' || status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
        this.ready = false;
        this.closeCb?.();
      }
    });
  }

  private push(m: SignalMsg) { this.ch.send({ type: 'broadcast', event: 'signal', payload: m }); }

  send(m: SignalMsg) {
    if (this.closed) throw new Error('sinalização fechada');
    if (this.ready) this.push(m); else this.queue.push(m);
  }
  onMessage(cb: (m: SignalMsg) => void) { this.cb = cb; return () => { this.cb = undefined; }; }
  onClose(cb: () => void) { this.closeCb = cb; }
  /** Ticket novo (vale 1 h). */
  refresh(token: string) { if (!this.closed) this.client.setAuth(token); }
  close() {
    if (this.closed) return;
    this.closed = true;
    this.cb = this.closeCb = undefined;
    this.queue = [];
    try { this.client.removeChannel(this.ch); } catch { /* ok */ }
    try { this.client.disconnect(); } catch { /* ok */ }
  }
}
