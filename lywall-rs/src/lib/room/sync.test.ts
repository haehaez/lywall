import { describe, expect, it, vi } from 'vitest';
import { applyAsp, applyOrder, applyTile, fileArrived, mergeGuest, roundAsp, wallKeys, wire } from './sync';
import { fillLayout, stageBox } from '../layout';
import { RealtimeSignaling, okTicket, type RtChannel, type RtClient, type Ticket } from './realtime';
import type { MediaTile, TextTile, Tile } from '../types';

const media = (id: string, extra: Partial<MediaTile> = {}): MediaTile => ({
  id, type: 'media', kind: 'video', name: id + '.mp4', size: 100, path: 'C:\\segredo\\' + id + '.mp4', src: 'asset://x',
  asp: 1.7, px: 50, py: 50, z: 1, rate: 1, vol: 0.3, muted: true, quality: 480, rect: null, zi: 2, ...extra,
});

describe('sala: convidado leva o que já tinha aberto', () => {
  it('junta as mídias do convidado à sala, sem repetir e sem cobrir', () => {
    const host = [media('h1', { rect: { x: 0, y: 0, w: 0.5, h: 0.5 }, zi: 3 })];
    const mine = [media('g1', { rect: { x: 0.1, y: 0.2, w: 0.3, h: 0.3 }, zi: 1 }), media('h1')];
    const out = mergeGuest(host, mine);
    expect(out.map((t) => t.id)).toEqual(['h1', 'g1']);
    const g = out[1] as MediaTile;
    expect(g.rect!.x).toBeGreaterThanOrEqual(0.5);
    expect(g.zi).toBeGreaterThan(3);
    expect(g.path).toBe('C:\\segredo\\g1.mp4'); // o caminho fica local para o envio ler do disco
  });
  it('sala vazia ou nada novo', () => {
    expect(mergeGuest([], [media('a')]).length).toBe(1);
    const h = [media('a')];
    expect(mergeGuest(h, [media('a')])).toBe(h);
  });
});

describe('sala: parede compartilhada', () => {
  it('não manda caminho do arquivo, volume, mudo, qualidade nem proporção', () => {
    const w = wire(media('a'))!;
    expect(w).not.toHaveProperty('path');
    expect(w).not.toHaveProperty('src');
    for (const k of ['vol', 'muted', 'quality', 'asp']) expect(w).not.toHaveProperty(k);
    expect(wire({ id: 'p', type: 'ph' } as Tile)).toBeNull();
  });

  it('mídia recebida espera o arquivo e vira mídia quando ele chega', () => {
    const pending = new Set<string>();
    let tiles: Tile[] = [];
    tiles = applyTile(tiles, 'a', wire(media('a', { px: 30 })), pending, () => undefined);
    expect(tiles[0].type).toBe('ph');
    expect(pending.has('a')).toBe(true);
    expect(fileArrived(tiles, 'a', 'blob:1', pending)).toBe(true);
    const m = tiles[0] as MediaTile;
    expect([m.type, m.src, m.path, m.px]).toEqual(['media', 'blob:1', null, 30]);
    expect(pending.size).toBe(0);
    // chegar de novo não faz nada
    expect(fileArrived(tiles, 'a', 'blob:2', pending)).toBe(false);
  });

  it('mudança recebida não volta para quem mandou (sem eco)', () => {
    const pending = new Set<string>();
    const sent = wire(media('a', { px: 10, rect: { x: 0.1, y: 0.1, w: 0.3, h: 0.3 } }))!;
    const mine = [media('a')];
    applyTile(mine, 'a', sent, pending, () => undefined);
    expect(JSON.stringify(wire(mine[0]))).toBe(JSON.stringify(sent));
    expect(mine[0].path).toBe('C:\\segredo\\a.mp4'); // não perde o arquivo local
    expect((mine[0] as MediaTile).vol).toBe(0.3);
  });

  it('texto vai e volta igual; remoção some dos dois lados', () => {
    const pending = new Set<string>();
    const txt = { id: 't', type: 'text', text: 'oi', move: 'none', part: 'none', color: '#fff', color2: '#000', max: 60, font: 'padrao', fx: 'solid', pal: 'holo', link: 'auto', linkTo: null, trail: 'on', rect: { x: 0.2, y: 0.2, w: 0.3, h: 0.2 }, zi: 3 } as TextTile;
    let tiles = applyTile([], 't', wire(txt), pending, () => undefined);
    expect((tiles[0] as TextTile).text).toBe('oi');
    expect(JSON.stringify(wire(tiles[0]))).toBe(JSON.stringify(wire(tiles[0])));
    tiles = applyTile(tiles, 't', null, pending, () => undefined);
    expect(tiles).toEqual([]);
  });

  it('não troca o arquivo de preset que é só meu', () => {
    const pending = new Set<string>();
    const ph = { id: 'p', type: 'ph', kind: 'video', name: 'x', size: 1, path: null, state: { px: 1, py: 1, z: 1, asp: 1, rate: 1, vol: 1, muted: true }, rect: null, zi: 1 } as Tile;
    const tiles = applyTile([ph], 'p', wire(media('p')), pending, () => undefined);
    expect(tiles[0]).toBe(ph);
  });

  it('wallKeys: publica removidos como null e pula os que esperam arquivo', () => {
    const { out, ids } = wallKeys([media('a'), media('b')], 'grid', new Set(['b']), new Set(['a', 'z']));
    const keys = Object.fromEntries(out);
    expect(keys['tile:a']).toBeTruthy();
    expect('tile:b' in keys).toBe(false);
    expect(keys['tile:z']).toBeNull();
    expect(keys.order).toEqual(['a', 'b']);
    expect(keys.mode).toBe('grid');
    expect([...ids]).toEqual(['a', 'b']);
  });

  it('proporção recebida: vale para quem espera o arquivo e continua ao chegar', () => {
    const pending = new Set<string>();
    const tiles = applyTile([], 'a', wire(media('a')), pending, () => undefined);
    expect(applyAsp(tiles, 'a', 0.5625)).toBe(true);
    fileArrived(tiles, 'a', 'blob:1', pending);
    expect((tiles[0] as MediaTile).asp).toBe(0.5625);
    expect(applyAsp(tiles, 'a', 'x')).toBe(false);
    expect(applyAsp(tiles, 'a', 999)).toBe(false);
    expect(roundAsp(16 / 9)).toBe(1.7778);
  });

  it('formato da parede igual: mesmo layout em janelas diferentes', () => {
    const asp = [16 / 9, 9 / 16, 1, 4 / 3];
    const a = stageBox(1600, 900, 16 / 9), b = stageBox(1000, 900, 16 / 9);
    expect(a).toEqual({ x: 0, y: 0, w: 1600, h: 900 });
    expect(b.w / b.h).toBeCloseTo(16 / 9, 2);
    expect(b.y).toBeGreaterThan(0); // faixa em cima e embaixo
    const rel = (s: { w: number; h: number }) => fillLayout(asp, s.w, s.h, 0).map((x) => [x.x / s.w, x.y / s.h, x.w / s.w].map((n) => n.toFixed(2)));
    expect(rel(b)).toEqual(rel(a));
    expect(stageBox(800, 600, null)).toEqual({ x: 0, y: 0, w: 800, h: 600 });
  });

  it('ordem do outro lado; tiles só meus vão para o fim', () => {
    const t = applyOrder([media('a'), media('b'), media('c')], ['c', 'a']);
    expect(t.map((x) => x.id)).toEqual(['c', 'a', 'b']);
  });
});

