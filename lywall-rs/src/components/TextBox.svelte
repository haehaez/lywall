<script lang="ts">
  // Caixa de texto sobre a parede: texto com efeito, movimento, partículas e linha minhoca.
  import { onMount } from 'svelte';
  import type { TextTile } from '../lib/types';
  import { clamp, toBox, toRect } from '../lib/layout';
  import { app, bringFront, featOff, record, removeTile, toast } from '../lib/state.svelte';
  import { EFFECT_LABEL, EFFECTS, FONTS, fxVars, PALETTES, SOLIDS, textColors } from '../lib/fx';
  import { applyStyle, styleOf, TEXT_STYLES, type TextStyle } from '../lib/textStyles';
  import Icon from './Icon.svelte';
  import ColorPicker from './ColorPicker.svelte';
  import { fade, fly, scale } from 'svelte/transition';

  let { tile, W, H }: { tile: TextTile; W: number; H: number } = $props();

  let ed: HTMLDivElement;
  let body: HTMLDivElement;
  let focused = $state(false);
  let fontSize = $state(40);
  /** largura calculada do texto; fica no style reativo junto com o tamanho, porque mudar
      a cor reescreve o style inteiro e apagava o que o fit() tinha posto (o texto encolhia) */
  let edW = $state(0);
  const box = $derived(toBox(tile.rect, W, H));
  const sel = $derived(app.selected === tile.id);
  const colors = $derived(textColors(tile.fx, tile.pal, tile.color, tile.color2));
  const fx = $derived(fxVars({ effect: tile.fx, colors, font: tile.font === 'padrao' ? undefined : tile.font }));
  const multi = $derived(tile.fx === 'gradiente' || tile.fx === 'gummy' || tile.fx === 'prism');
  const showLetters = $derived(fx.letters && !focused);
  const wormOn = $derived(!featOff('minhoca'));

  /* texto: só reescreve o conteúdo quando não está digitando (evita pular o cursor) */
  $effect(() => {
    const t = tile.text;
    if (!focused && !showLetters && ed && ed.innerText !== t) ed.textContent = t;
  });
  /* caixa recém-criada (selecionada e vazia) já abre pronta para digitar;
     sem isso as letras viram atalhos (o "T" criava outra caixa) */
  onMount(() => {
    if (app.selected === tile.id && !tile.text && !fx.letters) requestAnimationFrame(() => ed?.focus());
  });
  function onInput() {
    tile.text = (ed.innerText || '').replace(/\n$/, '').slice(0, 2000);
    fit();
  }
  function onPaste(e: ClipboardEvent) {
    e.preventDefault();
    document.execCommand('insertText', false, e.clipboardData?.getData('text') || '');
  }

  /* ajusta o tamanho: o maior que cabe na caixa, até o limite escolhido */
  const FACT: Record<string, number> = { beat: 0.82, breathe: 0.93, sway: 0.95, shake: 0.97 };
  let fitQ = 0;
  function fit() {
    cancelAnimationFrame(fitQ);
    fitQ = requestAnimationFrame(() => {
      if (!ed || !body) return;
      const k = FACT[tile.move] || 1, small = body.clientHeight < 160;
      const aw = Math.max(20, (body.clientWidth - (small ? 16 : 28)) * k), ah = Math.max(14, (body.clientHeight - (small ? 12 : 24)) * k);
      ed.style.width = aw + 'px';
      let lo = 8, hi = tile.max;
      while (lo < hi) {
        const mid = Math.ceil((lo + hi) / 2);
        ed.style.fontSize = mid + 'px';
        if (ed.scrollHeight <= ah && ed.scrollWidth <= aw + 1) lo = mid; else hi = mid - 1;
      }
      ed.style.fontSize = lo + 'px';
      fontSize = lo;
      edW = aw;
    });
  }
  $effect(() => { void [box.w, box.h, tile.max, tile.move, tile.font, tile.fx, showLetters]; fit(); });

  /* mover / redimensionar */
  let drag: { x: number; y: number; b: typeof box; resize: boolean; moved: boolean } | null = null;
  function down(e: PointerEvent, resize = false) {
    if (e.button !== 0) return;
    e.stopPropagation();
    app.selected = tile.id; bringFront(tile.id);
    drag = { x: e.clientX, y: e.clientY, b: { ...box }, resize, moved: false };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  }
  function move(e: PointerEvent) {
    if (!drag) return;
    const inf = app.mode === 'free', k = inf ? app.cam.z || 1 : 1;
    const dx = (e.clientX - drag.x) / k, dy = (e.clientY - drag.y) / k;
    if (!drag.moved && Math.hypot(dx * k, dy * k) < 3) return;
    if (!drag.moved) { record(); drag.moved = true; }
    // parede infinita (Livre): sem bordas; nos outros modos, preso à tela
    const b = drag.resize
      ? { ...drag.b, w: inf ? Math.max(80, drag.b.w + dx) : clamp(drag.b.w + dx, 80, W - drag.b.x), h: inf ? Math.max(40, drag.b.h + dy) : clamp(drag.b.h + dy, 40, H - drag.b.y) }
      : inf ? { ...drag.b, x: drag.b.x + dx, y: drag.b.y + dy } : { ...drag.b, x: clamp(drag.b.x + dx, 0, W - drag.b.w), y: clamp(drag.b.y + dy, 0, H - drag.b.h) };
    tile.rect = toRect(b, W, H, inf);
  }
  const up = () => (drag = null);

  /* partículas (corações/brilhos) */
  const SYM: Record<string, string[]> = { hearts: ['❤', '💗', '💖', '💕'], sparks: ['✦', '✧', '✨'] };
  let parts: { id: number; ch: string; left: number; size: number; dur: number }[] = $state([]);
  let pid = 0;
  $effect(() => {
    if (tile.part === 'none') { parts = []; return; }
    const iv = setInterval(() => {
      if (document.hidden || parts.length > 14) return;
      const list = SYM[tile.part] || SYM.sparks;
      parts.push({ id: pid++, ch: list[Math.floor(Math.random() * list.length)], left: Math.random() * 90, size: 12 + Math.random() * 16, dur: 3 + Math.random() * 2.5 });
    }, 380);
    return () => clearInterval(iv);
  });

  function setLink(v: string) {
    record();
    if (v === 'pick') { app.picking = tile.id; toast('Clique no vídeo ou imagem que a linha vai seguir (Esc cancela)', 4000); return; }
    tile.link = v as TextTile['link'];
    if (v !== 'fix') tile.linkTo = null;
  }
  const chg = (f: () => void) => { record(); f(); };

  /* barra de ferramentas: um menu aberto por vez */
  type Pop = 'style' | 'font' | 'fx' | 'bg' | 'move' | 'worm' | 'size' | null;
  let pop = $state<Pop>(null);
  const tog = (p: Pop) => (pop = pop === p ? null : p);
  $effect(() => { if (!sel) pop = null; });
  /* clicar fora da caixa (parede, vídeo, barra, gaveta) tira a seleção, como o Esc */
  let root: HTMLDivElement;
  function outside(e: PointerEvent) {
    if (app.selected !== tile.id || !root || root.contains(e.target as Node)) return;
    app.selected = null;
    if (document.activeElement === ed) ed.blur();
  }
  /* seletor de cor aberto dentro do menu de efeito */
  let cpick = $state<'color' | 'color2' | null>(null);
  const togPick = (k: 'color' | 'color2') => (cpick = cpick === k ? null : k);
  $effect(() => { if (pop !== 'fx') cpick = null; });
  const famOf = (k: string) => (FONTS[k] ? "'" + FONTS[k].family + "'" : 'inherit');
  const fontShort = (k: string) => (FONTS[k] ? FONTS[k].label.replace(/\s*\(.*\)$/, '') : 'Padrão');
  const curStyle = $derived(styleOf(tile));
  function previewFill(s: TextStyle) {
    const c = textColors(s.fx, s.pal, s.color, s.color2);
    return c.length > 1 ? `background:linear-gradient(135deg,${c.join(',')});-webkit-background-clip:text;background-clip:text;color:transparent` : `color:${c[0]}`;
  }
  const BGS: [TextTile['bg'], string][] = [['none', 'Sem fundo'], ['dark', 'Escuro'], ['glass', 'Vidro'], ['color', 'Cor']];
  const MOVES: [TextTile['move'], string][] = [['beat', 'Batida'], ['shake', 'Vibrar'], ['breathe', 'Respirar'], ['sway', 'Balançar'], ['glow', 'Brilho'], ['none', 'Parado']];
  const PARTS: [TextTile['part'], string][] = [['none', 'Nenhuma'], ['hearts', 'Corações'], ['sparks', 'Brilhos']];
  // a barra (e o menu aberto) vai para baixo da caixa se não couber inteira acima dela,
  // senão fica escondida atrás da barra de título do app
  let toolW = $state(0);
  let toolH = $state(0);
  // parede infinita: a barra é medida na TELA (caixa × zoom + câmera) e desenhada sem o zoom
  const tz = $derived(app.mode === 'free' ? app.cam.z || 1 : 1);
  const sb = $derived(app.mode === 'free'
    ? { x: box.x * tz + app.cam.x, y: box.y * tz + app.cam.y, w: box.w * tz, h: box.h * tz }
    : box);
  const toolsBelow = $derived(sb.y < Math.max(56, toolH) + 26 && H - sb.y - sb.h > sb.y);
  // barra de ferramentas centralizada na caixa, mas sem sair da parede
  const toolLeft = $derived(clamp(sb.w / 2 - toolW / 2, 8 - sb.x, W - 8 - sb.x - toolW) / tz);
