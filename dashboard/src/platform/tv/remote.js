// Remote control for the touch-first dashboard. Arrows move a visible focus to the nearest control
// in that direction, OK presses it, Back steps out one level (and leaves the app from Home). The
// views keep their own buttons and handlers; this only decides where focus goes.
import { tick } from 'svelte';
import { ui, startSlideshow, exitIdle } from '../../lib/state.svelte.js';
import { exitApp, registerKeys } from './tizen.js';
import { connect } from './Connect.svelte';

const K = {
  LEFT: 37, UP: 38, RIGHT: 39, DOWN: 40, ENTER: 13, BACK: 10009, ESC: 27,
  PLAY: 415, PAUSE: 19, PLAYPAUSE: 10252, STOP: 413, CH_UP: 427, CH_DOWN: 428, RED: 403,
};
const DIRS = { 37: 'left', 38: 'up', 39: 'right', 40: 'down' };
const CONTROLS = 'button:not([disabled]), input:not([disabled]), [data-tv-scroll]';
// Text that can outgrow its box but has nothing to press inside (event lists, recipe steps, a long
// message). When it overflows it becomes a stop of its own, and Up/Down scroll it.
const SCROLLERS = '.cal .scroll, .month .list .events, .steps .scroll, .cover .body';

let last = null; // where focus was, to land near it when the focused control disappears

// The layer that owns focus: the Connect panel, a message (covers everything), Settings, an open recipe.
function layer() {
  return document.querySelector('.tv-connect') || document.querySelector('.cover') || document.querySelector('[role="dialog"]')
    || document.querySelector('.detail') || document.querySelector('.stage') || document.body;
}

function markScrollers(root) {
  for (const el of root.querySelectorAll(SCROLLERS)) {
    const overflows = el.scrollHeight > el.clientHeight + 4 && !el.querySelector('button');
    if (overflows && !el.hasAttribute('data-tv-scroll')) { el.setAttribute('data-tv-scroll', ''); el.tabIndex = 0; }
    if (!overflows && el.hasAttribute('data-tv-scroll')) { el.removeAttribute('data-tv-scroll'); el.removeAttribute('tabindex'); }
  }
}

function candidates(root) {
  markScrollers(root);
  const out = [];
  for (const el of root.querySelectorAll(CONTROLS)) {
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height || getComputedStyle(el).visibility === 'hidden') continue;
    out.push({ el, r });
  }
  return out;
}

// Nearest control in a direction: distance along the move, plus a heavier penalty for sideways
// offset, so a column or row is followed before jumping across. Left/Right stay within the same
// row band (they don't climb from the bottom of a column to the top bar); Up/Down may cross columns.
function nearest(from, dir, list, current) {
  const sideways = dir === 'left' || dir === 'right';
  const reach = sideways ? Math.max(from.bottom - from.top, 120) : Infinity;
  let best = null, bestScore = Infinity;
  const fx = (from.left + from.right) / 2, fy = (from.top + from.bottom) / 2;
  for (const c of list) {
    if (c.el === current) continue;
    const r = c.r;
    let main, cross;
    if (sideways) {
      main = dir === 'right' ? r.left - from.right : from.left - r.right;
      cross = Math.max(0, Math.max(r.top, from.top) - Math.min(r.bottom, from.bottom));
    } else {
      main = dir === 'down' ? r.top - from.bottom : from.top - r.bottom;
      cross = Math.max(0, Math.max(r.left, from.left) - Math.min(r.right, from.right));
    }
    if (main < -6 || cross > reach) continue; // not in that direction, or a different row
    const cx = (r.left + r.right) / 2, cy = (r.top + r.bottom) / 2;
    const offset = sideways ? Math.abs(cy - fy) : Math.abs(cx - fx);
    const score = Math.max(0, main) + cross * 3 + offset * 0.1;
    if (score < bestScore) { bestScore = score; best = c.el; }
  }
  return best;
}

export function focus(el) {
  if (!el) return false;
  el.focus({ preventScroll: true });
  el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  last = el.getBoundingClientRect();
  return true;
}

function current() {
  const el = document.activeElement;
  return el && el !== document.body && layer().contains(el) && el.getBoundingClientRect().width ? el : null;
}

// Focus something sensible when nothing in the active layer has it: near where focus last was,
// else the selected tab.
function recover() {
  const root = layer();
  const list = candidates(root);
  if (!list.length) return false;
  if (last) {
    const x = (last.left + last.right) / 2, y = (last.top + last.bottom) / 2;
    let best = list[0], d = Infinity;
    for (const c of list) {
      const dd = Math.hypot((c.r.left + c.r.right) / 2 - x, (c.r.top + c.r.bottom) / 2 - y);
      if (dd < d) { d = dd; best = c; }
    }
    return focus(best.el);
  }
  return focus(root.querySelector('[aria-selected="true"]') || list[0].el);
}

