<script lang="ts">
  // Configurações: sessão, privacidade, timer, atalhos e informações do app.
  import { app, featOff, NUM, saveProfile } from '../lib/state.svelte';
  import { appInfo, diagReport, roomCall, log, type AppInfo } from '../lib/api';
  import Icon from './Icon.svelte';
  import AccountPanel from './AccountPanel.svelte';
  import { fade } from 'svelte/transition';

  // sub-abas: Geral e Perfil (conta online)
  let tab = $state<'geral' | 'perfil' | 'atalhos'>(app.settingsTab);
  $effect(() => { app.settingsTab = tab; });

  let { updateStatus, onCheckUpdate }: { updateStatus: string; onCheckUpdate: () => void } = $props();
  let info = $state<AppInfo | null>(null);
  $effect(() => { appInfo().then((i) => (info = i)); });

  const setNum = (k: 'remind' | 'planned', v: string, max: number) => {
    const n = Math.round(Number(v));
    app.profile[k] = Number.isFinite(n) ? Math.min(max, Math.max(0, n)) : 0;
    saveProfile();
  };
  // Teclado: cada atalho é uma lista de teclas (vira "teclinhas"); '/' separa alternativas.
  const KEYS: [string[], string][] = [
    [['Ctrl', 'Z'], 'Desfazer'], [['Ctrl', 'Y'], 'Refazer'], [['Ctrl', 'V'], 'Colar imagem'],
    [['T'], 'Novo texto'], [['B'], 'Metrônomo'], [['Del'], 'Remover tile'],
    [['F11'], 'Tela cheia'], [['Esc'], 'Cancelar'],
  ];
  const MOUSE: [string[], string][] = [
    [['Rodinha'], 'Zoom no tile'], [['Arrastar'], 'Enquadrar'], [['2 cliques'], 'Zerar zoom'],
    [['Ctrl', 'Rodinha'], 'Zoom parede'], [['Meio'], 'Mover parede'],
  ];
  // Relatório: a pessoa vê o texto exato antes de enviar; se o envio falhar, ele é copiado.
  let rep = $state<string | null>(null);
  let repMsg = $state('');
  let repBusy = $state(false);
  async function openReport() { repMsg = ''; rep = await diagReport(); }
  async function copyReport() {
    if (rep === null) return;
    try { await navigator.clipboard.writeText(rep); repMsg = 'Copiado. Cole numa conversa com quem faz o app.'; }
    catch { repMsg = 'Não consegui copiar. Selecione o texto e use Ctrl+C.'; }
  }
  async function sendReport() {
    if (rep === null || repBusy) return;
    repBusy = true; repMsg = '';
    try {
      await roomCall('app-diag-upload', { version: info?.version ?? '', report: rep });
      repMsg = 'Enviado. Obrigado!'; log('relatório: enviado ao serviço');
    } catch (e) {
      log('relatório: envio falhou (' + String(e) + ')');
      await copyReport();
      repMsg = 'Não consegui enviar (' + String(e) + ') ' + repMsg;
    } finally { repBusy = false; }
  }
  const busy = $derived(/procurando|baixando|verificando/i.test(updateStatus));
  const hasNew = $derived(/nova|dispon/i.test(updateStatus));
</script>

<div class="tabs" role="tablist">
  <button role="tab" aria-selected={tab === 'geral'} class:sel={tab === 'geral'} onclick={() => (tab = 'geral')}>Geral</button>
  <button role="tab" aria-selected={tab === 'perfil'} class:sel={tab === 'perfil'} onclick={() => (tab = 'perfil')}>Perfil</button>
  <button role="tab" aria-selected={tab === 'atalhos'} class:sel={tab === 'atalhos'} onclick={() => (tab = 'atalhos')}>Atalhos</button>
</div>

