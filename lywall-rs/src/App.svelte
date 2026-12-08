<script lang="ts">
  // Tela principal: barra de título, parede, gaveta lateral e avisos.
  import { getCurrentWebview } from '@tauri-apps/api/webview';
  import { getCurrentWindow } from '@tauri-apps/api/window';
  import { open } from '@tauri-apps/plugin-dialog';
  import TitleBar from './components/TitleBar.svelte';
  import Wall from './components/Wall.svelte';
  import Notices from './components/Notices.svelte';
  import MetronomePanel from './components/MetronomePanel.svelte';
  import PresetsPanel from './components/PresetsPanel.svelte';
  import { parseNotes } from './lib/notes';
  import SettingsPanel from './components/SettingsPanel.svelte';
  import RoomPanel from './components/RoomPanel.svelte';
  import { fade, fly } from 'svelte/transition';
  import { MEDIA_EXT } from './lib/media';
  import { cubicOut } from 'svelte/easing';
  import { acceptOffer, dismissOffer, inRoom, leave as leaveRoom, onShared, poll as pollRoom, publish, room, wallChanged } from './lib/room/room.svelte';
  import Icon from './components/Icon.svelte';
  import {
    app, addBlob, addFiles, addText, byId, featOff, guard, loadPresets, loadProfile, NUM, redo, removeTile, restoreSession,
    saveSession, toast, undo,
  } from './lib/state.svelte';
  import { touch } from './lib/touch';
  import { appInfo, cfgGet, importOld, inTauri, log, mediaExpand, onConfig, onProxyProgress, storeGet, storeSet } from './lib/api';
  import { Metronome, sanitize } from './lib/metronome';
  import { checkUpdate, installUpdate, updatedMsg, updateState } from './lib/updater.svelte';

  let wall: Wall;
  let dropping = $state(false);

  /* ---------- metrônomo ---------- */
  const met = new Metronome();
  let metTick = $state(0);
  met.onStop = (m) => toast(m, 2500);
  $effect(() => { const iv = setInterval(() => metTick++, 250); return () => clearInterval(iv); });
  const metRunning = $derived((void metTick, met.running));
  const metBpm = $derived((void metTick, met.running ? met.curBpm() : 0));

  /* ---------- timer da sessão ---------- */
  let tm = $state({ run: false, t0: 0, elapsed: 0, nextRemind: 0 });
  $effect(() => {
    if (!tm.run) return;
    const iv = setInterval(() => {
      tm.elapsed = Math.floor((Date.now() - tm.t0) / 1000);
      if (app.profile.remind > 0 && tm.elapsed >= tm.nextRemind) {
        tm.nextRemind += app.profile.remind * 60;
        toast('Hora de uma pausa: ' + Math.round(tm.elapsed / 60) + ' min de sessão.', 6000);
      }
    }, 1000);
    return () => clearInterval(iv);
  });
  const fmtT = (s: number) => { const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60; return (h ? h + ':' + String(m).padStart(2, '0') : String(m)) + ':' + String(x).padStart(2, '0'); };
  const timerState = $derived(!tm.run ? 'idle' : app.profile.planned > 0 && tm.elapsed >= app.profile.planned * 60 ? 'over' : 'run');
  const timerText = $derived(tm.run ? fmtT(tm.elapsed) : 'Timer');
  function toggleTimer() {
    if (!guard('timer')) return;
    if (tm.run) { toast('Sessão de ' + fmtT(tm.elapsed) + '.', 3000); tm = { run: false, t0: 0, elapsed: 0, nextRemind: 0 }; }
    else tm = { run: true, t0: Date.now(), elapsed: 0, nextRemind: app.profile.remind * 60 };
  }

  /* ---------- adicionar mídia ---------- */
  async function pickFiles() {
    if (!inTauri) return;
    const p = await open({ multiple: true, title: 'Escolher vídeos e imagens', filters: [{ name: 'Vídeos e imagens', extensions: MEDIA_EXT }] });
    if (!p) return;
    addFiles(await mediaExpand(Array.isArray(p) ? p : [p]));
  }
  // o mesmo "soltar" chegando duas vezes (ex.: ouvinte duplicado) não cria cópias
  let lastDrop = { key: '', t: 0 };
  async function dropPaths(paths: string[]) {
    const key = paths.join('|');
    if (key === lastDrop.key && Date.now() - lastDrop.t < 800) return;
    lastDrop = { key, t: Date.now() };
    const files = await mediaExpand(paths);
    if (!files.length) { toast('Nenhum vídeo ou imagem nesses arquivos.'); return; }
    addFiles(files);
  }

  /* ---------- teclado ---------- */
  // clique fora de qualquer arquivo termina o modo "ligar" (as linhas já feitas ficam)
  $effect(() => {
    const out = (e: PointerEvent) => {
      if (!app.linking) return;
      const t = e.target as HTMLElement | null;
      if (t?.closest?.('[data-tile]') || t?.closest?.('.cm')) return;
      app.linking = null;
      toast('Ligação terminada.', 1200);
    };
    window.addEventListener('pointerdown', out, true);
    return () => window.removeEventListener('pointerdown', out, true);
  });
  function onKey(e: KeyboardEvent) {
    const t = e.target as HTMLElement;
    const typing = t?.matches?.('input:not([type=range]):not([type=checkbox]),textarea,select,[contenteditable="true"]');
    if (e.key === 'Escape') {
      if (app.linking) { app.linking = null; toast('Ligação terminada.', 1200); return; }
      if (app.picking) { app.picking = null; toast('Escolha cancelada.', 1200); return; }
      if (typing) { t.blur(); return; }
      if (app.panel) { app.panel = null; return; }
      app.selected = null;
      return;
    }
    // sem a busca do navegador (F3, Ctrl+F, Ctrl+G)
    if (e.key === 'F3' || (e.ctrlKey && ['f', 'g'].includes(e.key.toLowerCase()))) { e.preventDefault(); return; }
    if (e.key === 'F11') { e.preventDefault(); toggleFull(); return; }
    if (typing) return;
    if (e.ctrlKey && !e.altKey) {
      const k = e.key.toLowerCase();
      if (k === 'z' && !e.shiftKey) { e.preventDefault(); undo(); }
      else if (k === 'y' || (k === 'z' && e.shiftKey)) { e.preventDefault(); redo(); }
      return;
    }
    if (e.altKey || e.metaKey) return;
    const k = e.key.toLowerCase();
    if (k === 'b') { e.preventDefault(); if (!guard('metronomo')) return; if (met.running) met.stop(); else { const er = met.start(); if (er) toast(er); } }
    else if (k === 't') { e.preventDefault(); addText(); }
    else if ((e.key === 'Delete' || e.key === 'Backspace') && app.selected && byId(app.selected)) { e.preventDefault(); removeTile(app.selected); }
  }
  async function onPaste(e: ClipboardEvent) {
    const t = e.target as HTMLElement;
    if (t?.matches?.('input,textarea,[contenteditable="true"]')) return;
    const files = Array.from(e.clipboardData?.files || []).filter((f) => /^(image|video)\//.test(f.type));
    if (!files.length) return;
    e.preventDefault();
    if (!guard('colar')) return;
    files.forEach(addBlob);
  }

  async function toggleFull() {
    if (!inTauri) return;
    const w = getCurrentWindow();
    const f = !(await w.isFullscreen());
    await w.setFullscreen(f);
    app.fullscreen = f;
  }

  /* ---------- início ---------- */
  $effect(() => {
    // ouvintes registrados depois de passos assíncronos: se a tela já saiu, desliga na hora
    let gone = false;
    const offs: (() => void)[] = [];
    const keep = (u: () => void) => { if (gone) u(); else offs.push(u); };
    (async () => {
      app.cfg = await cfgGet();
      onConfig((c) => (app.cfg = c)).then(keep);
      onProxyProgress((d) => { if (d.id in app.proxyPct) app.proxyPct[d.id] = d.pct; }).then(keep);
      // dados do app antigo (só na primeira vez)
      try {
        const r = await importOld();
        if (r.done && r.keys) {
          const p = r.keys.presets, s = r.keys.session;
          const parts = [p ? p + ' preset(s)' : '', s ? 'a última sessão' : ''].filter(Boolean);
          if (parts.length) toast('Trouxe do app antigo: ' + parts.join(' e ') + '.', 5000);
        }
      } catch (e) { log('importação do app antigo falhou: ' + e); }
      await loadProfile();
      await loadPresets();
      const m = await storeGet<unknown>('metro');
      met.p = sanitize(m && typeof m === 'object' && 'legacy' in m ? (m as unknown as { data: unknown }).data : m);
      // último layout escolhido (padrão: livre); a sessão restaurada traz o dela
      const md = await storeGet<string>('mode');
      if (md === 'fill' || md === 'grid' || md === 'free') app.mode = md;
      const n = await restoreSession();
      if (n) toast('Sessão anterior restaurada (' + n + ' itens).', 2800);
      if (inTauri) {
        const un = await getCurrentWebview().onDragDropEvent((ev) => {
          const p = ev.payload;
          if (p.type === 'enter' || p.type === 'over') dropping = true;
          else if (p.type === 'leave') dropping = false;
          else if (p.type === 'drop') { dropping = false; dropPaths(p.paths); }
        });
        keep(un);
        try {
          const v = (await appInfo()).version;
          // a 2.0.0 não gravava a versão: se já há dados salvos, veio dela
          let prev: unknown = await storeGet<string>('last_version');
          if (prev == null && (await storeGet('profile')) != null) prev = '2.0.0';
          const msg = updatedMsg(prev, v);
          if (msg) { toast(msg, 5000); log(msg); }
          await storeSet('last_version', v);
        } catch (e) { log('versão anterior: ' + e); }
        setTimeout(() => checkUpdate(false), 4000);
      }
    })();
    return () => { gone = true; offs.forEach((f) => f()); };
  });

  /* sessão: grava pouco depois de cada mudança e ao fechar */
  let saveT = 0;
  $effect(() => {
    touch(app.tiles); void app.mode;
    clearTimeout(saveT);
    saveT = window.setTimeout(saveSession, 1200);
  });
  $effect(() => {
    if (!inTauri) return;
    let un: (() => void) | undefined;
    getCurrentWindow().onCloseRequested(async () => { met.stop(); if (inRoom()) leaveRoom(); await saveSession(); }).then((u) => (un = u));
    return () => un?.();
  });

  /* procura atualização periodicamente */
  $effect(() => {
    if (!inTauri) return;
    let last = Date.now();
    const iv = setInterval(() => {
      if (Date.now() - last >= NUM('updateCheckMin', 30) * 60000) { last = Date.now(); checkUpdate(false); }
    }, 60000);
    return () => clearInterval(iv);
  });

  /* ---------- sala de parede: o que muda aqui vai para os outros ---------- */
  $effect(() => { JSON.stringify(app.tiles); void app.mode; void app.W; void app.H; wallChanged(); });
  $effect(() => { publish('timer', { run: tm.run, t0: tm.t0 }); });
  $effect(() => { void metTick; publish('metro', { run: met.running, p: met.p }); });
  onShared('timer', (v) => {
    const x = v as { run?: boolean; t0?: number };
    if (!x?.run || !Number.isFinite(x.t0)) { tm = { run: false, t0: 0, elapsed: 0, nextRemind: 0 }; return; }
    const el = Math.max(0, Math.floor((Date.now() - x.t0!) / 1000));
    const every = app.profile.remind * 60;
    tm = { run: true, t0: x.t0!, elapsed: el, nextRemind: every ? every * (Math.floor(el / every) + 1) : 0 };
  });
  onShared('metro', (v) => {
    const x = v as { run?: boolean; p?: unknown };
    if (!x || typeof x !== 'object') return;
    met.p = sanitize(x.p);
    if (x.run && !met.running) { const er = met.start(); if (er) toast(er); }
    else if (!x.run && met.running) met.stop();
    metTick++;
  });
  // convites e presença a cada 30 s
  $effect(() => {
    if (!inTauri) return;
    const t0 = setTimeout(pollRoom, 3000);
    const iv = setInterval(pollRoom, 30_000);
    return () => { clearTimeout(t0); clearInterval(iv); };
  });

  // metrônomo desligado pelo painel: para e fecha
  $effect(() => { if (featOff('metronomo') && met.running) met.stop(); });

  const TITLES = { metro: 'Metrônomo', presets: 'Presets', settings: 'Configurações', room: 'Sala' };

  // só no modo de desenvolvimento: acesso para testes no navegador
  if (import.meta.env.DEV) (window as unknown as Record<string, unknown>).__ly = { app, addBlob, addText, updateState };
</script>

<svelte:window onkeydown={onKey} onpaste={onPaste} />

<div class="app" class:full={app.fullscreen}>
  {#if !app.fullscreen}
    <TitleBar onAdd={pickFiles} {timerText} {timerState} onTimer={toggleTimer} bpm={metBpm} metroRunning={metRunning}
      layoutRects={() => wall.rects()} />
  {/if}
  <main>
    <Wall bind:this={wall} onAdd={pickFiles} />
    {#if app.panel}
      <aside class="drawer" transition:fly={{ x: 40, duration: 240, easing: cubicOut }}>
        <header>
          {#key app.panel}<b in:fade={{ duration: 160 }}>{TITLES[app.panel]}</b>{/key}
          <button class="ib" onclick={() => (app.panel = null)} aria-label="Fechar painel"><Icon name="x" size={14} /></button>
        </header>
        {#key app.panel}
        <div class="content" in:fly={{ y: 6, duration: 200, easing: cubicOut }}>
          {#if app.panel === 'metro'}
            <MetronomePanel {met} tick={metTick} />
          {:else if app.panel === 'presets'}
            <PresetsPanel />
          {:else if app.panel === 'room'}
            <RoomPanel />
          {:else}
            <SettingsPanel updateStatus={updateState.text} onCheckUpdate={() => checkUpdate(true)} />
          {/if}
        </div>
        {/key}
      </aside>
    {/if}
  </main>
  {#if dropping}
    <div class="drop"><div><span>Solte para adicionar à parede</span></div></div>
  {/if}
  {#if updateState.available}
    {@const nt = parseNotes(updateState.notes || '')}
    <div class="upd" transition:fly={{ y: 10, duration: 220, easing: cubicOut }}>
      <div class="uh">
        <span class="udot"></span>
        <b>LY(wall) {updateState.available} <small>· {updateState.busy ? 'baixando' : 'pronta para instalar'}</small></b>
        {#if !updateState.busy}<button class="ib" onclick={() => (updateState.available = '')} aria-label="Fechar"><Icon name="x" size={14} /></button>{/if}
      </div>
      {#if nt.news.length || nt.fixes.length || nt.other}
        <div class="ubody">
          {#if nt.other}<p class="uother">{nt.other}</p>{/if}
          {#if nt.news.length}
            <section><div class="utag new"><Icon name="sparkle" size={12} />Novidades</div>
              <ul>{#each nt.news as n}<li><span class="ub new"></span>{n}</li>{/each}</ul></section>
          {/if}
          {#if nt.fixes.length}
            <section><div class="utag fix"><Icon name="check" size={12} />Correções</div>
              <ul>{#each nt.fixes as n}<li><span class="ub fix"><Icon name="check" size={11} /></span>{n}</li>{/each}</ul></section>
          {/if}
        </div>
      {/if}
      <div class="uf">
        {#if updateState.busy}
          <div class="ubar"><i style="width:{updateState.pct}%"></i></div><span class="pct">{updateState.pct}%</span>
        {:else}
          <button class="btn" onclick={() => (updateState.available = '')}>Depois</button>
          <button class="btn primary" onclick={installUpdate}>Atualizar e reiniciar</button>
        {/if}
      </div>
    </div>
  {/if}
  {#each room.offers as o (o.id)}
    <div class="offer" transition:fly={{ y: 10, duration: 220, easing: cubicOut }}>
      <Icon name="users" size={16} />
      <div><b>{o.by} salvou um preset</b><small>"{o.name}" · salvar a mesma parede com você?</small></div>
      <button class="btn primary" onclick={() => acceptOffer(o.id)}>Salvar também</button>
      <button class="ib" onclick={() => dismissOffer(o.id)} aria-label="Agora não"><Icon name="x" size={14} /></button>
    </div>
  {/each}
  <Notices />
</div>

<style>
  .app { display: flex; flex-direction: column; height: 100%; }
  main { flex: 1; display: flex; min-height: 0; position: relative; }
  /* a gaveta abre por cima da parede (não muda o tamanho dela nem o layout da sala) */
  .drawer { position: absolute; top: 0; right: 0; bottom: 0; z-index: 50; width: 320px; display: flex; flex-direction: column; background: var(--panel); border-left: 1px solid var(--line); box-shadow: -12px 0 32px rgba(0, 0, 0, 0.45); }
  @keyframes din { from { opacity: 0; transform: translateX(12px); } }
  .drawer header { display: flex; align-items: center; justify-content: space-between; padding: 10px 10px 10px 14px; border-bottom: 1px solid var(--line); }
  .drawer header b { font-size: 13px; }
  .content { flex: 1; overflow: auto; padding: 14px; }
  .ib { width: 28px; height: 28px; border: 0; background: none; color: var(--text-2); border-radius: 6px; display: inline-flex; align-items: center; justify-content: center; }
  .ib:hover { background: var(--hover); color: var(--text); }
  .drop { position: fixed; inset: var(--bar-h) 0 0 0; display: flex; align-items: center; justify-content: center; background: rgba(14, 16, 19, 0.7); z-index: 800; pointer-events: none; }
  .drop { padding: 10px; }
  .drop div {
    width: 100%; height: 100%; display: flex; align-items: center; justify-content: center; border: 2px dashed var(--accent); border-radius: 14px;
    font-size: 22px; font-weight: 500; background: rgba(203, 189, 239, 0.08);
  }
  .drop span { background: var(--holo-h); -webkit-background-clip: text; background-clip: text; color: transparent; }
  .full .drop { inset: 0; }
  /* balão de atualização: novidades e correções em listas separadas */
  .upd {
    position: fixed; left: 14px; bottom: 14px; z-index: 950; width: min(400px, calc(100vw - 28px)); display: flex; flex-direction: column;
    background: var(--panel); border: 1px solid rgba(203, 189, 239, 0.4); border-radius: 12px; box-shadow: 0 10px 28px rgba(0, 0, 0, 0.45); overflow: hidden;
  }
  .uh { display: flex; align-items: center; gap: 10px; padding: 10px 8px 10px 14px; }
  .udot { width: 8px; height: 8px; border-radius: 50%; background: var(--holo-d); flex: none; }
  .uh b { flex: 1; font-size: 13.5px; font-weight: 600; }
  .uh small { color: var(--text-3); font-weight: 400; font-size: 12px; }
  .ubody { max-height: 240px; overflow: auto; }
  .ubody section, .uother { padding: 8px 14px 6px; border-top: 1px solid var(--line); margin: 0; }
  .uother { color: var(--text-2); font-size: 12.5px; line-height: 1.45; }
  .utag { display: inline-flex; align-items: center; gap: 5px; font-size: 10.5px; letter-spacing: 0.07em; text-transform: uppercase; margin-bottom: 4px; }
  .new { color: var(--accent); }
  .fix { color: #8fdcc0; }
  .ubody ul { margin: 0; padding: 0; list-style: none; }
  .ubody li { display: flex; gap: 8px; font-size: 12.5px; line-height: 1.45; color: var(--text-2); padding: 3px 0; }
  .ub { flex: none; width: 14px; display: inline-flex; justify-content: center; margin-top: 3px; }
  .ub.new::before { content: ''; width: 6px; height: 6px; border-radius: 50%; background: currentColor; margin-top: 2px; }
  .uf { display: flex; align-items: center; justify-content: flex-end; gap: 8px; padding: 10px 12px; border-top: 1px solid var(--line); }
  .ubar { flex: 1; height: 5px; border-radius: 99px; background: rgba(255, 255, 255, 0.08); overflow: hidden; }
  .ubar i { display: block; height: 100%; background: var(--holo-h); transition: width 0.3s; }
  .offer {
    position: fixed; right: 14px; bottom: 14px; z-index: 950; display: flex; align-items: center; gap: 10px; padding: 10px 10px 10px 14px; max-width: 460px;
    background: var(--panel); border: 1px solid rgba(203, 189, 239, 0.45); border-radius: 10px; box-shadow: 0 10px 28px rgba(0, 0, 0, 0.45); color: var(--accent);
  }
  .offer div { display: flex; flex-direction: column; gap: 2px; color: var(--text); min-width: 0; }
  .offer small { color: var(--text-2); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .pct { color: var(--accent); font-variant-numeric: tabular-nums; }
</style>
