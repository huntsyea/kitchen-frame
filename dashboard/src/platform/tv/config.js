// Runs before any app module (main.js imports it first). The packaged app has no URL to carry
// ?key=, so its settings come from frame-config.js, a small file the WGT build writes next to
// index.html from the gitignored tizen/.tv.vars. Without it (a demo or TizenBrew install) the app
// shows demo data until a Worker is entered in the Connect panel (Connect.svelte).
const cfg = window.FRAME_CONFIG || {};
const store = (k, v) => { try { localStorage.setItem('frame-' + k, v); } catch {} };
const has = (k) => { try { return localStorage.getItem('frame-' + k) !== null; } catch { return false; } };

// A Worker entered on the TV itself (Connect panel) when the package didn't include one.
let saved = null;
try { saved = localStorage.getItem('frame-tv-api'); } catch {}
export const savedApi = cfg.api ? '' : saved || '';
const api = cfg.api || saved;
window.FRAME_API = api ? String(api).replace(/\/$/, '') : null; // null: no requests at all
if (cfg.key) store('key', cfg.key);
// Home Assistant (Music tab and read-aloud) only when the build was given its own URL and token.
if (cfg.haUrl && cfg.haToken) { store('ha-url', cfg.haUrl); store('ha-token', cfg.haToken); }
if (cfg.diag !== undefined) store('diag', cfg.diag ? 'on' : 'off');

// TV defaults, only until changed in Settings: demo data when no Worker is configured, and no
// read-aloud (the kitchen frame already announces each message; two screens would say it twice).
if (!api) { store('demo', 'on'); store('tv-demo-auto', 'on'); }
else if (localStorage.getItem('frame-tv-demo-auto')) { store('demo', 'off'); localStorage.removeItem('frame-tv-demo-auto'); } // first build with a Worker
if (!has('announce')) store('announce', 'off');

export const config = cfg;
