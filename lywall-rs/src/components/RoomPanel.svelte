<script lang="ts">
  // Aba Sala: parede em conjunto com amigos da conta.
  import Icon from './Icon.svelte';
  import { answer, createRoom, endRoom, invite, isHost, leave, loadFriends, nameOf, room } from '../lib/room/room.svelte';
  import { app } from '../lib/state.svelte';

  let loaded = $state(false);
  $effect(() => {
    room.unseen = 0;
    if (!loaded) { loaded = true; loadFriends(); }
  });
  const host = $derived(isHost());
  const invited = $derived(new Set(room.peers));
</script>

<div class="col">
  {#if room.invites.length}
    <div class="lbl">Convites</div>
    {#each room.invites as inv (inv.room_id)}
      <div class="row inv">
        <div class="av">{(inv.from.display_name || inv.from.username).slice(0, 1).toUpperCase()}</div>
        <span class="nm"><b>{inv.from.display_name || inv.from.username}</b><small>te chamou para uma parede</small></span>
        <button class="btn sm primary" onclick={() => answer(inv, true)}>Entrar</button>
        <button class="btn sm icon" aria-label="Recusar" onclick={() => answer(inv, false)}><Icon name="x" size={14} /></button>
      </div>
    {/each}
  {/if}

  {#if room.status === 'off'}
    <div class="hero">
      <div class="ic"><Icon name="users" size={26} /></div>
      <b>Parede em conjunto</b>
      <p>Abra uma sala e chame amigos. Todos veem os mesmos vídeos, textos, timer e BPM.</p>
      <button class="btn primary full" onclick={createRoom}>Abrir sala</button>
      {#if app.tiles.length}<p class="dim">Sua parede atual vira a parede da sala.</p>{/if}
    </div>
  {:else if room.status === 'joining'}
    <div class="hero"><div class="spin"></div><b>Entrando na sala…</b></div>
  {:else}
    <div class="live">
      <span class="dot" class:ok={room.peers.length > 0}></span>
      <span class="nm"><b>{host ? 'Sua sala' : 'Na sala de ' + nameOf(room.host)}</b>
        <small>{room.peers.length ? room.peers.length + 1 + ' pessoas conectadas' : host ? 'Esperando alguém entrar' : 'Conectando ao dono…'}</small></span>
    </div>
    {#if room.peers.length}
      <div class="peers">{#each room.peers as p (p)}<span class="chip">{nameOf(p)}</span>{/each}</div>
    {/if}
    {#if room.waiting}<p class="dim">Recebendo {room.waiting} arquivo(s)…</p>{/if}
    {#if host}
      <button class="btn full danger" onclick={endRoom}>Encerrar sala</button>
    {:else}
      <button class="btn full" onclick={leave}>Sair da sala</button>
      <p class="dim">Ao sair, sua parede volta como estava.</p>
    {/if}
  {/if}

  {#if room.status === 'off' || host}
    <div class="lbl">Amigos <button class="btn sm ghost" onclick={loadFriends} aria-label="Atualizar"><Icon name="redo" size={13} /></button></div>
    {#if !room.friends.length}
      <p class="dim">Nenhum amigo encontrado. Conecte a conta em Configurações › Perfil e adicione amigos na sua conta.</p>
    {/if}
    {#each room.friends as f (f.id)}
      <div class="row">
        <div class="av">{#if f.avatar}<img src={f.avatar} alt="" />{:else}{(f.display_name || f.username).slice(0, 1).toUpperCase()}{/if}</div>
        <span class="nm"><b>{f.display_name || f.username}</b><small>@{f.username}{f.online_lywall ? ' · no LY(wall)' : ''}</small></span>
        {#if host}
          {#if invited.has(f.id)}<span class="dim">na sala</span>
          {:else}<button class="btn sm" onclick={() => invite(f)}>Convidar</button>{/if}
        {/if}
      </div>
    {/each}
  {/if}
</div>

<style>
  .col { display: flex; flex-direction: column; gap: 10px; }
  .lbl { font-size: 11px; text-transform: uppercase; letter-spacing: 0.08em; color: var(--text-3); margin-top: 8px; display: flex; align-items: center; justify-content: space-between; }
  .hero { display: flex; flex-direction: column; align-items: center; text-align: center; gap: 10px; padding: 14px 0 6px; }
  .hero p { margin: 0; color: var(--text-2); font-size: 12.5px; }
  .ic { width: 52px; height: 52px; border-radius: 14px; display: grid; place-items: center; background: #101215; border: 1px solid var(--line-2); color: var(--accent); }
  .dim { color: var(--text-3); font-size: 11.5px; margin: 0; }
  .full { width: 100%; justify-content: center; height: 34px; }
  .sm { height: 26px; padding: 0 10px; font-size: 12px; }
  .ghost { border-color: transparent; }
  .danger { color: var(--danger); }
  .row { display: flex; align-items: center; gap: 10px; }
  .inv { padding: 8px; border-radius: 10px; border: 1px solid var(--line-2); background: #101215; }
  .av { width: 30px; height: 30px; border-radius: 50%; flex: none; display: grid; place-items: center; font-weight: 700; font-size: 13px; background: linear-gradient(160deg, #f6c8e3, #8f7fd0); color: #1a1625; }
  .av img { width: 100%; height: 100%; border-radius: 50%; object-fit: cover; display: block; }
  .nm { flex: 1; min-width: 0; display: flex; flex-direction: column; }
  .nm b, .nm small { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .nm small { color: var(--text-3); font-size: 11.5px; }
  .live { display: flex; align-items: center; gap: 10px; padding: 10px; border-radius: 10px; border: 1px solid var(--line-2); background: #101215; }
  .dot { width: 9px; height: 9px; border-radius: 50%; background: #e9a23b; flex: none; }
  .dot.ok { background: #4cc38a; }
  .peers { display: flex; flex-wrap: wrap; gap: 6px; }
  .chip { font-size: 12px; padding: 3px 10px; border-radius: 99px; background: rgba(255, 255, 255, 0.07); border: 1px solid var(--line-2); }
  .spin { width: 30px; height: 30px; border-radius: 50%; border: 3px solid var(--line); border-top-color: var(--accent); animation: s 0.9s linear infinite; }
  @keyframes s { to { transform: rotate(1turn); } }
</style>
