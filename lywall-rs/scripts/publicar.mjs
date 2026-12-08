// Prepara a publicação de uma versão nova (npm run publicar -- --notes "+ novidade; - correção").
// Depois de "npm run dist": copia o instalador com nome sem parênteses para a pasta "publicar/"
// e gera update/v2/latest.json (o arquivo que o app confere) apontando para a Release do GitHub.
import { readFileSync, writeFileSync, readdirSync, mkdirSync, copyFileSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const raiz = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const REPO = 'haehaez/lywall';

export function montarLatest({ version, notes, signature, url, date }) {
  if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error('versão inválida: ' + version);
  if (!signature || !signature.trim()) throw new Error('assinatura vazia');
  return {
    version,
    notes: notes || '',
    pub_date: (date || new Date()).toISOString(),
    platforms: { 'windows-x86_64': { signature: signature.trim(), url } },
  };
}

export const nomePublico = (version) => `LYwall_${version}_x64-setup.exe`;
export const urlRelease = (version) => `https://github.com/${REPO}/releases/download/v${version}/${nomePublico(version)}`;

function main() {
  const args = process.argv.slice(2);
  const i = args.indexOf('--notes');
  const notes = i >= 0 ? args[i + 1] || '' : '';
  const conf = JSON.parse(readFileSync(path.join(raiz, 'src-tauri', 'tauri.conf.json'), 'utf8'));
  const version = conf.version;
  const pasta = path.join(raiz, 'src-tauri', 'target', 'release', 'bundle', 'nsis');
  const exe = readdirSync(pasta).find((f) => f.includes(`_${version}_`) && f.endsWith('-setup.exe'));
  if (!exe) { console.error(`Instalador ${version} não encontrado. Rode antes: npm run dist`); process.exit(1); }
  const sig = readFileSync(path.join(pasta, exe + '.sig'), 'utf8');

  const saida = path.join(raiz, 'publicar');
  mkdirSync(saida, { recursive: true });
  const destino = path.join(saida, nomePublico(version));
  copyFileSync(path.join(pasta, exe), destino);

  const latest = montarLatest({ version, notes, signature: sig, url: urlRelease(version) });
  const dirUpd = path.join(raiz, '..', 'update', 'v2');
  mkdirSync(dirUpd, { recursive: true });
  const arqLatest = path.join(dirUpd, 'latest.json');
  writeFileSync(arqLatest, JSON.stringify(latest, null, 2) + '\n');

  const mb = (f) => (statSync(f).size / 1048576).toFixed(1) + ' MB';
  console.log(`\nVersão ${version} pronta. Envie nesta ordem:\n`);
  console.log(`1) Release nova no GitHub: https://github.com/${REPO}/releases/new`);
  console.log(`   tag: v${version}   arquivo: publicar/${nomePublico(version)} (${mb(destino)})`);
  console.log(`2) Depois, na pasta update/v2 do repositório: latest.json (${statSync(arqLatest).size} bytes)\n`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
