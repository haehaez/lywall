<script lang="ts">
  // Presets: salvar a parede atual, carregar, renomear, excluir, exportar e importar.
  import { app, currentAsPreset, loadPreset, savePresets, setLoadedPreset, toast } from '../lib/state.svelte';
  import { groupPresets, miniRects, parsePresets, putPreset, removePreset, renameInList, rootName, signature, snapshot, variantName } from '../lib/presets';
  import { inTauri, keepDelete, readTextFile, writeTextFile } from '../lib/api';
  import { open, save } from '@tauri-apps/plugin-dialog';
  import Icon from './Icon.svelte';
  import type { Preset, Tile } from '../lib/types';
  import { offerPreset, room } from '../lib/room/room.svelte';

  let name = $state('');
  /** na sala: chamar os outros para salvar o mesmo preset */
  let together = $state(true);
  let editing = $state<string | null>(null);
  let editName = $state('');

  /** preset que está na parede (se ainda existir) */
  const current = $derived(app.presets.find((p) => p.name === app.loadedPreset) ?? null);
  const groups = $derived(groupPresets(app.presets));
  /** a parede mudou desde que o preset foi salvo */
  const dirty = $derived.by(() => {
    if (!current) return false;
    const s = snapshot(app.mode, $state.snapshot(app.tiles) as Tile[]);
    return signature(s.mode, s.tiles) !== signature(current.mode, current.tiles);
  });
  /** campo para dar nome à variante antes de criar */
  let asking = $state(false);
  let vname = $state('');
  function askVariant() {
    if (!current || empty()) return;
    vname = variantName(app.presets, rootName(app.presets, current.name));
    asking = true;
  }
  /** principais com a barrinha de variantes aberta */
  let opened = $state<Record<string, boolean>>({});

  function store(n: string, verb: string, variantOf?: string) {
    const p = currentAsPreset(n);
    if (variantOf) p.variantOf = variantOf;
    const existed = putPreset(app.presets, p);
    savePresets(); setLoadedPreset(n); name = '';
    const called = together && offerPreset(n);
    toast('Preset "' + n + '" ' + (existed ? 'atualizado' : verb) + '.' + (called ? ' A sala foi chamada para salvar também.' : ''));
  }
  const empty = () => { if (app.tiles.length) return false; toast('Adicione itens à parede antes de salvar.'); return true; };
  function saveNew() {
    if (!empty()) store((name.trim() || 'Preset ' + (app.presets.length + 1)).slice(0, 40), 'salvo');
  }
  function update() {
    if (current && !empty()) store(current.name, 'atualizado');
  }
  function saveVariant() {
    if (!current || empty()) return;
    const root = rootName(app.presets, current.name);
    opened[root] = true;
    asking = false;
    store(variantName(app.presets, root, vname), 'salvo como variante de "' + root + '"', root);
  }
  async function load(n: string) {
    const p = app.presets.find((x) => x.name === n);
    if (!p) return;
    const used = await loadPreset(p);
    setLoadedPreset(p.name);
    toast('Preset "' + p.name + '" carregado.' + (used ? ` ${used} arquivo(s) vieram das cópias guardadas.` : ''), used ? 4000 : 2500);
    app.panel = null;
  }
  /** preset esperando a confirmação para excluir */
  let deleting = $state<string | null>(null);
  function del(n: string) {
    deleting = null;
    const copies = removePreset(app.presets, n);
    if (copies.length) keepDelete(copies).catch(() => {});
    if (app.loadedPreset === n) setLoadedPreset(null);
    savePresets();
    toast('Preset "' + n + '" excluído.');
  }
  function rename(from: string) {
    if (editing !== from) return;
    const nn = editName.trim().slice(0, 40);
    editing = null;
    if (!nn || nn === from) return;
    if (!renameInList(app.presets, from, nn)) { toast('Já existe um preset com esse nome.'); return; }
    if (app.loadedPreset === from) setLoadedPreset(nn);
    savePresets();
  }
  async function exportAll() {
    if (!app.presets.length) { toast('Nenhum preset para exportar.'); return; }
    const data = JSON.stringify({ app: 'LY(wall)', v: 2, presets: $state.snapshot(app.presets) }, null, 1);
    if (!inTauri) return;
    const p = await save({ title: 'Exportar presets', defaultPath: 'presets-lywall.json', filters: [{ name: 'JSON', extensions: ['json'] }] });
    if (!p) return;
    try { await writeTextFile(p, data); toast(app.presets.length + ' preset(s) exportado(s).'); } catch (e) { toast('Não foi possível salvar: ' + e); }
  }
  async function importFile() {
    if (!inTauri) return;
    const p = await open({ title: 'Importar presets', multiple: false, filters: [{ name: 'JSON', extensions: ['json'] }] });
    if (typeof p !== 'string') return;
    let list: ReturnType<typeof parsePresets>;
    try { list = parsePresets(JSON.parse(await readTextFile(p))); } catch { list = []; }
    if (!list.length) { toast('Esse arquivo não tem presets válidos.'); return; }
    for (const q of list) {
      const i = app.presets.findIndex((x) => x.name === q.name);
      if (i >= 0) app.presets[i] = q; else app.presets.push(q);
    }
    savePresets();
    toast(list.length + ' preset(s) importado(s).');
  }
  const when = (t: number) => new Date(t).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: '2-digit' });
  const MODE = { fill: 'preencher', grid: 'grade', free: 'livre' };
