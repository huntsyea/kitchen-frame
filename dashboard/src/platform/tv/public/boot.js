// Before the app starts: show a script error on screen instead of a blank TV, and retry a start
// that never finished (a slow Wi-Fi start, for example) a few times.
(function () {
  var boot = document.getElementById('boot');
  function fail(msg) { window.__failed = true; if (boot) boot.textContent = 'Couldn’t start: ' + msg; }
  window.addEventListener('error', function (e) {
    if (window.__booted) return;
    if (e.message) fail(e.message + (e.filename ? ' @ ' + e.filename.split('/').pop() + ':' + e.lineno : ''));
    else if (e.target && e.target.src && /assets\//.test(e.target.src)) fail('missing ' + e.target.src.split('/').pop());
  }, true);
  var tries = Number(sessionStorage.getItem('boot-tries') || 0);
  setTimeout(function () {
    if (window.__booted) { sessionStorage.removeItem('boot-tries'); return; }
    if (!window.__failed && tries < 3) { sessionStorage.setItem('boot-tries', String(tries + 1)); location.reload(); }
  }, 15000);
})();
