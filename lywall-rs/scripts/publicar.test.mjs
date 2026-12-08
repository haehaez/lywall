import { describe, it, expect } from 'vitest';
import { montarLatest, nomePublico, urlRelease } from './publicar.mjs';

describe('publicar: latest.json do atualizador', () => {
  it('monta o formato que o atualizador do Tauri espera', () => {
    const l = montarLatest({ version: '2.0.1', notes: '+ teste', signature: ' abc== \n', url: urlRelease('2.0.1'), date: new Date('2026-12-03T12:00:00Z') });
    expect(l.version).toBe('2.0.1');
    expect(l.pub_date).toBe('2026-12-03T12:00:00.000Z');
    expect(l.platforms['windows-x86_64'].signature).toBe('abc==');
    expect(l.platforms['windows-x86_64'].url).toBe('https://github.com/haehaez/lywall/releases/download/v2.0.1/LYwall_2.0.1_x64-setup.exe');
  });
  it('nome público sem parênteses (URL segura)', () => {
    expect(nomePublico('2.0.0')).toMatch(/^[A-Za-z0-9._-]+$/);
  });
  it('recusa versão ou assinatura inválidas', () => {
    expect(() => montarLatest({ version: 'v2', signature: 'x', url: '' })).toThrow();
    expect(() => montarLatest({ version: '2.0.0', signature: '  ', url: '' })).toThrow();
  });
});
