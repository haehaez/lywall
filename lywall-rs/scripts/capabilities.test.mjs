// Permissões da janela: cada chamada da interface precisa estar liberada em capabilities/default.json,
// senão o Tauri recusa em silêncio.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const ler = (p) => readFileSync(fileURLToPath(new URL(p, import.meta.url)), 'utf8');
const perms = JSON.parse(ler('../src-tauri/capabilities/default.json')).permissions;
const app = ler('../src/App.svelte');
const barra = ler('../src/components/TitleBar.svelte');

describe('permissões da janela', () => {
  it('fechar com aviso de fechamento (salvar sessão) precisa de close e destroy', () => {
    expect(app).toContain('onCloseRequested');
    expect(perms).toContain('core:window:allow-close');
    expect(perms).toContain('core:window:allow-destroy');
  });
  it('botões da barra de título têm permissão', () => {
    for (const [uso, p] of [['minimize()', 'core:window:allow-minimize'], ['toggleMaximize()', 'core:window:allow-toggle-maximize'], ['close()', 'core:window:allow-close']]) {
      if (barra.includes(uso)) expect(perms).toContain(p);
    }
  });
});
