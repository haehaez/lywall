// Abre o app para testar sem o "tauri dev": monta a interface (segundos), serve a pasta pronta
// e abre o executável de testes já compilado. Só compila o Rust se ele mudou.
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const raiz = fileURLToPath(new URL('..', import.meta.url));
const tauri = join(raiz, 'src-tauri');
const exe = join(tauri, 'target', 'debug', 'lywall.exe');

const maisNovo = (p) => {
  const s = statSync(p);
  return s.isDirectory() ? Math.max(0, ...readdirSync(p).map((n) => maisNovo(join(p, n)))) : s.mtimeMs;
};
const rustMudou = () => !existsSync(exe) ||
  ['src', 'capabilities', 'Cargo.toml', 'tauri.conf.json', 'build.rs']
    .map((n) => join(tauri, n)).filter(existsSync).some((p) => maisNovo(p) > statSync(exe).mtimeMs);
const rodar = (cmd, args, cwd) => {
  const r = spawnSync(cmd, args, { cwd, stdio: 'inherit' });
  if (r.status !== 0) process.exit(r.status || 1);
};
const vite = join(raiz, 'node_modules', 'vite', 'bin', 'vite.js');

console.log('Montando a interface…');
rodar(process.execPath, [vite, 'build', '--logLevel', 'error'], raiz);
if (rustMudou()) {
  console.log('O Rust mudou: compilando (só desta vez)…');
  rodar('cargo', ['build', '--no-default-features'], tauri);
}
const servidor = spawn(process.execPath, [vite, 'preview', '--port', '5173', '--strictPort', '--logLevel', 'error'], { cwd: raiz, stdio: 'inherit' });
for (let i = 0; i < 100; i++) {
  try { await fetch('http://localhost:5173/'); break; } catch { await new Promise((ok) => setTimeout(ok, 100)); }
}
console.log('Abrindo o LY(wall)…');
const app = spawn(exe, [], { cwd: tauri, stdio: 'inherit' });
app.on('exit', (codigo) => { servidor.kill(); process.exit(codigo ?? 0); });