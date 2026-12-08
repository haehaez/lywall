// Gera o instalador assinado (npm run dist).
// Lê a chave do atualizador em ../keys (nunca vai para o GitHub) e chama "tauri build".
import { readFileSync, existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const raiz = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const chave = path.join(raiz, '..', 'keys', 'lywall-updater.key');
if (!existsSync(chave)) {
  console.error('Falta a chave do atualizador: keys/lywall-updater.key');
  process.exit(1);
}
// com o app compilado aberto, o Windows trava o LYwall.exe e a compilação falha no fim ("Acesso negado")
if (process.platform === 'win32') {
  const exe = path.join(raiz, 'src-tauri', 'target', 'release', 'LYwall.exe').toLowerCase();
  const ps = spawnSync('powershell', ['-NoProfile', '-Command', "Get-Process LYwall -ErrorAction SilentlyContinue | % { $_.Path }"], { encoding: 'utf8' });
  if ((ps.stdout || '').toLowerCase().split(/\r?\n/).some((p) => p.trim() === exe)) {
    console.error('Feche o LY(wall) 2 aberto (o de target\\release) antes de gerar o instalador.');
    process.exit(1);
  }
}
const env = { ...process.env, TAURI_SIGNING_PRIVATE_KEY: readFileSync(chave, 'utf8').trim(), TAURI_SIGNING_PRIVATE_KEY_PASSWORD: '' };
const r = spawnSync('npx', ['tauri', 'build', ...process.argv.slice(2)], { cwd: raiz, env, stdio: 'inherit', shell: true });
process.exit(r.status ?? 1);
