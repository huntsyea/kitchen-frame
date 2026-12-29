// Background and return. The TV hides the app when another app or Home opens; it may also end
// the process then (low-memory models quit hidden web apps), so the screen is saved as it goes
// and restored at the next launch, and while merely hidden nothing polls or animates.
import { ui, pause, resume } from '../../lib/state.svelte.js';
import { screenSaver } from './tizen.js';

const TAB = 'frame-tv-tab';
const TABS = ['home', 'calendar', 'groceries', 'todo', 'recipes', 'music'];

export function restoreTab() {
  try {
    const tab = localStorage.getItem(TAB);
    if (TABS.includes(tab) && (tab !== 'music' || localStorage.getItem('frame-ha-token'))) ui.tab = tab;
  } catch {}
}

export function startLifecycle() {
  $effect.root(() => {
    $effect(() => { try { localStorage.setItem(TAB, ui.tab); } catch {} });
  });
  const sync = () => {
    if (document.hidden) { pause(); } else { resume(); screenSaver(false); }
  };
  document.addEventListener('visibilitychange', sync);
  screenSaver(false);
}
