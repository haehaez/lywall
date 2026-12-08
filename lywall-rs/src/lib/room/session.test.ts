import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RoomSession, CHUNK, READ } from './session';
import { RtcLink } from './webrtc';
import type { CloseReason, Link, SignalMsg, Signaling } from './types';

// ---- rede falsa em memória (entrega em ordem, como o DataChannel) ----
const tick = () => Promise.resolve();
async function flush(n = 50) { for (let i = 0; i < n; i++) await tick(); }

class Net {
  subs = new Map<string, (m: SignalMsg) => void>();
  signals: FakeSignal[] = [];
  links: FakeLink[] = [];
  half = new Map<string, FakeLink>();
  down = false; // simula o servidor fora do ar
}

class FakeSignal implements Signaling {
  closed = false;
  private cb?: (m: SignalMsg) => void;
  closeCb?: () => void;
  constructor(private net: Net, private me: string) {
    net.signals.push(this);
    net.subs.set(me, (m) => this.cb?.(m));
  }
  send(m: SignalMsg) {
    if (this.closed || this.net.down) throw new Error('fora');
    for (const [id, f] of this.net.subs) if (id !== this.me) tick().then(() => f(m));
  }
  onMessage(cb: (m: SignalMsg) => void) { this.cb = cb; return () => { this.cb = undefined; }; }
  onClose(cb: () => void) { this.closeCb = cb; }
  close() { this.closed = true; this.net.subs.delete(this.me); }
  get listening() { return !!this.cb; }
}

class FakeLink implements Link {
  onopen?: () => void;
  onmessage?: (d: string | ArrayBuffer) => void;
  onclose?: () => void;
  other?: FakeLink;
  open = false;
  closed = false;
  sent = 0;
  constructor(public owner: string, public peer: string) {}
  handleSignal() {}
  async send(d: string | ArrayBuffer) {
    if (!this.open) throw new Error('fechado');
    this.sent++;
    const o = this.other!;
    await tick();
    if (!o.closed) o.onmessage?.(d);
  }
  close() {
    if (this.closed) return;
    this.closed = true;
    this.open = false;
    const o = this.other;
    if (o && !o.closed) tick().then(() => { if (!o.closed) { o.closed = true; o.open = false; o.onclose?.(); } });
  }
}

function factory(net: Net, me: string) {
  return (peer: string) => {
    const l = new FakeLink(me, peer);
    net.links.push(l);
    const back = net.half.get(peer + '>' + me);
    if (back) {
      net.half.delete(peer + '>' + me);
      l.other = back; back.other = l;
      tick().then(() => { if (!l.closed && !back.closed) { l.open = back.open = true; back.onopen?.(); l.onopen?.(); } });
    } else net.half.set(me + '>' + peer, l);
    return l;
  };
}

function join(net: Net, me: string, host: string, extra: Partial<ConstructorParameters<typeof RoomSession>[0]> = {}) {
  const closed: CloseReason[] = [];
  const s = new RoomSession({
    me, host, signaling: new FakeSignal(net, me), linkFactory: factory(net, me),
    heartbeatMs: 1000, timeoutMs: 3000, onClosed: (r) => closed.push(r), ...extra,
  });
  return { s, closed };
}

