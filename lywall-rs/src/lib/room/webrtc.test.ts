import { describe, expect, it } from 'vitest';
import { ICE, candSummary, iceFrom } from './webrtc';

describe('servidores ICE vindos do serviço', () => {
  it('junta o TURN recebido aos STUN públicos', () => {
    const r = iceFrom({ ice_servers: [{ urls: ['turn:turn.cloudflare.com:3478?transport=udp', 'turns:turn.cloudflare.com:5349'], username: 'u', credential: 'c' }] });
    expect(r.slice(0, ICE.length)).toEqual(ICE);
    expect(r[ICE.length]).toEqual({ urls: ['turn:turn.cloudflare.com:3478?transport=udp', 'turns:turn.cloudflare.com:5349'], username: 'u', credential: 'c' });
  });
  it('recusa TURN sem credencial e endereço estranho', () => {
    expect(iceFrom({ ice_servers: [{ urls: 'turn:x.com:3478' }] })).toEqual(ICE);
    expect(iceFrom({ ice_servers: [{ urls: 'http://mal.com', username: 'u', credential: 'c' }] })).toEqual(ICE);
  });
  it('resposta vazia ou inválida fica só com STUN', () => {
    expect(iceFrom(null)).toEqual(ICE);
    expect(iceFrom({ error: 'not_found' })).toEqual(ICE);
  });
  it('resumo dos caminhos', () => {
    expect(candSummary(['host', 'srflx', 'host'])).toBe('host 2, srflx 1, relay 0');
  });
});
