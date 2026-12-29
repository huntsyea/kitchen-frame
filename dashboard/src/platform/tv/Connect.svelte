<script module>
  // Shown over the dashboard when the TV app has no Worker yet (a demo or TizenBrew install), and
  // on the Red key. The address and key can be typed with the TV's on-screen keyboard or a phone
  // (SmartThings keyboard). They're saved on this TV only; Disconnect forgets them.
  export const connect = $state({ open: false });
</script>

<script>
  import { tick } from 'svelte';
  import { focus } from './remote.js';
  let { savedApi = '' } = $props();
  let url = $state(savedApi || 'https://');
  let key = $state('');
  let busy = $state(false);
  let error = $state(null);
  let panel = $state();

  $effect(() => { if (connect.open) tick().then(() => focus(panel && panel.querySelector('input'))); });

  async function save(e) {
    e.preventDefault();
    error = null;
    let base;
    try { base = new URL(url.trim()).origin; } catch { error = 'That address isn’t a web address.'; return; }
    if (!base.startsWith('https://')) { error = 'The address must start with https://'; return; }
    busy = true;
    try {
      // Weather needs the key and touches no private data: a cheap check that both are right.
      const res = await fetch(base + '/api/weather', { headers: { Authorization: 'Bearer ' + key.trim() } });
      if (res.status === 401) throw new Error('The Worker didn’t accept that key.');
      if (!res.ok) throw new Error('The Worker answered HTTP ' + res.status + '.');
      localStorage.setItem('frame-tv-api', base);
      localStorage.setItem('frame-key', key.trim());
      localStorage.setItem('frame-demo', 'off');
      localStorage.removeItem('frame-tv-demo-auto');
      location.reload();
    } catch (err) {
      error = err.message === 'Failed to fetch' ? 'Couldn’t reach that address.' : err.message;
      busy = false;
    }
  }
  function disconnect() {
    for (const k of ['frame-tv-api', 'frame-key']) localStorage.removeItem(k);
    localStorage.setItem('frame-demo', 'on');
    localStorage.setItem('frame-tv-demo-auto', 'on');
    location.reload();
  }
</script>

{#if connect.open}
  <div class="tv-connect">
    <form class="sheet" bind:this={panel} onsubmit={save}>
      <h2>Connect to your frame</h2>
      <p>Enter the dashboard’s Worker address and its key (DASHBOARD_KEY). Until then the TV shows demo data.</p>
      <label><span>Address</span><input bind:value={url} autocomplete="off" spellcheck="false" placeholder="https://photo-frame-dashboard.…workers.dev" /></label>
      <label><span>Key</span><input bind:value={key} type="password" autocomplete="off" spellcheck="false" /></label>
      {#if error}<p class="err">{error}</p>{/if}
      <div class="actions">
        {#if savedApi}<button type="button" class="btn" onclick={disconnect}>Disconnect</button>{/if}
        <button type="button" class="btn" onclick={() => (connect.open = false)}>Not now</button>
        <button class="btn solid" disabled={busy || !key.trim()}>{busy ? 'Checking…' : 'Connect'}</button>
      </div>
    </form>
  </div>
{/if}

<style>
  .tv-connect { position: fixed; top: 0; right: 0; bottom: 0; left: 0; z-index: 60; background: rgba(0, 0, 0, .55); display: flex; align-items: center; justify-content: center; }
  form { width: 760px; padding: 28px 32px 24px; }
  h2 { margin: 0; font-size: 28px; font-weight: 700; }
  p { margin: 10px 0 18px; font-size: 19px; color: var(--secondary); line-height: 1.35; }
  label { display: flex; align-items: center; margin-top: 12px; font-size: 20px; }
  label span { width: 110px; flex: none; color: var(--secondary); }
  input { flex: 1; min-width: 0; height: 52px; padding: 0 16px; border: 0; border-radius: 12px; background: var(--track); color: var(--label); font: inherit; font-size: 20px; outline: none; }
  .err { margin: 14px 0 0; color: var(--red-text); }
  .actions { display: flex; justify-content: flex-end; margin-top: 22px; }
  .btn { height: 52px; margin-left: 12px; padding: 0 24px; border-radius: 26px; background: var(--track); font-size: 19px; font-weight: 600; color: var(--blue-text); }
  .btn.solid { background: var(--blue); color: #fff; }
  .btn:disabled { opacity: .45; }
</style>