{#key tab}<div in:fade={{ duration: 180 }}>
{#if tab === 'perfil'}
  <AccountPanel />
{:else if tab === 'atalhos'}
<div class="sp">
  <section>
    <h3>Teclado</h3>
    <ul class="grid">
      {#each KEYS as [ks, d]}
        <li><span>{d}</span><span class="kk">{#each ks as k}<kbd>{k}</kbd>{/each}</span></li>
      {/each}
    </ul>
  </section>
  <section>
    <h3>Mouse</h3>
    <ul class="grid">
      {#each MOUSE as [ks, d]}
        <li><span>{d}</span><span class="kk">{#each ks as k}<kbd class="m">{k}</kbd>{/each}</span></li>
      {/each}
    </ul>
  </section>
</div>
{:else}
<div class="sp">
  <section>
    <h3>Sessão</h3>
    {#if !featOff('restaurar')}
      <label class="ck"><input type="checkbox" checked={app.profile.restore} onchange={(e) => { app.profile.restore = e.currentTarget.checked; saveProfile(); }} /> Reabrir a última parede ao iniciar</label>
    {/if}
    <label class="ck"><input type="checkbox" checked={app.profile.forget} onchange={(e) => { app.profile.forget = e.currentTarget.checked; saveProfile(); }} /> Não guardar a parede ao fechar <span class="tag">privacidade</span></label>
  </section>

  {#if !featOff('timer')}
    <section>
      <h3>Timer da sessão</h3>
      <div class="row">
        <div class="lbl"><span>Lembrete de pausa</span><small>a cada X minutos · 0 desliga</small></div>
        <div class="num"><input type="number" aria-label="Lembrete de pausa em minutos" min="0" max={NUM('remindMax', 240)} value={app.profile.remind} onchange={(e) => setNum('remind', e.currentTarget.value, NUM('remindMax', 240))} /><em>min</em></div>
      </div>
      <div class="row">
        <div class="lbl"><span>Tempo planejado</span><small>0 = sem limite</small></div>
        <div class="num"><input type="number" aria-label="Tempo planejado em minutos" min="0" max={NUM('plannedMax', 600)} value={app.profile.planned} onchange={(e) => setNum('planned', e.currentTarget.value, NUM('plannedMax', 600))} /><em>min</em></div>
      </div>
      <p class="hint">Clique no relógio da barra de cima para iniciar ou parar. Passou do planejado, ele fica laranja.</p>
    </section>
  {/if}


  <section>
    <h3>Sobre</h3>
    <ul class="info">
      <li><span>Versão</span><b>{info?.version ?? '…'}</b></li>
      <li><span>Cópias leves</span><b class:ok={info?.ffmpeg} class:bad={info && !info.ffmpeg}>{info ? (info.ffmpeg ? 'ffmpeg pronto' : 'ffmpeg não encontrado') : '…'}</b></li>
      <li><span>Atualização</span><b class:ok={!busy && !hasNew && /em dia/i.test(updateStatus)} class:new={hasNew}>{updateStatus}</b></li>
    </ul>
    <button class="btn" disabled={busy} onclick={onCheckUpdate}><Icon name="refresh" size={14} /> {busy ? 'Procurando…' : 'Procurar atualização'}</button>
    <button class="btn" onclick={openReport}><Icon name="upload" size={14} /> Enviar relatório</button>
    {#if rep !== null}
      <p class="hint">Isto é tudo que será enviado: versão, sistema e o fim do registro, sem caminhos, e-mails nem chaves. Nada sai sem você clicar em Enviar.</p>
      <textarea class="rep" readonly rows="8" value={rep} aria-label="Conteúdo do relatório"></textarea>
      <div class="repbtns">
        <button class="btn" disabled={repBusy} onclick={sendReport}>{repBusy ? 'Enviando…' : 'Enviar'}</button>
        <button class="btn" onclick={copyReport}>Copiar</button>
        <button class="btn" onclick={() => { rep = null; repMsg = ''; }}>Fechar</button>
      </div>
      {#if repMsg}<p class="hint" role="status">{repMsg}</p>{/if}
    {/if}
    <p class="foot">ほし</p>
  </section>
</div>
{/if}
</div>{/key}

<style>
  .tabs { display: flex; gap: 4px; padding: 3px; margin-bottom: 14px; border-radius: 10px; background: #101215; border: 1px solid var(--line-2); }
  .tabs button { transition: background 0.2s, color 0.2s, box-shadow 0.2s; flex: 1; height: 28px; border: 0; border-radius: 7px; background: transparent; color: var(--text-2); font: 600 12.5px var(--ui-font); cursor: pointer; }
  .tabs button:hover { color: var(--text-1, #e8eaed); }
  .tabs button.sel { background: rgba(255, 255, 255, 0.08); color: #e8eaed; box-shadow: inset 0 0 0 1px rgba(196, 181, 253, 0.35); }
  .sp { display: flex; flex-direction: column; gap: 22px; }
  section { display: flex; flex-direction: column; gap: 8px; }
  section + section { padding-top: 18px; border-top: 1px solid rgba(255, 255, 255, 0.06); }
  h3 { margin: 0 0 2px; font-size: 11px; font-weight: 600; text-transform: uppercase; letter-spacing: 0.8px; color: var(--text-3); }
  h4 { margin: 8px 0 0; font-size: 11px; font-weight: 500; color: var(--text-3); }
  label.ck { display: flex; align-items: center; gap: 8px; color: var(--text); font-size: 12.5px; cursor: pointer; }
  .tag { font-size: 10px; padding: 1px 6px; border-radius: 99px; color: var(--text-3); border: 1px solid rgba(255, 255, 255, 0.1); }

  .row { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
  .lbl { display: flex; flex-direction: column; gap: 1px; min-width: 0; }
  .lbl span { color: var(--text); font-size: 12.5px; }
  .lbl small { color: var(--text-3); font-size: 11px; }
  .num { position: relative; flex: none; width: 92px; }
  .num input { width: 100%; box-sizing: border-box; padding-right: 34px; text-align: right; font-variant-numeric: tabular-nums; }
  .num em { position: absolute; right: 10px; top: 50%; transform: translateY(-50%); font-style: normal; font-size: 11px; color: var(--text-3); pointer-events: none; }
  .hint { margin: 2px 0 0; color: var(--text-3); font-size: 11.5px; line-height: 1.45; }

  .rep { width: 100%; box-sizing: border-box; resize: vertical; padding: 8px; border-radius: 8px; background: #101215; border: 1px solid var(--line-2); color: var(--text-2); font: 11px/1.4 ui-monospace, Consolas, monospace; }
  .repbtns { display: flex; gap: 6px; }
  ul { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; }
  .keys li, .info li { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 5px 0; font-size: 12.5px; color: var(--text-2); }
  .kk { display: inline-flex; align-items: center; gap: 3px; flex: none; }
  .kk i { font-style: normal; font-size: 10px; color: var(--text-3); }
  kbd {
    min-width: 22px; padding: 2px 6px; box-sizing: border-box; text-align: center;
    font: 600 10.5px/1.4 var(--ui-font, inherit); color: var(--text);
    background: rgba(255, 255, 255, 0.05); border: 1px solid rgba(255, 255, 255, 0.12);
    border-bottom-width: 2px; border-radius: 5px;
  }
  kbd.m { font-weight: 500; color: var(--text-2); }
  .grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 6px; }
  .grid li { min-width: 0; }
  .grid kbd { padding: 2px 4px; }
  .grid li {
    display: flex; align-items: center; justify-content: space-between; gap: 6px; padding: 7px 8px;
    font-size: 12px; color: var(--text-2); background: rgba(255, 255, 255, 0.035); border: 1px solid rgba(255, 255, 255, 0.05); border-radius: 8px;
  }
  .grid li > span:first-child { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

  .info b { font-weight: 500; color: var(--text); text-align: right; }
  .info b.ok::before, .info b.bad::before, .info b.new::before { content: ''; display: inline-block; width: 6px; height: 6px; border-radius: 50%; margin-right: 6px; vertical-align: 1px; }
  .info b.ok::before { background: #7bd88f; }
  .info b.bad::before { background: #ff8a65; }
  .info b.new::before { background: #c9b8ff; box-shadow: 0 0 6px #c9b8ff; }
  .btn { margin-top: 4px; }
  .foot { margin: 10px 0 0; color: var(--text-3); font-size: 11px; text-align: center; opacity: 0.7; }
</style>
