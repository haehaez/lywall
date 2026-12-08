<script lang="ts">
  // Barra de título própria: título, comandos, timer/BPM e minimizar/maximizar/fechar.
  // A área vazia arrasta a janela; clique duplo maximiza (data-tauri-drag-region).
  import { getCurrentWindow } from '@tauri-apps/api/window';
  import Icon from './Icon.svelte';
  import { app, addText, featOff, guard, TXT, NUM, setMode, clearWall } from '../lib/state.svelte';
  import { inTauri } from '../lib/api';
  import { room } from '../lib/room/room.svelte';
  import { minimap, toggleMinimap } from '../lib/minimap.svelte';
  import type { LayoutMode } from '../lib/types';

  let { onAdd, timerText, timerState, onTimer, bpm, metroRunning, layoutRects }: {
    onAdd: () => void;
    timerText: string;
    timerState: 'idle' | 'run' | 'over';
    onTimer: () => void;
    bpm: number;
    metroRunning: boolean;
    layoutRects: () => Record<string, { x: number; y: number; w: number; h: number }>;
  } = $props();

  const win = inTauri ? getCurrentWindow() : null;
  let maximized = $state(false);
  let layoutOpen = $state(false);

  $effect(() => {
    if (!win) return;
    let un: (() => void) | undefined;
    win.isMaximized().then((m) => (maximized = m));
    win.onResized(async () => { maximized = await win.isMaximized(); }).then((u) => (un = u));
    return () => un?.();
  });

  const MODES: { id: LayoutMode; label: string; icon: string; hint: string }[] = [
    { id: 'fill', label: 'Preencher', icon: 'layout', hint: 'Ocupa a tela inteira, sem buracos' },
    { id: 'grid', label: 'Grade', icon: 'grid', hint: 'Todos do mesmo tamanho' },
    { id: 'free', label: 'Livre', icon: 'free', hint: 'Você move e redimensiona' },
  ];
  const cur = $derived(MODES.find((m) => m.id === app.mode)!);
  const toggle = (p: typeof app.panel) => (app.panel = app.panel === p ? null : p);
</script>

<svelte:window onclick={(e) => { if (!(e.target as HTMLElement).closest?.('.lay')) layoutOpen = false; }} />

