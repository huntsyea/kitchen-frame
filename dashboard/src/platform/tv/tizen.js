// Tizen and Samsung product APIs, each guarded so the same build also runs in a desktop browser.
/* global tizen, webapis */
const hasTizen = typeof tizen !== 'undefined';

// Keys beyond arrows, OK and Back must be registered before the app receives them.
export const MEDIA_KEYS = ['MediaPlayPause', 'MediaPlay', 'MediaPause', 'MediaStop', 'ChannelUp', 'ChannelDown', 'ColorF0Red',
  '1', '2', '3', '4', '5', '6'];
export function registerKeys(names = MEDIA_KEYS) {
  if (!hasTizen) return;
  try { tizen.tvinputdevice.registerKeyBatch(names); return; } catch {}
  for (const name of names) { try { tizen.tvinputdevice.registerKey(name); } catch {} } // skip ones this remote lacks
}

// Back on the top screen leaves the app, as TV apps are expected to.
export function exitApp() {
  if (hasTizen) { try { tizen.application.getCurrentApplication().exit(); return; } catch {} }
  window.close();
}

// The TV's screen saver would cover a dashboard nobody touches; keep it off while the app is up.
// The TV restores its own setting when the app is hidden or closed.
export function screenSaver(on) {
  try {
    const s = webapis.appcommon.AppCommonScreenSaverState;
    webapis.appcommon.setScreenSaver(on ? s.SCREEN_SAVER_ON : s.SCREEN_SAVER_OFF);
  } catch {}
}
