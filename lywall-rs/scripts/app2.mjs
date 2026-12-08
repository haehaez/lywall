// `npm run app2`: abre o app em modo dev como "segunda instância" (LY_INSTANCE=2): pasta de dados
// própria em %APPDATA%\LY(wall)-teste2, outra conta e sem a trava de cópia única.
// Serve para testar a sala com o app instalado + esta janela no mesmo PC.
import { spawn } from 'node:child_process';

const env = { ...process.env, LY_INSTANCE: process.env.LY_INSTANCE || '2' };
const p = spawn('npm run app', { stdio: 'inherit', shell: true, env });
p.on('exit', (c) => process.exit(c ?? 0));