<header class="bar" data-tauri-drag-region>
  <div class="title" data-tauri-drag-region title="LY(wall)"><b class="mark" data-tauri-drag-region>LY</b><span data-tauri-drag-region>(wall)</span></div>

  <nav class="cmds">
    <button class="btn" onclick={onAdd} title="Adicionar vídeos e imagens (também dá para arrastar)"><Icon name="plus" />{TXT('menu.add', 'Mídia')}</button>
    <button class="btn" class:feat-off={featOff('texto')} onclick={() => addText()} title="Caixa de texto sobre a parede"><Icon name="text" />{TXT('menu.addtext', 'Texto')}</button>
    <div class="lay">
      <button class="btn" class:on={layoutOpen} onclick={() => (layoutOpen = !layoutOpen)} title="Como os tiles se organizam">
        <Icon name={cur.icon} />Layout: {cur.label.toLowerCase()}
        <svg width="10" height="10" viewBox="0 0 10 10"><path d="M2 4l3 3 3-3" stroke="currentColor" fill="none" stroke-width="1.4" /></svg>
      </button>
      {#if layoutOpen}
        <div class="menu" role="menu">
          {#each MODES as m}
            <button role="menuitemradio" aria-checked={app.mode === m.id} class:sel={app.mode === m.id}
              onclick={() => { setMode(m.id, layoutRects()); layoutOpen = false; }}>
              <Icon name={m.icon} /><span><b>{m.label}</b><small>{m.hint}</small></span>
            </button>
          {/each}
        </div>
      {/if}
    </div>
    <button class="btn" class:on={app.panel === 'presets'} class:feat-off={featOff('presets')} onclick={() => guard('presets') && toggle('presets')}><Icon name="bookmark" />{TXT('menu.presets', 'Presets')}</button>
    <button class="btn" onclick={clearWall} title="Limpar a parede (Ctrl+Z desfaz)" disabled={!app.tiles.length}><Icon name="clear" />{TXT('menu.clear', 'Limpar')}</button>
  </nav>

  <div class="drag" data-tauri-drag-region></div>

  <div class="chips">
    <button class="chip" class:run={timerState === 'run'} class:over={timerState === 'over'} class:feat-off={featOff('timer')}
      onclick={onTimer} title={timerState === 'idle' ? 'Iniciar o timer da sessão' : 'Parar o timer'}>
      <Icon name="clock" size={14} />{timerText}
    </button>
    <button class="chip" class:run={metroRunning} class:on={app.panel === 'metro'} class:feat-off={featOff('metronomo')}
      onclick={() => guard('metronomo') && toggle('metro')} title="Metrônomo (tecla B inicia/para)">
      <Icon name="metro" size={14} />{metroRunning ? Math.round(bpm) : 'BPM'}
    </button>
    {#if app.mode === 'free'}
      <button class="btn icon" class:on={!minimap.hidden} onclick={toggleMinimap} title={minimap.hidden ? 'Mostrar minimapa' : 'Esconder minimapa'} aria-label="Minimapa">
        <Icon name="map" />
      </button>
    {/if}
    <button class="btn icon roomb" class:on={app.panel === 'room'} class:live={room.status === 'on'} onclick={() => toggle('room')} title="Sala: parede em conjunto com amigos" aria-label="Sala">
      <Icon name="users" />{#if room.unseen}<i class="badge">{room.unseen}</i>{/if}
    </button>
    <button class="btn icon" class:on={app.panel === 'settings'} onclick={() => toggle('settings')} title={TXT('menu.cfg', 'Configurações')} aria-label="Configurações">
      <Icon name="settings" />
    </button>
  </div>

  {#if win}
    <div class="wc">
      <button aria-label="Minimizar" onclick={() => win.minimize()}>&#xE921;</button>
      <button aria-label={maximized ? 'Restaurar' : 'Maximizar'} onclick={() => win.toggleMaximize()}>{@html maximized ? '&#xE923;' : '&#xE922;'}</button>
      <button class="close" aria-label="Fechar" onclick={() => win.close()}>&#xE8BB;</button>
    </div>
  {/if}
</header>

<style>
  .bar {
    height: var(--bar-h); display: flex; align-items: center; gap: 2px; background: var(--bar);
    border-bottom: 1px solid var(--line); padding-left: 12px; position: relative; z-index: 50;
  }
  /* marca LY colorida; "(wall)" desliza para dentro ao passar o mouse */
  .title { display: flex; align-items: baseline; margin-right: 10px; white-space: nowrap; align-self: stretch; padding-top: 6px; }
  .mark {
    font-family: 'Segoe UI', system-ui, sans-serif; font-size: 17px; font-weight: 800; letter-spacing: -0.05em; padding-right: 0.05em; line-height: 1;
    background: var(--holo-d); -webkit-background-clip: text; background-clip: text; color: transparent;
    filter: saturate(1.7); /* pequeno, o pastel parecia branco; realça as cores */
  }
  .title span {
    font-size: 11.5px; font-weight: 500; letter-spacing: 0.04em; color: var(--text-3); margin-left: 3px; max-width: 0; overflow: hidden;
    opacity: 0; transform: translateX(-4px); transition: max-width 0.35s ease, opacity 0.35s ease, transform 0.35s ease;
  }
  .title:hover span { max-width: 48px; opacity: 1; transform: none; }
  .cmds .btn:hover { color: #fff; }
  .cmds .btn:hover :global(svg) { color: var(--accent); }
  .cmds { display: flex; align-items: center; gap: 2px; min-width: 0; }
  .cmds .btn { height: 26px; padding: 0 8px; font-size: 12.5px; color: #cfd3d8; }
  .cmds .btn:disabled { opacity: 0.4; cursor: default; background: none; }
  .drag { flex: 1; align-self: stretch; min-width: 24px; }
  .lay { position: relative; }
  .menu { animation: pop 0.16s var(--ease); transform-origin: top left;
    position: absolute; top: 32px; left: 0; background: var(--panel); border: 1px solid var(--line-2); border-radius: 10px;
    padding: 4px; min-width: 250px; box-shadow: 0 12px 32px rgba(0, 0, 0, 0.5);
  }
  .menu button { display: flex; gap: 10px; align-items: center; width: 100%; padding: 8px 10px; border: 0; background: none; border-radius: 7px; text-align: left; }
  .menu button:hover { background: var(--hover); }
  .menu button.sel { background: rgba(203, 189, 239, 0.14); color: var(--accent); box-shadow: inset 2px 0 0 #d6c6f1; }
  .menu span { display: flex; flex-direction: column; }
  .menu small { color: var(--text-2); font-size: 11.5px; }
  .chips { display: flex; align-items: center; gap: 4px; margin-right: 6px; }
  .chip {
    display: inline-flex; align-items: center; gap: 5px; height: 24px; padding: 0 9px; border-radius: 12px; font-size: 12px;
    background: rgba(255, 255, 255, 0.05); border: 1px solid var(--line); color: var(--text-2); font-variant-numeric: tabular-nums;
  }
  .chip:hover { background: var(--hover); color: var(--text); }
  .chip.run { color: var(--accent); border-color: rgba(203, 189, 239, 0.35); background: rgba(203, 189, 239, 0.1); }
  .chip.over { color: var(--warn); border-color: rgba(255, 180, 84, 0.4); background: rgba(255, 180, 84, 0.1); }
  .chip.on { border-color: var(--line-2); color: var(--text); }
  .chip.feat-off { opacity: 0.45; }
  .btn.icon { width: 30px; height: 26px; padding: 0; justify-content: center; }
  .wc { display: flex; align-self: stretch; }
  .wc button {
    width: 46px; border: 0; background: none; color: var(--text); font-family: 'Segoe Fluent Icons', 'Segoe MDL2 Assets';
    font-size: 10px; display: flex; align-items: center; justify-content: center;
  }
  .wc button:hover { background: rgba(255, 255, 255, 0.08); }
  .wc button.close:hover { background: #c42b1c; color: #fff; }
  @media (max-width: 900px) { .cmds .btn :global(svg) + :global(*) { display: none; } }
  .roomb { position: relative; }
  .roomb.live { color: #4cc38a; }
  .badge { position: absolute; top: 1px; right: 1px; min-width: 14px; height: 14px; border-radius: 7px; background: #ff6b7a; color: #fff; font: 700 9.5px/14px var(--ui-font); font-style: normal; text-align: center; padding: 0 3px; }
  @keyframes pop { from { opacity: 0; transform: translateY(-4px) scale(0.98); } }
</style>
