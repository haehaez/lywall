// Antes do `npm run app`: fecha qualquer Vite DESTE projeto que tenha ficado aberto
// (`npm run dev` esquecido, prévia do navegador, processo travado). O Vite trava pelo
// processo, não pela porta: um Vite parado sem escutar já faz o Tauri falhar com
// "Found another Vite dev process for this project". Só fecha processos node cuja linha
// de comando tem "vite" e a pasta deste projeto; nada de fora é tocado.
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..').toLowerCase();

export const ehViteDoProjeto = (cmd, raiz = root) => {
  const c = String(cmd || '').toLowerCase().replace(/\//g, '\\');
  return /\bvite(\.js|\.cmd)?\b/.test(c) && c.includes(raiz.replace(/\//g, '\\')) && !c.includes('livre-porta');
};

/** Lê a saída "PID<TAB>linha de comando" e devolve os PIDs de Vite deste projeto. */
export function vitesDoProjeto(lista, raiz = root, eu = process.pid) {
  const out = [];
  for (const l of lista.split(/\r?\n/)) {
    const i = l.indexOf('\t');
    if (i < 0) continue;
    const pid = +l.slice(0, i);
    if (pid > 0 && pid !== eu && ehViteDoProjeto(l.slice(i + 1), raiz)) out.push(pid);
  }
  return out;
}

function main() {
  if (process.platform !== 'win32') return;
  let lista = '';
  try {
    lista = execFileSync('powershell', ['-NoProfile', '-Command',
      'Get-CimInstance Win32_Process -Filter "Name=\'node.exe\'" | ForEach-Object { "$($_.ProcessId)`t$($_.CommandLine)" }'], { encoding: 'utf8' });
  } catch { return; }
  for (const pid of vitesDoProjeto(lista)) {
    try { execFileSync('taskkill', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore' }); console.log('Fechado um Vite antigo deste projeto (PID ' + pid + ').'); }
    catch { console.log('Não consegui fechar o Vite antigo (PID ' + pid + ').'); }
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
