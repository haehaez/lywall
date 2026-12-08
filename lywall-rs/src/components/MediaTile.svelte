<script lang="ts">
  // Um vídeo/imagem na parede (ou um "arquivo aguardando" de preset).
  // Rodinha = zoom, arrastar = enquadrar, alça ⠿ = mover (livre) ou trocar de lugar (preencher/grade).
  import type { MediaTile, PlaceholderTile, TextTile } from '../lib/types';
  import type { Box } from '../lib/layout';
  import { clamp, toRect } from '../lib/layout';
  import { app, autoFit, fitRect, bringFront, byId, featOff, guard, hasLinks, linkMedia, linkPlaceholder, unlinkMedia, NUM, record, removeTile, swapOrder, toast } from '../lib/state.svelte';
  import { cancelProxy, fileSrc, findInFolder, makeProxy, shrinkImage, log, videoLive } from '../lib/api';
  import { onDestroy } from 'svelte';
  import { open } from '@tauri-apps/plugin-dialog';
  import Icon from './Icon.svelte';
  import ContextMenu from './ContextMenu.svelte';
  import { nameOf, room } from '../lib/room/room.svelte';
  import { MEDIA_EXT } from '../lib/media';
  import { fade, scale } from 'svelte/transition';

  let { tile, box, W, H }: { tile: MediaTile | PlaceholderTile; box: Box; W: number; H: number } = $props();
  /** "aguardando" que é um arquivo vindo da sala (não de preset) */
  const roomFile = $derived(tile.type === 'ph' && tile.id in room.recv ? { got: room.recv[tile.id] } : null);

  let el: HTMLDivElement;
  let video: HTMLVideoElement | undefined = $state();
  let img: HTMLImageElement | undefined = $state();
  let menu: { x: number; y: number } | null = $state(null);
  let hover = $state(false);
  let natural = { w: 0, h: 0 };
  /** vídeo tocando pela conversão ao vivo (MediaSource), ver makeCompat */
  let liveSrc = $state<string | null>(null);
  /** cópia reduzida da imagem (Lanczos via ffmpeg) */
  let shrunk: { w: number; src: string } | null = $state(null);
  const isMedia = $derived(tile.type === 'media');
  const m = $derived(tile as MediaTile);

  /* ---------- carregamento ---------- */
  function onMeta() {
    if (tile.type !== 'media') return;
    const w = video ? video.videoWidth : img?.naturalWidth || 0, h = video ? video.videoHeight : img?.naturalHeight || 0;
    if (!w || !h) return;
    if (!shrunk) natural = { w, h };
    const a = w / h;
    if (Math.abs((tile.asp || 0) - a) > 0.01) tile.asp = a;
    // mídia nova no livre: a caixa ganha o formato dela (não corta nem achata)
    if (autoFit.has(tile.id)) {
      autoFit.delete(tile.id);
      if (app.mode === 'free' && tile.rect) tile.rect = fitRect(tile.rect, a, W, H);
    }
    if (video) { video.playbackRate = tile.rate; video.volume = tile.vol; }
  }
  function onErr() {
    if (tile.type !== 'media' || shrunk) { shrunk = null; return; }
    log('mídia não abriu: ' + tile.name);
    if (tile.kind === 'video') makeCompat();
  }

  $effect(() => { if (video && tile.type === 'media') { video.muted = tile.muted; video.volume = tile.vol; video.playbackRate = tile.rate; } });

  /* ---------- foto grande: pede cópia ~1,5× o tamanho exibido (evita serrilhado) ---------- */
  let shrinkT = 0;
  let shrinkFail = '';
  // parede infinita: o zoom da parede também conta (1×, 1,5× ou 2×; andar não refaz nada)
  const camZ = $derived(app.mode === 'free' ? Math.min(2, Math.max(1, Math.round(app.cam.z * 2) / 2)) : 1);
  $effect(() => {
    if (tile.type !== 'media' || tile.kind === 'video' || !tile.path) return;
    const need = box.w * tile.z * camZ * (window.devicePixelRatio || 1) * 1.5, path = tile.path, cover = Math.max(1, (box.h * (tile.asp || 1)) / box.w);
    clearTimeout(shrinkT);
    shrinkT = window.setTimeout(async () => {
      if (!natural.w) return;
      const want = Math.ceil((need * cover) / 256) * 256;
      if (want >= natural.w * 0.8) { shrunk = null; return; } // quase não reduz: usa o original
      if (shrunk && shrunk.w >= want && shrunk.w <= want * 2) return;
      if (shrinkFail === path + want) return; // já falhou com este tamanho: não insiste a cada minuto
      const r = await shrinkImage(path, Math.min(8192, Math.max(64, want)));
      if (r.ok && r.path) shrunk = { w: want, src: fileSrc(r.path) };
      else shrinkFail = path + want;
    }, 350);
  });

  const src = $derived(tile.type === 'media' ? (liveSrc || (shrunk as { src: string } | null)?.src || (tile as MediaTile).src) : '');

  /* ---------- zoom e enquadramento ---------- */
  function onWheel(e: WheelEvent) {
    if (tile.type !== 'media') return;
    if (e.ctrlKey || e.metaKey) return; // Ctrl + rodinha é o zoom da parede (Wall)
    e.preventDefault();
    const r = el.getBoundingClientRect();
    const z0 = tile.z, z = clamp(Math.round(z0 * (e.deltaY < 0 ? 1.12 : 1 / 1.12) * 100) / 100, 1, 8);
    if (z === z0) return;
    if (z0 === 1 && z > 1) { tile.px = clamp(((e.clientX - r.left) / r.width) * 100, 0, 100); tile.py = clamp(((e.clientY - r.top) / r.height) * 100, 0, 100); }
    tile.z = z;
  }
  let pan: { x: number; y: number; px: number; py: number; moved: boolean } | null = null;
  function onPanDown(e: PointerEvent) {
    if (e.button !== 0 || tile.type !== 'media') return;
    if (app.picking) return pickTarget(e);
    if (app.linking) return linkTarget(e);
    bringFront(tile.id);
    app.selected = tile.id;
    pan = { x: e.clientX, y: e.clientY, px: tile.px, py: tile.py, moved: false };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  }
  function onPanMove(e: PointerEvent) {
    if (!pan || tile.type !== 'media') return;
    const k = app.mode === 'free' ? app.cam.z || 1 : 1;
    const dx = (e.clientX - pan.x) / k, dy = (e.clientY - pan.y) / k;
    if (!pan.moved && Math.hypot(dx * k, dy * k) < 3) return;
    if (!pan.moved) { record(); pan.moved = true; }
    const a = tile.asp || 16 / 9, cw = Math.max(box.w, box.h * a) * tile.z, ch = Math.max(box.h, box.w / a) * tile.z;
    tile.px = clamp(pan.px - (dx / Math.max(1, cw - box.w)) * 100, 0, 100);
    tile.py = clamp(pan.py - (dy / Math.max(1, ch - box.h)) * 100, 0, 100);
  }
  const onPanUp = () => (pan = null);

  /* ---------- mover (livre) / trocar de lugar (preencher e grade) ---------- */
  /** resize: '' = mover; senão os lados puxados ('n', 'se', …) */
  let drag: { x: number; y: number; b: Box; moved: boolean; resize: string } | null = $state(null);
  let ghost = $state<{ x: number; y: number } | null>(null);
  const HANDLES = ['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw'];
  function onGripDown(e: PointerEvent, resize = '') {
    if (e.button !== 0) return;
    e.stopPropagation();
    bringFront(tile.id);
    drag = { x: e.clientX, y: e.clientY, b: { ...box }, moved: false, resize };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  }
  function onGripMove(e: PointerEvent) {
    if (!drag) return;
    const sdx = e.clientX - drag.x, sdy = e.clientY - drag.y;
    if (!drag.moved && Math.hypot(sdx, sdy) < 3) return;
    if (!drag.moved) { if (app.mode === 'free') record(); drag.moved = true; }
    if (app.mode === 'free') {
      // parede infinita: sem bordas, e o movimento acompanha o zoom da parede
      const z = app.cam.z || 1, dx = sdx / z, dy = sdy / z;
      const r = drag.resize, o = drag.b;
      let b: Box;
      if (r) {
        let x0 = o.x, y0 = o.y, x1 = o.x + o.w, y1 = o.y + o.h;
        if (r.includes('e')) x1 = Math.max(x1 + dx, x0 + 60);
        if (r.includes('w')) x0 = Math.min(x0 + dx, x1 - 60);
        if (r.includes('s')) y1 = Math.max(y1 + dy, y0 + 40);
        if (r.includes('n')) y0 = Math.min(y0 + dy, y1 - 40);
        b = { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
      } else b = { ...o, x: o.x + dx, y: o.y + dy };
      tile.rect = toRect(b, W, H, true);
    } else ghost = { x: sdx, y: sdy };
  }
  function onGripUp(e: PointerEvent) {
    if (drag?.moved && app.mode !== 'free') {
      const under = document.elementsFromPoint(e.clientX, e.clientY).map((x) => (x as HTMLElement).closest?.('[data-tile]') as HTMLElement | null)
        .find((x) => x && x.dataset.tile !== tile.id);
      if (under?.dataset.tile) swapOrder(tile.id, under.dataset.tile);
    }
    drag = null; ghost = null;
  }

  /* ---------- escolher alvo da linha minhoca ---------- */
  function pickTarget(e: Event) {
    e.preventDefault(); e.stopPropagation();
    const t = byId(app.picking) as TextTile | null;
    if (t && tile.type === 'media') { record(); t.linkTo = tile.id; t.link = 'fix'; toast('Linha ligada a este tile', 1600); }
    app.picking = null;
  }

  /* ---------- ligar este arquivo a outros com uma linha (fica ligando até Esc ou clique fora) ---------- */
  function linkTarget(e: Event) {
    e.preventDefault(); e.stopPropagation();
    const from = app.linking;
    if (!from || from === tile.id) return;
    const r = linkMedia(from, tile.id);
    toast(r === 'added' ? 'Ligado. Clique em outro ou Esc para terminar.' : r === 'exists' ? 'Esses dois já estão ligados.' : 'Não deu para ligar.', 1800);
  }

  /* ---------- pausar ---------- */
  let paused = $state(false);
  function togglePause() {
    if (!video) return;
    if (video.paused) { video.play().catch(() => {}); paused = false; } else { video.pause(); paused = true; }
  }

  /* ---------- vídeo que o WebView2 não toca (ex.: HEVC/H.265) ----------
     O Rust converte para H.264 e manda os pedaços enquanto converte; o vídeo toca na hora (MediaSource).
     A cópia fica guardada: nas próximas vezes abre direto. */
  let compatTried = false;
  let live: { ms: MediaSource; sb?: SourceBuffer; q: ArrayBuffer[]; done: boolean; evicted: boolean; url: string } | null = null;

  function endLive(cancel: boolean) {
    const L = live;
    if (!L) return;
    live = null;
    if (cancel && !L.done) cancelProxy(tile.id);
    liveSrc = null;
    setTimeout(() => URL.revokeObjectURL(L.url), 1000);
  }
  onDestroy(() => endLive(true));

  async function makeCompat() {
    const t = tile as MediaTile;
    if (compatTried || app.proxyPct[t.id] !== undefined) return;
    compatTried = true;
    if (!t.path) { toast('Este vídeo está num formato que o app não toca (ex.: HEVC).', 4000); return; }
    const ms = new MediaSource();
    const L = { ms, sb: undefined as SourceBuffer | undefined, q: [] as ArrayBuffer[], done: false, evicted: false, url: URL.createObjectURL(ms) };
    const opened = new Promise<void>((r) => ms.addEventListener('sourceopen', () => r(), { once: true }));
    const pump = () => {
      const sb = L.sb;
      if (live !== L || !sb || sb.updating || ms.readyState !== 'open') return;
      if (L.q.length) {
        try { sb.appendBuffer(L.q[0]); L.q.shift(); }
        catch (e) {
          // memória do MediaSource cheia: solta o que já passou (depois troca para a cópia guardada)
          const back = (video?.currentTime || 0) - 10;
          if ((e as DOMException).name === 'QuotaExceededError' && back > 1) { L.evicted = true; sb.remove(0, back); }
          else setTimeout(pump, 500);
        }
        return;
      }
      if (L.done) { try { ms.endOfStream(); } catch { /* já terminou */ } }
    };
    live = L;
    liveSrc = L.url;
    const r = await videoLive(t.id, t.path, async (audio) => {
      await opened;
      if (live !== L) return;
      L.sb = ms.addSourceBuffer('video/mp4; codecs="avc1.640029' + (audio ? ', mp4a.40.2' : '') + '"');
      L.sb.addEventListener('updateend', pump);
      pump();
    }, (b) => { L.q.push(b); pump(); });
    if (live !== L) return; // o tile saiu da parede
    L.done = true;
    if (r.ok && r.path) {
      t.src = fileSrc(r.path);
      // já estava guardada, ou o MediaSource teve que soltar o começo: usa a cópia em disco
      if (r.cached || L.evicted) endLive(false); else pump();
    } else {
      endLive(false);
      if (!r.cancelled) toast(r.error || 'Não foi possível tocar este vídeo.', 4000);
    }
  }

  /* ---------- cópia leve de vídeo ---------- */
  let qTarget = $state(0);
  async function setQuality(h: number) {
    if (tile.type !== 'media' || !tile.path || !guard('qualidade')) return;
    const t = tile;
    if (h === 0) { record(); t.quality = 0; t.src = fileSrc(t.path!); return; }
    app.proxyPct[t.id] = 0;
    qTarget = h;
    toast('Criando cópia ' + h + 'p…', 1800);
    const r = await makeProxy(t.id, t.path!, h);
    delete app.proxyPct[t.id];
    if (r.ok && r.same) { toast('Este vídeo já é menor que ' + h + 'p.'); return; }
    if (r.ok && r.path) {
      const time = video?.currentTime || 0;
      t.quality = h; t.src = fileSrc(r.path);
      queueMicrotask(() => { if (video) video.currentTime = time; });
      toast('Qualidade ' + h + 'p' + (r.encoder ? ' (' + r.encoder + ')' : '') + '.');
    } else if (!r.cancelled) toast(r.error || 'Não foi possível criar a cópia.', 4000);
  }

  /* ---------- arquivo aguardando ---------- */
  async function pickFile() {
    if (tile.type !== 'ph') return;
    const p = await open({ multiple: false, title: 'Onde está ' + tile.name + '?', filters: [{ name: 'Mídia', extensions: MEDIA_EXT }] });
    if (typeof p === 'string') { record(); linkPlaceholder(tile, p); }
  }
  async function searchFolder() {
    const d = await open({ directory: true, title: 'Pasta com os arquivos do preset' });
    if (typeof d !== 'string') return;
    const phs = app.tiles.filter((t): t is PlaceholderTile => t.type === 'ph');
    const found = await findInFolder(d, phs.map((t) => t.name));
    record();
    let n = 0;
    for (const p of phs) { const f = found[p.name.toLowerCase()]; if (f) { linkPlaceholder(p, f); n++; } }
    toast(n ? n + ' de ' + phs.length + ' arquivo(s) encontrado(s) na pasta.' : 'Nenhum arquivo da pasta corresponde ao preset.', 3500);
  }

  const zoomBy = (k: number) => { if (tile.type === 'media') { record(); tile.z = clamp(Math.round(tile.z * k * 100) / 100, 1, 8); } };
  const resetView = () => { if (tile.type === 'media') { record(); tile.z = 1; tile.px = 50; tile.py = 50; } };
  function toggleMute() {
    if (tile.type !== 'media') return;
    tile.muted = !tile.muted;
    if (!tile.muted && tile.vol === 0) tile.vol = NUM('volDefault', 35) / 100;
  }

  const menuItems = $derived.by(() => {
    if (tile.type !== 'media') return [{ label: 'Remover', icon: 'trash', danger: true, run: () => removeTile(tile.id) }];
    const t = tile;
    const items: { label: string; icon?: string; run?: () => void; checked?: boolean; sub?: { label: string; run: () => void; checked?: boolean }[]; danger?: boolean; sep?: boolean }[] = [
      { label: 'Centralizar e zerar zoom', icon: 'expand', run: resetView },
    ];
    if (t.kind === 'video') {
      items.push({ label: paused ? 'Continuar' : 'Pausar', icon: paused ? 'play' : 'pause', run: togglePause });
      items.push({ label: t.muted ? 'Ligar som' : 'Tirar som', icon: t.muted ? 'volume' : 'mute', run: toggleMute });
      items.push({ label: 'Velocidade', sub: [0.5, 0.75, 1, 1.25, 1.5, 2].map((r) => ({ label: r + '×', checked: t.rate === r, run: () => { record(); t.rate = r; } })) });
      if (t.path && !featOff('qualidade')) items.push({ label: 'Qualidade', sub: [0, 1080, 720, 480, 360].map((h) => ({ label: h ? h + 'p' : 'Original', checked: t.quality === h, run: () => setQuality(h) })) });
    }
    if (app.mode === 'free') items.push({ label: 'Trazer para frente', run: () => bringFront(t.id) });
    if (!featOff('minhoca')) {
      items.push({ label: 'Ligar a outro arquivo…', icon: 'worm', run: () => { app.linking = t.id; toast('Clique nos arquivos que quer ligar a este (Esc ou clique fora termina)', 4000); } });
      if (hasLinks(t.id)) items.push({ label: 'Desligar linhas', icon: 'x', run: () => unlinkMedia(t.id) });
    }
    items.push({ sep: true, label: '' }, { label: 'Remover', icon: 'trash', danger: true, run: () => removeTile(t.id) });
    return items;
  });

  const objStyle = $derived(tile.type === 'media'
    // sem zoom do tile (z = 1) não aplica transform: um transform (ainda mais com transition) vira camada própria
    // e, dentro da parede infinita (que também usa scale), o Chromium fica com a rasterização velha/borrada até o hover repintar
    ? `object-position:${tile.px}% ${tile.py}%` + (tile.z !== 1 ? `;transform:scale(${tile.z});transform-origin:${tile.px}% ${tile.py}%` : '')
    : '');
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div
  bind:this={el}
  class="tile"
  class:ph={tile.type === 'ph'}
  class:sel={app.selected === tile.id}
  class:free={app.mode === 'free'}
  class:moving={!!drag?.moved}
  class:dragging={!!ghost}
  class:remote={!!room.moving[tile.id]}
  class:target={(!!app.picking || (!!app.linking && app.linking !== tile.id)) && isMedia}
  class:linksrc={app.linking === tile.id}
  data-tile={tile.id}
  in:scale={{ start: 0.94, duration: 220 }} out:fade={{ duration: 160 }}
  style="left:{box.x}px;top:{box.y}px;width:{box.w}px;height:{box.h}px;z-index:{app.mode === 'free' ? tile.zi : 1};{ghost ? `transform:translate(${ghost.x}px,${ghost.y}px)` : ''}"
  onpointerenter={() => (hover = true)}
  onpointerleave={() => (hover = false)}
  oncontextmenu={(e) => { e.preventDefault(); menu = { x: e.clientX, y: e.clientY }; }}
>
  {#if tile.type === 'media'}
    <div class="media" onwheel={onWheel} onpointerdown={onPanDown} onpointermove={onPanMove} onpointerup={onPanUp} onpointercancel={onPanUp}
      ondblclick={resetView}>
      {#if tile.kind === 'video'}
        <!-- svelte-ignore a11y_media_has_caption -->
        <video bind:this={video} {src} autoplay loop playsinline muted={tile.muted} style={objStyle} onloadedmetadata={onMeta} onerror={onErr} draggable="false"></video>
      {:else}
        <img bind:this={img} {src} alt={tile.name} style={objStyle} onload={onMeta} onerror={onErr} draggable="false" />
      {/if}
    </div>
    {#if m.kind === 'video' && !app.picking}
      <button class="pz" class:show={hover || paused} onclick={togglePause} onpointerdown={(e) => e.stopPropagation()}
        aria-label={paused ? 'Continuar' : 'Pausar'} title={paused ? 'Continuar' : 'Pausar'}><Icon name={paused ? 'play' : 'pause'} size={12} weight={2.6} /></button>
    {/if}
    {#if app.proxyPct[tile.id] !== undefined}
      <div class="qchip busy" class:vid={m.kind === 'video'} onpointerdown={(e) => e.stopPropagation()}>
        <span>{qTarget ? qTarget + 'p' : 'Convertendo'} · {Math.round(app.proxyPct[tile.id])}%</span>
        <button onclick={() => cancelProxy(tile.id)} aria-label="Cancelar conversão" title="Cancelar"><Icon name="x" size={10} weight={3} /></button>
      </div>
    {:else if m.quality && hover}
      <div class="qchip" class:vid={m.kind === 'video'} transition:fade={{ duration: 120 }}><span>{m.quality}p</span></div>
    {/if}
    {#if hover && !app.picking}
      <div class="tools" onpointerdown={(e) => e.stopPropagation()}>
        {#if m.kind === 'video'}
          <button class="ib" onclick={toggleMute} aria-label={m.muted ? 'Ligar som' : 'Tirar som'}><Icon name={m.muted ? 'mute' : 'volume'} size={16} weight={2.3} /></button>
          {#if !m.muted}
            <input type="range" min="0" max="1" step="0.01" bind:value={m.vol} aria-label="Volume" />
          {/if}
        {/if}
        <span class="sp"></span>
        <span class="zg">
          <button class="ib" onclick={() => zoomBy(1 / 1.25)} aria-label="Diminuir zoom" title="Diminuir zoom"><Icon name="minus" size={15} weight={2.6} /></button>
          <span class="z">{Math.round(m.z * 100)}%</span>
          <button class="ib" onclick={() => zoomBy(1.25)} aria-label="Aumentar zoom" title="Aumentar zoom"><Icon name="plus" size={15} weight={2.6} /></button>
        </span>
      </div>
    {/if}
  {:else if roomFile}
    <!-- arquivo vindo de alguém da sala: não é para escolher nada, só esperar -->
    <div class="phbody">
      <Icon name="users" size={24} />
      <span>{roomFile.got ? 'Recebendo de ' + nameOf(roomFile.got.from) : 'Esperando o arquivo da sala'}</span>
      <b title={tile.name}>{tile.name}</b>
      <div class="bar" role="progressbar" aria-valuenow={roomFile.got?.pct ?? 0}><i style="width:{roomFile.got?.pct ?? 0}%" class:idle={!roomFile.got}></i></div>
      <small>{roomFile.got ? roomFile.got.pct + '%' : 'O envio começa sozinho.'}</small>
    </div>
  {:else}
    <div class="phbody">
      <Icon name="film" size={26} />
      <span>Arquivo aguardando</span>
      <b title={tile.name}>{tile.name}</b>
      <div class="row">
        <button class="btn solid" onclick={pickFile}>Escolher arquivo</button>
        <button class="btn solid" onclick={searchFolder}><Icon name="folder" />Procurar na pasta</button>
      </div>
      <small>Ou solte o arquivo em qualquer lugar da parede.</small>
    </div>
  {/if}

  {#if hover && !app.picking}
    <button class="grip" onpointerdown={(e) => onGripDown(e)} onpointermove={onGripMove} onpointerup={onGripUp}
      title={app.mode === 'free' ? 'Mover' : 'Arraste para trocar de lugar'} aria-label="Mover"><Icon name="grip" size={16} weight={2.4} /></button>
    <button class="x" onclick={() => removeTile(tile.id)} aria-label="Remover" title="Remover"><Icon name="x" size={13} weight={2.8} /></button>
  {/if}
  {#if app.mode === 'free' && !app.picking && (hover || drag?.resize)}
    {#each HANDLES as d (d)}
      <!-- svelte-ignore a11y_no_static_element_interactions -->
      <div class="hd {d}" class:on={drag?.resize === d} onpointerdown={(e) => onGripDown(e, d)} onpointermove={onGripMove} onpointerup={onGripUp}></div>
    {/each}
  {/if}
</div>

{#if menu}
  <ContextMenu x={menu.x} y={menu.y} items={menuItems} onClose={() => (menu = null)} />
{/if}

<style>
  .tile { position: absolute; border-radius: 6px; overflow: hidden; background: #08090b; transition: left 0.34s var(--ease), top 0.34s var(--ease), width 0.34s var(--ease), height 0.34s var(--ease), box-shadow 0.15s; }
  /* no livre, só segue o mouse sem atraso enquanto arrasta */
  .tile.free.moving { transition: box-shadow 0.15s; }
  /* movido por outra pessoa na sala: segue as posições (30 por segundo) com uma animação curta */
  .tile.remote { transition: left 0.05s linear, top 0.05s linear, width 0.05s linear, height 0.05s linear; }
  .tile.dragging { transition: none; opacity: 0.85; z-index: 40 !important; box-shadow: 0 10px 30px rgba(0, 0, 0, 0.6); }
  .tile.sel { box-shadow: inset 0 0 0 1px rgba(203, 189, 239, 0.35); }
  .tile.target:hover { cursor: crosshair; }
  .tile.linksrc { box-shadow: 0 0 0 2px rgba(203, 189, 239, 0.9); }
  .tile.target:hover::before { content: ''; position: absolute; inset: 0; z-index: 6; border: 3px solid transparent; border-image: var(--holo-d) 1; pointer-events: none; }
  .media { position: absolute; inset: 0; overflow: hidden; cursor: grab; touch-action: none; }
  .media:active { cursor: grabbing; }
  video, img { width: 100%; height: 100%; object-fit: cover; display: block; pointer-events: none; }
  video:not([style*="transform"]), img:not([style*="transform"]) { transition: none; }
  video[style*="transform"], img[style*="transform"] { transition: transform 0.08s linear; }
  .tools {
    position: absolute; left: 8px; right: 8px; bottom: 8px; display: flex; align-items: center; gap: 2px; padding: 3px 4px;
    background: rgba(14, 16, 20, 0.8); backdrop-filter: blur(8px); border: 1px solid rgba(255, 255, 255, 0.08); border-radius: 12px; color: #fff;
  }
  .tools .sp { flex: 1; }
  .tools input[type='range'] { width: 80px; }
  .z { font-size: 12px; font-weight: 500; min-width: 40px; text-align: center; font-variant-numeric: tabular-nums; color: #d6d8de; }
  /* grupo do zoom */
  .zg { display: flex; align-items: center; gap: 2px; padding-left: 6px; border-left: 1px solid rgba(255, 255, 255, 0.14); }
  .ib { width: 28px; height: 26px; display: inline-flex; align-items: center; justify-content: center; border: 0; background: none; border-radius: 6px; color: #fff; }
  .ib:hover { background: rgba(255, 255, 255, 0.12); }
  .grip, .x {
    position: absolute; top: 8px; height: 26px; border: 0; border-radius: 7px; background: rgba(12, 13, 16, 0.7);
    color: #fff; display: flex; align-items: center; justify-content: center; backdrop-filter: blur(8px);
  }
  .grip { left: 50%; transform: translateX(-50%); width: 44px; border-radius: 13px; cursor: grab; touch-action: none; border: 1px solid rgba(255, 255, 255, 0.1); transition: background 0.15s; }
  .grip:hover, .tile.dragging .grip { background: rgba(203, 189, 239, 0.8); }
  .grip:active { cursor: grabbing; }
  .x { right: 8px; width: 26px; border-radius: 50%; border: 1px solid rgba(255, 255, 255, 0.1); }
  .x:hover { background: rgba(224, 64, 64, 0.92); }
  .tile::after { content: ''; position: absolute; inset: 0; border-radius: inherit; box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.18); opacity: 0; transition: opacity 0.2s; pointer-events: none; }
  .tile:hover::after { opacity: 1; }
  /* alças de redimensionar (modo livre) com o degradê da logo */
  .hd { position: absolute; z-index: 4; touch-action: none; }
  .hd::after { content: ''; position: absolute; opacity: 0; transition: opacity 0.15s; background: var(--holo-v); border-radius: 3px; pointer-events: none; }
  .hd:hover::after, .hd.on::after { opacity: 1; }
  .hd.n { top: 0; left: 14px; right: 14px; height: 8px; cursor: ns-resize; }
  .hd.s { bottom: 0; left: 14px; right: 14px; height: 8px; cursor: ns-resize; }
  .hd.e { right: 0; top: 14px; bottom: 14px; width: 8px; cursor: ew-resize; }
  .hd.w { left: 0; top: 14px; bottom: 14px; width: 8px; cursor: ew-resize; }
  .hd.n::after { left: 0; right: 0; top: 0; height: 3px; background: var(--holo-h); }
  .hd.s::after { left: 0; right: 0; bottom: 0; height: 3px; background: var(--holo-h); }
  .hd.e::after { top: 0; bottom: 0; right: 0; width: 3px; }
  .hd.w::after { top: 0; bottom: 0; left: 0; width: 3px; }
  .hd.ne, .hd.nw, .hd.se, .hd.sw { width: 16px; height: 16px; }
  .hd.ne { top: 0; right: 0; cursor: nesw-resize; } .hd.sw { bottom: 0; left: 0; cursor: nesw-resize; }
  .hd.nw { top: 0; left: 0; cursor: nwse-resize; } .hd.se { bottom: 0; right: 0; cursor: nwse-resize; }
  .hd.ne::after, .hd.nw::after, .hd.se::after, .hd.sw::after { width: 14px; height: 14px; background: none; box-shadow: none; border-image: var(--holo-d) 1; }
  .hd.ne::after { top: 0; right: 0; border-top: 3px solid transparent; border-right: 3px solid transparent; }
  .hd.nw::after { top: 0; left: 0; border-top: 3px solid transparent; border-left: 3px solid transparent; }
  .hd.se::after { bottom: 0; right: 0; border-bottom: 3px solid transparent; border-right: 3px solid transparent; }
  .hd.sw::after { bottom: 0; left: 0; border-bottom: 3px solid transparent; border-left: 3px solid transparent; }
  /* pausa e chip de qualidade compactos */
  .pz { position: absolute; top: 8px; left: 8px; z-index: 5; width: 26px; height: 26px; padding: 0; display: flex; align-items: center; justify-content: center; border-radius: 50%; border: 1px solid rgba(255, 255, 255, 0.1); background: rgba(14, 16, 20, 0.7); color: #fff; backdrop-filter: blur(8px); opacity: 0; pointer-events: none; transition: opacity 0.2s, border-color 0.15s; }
  .pz.show { opacity: 1; pointer-events: auto; }
  .pz:hover { border-color: rgba(203, 189, 239, 0.8); }
  .qchip { position: absolute; top: 8px; left: 8px; z-index: 5; height: 26px; display: flex; align-items: center; gap: 4px; padding: 0 4px 0 10px; border-radius: 13px; background: rgba(14, 16, 20, 0.7); backdrop-filter: blur(8px); color: #fff; font-size: 11px; font-variant-numeric: tabular-nums; }
  .qchip:not(.busy) { padding-right: 10px; pointer-events: none; }
  .qchip.vid { left: 40px; }
  .qchip button { width: 18px; height: 18px; border: 0; border-radius: 50%; background: none; color: var(--text-2); display: grid; place-items: center; padding: 0; }
  .qchip button:hover { background: rgba(255, 255, 255, 0.14); color: #fff; }
  .ph { background: repeating-linear-gradient(45deg, #121418, #121418 10px, #14171b 10px, #14171b 20px); outline: 1px dashed var(--line-2); outline-offset: -1px; }
  .phbody { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 6px; padding: 12px; text-align: center; color: var(--text-2); }
  .phbody b { color: var(--text); max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; user-select: text; }
  .phbody .row { display: flex; gap: 6px; flex-wrap: wrap; justify-content: center; margin-top: 4px; }
  .phbody small { color: var(--text-3); }
  .phbody .bar { width: min(220px, 80%); height: 5px; border-radius: 99px; background: rgba(255, 255, 255, 0.08); overflow: hidden; margin-top: 4px; }
  .phbody .bar i { display: block; height: 100%; background: var(--holo-h); border-radius: 99px; transition: width 0.3s; }
  .phbody .bar i.idle { width: 30% !important; animation: slide 1.2s ease-in-out infinite; }
  @keyframes slide { from { transform: translateX(-100%); } to { transform: translateX(340%); } }
</style>
