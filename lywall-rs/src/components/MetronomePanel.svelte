<script lang="ts">
  // Painel do metrônomo (fica na gaveta lateral).
  import { clamp, fmt, MET_DEF, MET_HINT, MET_MODE, type Metronome, type MetMode, type MetParams } from '../lib/metronome';
  import { storeSet } from '../lib/api';
  import { toast } from '../lib/state.svelte';

  let { met, tick }: { met: Metronome; tick: number } = $props();

  // o metrônomo é o mesmo objeto durante toda a vida do painel
  // svelte-ignore state_referenced_locally
  let p = $state<MetParams>({ ...met.p });
  // svelte-ignore state_referenced_locally
  let songInfo = $state(met.song ? songLine() : '');
  let fileInput: HTMLInputElement | undefined = $state();
  let cv: HTMLCanvasElement;
  const status = $derived((void tick, met.status()));
  const running = $derived((void tick, met.running));

  function songLine() { const s = met.song!; return s.name.slice(0, 34) + ' · ~' + Math.round(s.bpm) + ' BPM · ' + s.beats.length + ' batidas'; }

  const PROG = ['bpm', 'lo', 'hi', 'ramp', 'per', 'lv', 'dmin', 'dmax', 'base', 'peak', 'pkmin', 'pkmax', 'gmin', 'gmax', 'total'];
  function changed(k: keyof MetParams) {
    met.p = { ...$state.snapshot(p) };
    storeSet('metro', met.p);
    if (!met.running) return;
    if (k === 'mode') { const e = met.start(); if (e) { met.stop(); toast(e); } return; }
    if (k === 'songVol') { met.setSongVol(p.songVol); return; }
    if (p.mode !== 'song' && PROG.includes(k)) met.restartProgram();
  }
  function setNum(k: keyof MetParams, v: string, lo: number, hi: number) {
    const n = Number(v);
    (p as unknown as Record<string, number>)[k] = Number.isFinite(n) && v !== '' ? clamp(n, lo, hi) : (MET_DEF[k] as number);
    changed(k);
  }
  function go() {
    if (met.running) { met.stop(); return; }
    const e = met.start();
    if (e) toast(e);
  }
  const taps: number[] = [];
  function tap() {
    const n = performance.now();
    if (taps.length && n - taps[taps.length - 1] > 2500) taps.length = 0;
    taps.push(n); if (taps.length > 8) taps.shift();
    if (taps.length >= 3) { const d = (taps[taps.length - 1] - taps[0]) / (taps.length - 1); p.bpm = Math.round(clamp(60000 / d, 20, 480)); changed('bpm'); }
  }
  async function pickSong(e: Event) {
    const f = (e.currentTarget as HTMLInputElement).files?.[0];
    if (!f) return;
    songInfo = 'Lendo o arquivo…';
    const err = await met.loadSong(f, (x) => (songInfo = 'Analisando as batidas… ' + Math.round(x * 100) + '%'));
    songInfo = err || songLine();
    if (err) toast(err);
  }

  /* visualizador */
  $effect(() => {
    let raf = 0;
    const draw = () => {
      raf = requestAnimationFrame(draw);
      if (!cv) return;
      const dpr = devicePixelRatio || 1, Wd = cv.clientWidth, Hd = cv.clientHeight;
      if (cv.width !== Math.round(Wd * dpr)) { cv.width = Wd * dpr; cv.height = Hd * dpr; }
      const c = cv.getContext('2d')!;
      c.setTransform(dpr, 0, 0, dpr, 0, 0);
      c.clearRect(0, 0, Wd, Hd);
      if (!met.running || p.view === 'off') {
        c.fillStyle = '#6b7178'; c.font = '12px system-ui'; c.textAlign = 'center';
        c.fillText(met.running ? 'Visualizador desligado' : 'Parado', Wd / 2, Hd / 2 + 4);
        return;
      }
      const now = met.now(), bpm = met.curBpm(now), song = met.songPos();
      const area = song ? Hd - 24 : Hd;
      let lastBeat = null;
      for (const it of met.queue) { if (it.t <= now) lastBeat = it; else break; }
      const age = lastBeat ? now - lastBeat.t : 9;
      if (met.isPeak()) { c.textAlign = 'right'; c.font = '700 11px system-ui'; c.fillStyle = '#f472b6'; c.fillText('PICO', Wd - 10, 16); }
      if (p.view === 'pulso') {
        const cx = Wd / 2, cy = area / 2, k = Math.max(0, 1 - age / 0.3);
        c.beginPath(); c.arc(cx, cy, 26 + 18 * k, 0, 6.2832);
        c.fillStyle = `rgba(${lastBeat?.accent ? '244,114,182' : '138,180,248'},${0.18 + 0.5 * k})`; c.fill();
        c.fillStyle = '#e8eaed'; c.font = '700 22px system-ui'; c.textAlign = 'center'; c.textBaseline = 'middle';
        c.fillText(String(Math.round(bpm)), cx, cy); c.textBaseline = 'alphabetic';
      } else {
        const X0 = 30, Y = Math.round(area * 0.55), look = 2.4, speed = (Wd - X0 - 10) / look;
        c.strokeStyle = 'rgba(255,255,255,.10)'; c.lineWidth = 2; c.beginPath(); c.moveTo(0, Y); c.lineTo(Wd, Y); c.stroke();
        let pulse = 0;
        for (const it of met.queue) { const a = now - it.t; if (a >= 0 && a < 0.18) pulse = Math.max(pulse, 1 - a / 0.18); }
        c.lineWidth = 3; c.strokeStyle = `rgba(255,255,255,${0.3 + 0.55 * pulse})`; c.beginPath(); c.arc(X0, Y, 14 + 5 * pulse, 0, 6.2832); c.stroke();
        for (const it of met.queue) {
          const dt = it.t - now; if (dt < -0.25 || dt > look) continue;
          const x = X0 + dt * speed, r = it.accent ? 10 : 7, fade = dt < 0 ? Math.max(0, 1 + dt / 0.25) : Math.min(1, (look - dt) / 0.3);
          c.globalAlpha = fade; c.fillStyle = it.accent ? '#f472b6' : '#cbbdef';
          c.beginPath(); c.arc(x, Y, r, 0, 6.2832); c.fill();
        }
        c.globalAlpha = 1;
      }
      if (song) {
        const x0 = 10, x1 = Wd - 10, y = Hd - 8;
        c.fillStyle = 'rgba(255,255,255,.14)'; c.fillRect(x0, y, x1 - x0, 4);
        c.fillStyle = '#cbbdef'; c.fillRect(x0, y, ((x1 - x0) * song.pos) / song.dur, 4);
        c.font = '10.5px system-ui'; c.fillStyle = '#9aa0a6'; c.textAlign = 'left'; c.fillText(fmt(song.pos), x0, Hd - 14);
        c.textAlign = 'right'; c.fillText(fmt(song.dur), x1, Hd - 14);
      }
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  });
  function seek(e: PointerEvent) {
    const s = met.songPos(); if (!s) return;
    const r = cv.getBoundingClientRect();
    if (e.clientY - r.top < r.height - 26) return;
    met.seek(clamp((e.clientX - r.left - 10) / Math.max(1, r.width - 20), 0, 1) * s.dur);
  }
  const has = (...m: MetMode[]) => m.includes(p.mode);
</script>

<div class="mp">
  <div class="big">
    <div class="bpm">{running ? Math.round(met.curBpm()) || p.bpm : p.mode === 'const' ? p.bpm : '—'}<small>bpm</small></div>
    <div class="stat">{status}</div>
  </div>
  <canvas bind:this={cv} class="viz" onpointerdown={seek}></canvas>
  <div class="row">
    <button class="btn" class:primary={!running} class:solid={running} onclick={go}>{running ? '■ Parar' : '▶ Iniciar'}</button>
    {#if p.mode === 'const'}
      <button class="btn solid" onclick={() => setNum('bpm', String(p.bpm - 1), 20, 480)} aria-label="Menos 1 BPM">−</button>
      <button class="btn solid" onclick={tap}>Tap</button>
      <button class="btn solid" onclick={() => setNum('bpm', String(p.bpm + 1), 20, 480)} aria-label="Mais 1 BPM">+</button>
    {/if}
  </div>

  <label>Modo
    <select value={p.mode} onchange={(e) => { p.mode = e.currentTarget.value as MetMode; changed('mode'); }}>
      {#each Object.entries(MET_MODE) as [k, v]}<option value={k}>{v}</option>{/each}
    </select>
  </label>
  <p class="hint">{MET_HINT[p.mode]}</p>

  {#if has('const')}
    <label>BPM <input type="number" min="20" max="480" value={p.bpm} onchange={(e) => setNum('bpm', e.currentTarget.value, 20, 480)} /></label>
  {/if}
  {#if has('up', 'down', 'waves')}
    <div class="two">
      <label>BPM mínimo <input type="number" min="20" max="480" value={p.lo} onchange={(e) => setNum('lo', e.currentTarget.value, 20, 480)} /></label>
      <label>BPM máximo <input type="number" min="20" max="480" value={p.hi} onchange={(e) => setNum('hi', e.currentTarget.value, 20, 480)} /></label>
    </div>
  {/if}
  {#if has('up', 'down')}
    <label>Duração da subida/descida (min) <input type="number" min="0.1" max="120" step="0.5" value={p.ramp} onchange={(e) => setNum('ramp', e.currentTarget.value, 0.1, 120)} /></label>
  {/if}
  {#if has('waves')}
    <label>Duração de cada onda (s) <input type="number" min="4" max="600" value={p.per} onchange={(e) => setNum('per', e.currentTarget.value, 4, 600)} /></label>
  {/if}
  {#if has('levels')}
    <label>Níveis (BPM separados por vírgula) <input type="text" value={p.lv} onchange={(e) => { p.lv = e.currentTarget.value; changed('lv'); }} /></label>
    <div class="two">
      <label>Trecho mín. (s) <input type="number" min="3" max="600" value={p.dmin} onchange={(e) => setNum('dmin', e.currentTarget.value, 3, 600)} /></label>
      <label>Trecho máx. (s) <input type="number" min="3" max="600" value={p.dmax} onchange={(e) => setNum('dmax', e.currentTarget.value, 3, 600)} /></label>
    </div>
  {/if}
  {#if has('edge')}
    <div class="two">
      <label>BPM base <input type="number" min="20" max="480" value={p.base} onchange={(e) => setNum('base', e.currentTarget.value, 20, 480)} /></label>
      <label>BPM do pico <input type="number" min="20" max="480" value={p.peak} onchange={(e) => setNum('peak', e.currentTarget.value, 20, 480)} /></label>
      <label>Pico mín. (s) <input type="number" min="2" max="600" value={p.pkmin} onchange={(e) => setNum('pkmin', e.currentTarget.value, 2, 600)} /></label>
      <label>Pico máx. (s) <input type="number" min="2" max="600" value={p.pkmax} onchange={(e) => setNum('pkmax', e.currentTarget.value, 2, 600)} /></label>
      <label>Intervalo mín. (s) <input type="number" min="3" max="1200" value={p.gmin} onchange={(e) => setNum('gmin', e.currentTarget.value, 3, 1200)} /></label>
      <label>Intervalo máx. (s) <input type="number" min="3" max="1200" value={p.gmax} onchange={(e) => setNum('gmax', e.currentTarget.value, 3, 1200)} /></label>
    </div>
  {/if}
  {#if has('song')}
    <button class="btn solid wide" onclick={() => { if (fileInput) { fileInput.value = ''; fileInput.click(); } }}>Escolher música…</button>
    <input bind:this={fileInput} type="file" accept="audio/*" hidden onchange={pickSong} />
    {#if songInfo}<p class="hint">{songInfo}</p>{/if}
    <div class="two">
      <label>Batidas
        <select value={String(p.mult)} onchange={(e) => { p.mult = +e.currentTarget.value; changed('mult'); }}>
          <option value="0.5">Metade</option><option value="1">Normal</option><option value="2">Dobro</option>
        </select>
      </label>
      <label>Ajuste (ms) <input type="number" min="-500" max="500" step="10" value={p.offset} onchange={(e) => setNum('offset', e.currentTarget.value, -500, 500)} /></label>
    </div>
    <label class="ck"><input type="checkbox" checked={p.songClick} onchange={(e) => { p.songClick = e.currentTarget.checked; changed('songClick'); }} /> Clique junto com a música</label>
    <label>Volume da música <input type="range" min="0" max="1" step="0.01" value={p.songVol} oninput={(e) => { p.songVol = +e.currentTarget.value; changed('songVol'); }} /></label>
    <label>Volume do clique <input type="range" min="0" max="1" step="0.01" value={p.clickVol} oninput={(e) => { p.clickVol = +e.currentTarget.value; changed('clickVol'); }} /></label>
  {:else}
    <div class="two">
      <label>Duração total (min, 0 = sem fim) <input type="number" min="0" max="600" value={p.total} onchange={(e) => setNum('total', e.currentTarget.value, 0, 600)} /></label>
      <label>Acento a cada <input type="number" min="1" max="16" value={p.accent} onchange={(e) => setNum('accent', e.currentTarget.value, 1, 16)} /></label>
    </div>
    <div class="two">
      <label>Som
        <select value={p.sound} onchange={(e) => { p.sound = e.currentTarget.value as MetParams['sound']; changed('sound'); }}>
          <option value="click">Clique</option><option value="wood">Madeira</option><option value="bip">Bip</option><option value="tambor">Tambor</option>
        </select>
      </label>
      <label>Volume <input type="range" min="0" max="1" step="0.01" value={p.vol} oninput={(e) => { p.vol = +e.currentTarget.value; changed('vol'); }} /></label>
    </div>
  {/if}
  <label>Visualizador
    <select value={p.view} onchange={(e) => { p.view = e.currentTarget.value as MetParams['view']; changed('view'); }}>
      <option value="pista">Pista de ritmo</option><option value="pulso">Pulso</option><option value="off">Desligado</option>
    </select>
  </label>
  <p class="hint">Atalho: B inicia e para o metrônomo.</p>
</div>

<style>
  .mp { display: flex; flex-direction: column; gap: 10px; }
  .big { display: flex; flex-direction: column; align-items: center; padding: 4px 0; }
  .bpm { font-size: 40px; font-weight: 700; line-height: 1; font-variant-numeric: tabular-nums; }
  .bpm small { font-size: 12px; font-weight: 400; color: var(--text-2); margin-left: 4px; }
  .stat { color: var(--text-2); font-size: 12px; margin-top: 4px; text-align: center; }
  .viz { width: 100%; height: 86px; background: rgba(255, 255, 255, 0.03); border: 1px solid var(--line); border-radius: 8px; }
  .row { display: flex; gap: 6px; }
  .row .btn { flex: 1; justify-content: center; }
  label { display: flex; flex-direction: column; gap: 4px; color: var(--text-2); font-size: 12px; }
  label input, label select { color: var(--text); width: 100%; }
  label.ck { flex-direction: row; align-items: center; gap: 8px; color: var(--text); }
  label.ck input { width: auto; }
  .two { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
  .hint { margin: -4px 0 0; color: var(--text-3); font-size: 11.5px; line-height: 1.4; }
  .wide { width: 100%; justify-content: center; }
</style>
