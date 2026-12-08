import { describe, expect, it } from 'vitest';
import { elapsed, isHex, memberSince, plainBio, roomLine, statusInfo, textOn } from './account';

describe('cartão de perfil: status e sala', () => {
  it('status', () => {
    expect(statusInfo(null, false).label).toBe('Online');
    expect(statusInfo('dnd', false).label).toBe('Não perturbar');
    expect(statusInfo('offline', false).label).toBe('Offline');
    expect(statusInfo('idle', true).cls).toBe('offline');
  });
  it('linha da sala', () => {
    expect(roomLine(['Yuki', 'Ren'], false)).toBe('Na sala com Yuki e Ren');
    expect(roomLine(['A', 'B', 'C', 'D', 'E'], true)).toBe('Sua sala · com A, B, C e +2');
    expect(roomLine([], true)).toBe('Sua sala · esperando alguém');
  });
  it('tempo', () => {
    expect(elapsed(30_000)).toBe('agora');
    expect(elapsed(84 * 60_000)).toBe('há 1 h 24 min');
    expect(elapsed(5 * 60_000)).toBe('há 5 min');
  });
});

describe('conta online', () => {
  it('tira as marcas da bio e esconde spoiler', () => {
    expect(plainBio('# Olá\n**negrito** *itálico* __sub__ ~~ris~~ ||segredo|| fim\n- item')).toBe('Olá\nnegrito itálico sub ris  fim\n• item');
    expect(plainBio(null)).toBe('');
    expect(plainBio('<b>x</b>')).toBe('<b>x</b>'); // fica como texto; a interface não usa HTML
  });
  it('escolhe texto legível sobre o tema', () => {
    expect(textOn('#000000', '#101010')).toBe('#ffffff');
    expect(textOn('#ffffff', '#f4efc8')).toBe('#15131c');
    expect(isHex('#a1b2c3')).toBe(true);
    expect(isHex('red')).toBe(false);
    expect(isHex(null)).toBe(false);
  });
  it('formata membro desde', () => {
    expect(memberSince('2026-11-11T00:00:00Z')).toBe('11/11/2026');
    expect(memberSince('x')).toBe('');
  });
});