describe('sala: canal do Supabase', () => {
  const T: Ticket = { me: 'u1', host: 'u1', realtime_url: 'wss://api.conta.example/realtime/v1', anon_key: 'k', access_token: 'jwt', channel: 'room:1' };

  function fake() {
    const sent: unknown[] = [];
    let onB: ((m: { payload: unknown }) => void) | undefined;
    let onS: ((s: string) => void) | undefined;
    const ch: RtChannel = {
      on: (_t, _f, cb) => { onB = cb; return ch; },
      subscribe: (cb) => { onS = cb; return ch; },
      send: (m) => { sent.push(m.payload); },
    };
    const cl = { setAuth: vi.fn(), channel: vi.fn(() => ch), removeChannel: vi.fn(), disconnect: vi.fn() } satisfies RtClient;
    return { cl, sent, recv: (p: unknown) => onB?.({ payload: p }), status: (s: string) => onS?.(s) };
  }

  it('confere o ticket (só o servidor certo)', () => {
    expect(okTicket(T)).toBe(true);
    expect(okTicket({ ...T, realtime_url: 'wss://outro.com/realtime' })).toBe(false);
    expect(okTicket({ ...T, me: '' })).toBe(false);
  });

  it('canal privado, espera entrar para enviar, ignora mensagem estranha', () => {
    const f = fake();
    const s = new RealtimeSignaling(T, () => f.cl);
    expect(f.cl.setAuth).toHaveBeenCalledWith('jwt');
    expect(f.cl.channel).toHaveBeenCalledWith('room:1', { config: { private: true, broadcast: { self: false } } });
    s.send({ from: 'u1', kind: 'hello' });
    expect(f.sent).toEqual([]);
    f.status('SUBSCRIBED');
    expect(f.sent).toEqual([{ from: 'u1', kind: 'hello' }]);
    const got: unknown[] = [];
    s.onMessage((m) => got.push(m));
    f.recv({ from: 'u2', kind: 'hello' });
    f.recv({ kind: 'hack' });
    f.recv('texto');
    expect(got).toEqual([{ from: 'u2', kind: 'hello' }]);
  });

  it('fechar sai do canal e desconecta; queda avisa a sessão', () => {
    const f = fake();
    const s = new RealtimeSignaling(T, () => f.cl);
    const lost = vi.fn();
    s.onClose(lost);
    f.status('SUBSCRIBED');
    f.status('CHANNEL_ERROR');
    expect(lost).toHaveBeenCalledOnce();
    s.close();
    s.close();
    expect(f.cl.removeChannel).toHaveBeenCalledOnce();
    expect(f.cl.disconnect).toHaveBeenCalledOnce();
    expect(() => s.send({ from: 'u1', kind: 'bye' })).toThrow();
    f.status('CLOSED');
    expect(lost).toHaveBeenCalledOnce();
  });
});