</script>

<svelte:window onpointerdown={outside} />

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="tb" bind:this={root} class:sel in:scale={{ start: 0.94, duration: 200 }} out:fade={{ duration: 150 }} style="left:{box.x}px;top:{box.y}px;width:{box.w}px;height:{box.h}px;z-index:{100 + tile.zi}"
  data-text={tile.id}
  onpointerdown={() => { app.selected = tile.id; bringFront(tile.id); }}>
  <div class="body {tile.bg !== 'none' ? 'bg-' + tile.bg : ''}" style="--bgc:{tile.bgColor}" bind:this={body}>
    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <div
      bind:this={ed}
      class="ed {fx.cls} {tile.move !== 'none' && !focused ? 'mv-' + tile.move : ''}"
      style="{fx.style};font-size:{fontSize}px{edW ? ';width:' + edW + 'px' : ''}"
      contenteditable={showLetters ? 'false' : 'true'}
      spellcheck="false"
      data-ph="Escreva aqui…"
      oninput={onInput}
      onpaste={onPaste}
      onfocus={() => (focused = true)}
      onblur={() => (focused = false)}
      ondblclick={() => { if (showLetters) { focused = true; queueMicrotask(() => { ed.textContent = tile.text; ed.focus(); }); } }}
    >{#if showLetters}{#each Array.from(tile.text) as ch, i}{#if ch === '\n'}<br />{:else}<span class="lyfx-l" style="--i:{i};--lc:{colors[i % colors.length]}">{ch}</span>{/if}{/each}{/if}</div>
  </div>
  <div class="fxl" aria-hidden="true">
    {#each parts as p (p.id)}
      <span class="ptl" style="left:{p.left}%;font-size:{p.size}px;animation-duration:{p.dur}s" onanimationend={() => (parts = parts.filter((x) => x.id !== p.id))}>{p.ch}</span>
    {/each}
  </div>

  <button class="grip" onpointerdown={(e) => down(e)} onpointermove={move} onpointerup={up} aria-label="Mover a caixa" title="Mover"><Icon name="grip" size={14} /></button>
  <button class="x" onclick={() => removeTile(tile.id)} aria-label="Remover"><Icon name="x" size={13} /></button>
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div class="rs" onpointerdown={(e) => down(e, true)} onpointermove={move} onpointerup={up}></div>

  {#if sel}
    <!-- barra compacta: um ícone por grupo; cada um abre um menu pequeno -->
    <div class="ctl" class:below={toolsBelow} bind:clientWidth={toolW} bind:clientHeight={toolH} style="left:{toolLeft}px{tz !== 1 ? `;transform:scale(${1 / tz});transform-origin:left ${toolsBelow ? 'top' : 'bottom'}` : ''}" onpointerdown={(e) => e.stopPropagation()}
      in:fly={{ y: toolsBelow ? -4 : 4, duration: 160 }}>
      <div class="bar">
        <button class="tbtn" class:on={pop === 'style'} onclick={() => tog('style')} title="Estilos prontos" aria-label="Estilos prontos"><Icon name="sparkle" size={16} /></button>
        <span class="sep"></span>
        <button class="tbtn font" class:on={pop === 'font'} onclick={() => tog('font')} title="Fonte" style="font-family:{famOf(tile.font)}">{fontShort(tile.font)}</button>
        <button class="tbtn fxb" class:on={pop === 'fx'} onclick={() => tog('fx')} title="Efeito e cores">
          <span class="sw" style="background:{multi ? 'linear-gradient(135deg,' + colors.join(',') + ')' : tile.color}"></span>{EFFECT_LABEL[tile.fx]}
        </button>
        <button class="tbtn" class:on={pop === 'bg' || tile.bg !== 'none'} onclick={() => tog('bg')} title="Fundo da caixa" aria-label="Fundo da caixa"><Icon name="bgbox" size={16} /></button>
        <span class="sep"></span>
        <button class="tbtn" class:on={pop === 'move'} onclick={() => tog('move')} title="Movimento e partículas" aria-label="Movimento"><Icon name="wave" size={16} /></button>
        {#if wormOn}
          <button class="tbtn" class:on={pop === 'worm'} class:dim={tile.link === 'off'} onclick={() => tog('worm')} title="Linha até o vídeo" aria-label="Linha até o vídeo"><Icon name="worm" size={16} /></button>
        {/if}
        <button class="tbtn" class:on={pop === 'size'} onclick={() => tog('size')} title="Tamanho máximo ({fontSize}px agora)" aria-label="Tamanho"><Icon name="size" size={16} /></button>
      </div>

      {#if pop}
        <div class="pop" in:fade={{ duration: 120 }}>
          {#if pop === 'style'}
            <div class="styles">
              {#each TEXT_STYLES as s (s.id)}
                <button class="st" class:cur={curStyle === s.id} onclick={() => chg(() => applyStyle(tile, s))} title={s.label}>
                  <span class="prev {s.bg !== 'none' ? 'bg-' + s.bg : ''}" style="font-family:{famOf(s.font)};--bgc:{s.bgColor};{previewFill(s)}">Aa</span>
                  <small>{s.label}</small>
                </button>
              {/each}
            </div>
          {:else if pop === 'font'}
            <div class="list">
              {#each [['padrao', { label: 'Padrão', family: '' }], ...Object.entries(FONTS)] as [k, f] (k)}
                <button class="row" class:cur={tile.font === k} style="font-family:{famOf(k as string)}" onclick={() => chg(() => (tile.font = k as string))}>{(f as { label: string }).label}</button>
              {/each}
            </div>
          {:else if pop === 'fx'}
            <div class="chips">
              {#each EFFECTS as k}<button class="chip" class:cur={tile.fx === k} onclick={() => chg(() => (tile.fx = k))}>{EFFECT_LABEL[k]}</button>{/each}
            </div>
            {#if multi}
              <div class="lbl">Paleta</div>
              <div class="chips">
                <button class="chip" class:cur={tile.pal === 'custom'} onclick={() => chg(() => (tile.pal = 'custom'))}>As minhas</button>
                {#each PALETTES as p}
                  <button class="pal" class:cur={tile.pal === p.id} title={p.label} aria-label={p.label} onclick={() => chg(() => (tile.pal = p.id))} style="background:linear-gradient(90deg,{p.colors.join(',')})"></button>
                {/each}
              </div>
            {/if}
            {#if !multi || tile.pal === 'custom'}
              <div class="lbl">Cor</div>
              <div class="chips">
                {#each SOLIDS as c}<button class="dot" class:cur={tile.color === c} style="background:{c}" aria-label={c} onclick={() => chg(() => (tile.color = c))}></button>{/each}
                <button class="dot pick" class:open={cpick === 'color'} title="Outra cor" aria-label="Outra cor" onclick={() => togPick('color')}></button>
                {#if multi}<span class="sep"></span><button class="dot pick2" class:open={cpick === 'color2'} title="Segunda cor" aria-label="Segunda cor" style="background:{tile.color2}" onclick={() => togPick('color2')}></button>{/if}
              </div>
              {#if cpick === 'color' || cpick === 'color2'}
                {@const k = cpick}
                <ColorPicker value={tile[k]} onstart={record} onpick={(h) => (tile[k] = h)} />
              {/if}
            {/if}
          {:else if pop === 'bg'}
            <div class="chips">
              {#each BGS as [v, l]}<button class="chip" class:cur={tile.bg === v} onclick={() => chg(() => (tile.bg = v))}>{l}</button>{/each}
            </div>
            {#if tile.bg === 'color'}
              <ColorPicker value={tile.bgColor} onstart={record} onpick={(h) => (tile.bgColor = h)} />
            {/if}
          {:else if pop === 'move'}
            <div class="chips">
              {#each MOVES as [v, l]}<button class="chip" class:cur={tile.move === v} onclick={() => chg(() => (tile.move = v))}>{l}</button>{/each}
            </div>
            <div class="lbl">Partículas</div>
            <div class="chips">
              {#each PARTS as [v, l]}<button class="chip" class:cur={tile.part === v} onclick={() => chg(() => (tile.part = v))}>{l}</button>{/each}
            </div>
          {:else if pop === 'worm'}
            <div class="chips">
              <button class="chip" class:cur={tile.link === 'off'} onclick={() => setLink('off')}>Desligada</button>
              <button class="chip" class:cur={tile.link === 'auto'} onclick={() => setLink('auto')}>Mais próximo</button>
              <button class="chip" class:cur={tile.link === 'fix'} onclick={() => { pop = null; setLink('pick'); }}>{tile.link === 'fix' ? 'Tile escolhido · trocar' : 'Escolher tile…'}</button>
            </div>
            <label class="sw-row"><input type="checkbox" checked={tile.trail === 'on'} onchange={(e) => chg(() => (tile.trail = e.currentTarget.checked ? 'on' : 'off'))} /> Rastro de partículas</label>
          {:else if pop === 'size'}
            <div class="size">
              <input type="range" min="14" max="220" aria-label="Tamanho máximo" value={tile.max}
                oninput={(e) => (tile.max = +e.currentTarget.value)} onpointerdown={() => record()} />
              <span>{fontSize}px</span>
            </div>
            <small class="hint">O texto ocupa a caixa até esse tamanho. Arraste o canto da caixa para crescer.</small>
          {/if}
        </div>
      {/if}
    </div>
  {/if}
</div>

<style>
  .tb { position: absolute; border-radius: 10px; }
  .tb:hover, .tb.sel { outline: 1px dashed rgba(255, 255, 255, 0.28); outline-offset: 2px; }
  .body { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; overflow: hidden; }
  .ed { outline: none; text-align: center; line-height: 1.12; font-weight: 800; cursor: text; user-select: text; min-height: 1em; }
  .ed:empty::before { content: attr(data-ph); color: rgba(255, 255, 255, 0.35); -webkit-text-fill-color: rgba(255, 255, 255, 0.35); }
  .fxl { position: absolute; inset: 0; pointer-events: none; overflow: hidden; }
  .ptl { position: absolute; bottom: -10%; opacity: 0; color: #ff7aa8; animation: floatUp 4s linear forwards; }
  .grip, .x, .rs { opacity: 0; transition: opacity 0.12s; }
  .tb:hover .grip, .tb:hover .x, .tb:hover .rs, .tb.sel .grip, .tb.sel .x, .tb.sel .rs { opacity: 1; }
  .grip, .x { position: absolute; top: -13px; height: 24px; border: 0; border-radius: 7px; background: rgba(12, 13, 16, 0.85); color: #fff; display: flex; align-items: center; justify-content: center; }
  .grip { left: 50%; transform: translateX(-50%); width: 38px; cursor: grab; touch-action: none; }
  .x { right: -10px; width: 24px; border: 1px solid rgba(255, 255, 255, 0.1); }
  .x:hover { background: rgba(224, 64, 64, 0.92); }
  .grip:hover { background: rgba(203, 189, 239, 0.8); }
  .rs { position: absolute; right: -4px; bottom: -4px; width: 14px; height: 14px; cursor: nwse-resize; touch-action: none;
    border-right: 3px solid transparent; border-bottom: 3px solid transparent; border-image: var(--holo-d) 1; }
  /* fundo da caixa */
  .body { border-radius: 12px; transition: background 0.2s; }
  .body.bg-dark { background: rgba(8, 9, 11, 0.72); }
  .body.bg-glass { background: rgba(255, 255, 255, 0.07); backdrop-filter: blur(12px) saturate(1.3); box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.12); }
  .body.bg-color { background: color-mix(in srgb, var(--bgc) 88%, transparent); }

  /* barra compacta */
  /* a barra fica sempre colada na caixa; o menu abre do lado de fora */
  .ctl { position: absolute; bottom: calc(100% + 18px); display: flex; flex-direction: column-reverse; align-items: center; gap: 6px; width: max-content; }
  .ctl.below { bottom: auto; top: calc(100% + 10px); flex-direction: column; }
  .bar, .pop { background: var(--panel); border: 1px solid var(--line-2); border-radius: 11px; box-shadow: 0 12px 32px rgba(0, 0, 0, 0.5); }
  .bar { display: flex; align-items: center; gap: 2px; padding: 4px; }
  .sep { width: 1px; height: 18px; background: var(--line-2); margin: 0 3px; }
  .tbtn { height: 30px; min-width: 30px; padding: 0 7px; border: 1px solid transparent; border-radius: 8px; background: none; color: var(--text-2); display: inline-flex; align-items: center; justify-content: center; gap: 6px; font-size: 12.5px; white-space: nowrap; }
  .tbtn:hover { background: var(--hover); color: var(--text); }
  .tbtn.on { color: var(--text); border-color: rgba(203, 189, 239, 0.55); background: rgba(203, 189, 239, 0.1); }
  .tbtn.dim { opacity: 0.55; }
  .tbtn.font { max-width: 120px; overflow: hidden; text-overflow: ellipsis; font-size: 13.5px; }
  .sw { width: 14px; height: 14px; border-radius: 50%; box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.25); }
  .pop { padding: 10px; width: 280px; display: flex; flex-direction: column; gap: 8px; }
  .lbl { font-size: 11px; color: var(--text-3); text-transform: uppercase; letter-spacing: 0.06em; }
  .chips { display: flex; flex-wrap: wrap; gap: 5px; align-items: center; }
  .chip { height: 26px; padding: 0 10px; border-radius: 99px; border: 1px solid var(--line-2); background: none; color: var(--text-2); font-size: 12px; }
  .chip:hover { color: var(--text); background: var(--hover); }
  .cur.chip, .cur.row, .cur.st { color: var(--text); border-color: var(--accent); background: rgba(203, 189, 239, 0.12); }
  .pal { width: 34px; height: 20px; border-radius: 99px; border: 2px solid transparent; }
  .dot { width: 22px; height: 22px; border-radius: 50%; border: 2px solid transparent; box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.2); position: relative; overflow: hidden; cursor: pointer; }
  .pal.cur, .dot.cur { border-color: #fff; }
  .dot.pick { background: conic-gradient(#ff6b9a, #ffd23d, #3dff7a, #2eaaff, #c01bff, #ff6b9a); }
  .dot.open, .pick2.open { border-color: var(--accent); box-shadow: 0 0 0 2px rgba(203, 189, 239, 0.35); }
  .list { display: flex; flex-direction: column; max-height: 260px; overflow: auto; margin: -4px; }
  .row { text-align: left; padding: 7px 10px; border: 1px solid transparent; border-radius: 7px; background: none; color: var(--text-2); font-size: 15px; }
  .row:hover { background: var(--hover); color: var(--text); }
  .styles { display: grid; grid-template-columns: repeat(4, 1fr); gap: 6px; }
  .st { display: flex; flex-direction: column; align-items: center; gap: 4px; padding: 6px 2px; border: 1px solid var(--line); border-radius: 9px; background: rgba(255, 255, 255, 0.02); }
  .st:hover { background: var(--hover); }
  .st small { font-size: 10.5px; color: var(--text-2); }
  .prev { font-size: 20px; font-weight: 800; line-height: 1; padding: 4px 6px; border-radius: 6px; }
  .prev.bg-dark { background-color: rgba(8, 9, 11, 0.85); }
  .prev.bg-glass { background-color: rgba(255, 255, 255, 0.1); }
  .prev.bg-color { background-color: var(--bgc); }
  .sw-row { display: flex; align-items: center; gap: 7px; font-size: 12.5px; color: var(--text-2); }
  .size { display: flex; align-items: center; gap: 10px; }
  .size input { flex: 1; }
  .size span { font-variant-numeric: tabular-nums; color: var(--text-2); font-size: 12px; min-width: 40px; text-align: right; }
  .hint { color: var(--text-3); font-size: 11px; line-height: 1.4; }
</style>
