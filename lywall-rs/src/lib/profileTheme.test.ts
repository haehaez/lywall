import { describe, expect, it } from 'vitest';
import { profileTheme, themeBackground } from './profileTheme';

describe('tema do perfil', () => {
  it('sem tema ou cor inválida: null', () => {
    expect(profileTheme(null, '#ffffff')).toBeNull();
    expect(profileTheme('#zzzzzz', '#ffffff')).toBeNull();
  });
  it('lilás claro vira tema claro com texto escuro; escuro vira tema escuro', () => {
    const l = profileTheme('#d8c8f0', '#b8d4f4')!;
    expect(l.light).toBe(true);
    expect(l.tokens.fg.startsWith('#1') || l.tokens.fg.startsWith('#0')).toBe(true);
    const d = profileTheme('#2a1f3d', '#1a2a40')!;
    expect(d.light).toBe(false);
    expect(themeBackground(d, 110)).toContain('110px');
  });
});