export function focusTab() {
  if (connect.open) return tick().then(recover);
  return tick().then(() => focus(document.querySelector('nav[role="tablist"] [aria-selected="true"]')) || recover());
}

function move(dir) {
  const el = current();
  if (!el) return recover();
  // A scrolling text box takes Up/Down until it reaches its end.
  if (el.hasAttribute('data-tv-scroll') && (dir === 'up' || dir === 'down')) {
    const step = Math.round(el.clientHeight * 0.6) * (dir === 'down' ? 1 : -1);
    const before = el.scrollTop;
    el.scrollTop = before + step;
    if (el.scrollTop !== before) return true;
  }
  const next = nearest(el.getBoundingClientRect(), dir, candidates(layer()), el);
  return next ? focus(next) : false;
}

// Text fields keep Left/Right for the caret until it reaches either end; the volume slider keeps them.
function fieldOwns(el, code) {
  if (!el || el.tagName !== 'INPUT') return false;
  if (el.type === 'range') return code === K.LEFT || code === K.RIGHT;
  if (code !== K.LEFT && code !== K.RIGHT) return false;
  const atStart = el.selectionStart === 0 && el.selectionEnd === 0;
  const atEnd = el.selectionStart === el.value.length;
  return code === K.LEFT ? !atStart : !atEnd;
}

function tabs() {
  return Array.from(document.querySelectorAll('nav[role="tablist"] [role="tab"]'));
}
function goTab(i) {
  const list = tabs();
  if (!list.length) return;
  list[(i + list.length) % list.length].click();
  focusTab();
}
const tabIndex = () => tabs().findIndex((b) => b.getAttribute('aria-selected') === 'true');

// Back: one level out. A message is never dismissed by Back (that clears it on every screen);
// focus goes to its close button instead.
function back() {
  if (connect.open) { connect.open = false; return focusTab(); }
  const cover = document.querySelector('.cover');
  if (cover) return focus(cover.querySelector('.x'));
  if (ui.settingsOpen) {
    ui.settingsOpen = false;
    return tick().then(() => focus(document.querySelector('.top [aria-label="Settings"]')));
  }
  const recipe = document.querySelector('.detail .back');
  if (recipe) { recipe.click(); return tick().then(recover); }
  const adding = document.querySelector('form.add button[type="button"]');
  if (adding) { adding.click(); return tick().then(recover); }
  if (ui.idle) { exitIdle(); return focusTab(); }
  if (ui.tab !== 'home') { ui.tab = 'home'; return focusTab(); }
  exitApp();
}

function onKey(e) {
  const code = e.keyCode;
  // The clock screen: any key brings the dashboard back (unless a message is up, which takes keys).
  if (ui.idle && !document.querySelector('.cover') && !connect.open) {
    e.preventDefault();
    exitIdle();
    focusTab();
    return;
  }
  if (DIRS[code]) {
    if (fieldOwns(document.activeElement, code)) return;
    e.preventDefault();
    move(DIRS[code]);
    return;
  }
  switch (code) {
    case K.ENTER: {
      const el = current();
      if (el && el.tagName === 'BUTTON') {
        e.preventDefault();
        last = el.getBoundingClientRect();
        el.click();
        // The pressed control may go away (a completed task, a closed sheet); land near it.
        setTimeout(() => { if (!current()) recover(); }, 450);
      } else if (!el) { e.preventDefault(); recover(); }
      return;
    }
    case K.BACK: case K.ESC:
      if (document.activeElement && document.activeElement.tagName === 'INPUT' && code === K.ESC) return;
      e.preventDefault();
      back();
      return;
    case K.PLAY: case K.PLAYPAUSE:
      e.preventDefault();
      if (!document.querySelector('.cover')) startSlideshow();
      return;
    case K.RED:
      e.preventDefault();
      connect.open = !connect.open;
      if (!connect.open) focusTab();
      return;
    case K.CH_UP: e.preventDefault(); goTab(tabIndex() + 1); return;
    case K.CH_DOWN: e.preventDefault(); goTab(tabIndex() - 1); return;
  }
  // Number keys 1–6 jump straight to a tab.
  if (code >= 49 && code <= 54 && !connect.open && !(document.activeElement && document.activeElement.tagName === 'INPUT')) {
    e.preventDefault();
    goTab(code - 49);
  }
}

export function startRemote() {
  registerKeys();
  document.addEventListener('keydown', onKey);
  // A pointer (the TV's touch remote, or a mouse when testing) still works; its clicks just don't
  // leave a focus ring behind.
  document.addEventListener('mousedown', () => { if (document.activeElement) document.activeElement.blur(); }, true);
  focusTab();
}
