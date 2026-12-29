// Drives the TV build with remote-control keys over the DevTools protocol, with screenshots.
//
//   node tizen/tools/drive.mjs <Chromium 76 binary> <out dir> [steps.json]
//     Runs dashboard/dist-tv in a desktop Chromium 76 (the TV's engine version) at 1920×1080.
//     Not a substitute for the TV (no Tizen APIs, WRT or Samsung fonts), but it catches what the
//     old engine refuses (syntax, CSS, missing built-ins). Chromium 76 for macOS:
//     https://commondatastorage.googleapis.com/chromium-browser-snapshots/index.html?prefix=Mac/665002/
//
//   node tizen/tools/drive.mjs http://127.0.0.1:<port> <out dir> [steps.json]
//     Attaches to the app running on the TV in debug mode (node tizen/install.mjs --debug prints
//     the port) and drives it there: the real engine, page size and key handling. Use "eval" steps
//     on the TV: it doesn't answer Page.captureScreenshot, so "shot" steps hang there.
//
// steps.json: [["key","Down"], ["shot","name"], ["eval","js expression"], ["wait",ms]]
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync, readFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const [binary, outDir, stepsFile] = process.argv.slice(2);
if (!binary || !outDir) { console.error('usage: drive.mjs <chromium binary | http://127.0.0.1:port> <out dir> [steps.json]'); process.exit(2); }
const attach = /^https?:\/\//.test(binary);
const page = new URL('../../dashboard/dist-tv/index.html', import.meta.url).href;
mkdirSync(outDir, { recursive: true });

const KEYS = { Red: 403, Left: 37, Up: 38, Right: 39, Down: 40, Enter: 13, Back: 10009, Play: 415, PlayPause: 10252, ChUp: 427, ChDown: 428, 1: 49, 2: 50, 3: 51, 4: 52, 5: 53 };
const port = 9300 + Math.floor(Math.random() * 500);
const endpoint = attach ? binary.replace(/\/$/, '') : `http://127.0.0.1:${port}`;
const chrome = attach ? null : spawn(binary, ['--headless', '--disable-gpu', '--hide-scrollbars', `--remote-debugging-port=${port}`,
  `--user-data-dir=${mkdtempSync(join(tmpdir(), 'c76-'))}`, '--window-size=1920,1080', 'about:blank'], { stdio: 'ignore' });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let target;
for (let i = 0; i < 50 && !target; i++) {
  await sleep(200);
  try { target = (await (await fetch(endpoint + '/json')).json()).find((t) => t.type === 'page'); } catch {}
}
if (!target) { if (chrome) chrome.kill(); throw new Error('No page to drive at ' + endpoint); }

const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r, { once: true }));
let id = 0;
const waiting = new Map();
const problems = [];
ws.addEventListener('message', (e) => {
  const m = JSON.parse(e.data);
  if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m); waiting.delete(m.id); return; }
  if (m.method === 'Runtime.exceptionThrown') problems.push('exception: ' + (m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text));
  if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') problems.push('console.error: ' + m.params.args.map((a) => a.value ?? a.description).join(' '));
  if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error' && !/api\/|net::ERR_FILE_NOT_FOUND|URL scheme must be/.test(m.params.entry.url || m.params.entry.text)) problems.push('log: ' + m.params.entry.text);
});
const send = (method, params = {}) => new Promise((r) => { const n = ++id; waiting.set(n, r); ws.send(JSON.stringify({ id: n, method, params })); });
const evaluate = async (expression) => (await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })).result?.result?.value;

async function key(name) {
  const code = KEYS[name];
  if (!code) throw new Error('unknown key ' + name);
  await send('Input.dispatchKeyEvent', { type: 'rawKeyDown', windowsVirtualKeyCode: code, nativeVirtualKeyCode: code });
  await send('Input.dispatchKeyEvent', { type: 'keyUp', windowsVirtualKeyCode: code, nativeVirtualKeyCode: code });
  await sleep(250);
}
async function shot(name) {
  const { result } = await send('Page.captureScreenshot', { format: 'png' });
  writeFileSync(join(outDir, name + '.png'), Buffer.from(result.data, 'base64'));
  const f = await evaluate(`(() => { const a = document.activeElement; return a && a !== document.body ? (a.getAttribute('aria-label') || a.textContent.trim().slice(0, 40)) : '(none)'; })()`);
  console.log(`shot ${name}  focus: ${f}`);
}

await send('Runtime.enable');
await send('Log.enable');
await send('Page.enable');
if (!attach) {
  await send('Emulation.setDeviceMetricsOverride', { width: 1920, height: 1080, deviceScaleFactor: 1, mobile: false });
  await send('Page.navigate', { url: page });
  await sleep(2500);
}
console.log('engine', await evaluate('navigator.userAgent'),
  'booted', await evaluate('!!window.__booted'), 'viewport', await evaluate('innerWidth + "x" + innerHeight + " zoom " + document.documentElement.style.zoom'));

const steps = stepsFile ? JSON.parse(readFileSync(stepsFile, 'utf8')) : [['shot', 'boot']];
for (const [kind, arg] of steps) {
  if (kind === 'key') await key(arg);
  else if (kind === 'shot') await shot(arg);
  else if (kind === 'wait') await sleep(arg);
  else if (kind === 'eval') console.log('eval', arg, '=>', JSON.stringify(await evaluate(arg)));
}
console.log(problems.length ? 'PROBLEMS:\n  ' + problems.join('\n  ') : 'no script errors');
ws.close();
if (chrome) chrome.kill();
process.exitCode = problems.length ? 1 : 0;
