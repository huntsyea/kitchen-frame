// Installs, launches or removes the TV app over the TV's developer connection (SDB). Every step is
// checked against the TV's app registry; an SDB exit code alone doesn't prove anything on this TV.
//
//   node tizen/install.mjs [--demo] [--launch]   install tizen/dist/KitchenFrame(.wgt|-demo.wgt)
//   node tizen/install.mjs --launch-only         start the installed app
//   node tizen/install.mjs --debug               (re)start it in debug mode and forward its DevTools
//                                                port to this Mac, for tizen/tools/drive.mjs
//   node tizen/install.mjs --uninstall           remove the app (its saved settings go with it)
//
// Needs: the TV in Developer Mode with this Mac's IP as Host PC IP, and `sdb` (Tizen Studio, or the
// standalone SDB). Settings: SDB=<path to sdb> (default: sdb on PATH), TV=<ip[:port]> (from the
// environment or TV= in tizen/.tv.vars; port defaults to 26101). Nothing here changes TV settings,
// routing or other apps.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const args = new Set(process.argv.slice(2));
const SDB = process.env.SDB || 'sdb';
const varsFile = join(here, '.tv.vars');
const tvFromVars = existsSync(varsFile)
  ? (readFileSync(varsFile, 'utf8').match(/^\s*TV\s*=\s*(.+?)\s*$/m)?.[1] || '').replace(/^['"]|['"]$/g, '')
  : '';
const rawTv = process.env.TV || tvFromVars;
if (!rawTv) {
  console.error('Set TV=<tv-ip[:26101]> in the environment or tizen/.tv.vars');
  process.exit(2);
}
const TV = rawTv.replace(/^([^:]+)$/, '$1:26101');
const PACKAGE_ID = 'KtchnFrm01';
const APP_ID = PACKAGE_ID + '.KitchenFrame';
const REMOTE = '/home/owner/share/tmp/sdk_tools/KitchenFrame.wgt';

const sdb = (...a) => execFileSync(SDB, ['-s', TV, ...a], { encoding: 'utf8', timeout: 120000, stdio: ['ignore', 'pipe', 'pipe'] });
const installed = () => sdb('shell', '0 applist').includes(`'${APP_ID}'`);
const log = (name, text) => {
  const dir = join(here, 'dist/logs');
  mkdirSync(dir, { recursive: true });
  const file = join(dir, new Date().toISOString().replace(/[:.]/g, '-') + '-' + name + '.log');
  writeFileSync(file, text);
  return file;
};

execFileSync(SDB, ['connect', TV], { encoding: 'utf8', timeout: 30000 });
const devices = execFileSync(SDB, ['devices'], { encoding: 'utf8' });
if (!devices.includes(TV)) throw new Error('TV ' + TV + ' is not connected over SDB:\n' + devices);

if (args.has('--uninstall')) {
  const out = sdb('uninstall', PACKAGE_ID);
  const file = log('uninstall', out);
  if (installed()) throw new Error('The app is still installed; see ' + file);
  console.log('Removed ' + APP_ID + ' (verified absent from the TV registry).');
} else if (!args.has('--launch-only') && !args.has('--debug')) {
  const wgt = join(here, 'dist', args.has('--demo') ? 'KitchenFrame-demo.wgt' : 'KitchenFrame.wgt');
  if (!existsSync(wgt)) throw new Error('Build it first: node tizen/build.mjs' + (args.has('--demo') ? ' --demo' : ''));
  sdb('push', wgt, REMOTE);
  const out = sdb('shell', `0 vd_appinstall ${PACKAGE_ID} ${REMOTE}`);
  const file = log('install', out);
  if (!/install completed/i.test(out) || /install failed/i.test(out)) throw new Error('The TV rejected the package; see ' + file);
  if (!installed()) throw new Error('Installer reported success but the app is missing from the registry; see ' + file);
  console.log('Installed ' + APP_ID + ' (verified in the TV registry).');
}

if (args.has('--debug')) {
  // Tizen Studio's "Debug As" path: the TV starts the app with a Web Inspector port.
  // Bounded: this has hung on this firmware before. If it does, use --launch and the on-screen
  // diagnostics (build with --diag) instead of retrying.
  let out;
  try { out = execFileSync(SDB, ['-s', TV, 'shell', `0 debug ${APP_ID}`], { encoding: 'utf8', timeout: 30000 }); }
  catch (err) { throw new Error('Debug launch failed or hung (' + (err.code || err.message) + '); use --launch-only and on-screen diagnostics.'); }
  const port = /port\s*:\s*(\d+)/i.exec(out);
  if (!port) throw new Error('No debug port in the TV\'s answer; see ' + log('debug', out));
  sdb('forward', 'tcp:' + port[1], 'tcp:' + port[1]);
  console.log('DevTools: http://127.0.0.1:' + port[1] + '  (sdb forward --remove tcp:' + port[1] + ' when done)');
} else if (args.has('--launch') || args.has('--launch-only')) {
  console.log(sdb('shell', `0 execute ${APP_ID}`).trim());
}
