// The TV app's entry: the same dashboard as the frame, plus remote control, background handling
// and scaling. polyfills.js and config.js must stay first: config.js points the API at the Worker
// before the app's modules read it.
import './polyfills.js';
import { config, savedApi } from './config.js';
import '../../style.css';
import './tv.css';
import { mount } from 'svelte';
import App from '../../App.svelte';
import Connect, { connect } from './Connect.svelte';
import { startDiag } from '../../diag.js';
import { limits } from '../../lib/slides.js';
import { startRemote } from './remote.js';
import { restoreTab, startLifecycle } from './lifecycle.svelte.js';

// The views are laid out for a 1280×720 screen (the frame). Web apps on the TV get a 1920×1080
// page (the panel is 4K, but the TV upscales its 1080p graphics plane), so the page is zoomed to
// fill it. --tv-w/--tv-h stand in for 100vw/100vh, which zoom would scale twice on this engine.
function fit() {
  const z = Math.min(innerWidth / 1280, innerHeight / 720) || 1;
  const html = document.documentElement;
  html.style.zoom = String(z);
  html.style.setProperty('--tv-w', innerWidth / z + 'px');
  html.style.setProperty('--tv-h', innerHeight / z + 'px');
}
fit();
addEventListener('resize', fit);

// Slideshow photos are stored at 1920 px wide; an older full-size original would cost ~48 MB
// decoded, so anything past about 3.2 megapixels is skipped on the TV.
limits.maxPixels = 3.2e6;

restoreTab();
const target = document.getElementById('app');
target.textContent = '';
mount(App, { target });
mount(Connect, { target: document.body.appendChild(document.createElement('div')), props: { savedApi } });
// No Worker yet: offer to connect once; afterwards the Red key opens it.
if (!config.api && !savedApi && !localStorage.getItem('frame-tv-connect-offered')) {
  localStorage.setItem('frame-tv-connect-offered', '1');
  connect.open = true;
}
startLifecycle();
startRemote();
startDiag(tvChecks());
window.__booted = true;

// Extra overlay lines for checks on the TV itself (build with --diag): platform APIs, the last key
// code, how often the app came back from the background, and the cross-origin probe.
function tvChecks() {
  const started = new Date().toTimeString().slice(0, 8);
  let lastKey = '-', resumes = 0, probe = config.probe ? 'probing…' : '';
  addEventListener('keydown', (e) => { lastKey = e.keyCode; }, true);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) resumes++; });
  if (config.probe) fetch(config.probe).then((r) => { probe = 'HTTP ' + r.status + ' readable'; }, (e) => { probe = 'blocked (' + e.message + ')'; });
  return () => [
    `tizen ${typeof tizen !== 'undefined' ? 'yes' : 'no'}  webapis ${typeof webapis !== 'undefined' ? 'yes' : 'no'}  zoom ${document.documentElement.style.zoom}  key ${lastKey}`,
    `started ${started}  back from background ${resumes}×`,
    ...(probe ? ['probe ' + new URL(config.probe).host + ': ' + probe] : []),
  ];
}
