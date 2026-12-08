import { describe, expect, it } from 'vitest';
import { ehViteDoProjeto, vitesDoProjeto } from './livre-porta.mjs';

describe('fechar Vite esquecido antes do npm run app', () => {
  const raiz = 'c:\\users\\x\\lywall-rs';
  it('reconhece só Vite deste projeto', () => {
    expect(ehViteDoProjeto('"node" C:\\Users\\X\\lywall-rs\\node_modules\\vite\\bin\\vite.js --port 5173', raiz)).toBe(true);
    expect(ehViteDoProjeto('"node" C:\\outro\\node_modules\\vite\\bin\\vite.js', raiz)).toBe(false);
    expect(ehViteDoProjeto('"node" C:\\Users\\X\\lywall-rs\\node_modules\\vitest\\vitest.mjs', raiz)).toBe(false);
    expect(ehViteDoProjeto('node C:\\Users\\X\\lywall-rs\\scripts\\livre-porta.mjs vite', raiz)).toBe(false);
  });
  it('lê a lista de processos e não fecha a si mesmo', () => {
    const lista = [
      '7444\t"node" C:\\Users\\X\\lywall-rs\\node_modules\\vite\\bin\\vite.js',
      '12\tnode server.js',
      '99\t"node" C:\\Users\\X\\lywall-rs\\node_modules\\vite\\bin\\vite.js',
      'lixo',
    ].join('\r\n');
    expect(vitesDoProjeto(lista, raiz, 99)).toEqual([7444]);
  });
});
