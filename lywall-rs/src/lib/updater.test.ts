import { describe, expect, it, vi } from 'vitest';

vi.mock('@tauri-apps/plugin-updater', () => ({ check: vi.fn() }));
vi.mock('@tauri-apps/plugin-process', () => ({ relaunch: vi.fn() }));
vi.mock('./state.svelte', () => ({ app: { cfg: null }, toast: vi.fn() }));

const { updatedMsg } = await import('./updater.svelte');

describe('aviso de atualizado', () => {
  it('avisa quando a versão mudou', () => {
    expect(updatedMsg('2.0.0', '2.0.1')).toBe('LY(wall) atualizado para a versão 2.0.1.');
  });
  it('não avisa na primeira abertura, na mesma versão nem no navegador', () => {
    expect(updatedMsg(null, '2.0.1')).toBeNull();
    expect(updatedMsg('', '2.0.1')).toBeNull();
    expect(updatedMsg('2.0.1', '2.0.1')).toBeNull();
    expect(updatedMsg('2.0.0', 'navegador')).toBeNull();
    expect(updatedMsg(5, '2.0.1')).toBeNull();
  });
});