</script>

{#snippet row(p: Preset, variant: boolean)}
  <div class="card" class:variant class:cur={p.name === app.loadedPreset}>
    {#if deleting === p.name}
      <div class="ask" role="alertdialog" tabindex="-1" aria-label="Confirmar exclusão" onkeydown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); deleting = null; } }}>
        <span>Quer mesmo excluir o preset <b>{p.name}</b>?</span>
        {#if app.presets.some((v) => v.variantOf === p.name)}<small>As variantes dele continuam, como presets soltos.</small>{/if}
        <div class="line">
          <button class="btn danger" type="button" onclick={() => del(p.name)}>Excluir</button>
          <!-- svelte-ignore a11y_autofocus -->
          <button class="btn solid" type="button" autofocus onclick={() => (deleting = null)}>Cancelar</button>
        </div>
      </div>
    {:else if editing === p.name}
      <!-- svelte-ignore a11y_autofocus -->
      <input type="text" class="ren" bind:value={editName} maxlength="40" autofocus
        onkeydown={(e) => { if (e.key === 'Enter') rename(p.name); if (e.key === 'Escape') editing = null; }} onblur={() => rename(p.name)} />
    {:else}
      <button class="info" onclick={() => load(p.name)} title="Carregar">
        <svg class="mini" viewBox="-4 -4 108 108" aria-hidden="true">
          {#each miniRects(p) as r}
            <rect class:text={r.text} x={r.x * 100} y={r.y * 100} width={Math.max(4, r.w * 100 - 3)} height={Math.max(4, r.h * 100 - 3)} rx="5" />
          {/each}
        </svg>
        <span class="txt">
          <b>{p.name}</b>
          <small>{p.tiles.length} {p.tiles.length === 1 ? 'item' : 'itens'} · {MODE[p.mode]} · {when(p.saved)}</small>
          {#if p.name === app.loadedPreset}<span class="now">na parede</span>{/if}
          {#if p.with?.length}<span class="tg" title="Salvo em conjunto na sala"><Icon name="users" size={11} />com {p.with.join(', ')}</span>{/if}
        </span>
      </button>
      <span class="acts">
        <button class="ib" onclick={() => { editing = p.name; editName = p.name; }} aria-label="Renomear" title="Renomear"><Icon name="edit" size={14} /></button>
        <button class="ib del" onclick={() => (deleting = p.name)} aria-label="Excluir" title="Excluir"><Icon name="trash" size={14} /></button>
      </span>
    {/if}
  </div>
{/snippet}

<div class="pp">
  {#if current}
    <section class="hero">
      <small class="lbl">Na parede agora</small>
      <b>{current.name}</b>
      <span class="state" class:dirty><i></i>{dirty ? 'Você mudou algo e ainda não salvou' : 'Tudo salvo'}</span>
      {#if asking}
        <form class="line" onsubmit={(e) => { e.preventDefault(); saveVariant(); }}>
          <!-- svelte-ignore a11y_autofocus -->
          <input type="text" bind:value={vname} maxlength="40" aria-label="Nome da variante" autofocus onkeydown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); asking = false; } }} />
          <button class="btn primary" type="submit">Criar</button>
          <button class="ib" type="button" onclick={() => (asking = false)} aria-label="Cancelar" title="Cancelar">✕</button>
        </form>
      {:else}
        <button class="btn primary wide" type="button" onclick={update}>Atualizar este preset</button>
        <button class="btn solid wide" type="button" onclick={askVariant}>Salvar como variante</button>
        <small class="help">Atualizar grava por cima. Variante guarda outra versão junto dele.</small>
      {/if}
    </section>
  {/if}

  <section class="new">
    <small class="lbl">Novo preset</small>
    <form class="line" onsubmit={(e) => { e.preventDefault(); saveNew(); }}>
      <input type="text" placeholder="Nome do preset" maxlength="40" bind:value={name} />
      <button class="btn {current ? 'solid' : 'primary'}" type="submit">Salvar</button>
    </form>
    {#if room.status === 'on' && room.peers.length}
      <label class="tog"><input type="checkbox" bind:checked={together} /> Chamar quem está na sala para salvar também</label>
    {/if}
  </section>

  <section>
    <small class="lbl">Seus presets{app.presets.length ? ` · ${app.presets.length}` : ''}</small>
    {#if !app.presets.length}
      <p class="empty">Nenhum preset salvo ainda. Monte a parede e salve aqui para voltar a ela depois.</p>
    {/if}
    {#each groups as g (g.p.name)}
      <div class="group">
        {@render row(g.p, false)}
        {#if g.variants.length}
          <button class="bar" aria-expanded={!!opened[g.p.name]} onclick={() => (opened[g.p.name] = !opened[g.p.name])}>
            <span class="ar" class:open={opened[g.p.name]}>›</span>{g.variants.length} {g.variants.length === 1 ? 'variante' : 'variantes'}
          </button>
          {#if opened[g.p.name]}
            <div class="tree">{#each g.variants as v (v.name)}{@render row(v, true)}{/each}</div>
          {/if}
        {/if}
      </div>
    {/each}
  </section>

  <div class="foot">
    <button class="btn solid" onclick={exportAll}><Icon name="download" size={14} />Exportar</button>
    <button class="btn solid" onclick={importFile}><Icon name="upload" size={14} />Importar</button>
  </div>
  <p class="hint">Presets guardam o caminho dos arquivos. Se um arquivo mudar de lugar, o tile aparece como "aguardando" e você aponta a pasta nova.</p>
</div>

<style>
  .pp { display: flex; flex-direction: column; gap: 16px; }
  section { display: flex; flex-direction: column; gap: 7px; }
  .lbl { font-size: 11px; font-weight: 600; text-transform: uppercase; letter-spacing: 0.8px; color: var(--text-3); }
  .hero { padding: 12px; border-radius: 12px; border: 1px solid transparent; background: linear-gradient(#15131c, #15131c) padding-box, var(--holo-d) border-box; }
  .hero b { font-size: 17px; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .state { display: flex; align-items: center; gap: 6px; font-size: 12px; color: var(--text-2); margin: -4px 0 3px; }
  .state i { width: 7px; height: 7px; border-radius: 99px; background: #63d297; }
  .state.dirty { color: #ffd59a; }
  .state.dirty i { background: #ffb454; }
  .wide { justify-content: center; }
  .help { font-size: 11px; color: var(--text-3); line-height: 1.4; }
  .line { display: flex; gap: 6px; align-items: center; }
  .line input { flex: 1; min-width: 0; }
  .tog { display: flex; align-items: center; gap: 7px; font-size: 12px; color: var(--text-2); }
  .empty { color: var(--text-3); padding: 14px; margin: 0; font-size: 12px; line-height: 1.5; border: 1px dashed var(--line-2); border-radius: 10px; }
  .group { display: flex; flex-direction: column; }
  .card { display: flex; align-items: center; border: 1px solid var(--line); border-radius: 10px; background: rgba(255, 255, 255, 0.025); transition: border-color 0.15s; }
  .card:hover { border-color: rgba(203, 189, 239, 0.55); }
  .card.cur { border-color: #cbbdef; background: rgba(203, 189, 239, 0.09); }
  .info { flex: 1; min-width: 0; display: flex; align-items: center; gap: 10px; padding: 8px; border: 0; background: none; text-align: left; }
  .mini { flex: none; width: 46px; height: 46px; padding: 2px; box-sizing: border-box; border-radius: 8px; background: #08090b; }
  .mini rect { fill: #cbbdef; opacity: 0.75; }
  .mini rect.text { fill: #a8d8ff; opacity: 0.5; }
  .txt { display: flex; flex-direction: column; align-items: flex-start; gap: 2px; min-width: 0; }
  .txt b { font-weight: 600; max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .txt small { color: var(--text-2); font-size: 11.5px; }
  .now, .tg { display: inline-flex; align-items: center; gap: 4px; max-width: 100%; font-size: 10.5px; padding: 0 7px; border-radius: 99px; border: 1px solid rgba(203, 189, 239, 0.45); color: #e9e2ff; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .now { background: var(--holo-d); border: 0; color: #0b0c10; font-weight: 600; padding: 1px 8px; }
  .acts { display: flex; flex-direction: column; padding-right: 4px; }
  .ren { flex: 1; margin: 8px; }
  .ask { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 6px; padding: 10px; font-size: 12.5px; overflow-wrap: anywhere; }
  .ask small { color: var(--text-3); font-size: 11px; }
  .ask .btn { flex: 1; justify-content: center; }
  .btn.danger { background: var(--danger); color: #1c0b0e; font-weight: 600; }
  .ib { width: 26px; height: 26px; flex: none; border: 0; background: none; color: var(--text-3); border-radius: 6px; display: inline-flex; align-items: center; justify-content: center; }
  .ib:hover { background: var(--hover); color: var(--text); }
  .ib.del:hover { color: var(--danger); }
  .bar { display: flex; align-items: center; gap: 6px; align-self: flex-start; margin: 3px 0 0 14px; padding: 2px 10px; border: 0; border-radius: 99px; background: rgba(203, 189, 239, 0.12); color: #d9cff5; font-size: 11.5px; }
  .bar:hover { background: rgba(203, 189, 239, 0.22); }
  .ar { display: inline-block; transition: transform 0.15s; }
  .ar.open { transform: rotate(90deg); }
  .tree { display: flex; flex-direction: column; gap: 5px; margin: 5px 0 0 20px; padding-left: 10px; border-left: 2px solid rgba(203, 189, 239, 0.35); }
  .variant .mini { width: 36px; height: 36px; }
  .foot { display: flex; gap: 6px; }
  .foot .btn { flex: 1; justify-content: center; }
  .hint { margin: 0; color: var(--text-3); font-size: 11.5px; line-height: 1.45; }
</style>
