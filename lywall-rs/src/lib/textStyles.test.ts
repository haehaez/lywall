import { describe, expect, it } from 'vitest';
import { applyStyle, styleOf, TEXT_STYLES } from './textStyles';
import { cleanText, TEXT_DEF } from './presets';
import { EFFECTS, FONTS, PALETTES } from './fx';

const R = { x: 0, y: 0, w: 0.3, h: 0.2 };

describe('estilos prontos do texto', () => {
  it('todos usam fonte, efeito e paleta que existem', () => {
    for (const s of TEXT_STYLES) {
      expect(s.font === 'padrao' || s.font in FONTS).toBe(true);
      expect((EFFECTS as readonly string[]).includes(s.fx)).toBe(true);
      expect(s.pal === 'custom' || PALETTES.some((p) => p.id === s.pal)).toBe(true);
    }
  });
  it('aplicar não mexe no texto, posição nem linha', () => {
    const t = cleanText({ text: 'oi', link: 'fix', linkTo: 'x' }, R, 3, 'id1');
    applyStyle(t, TEXT_STYLES[2]);
    expect(t).toMatchObject({ id: 'id1', text: 'oi', link: 'fix', linkTo: 'x', rect: R, zi: 3, fx: TEXT_STYLES[2].fx });
    expect(styleOf(t)).toBe(TEXT_STYLES[2].id);
    t.color = '#000000';
    expect(styleOf(t)).toBeNull();
  });
  it('fundo da caixa é gravado e lido; inválido volta ao padrão', () => {
    expect(cleanText({ bg: 'glass', bgColor: '#112233' }, R, 0)).toMatchObject({ bg: 'glass', bgColor: '#112233' });
    expect(cleanText({ bg: 'xx', bgColor: 'red' }, R, 0)).toMatchObject({ bg: 'none', bgColor: TEXT_DEF.bgColor });
  });
});
