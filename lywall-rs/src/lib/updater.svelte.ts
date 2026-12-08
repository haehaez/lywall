// Atualização do app inteiro pelo atualizador do Tauri (pacote assinado, baixado do GitHub).
import { check, type Update } from '@tauri-apps/plugin-updater';
import { relaunch } from '@tauri-apps/plugin-process';
import { app, toast } from './state.svelte';
import { inTauri, log } from './api';

export const updateState = $state({ text: 'Ainda não verificado', available: '', notes: '', busy: false, pct: 0 });
let pending: Update | null = null;

/** Versões bloqueadas pelo painel (config.blocked.app). */
const blocked = (v: string) => {
  const b = (app.cfg as { blocked?: { app?: unknown[] } } | null)?.blocked?.app;
  return Array.isArray(b) && b.map(String).includes(v);
};

/** Mensagem de "atualizado" ao abrir: só quando já havia uma versão gravada e ela mudou. */
export function updatedMsg(prev: unknown, cur: string): string | null {
  if (typeof prev !== 'string' || !prev || !cur || cur === 'navegador' || prev === cur) return null;
  return 'LY(wall) atualizado para a versão ' + cur + '.';
}

export async function checkUpdate(manual: boolean) {
  if (!inTauri || updateState.busy) return;
  if (app.cfg?.updates?.enabled === false) {
    updateState.text = app.cfg.updates.msg || 'Atualizações pausadas no momento.';
    if (manual) toast(updateState.text);
    return;
  }
  updateState.text = 'Procurando…';
  try {
    const u = await check();
    if (u && !blocked(u.version)) {
      pending = u;
      updateState.available = u.version;
      updateState.notes = String(u.body || '').slice(0, 600);
      updateState.text = 'Versão ' + u.version + ' disponível';
    } else {
      pending = null;
      updateState.available = '';
      updateState.text = 'Em dia (verificado às ' + new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) + ')';
      if (manual) toast('Você está na versão mais nova.');
    }
  } catch (e) {
    updateState.text = 'Não foi possível verificar';
    log('atualização: ' + e);
    if (manual) toast('Não foi possível procurar atualização agora.');
  }
}

export async function installUpdate() {
  if (!pending) return;
  updateState.busy = true; updateState.pct = 0;
  let total = 0, got = 0;
  try {
    await pending.downloadAndInstall((ev) => {
      if (ev.event === 'Started') total = ev.data.contentLength || 0;
      else if (ev.event === 'Progress') { got += ev.data.chunkLength; updateState.pct = total ? Math.min(99, Math.round((got / total) * 100)) : 0; }
      else if (ev.event === 'Finished') updateState.pct = 100;
    });
    log('atualização ' + pending.version + ' instalada; reiniciando');
    await relaunch();
  } catch (e) {
    updateState.busy = false;
    log('atualização falhou: ' + e);
    toast('A atualização falhou. Tente de novo mais tarde.', 4000);
  }
}