function allClosed(net: Net, me: string) {
  return net.links.filter((l) => l.owner === me).every((l) => l.closed);
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('sala de parede: encerramento da conexão', () => {
  it('dono encerra: os dois fecham canais, servidor e temporizadores', async () => {
    const net = new Net();
    const a = join(net, 'a', 'a');
    const b = join(net, 'b', 'a');
    await flush();
    expect(a.s.peerIds).toEqual(['b']);
    expect(b.s.peerIds).toEqual(['a']);
    expect(net.links.every((l) => l.open)).toBe(true);

    a.s.end();
    await flush();
    expect(a.closed).toEqual(['ended']);
    expect(b.closed).toEqual(['ended']);
    expect(net.links.every((l) => l.closed && !l.open)).toBe(true);
    expect(net.signals.every((s) => s.closed && !s.listening)).toBe(true);
    expect(net.subs.size).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
    expect(allClosed(net, 'a') && allClosed(net, 'b')).toBe(true);
  });

  it('convidado sai: ele fecha tudo; o dono continua e esquece o convidado', async () => {
    const net = new Net();
    const a = join(net, 'a', 'a');
    const b = join(net, 'b', 'a');
    await flush();
    b.s.leave();
    await flush();
    expect(b.closed).toEqual(['left']);
    expect(a.s.closed).toBe(false);
    expect(a.s.peerIds).toEqual([]);
    expect(net.links.every((l) => l.closed)).toBe(true);
    a.s.end();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('convidado sai sem o servidor: o dono fica sabendo pelo canal direto', async () => {
    const net = new Net();
    const a = join(net, 'a', 'a');
    const b = join(net, 'b', 'a');
    await flush();
    net.down = true;
    b.s.leave();
    await flush();
    expect(a.s.peerIds).toEqual([]);
    expect(b.closed).toEqual(['left']);
  });

  it('dono sai sem encerrar: a sala acaba para o convidado', async () => {
    const net = new Net();
    const a = join(net, 'a', 'a');
    const b = join(net, 'b', 'a');
    const c = join(net, 'c', 'a');
    await flush();
    a.s.leave();
    await flush();
    expect(b.closed).toEqual(['host-left']);
    expect(c.closed).toEqual(['host-left']);
    expect(net.links.every((l) => l.closed)).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('dono some (queda, sem aviso): o convidado fecha por tempo esgotado', async () => {
    const net = new Net();
    const a = join(net, 'a', 'a');
    const b = join(net, 'b', 'a');
    await flush();
    // o PC do dono "congela": para de responder, mas nada é fechado
    (a.s as any).timer && clearInterval((a.s as any).timer);
    const linkBA = net.links.find((l) => l.owner === 'a')!;
    linkBA.onmessage = undefined;
    linkBA.send = async () => {};
    await vi.advanceTimersByTimeAsync(5000);
    expect(b.closed).toEqual(['host-lost']);
    expect(net.links.find((l) => l.owner === 'b')!.closed).toBe(true);
  });

  it('canal direto cai: o convidado fecha como "dono perdido"', async () => {
    const net = new Net();
    const a = join(net, 'a', 'a');
    const b = join(net, 'b', 'a');
    await flush();
    net.links.find((l) => l.owner === 'a')!.close();
    await flush();
    expect(b.closed).toEqual(['host-lost']);
    expect(a.s.closed).toBe(false);
    a.s.end();
  });

  it('servidor cai antes de conectar ao dono: fecha como "sinal perdido"', async () => {
    const net = new Net();
    const b = join(net, 'b', 'a');
    net.signals[0].closeCb?.();
    expect(b.closed).toEqual(['signal-lost']);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('mudança minha não volta para mim como recebida (senão o arquivo nunca era enviado)', async () => {
    const net = new Net();
    const mine: string[] = [];
    const theirs: string[] = [];
    const a = join(net, 'a', 'a', { onState: (k) => mine.push(k) });
    const b = join(net, 'b', 'a', { onState: (k) => theirs.push(k) });
    await flush();
    a.s.update('tile:1', { type: 'media' });
    await flush();
    expect(mine).toEqual([]);
    expect(theirs).toContain('tile:1');
    expect(a.s.get('tile:1')).toEqual({ type: 'media' });
    a.s.end(); b.s.close('left');
  });

  it('fechar duas vezes avisa uma vez; nada roda depois de fechado', async () => {
    const net = new Net();
    const states: string[] = [];
    const a = join(net, 'a', 'a');
    const b = join(net, 'b', 'a', { onState: (k) => states.push(k) });
    await flush();
    b.s.close('left');
    b.s.close('ended');
    b.s.end();
    expect(b.closed).toEqual(['left']);
    b.s.update('x', 1);
    a.s.update('y', 2);
    await flush();
    expect(states).toEqual([]);
    a.s.end();
  });

  it('arquivo chegando quando a sala acaba: é descartado e o envio para', async () => {
    const net = new Net();
    const files: string[] = [];
    const a = join(net, 'a', 'a');
    const b = join(net, 'b', 'a', { onFile: (f) => files.push(f) });
    await flush();
    const blob = new Blob([new Uint8Array(CHUNK * 20)], { type: 'video/mp4' });
    const sending = a.s.shareFile('f1', blob, 'v.mp4');
    await flush(8);
    b.s.leave();
    await sending;
    await flush();
    expect(files).toEqual([]);
    const sent = net.links.find((l) => l.owner === 'a')!.sent;
    expect(sent).toBeLessThan(22); // não mandou o arquivo inteiro
    a.s.end();
  });
});

describe('sala de parede: arquivo lido do disco aos pedaços', () => {
  it('envia por leitura em blocos, chega inteiro e avisa o progresso', async () => {
    const net = new Net();
    const files: Array<[string, Blob]> = [];
    const prog: number[] = [];
    const a = join(net, 'a', 'a');
    const b = join(net, 'b', 'a', {
      onFile: (f, bl) => files.push([f, bl]),
      onFileProgress: (_f, got) => prog.push(got),
    });
    await flush();
    const size = READ * 2 + 777;
    const data = new Uint8Array(size).map((_, i) => i % 251);
    const reads: number[] = [];
    const n = await a.s.shareFile('f9', { size, mime: 'video/mp4', read: async (at, len) => { reads.push(len); return data.slice(at, at + len).buffer; } }, 'v.mp4');
    await flush(4);
    expect(n).toBe(1);
    expect(reads).toEqual([READ, READ, 777]); // 3 leituras do disco, não 1 gigante
    expect(files.map(([f, bl]) => [f, bl.size])).toEqual([['f9', size]]);
    const u = new Uint8Array(await files[0][1].arrayBuffer());
    expect([u[0], u[READ + 5], u[size - 1]]).toEqual([0, (READ + 5) % 251, (size - 1) % 251]);
    expect(prog[0]).toBe(0); // começo avisado
    expect(prog).toContain(READ);
    a.s.end();
  });
});

describe('sala de parede: sincronização', () => {
  it('estado e arquivo chegam; quem entra depois recebe o estado do dono', async () => {
    const net = new Net();
    const got = new Map<string, unknown>();
    const files: Array<[string, number]> = [];
    const a = join(net, 'a', 'a');
    const b = join(net, 'b', 'a', { onState: (k, v) => got.set(k, v), onFile: (f, bl) => files.push([f, bl.size]) });
    await flush();
    a.s.update('bpm', 120);
    b.s.update('timer', { min: 25 });
    await flush();
    expect(got.get('bpm')).toBe(120);
    expect(a.s.get('timer')).toEqual({ min: 25 });

    await a.s.shareFile('f1', new Blob([new Uint8Array(CHUNK * 2 + 10)]), 'v.mp4');
    await flush();
    expect(files).toEqual([['f1', CHUNK * 2 + 10]]);

    const c = join(net, 'c', 'a');
    await flush();
    expect(c.s.get('bpm')).toBe(120);
    expect(c.s.get('timer')).toEqual({ min: 25 });
    a.s.end();
    await flush();
    expect([b.closed, c.closed]).toEqual([['ended'], ['ended']]);
  });

  it('convidado só fica "sincronizado" depois do estado do dono', async () => {
    const net = new Net();
    const synced = vi.fn();
    const a = join(net, 'a', 'a');
    a.s.update('mode', 'grid');
    const b = join(net, 'b', 'a', { onSynced: synced });
    const c = join(net, 'c', 'a', { onSynced: synced });
    await flush();
    expect(synced).toHaveBeenCalledTimes(2); // um por convidado, nunca pelo canal entre convidados
    expect(b.s.get('mode')).toBe('grid');
    a.s.end();
    void c;
  });

  it('mudança ao mesmo tempo: os dois terminam com o mesmo valor', async () => {
    const net = new Net();
    const a = join(net, 'a', 'a');
    const b = join(net, 'b', 'a');
    await flush();
    a.s.update('tile:1', 'A');
    b.s.update('tile:1', 'B');
    await flush();
    expect(a.s.get('tile:1')).toBe(b.s.get('tile:1'));
    a.s.end();
  });
});

describe('canal WebRTC: fechar solta tudo', () => {
  it('fecha DataChannel e conexão, tira os ouvintes e avisa uma vez', () => {
    const dc: any = { readyState: 'open', close: vi.fn(), send: vi.fn(), bufferedAmount: 0 };
    const pc: any = {
      createDataChannel: vi.fn(() => dc),
      createOffer: vi.fn(() => new Promise(() => {})),
      close: vi.fn(),
    };
    const link = new RtcLink(pc, true, () => {});
    const onclose = vi.fn();
    link.onclose = onclose;
    expect(link.open).toBe(true);
    link.close();
    link.close();
    expect(dc.close).toHaveBeenCalledOnce();
    expect(pc.close).toHaveBeenCalledOnce();
    expect(onclose).toHaveBeenCalledOnce();
    expect(dc.onmessage).toBeNull();
    expect(pc.onicecandidate).toBeNull();
    expect(link.open).toBe(false);
    return expect(link.send('x')).rejects.toThrow();
  });

  it('conexão "failed" fecha o canal sozinho', () => {
    const dc: any = { readyState: 'open', close: vi.fn() };
    const pc: any = { createDataChannel: () => dc, createOffer: () => new Promise(() => {}), close: vi.fn() };
    const link = new RtcLink(pc, true, () => {});
    pc.connectionState = 'failed';
    pc.onconnectionstatechange();
    expect(link.closed).toBe(true);
    expect(pc.close).toHaveBeenCalled();
  });
});
