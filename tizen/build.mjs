// Builds the Samsung TV app as a signed WGT: tizen/dist/KitchenFrame.wgt.
//
//   node tizen/build.mjs            settings from tizen/.tv.vars (Worker URL and key)
//   node tizen/build.mjs --demo     no Worker or key inside: demo data until one is entered on the TV
//                                   (Connect panel, Red key), saved on that TV only
//   node tizen/build.mjs --resident (experimental) ask the TV to keep the app paused in memory
//   node tizen/build.mjs --diag [--probe=https://…]  on-screen diagnostics for device checks
//
// tizen/.tv.vars (gitignored; see tizen/tv.vars.example):
//   FRAME_URL=https://photo-frame-dashboard.<you>.workers.dev
//   FRAME_KEY=<the Worker's DASHBOARD_KEY>
//   HA_URL=, HA_TOKEN=   optional: Music tab and read-aloud through Home Assistant
//   FRAME_DIAG=1         optional: performance overlay
//
// The key ends up inside the package (frame-config.js), so the .wgt is as private as the key:
// keep it on this Mac, don't share or publish it. The --demo package contains no key.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { signingMaterial, signatureXml, verifySignature } from './lib/signing.mjs';
import { zip } from './lib/zip.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = join(here, '..');
const args = new Set(process.argv.slice(2));
const demo = args.has('--demo');
const resident = args.has('--resident');
const diag = args.has('--diag');
const probe = (process.argv.find((a) => a.startsWith('--probe=')) || '').slice(8);
const pkg = JSON.parse(readFileSync(join(here, 'package.json'), 'utf8'));
const PACKAGE_ID = 'KtchnFrm01';
const APP_ID = PACKAGE_ID + '.KitchenFrame';

function readVars(file) {
  if (!existsSync(file)) return {};
  const out = {};
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    const m = /^\s*([A-Z_]+)\s*=\s*(.*?)\s*$/.exec(line);
    if (m) out[m[1]] = m[2].replace(/^(['"])(.*)\1$/, '$2');
  }
  return out;
}
const vars = demo ? {} : readVars(join(here, '.tv.vars'));
if (!demo && !vars.FRAME_URL) {
  console.error('No tizen/.tv.vars with FRAME_URL. Copy tizen/tv.vars.example, or build with --demo.');
  process.exit(1);
}
const api = vars.FRAME_URL ? new URL(vars.FRAME_URL) : null;
if (api && api.protocol !== 'https:') throw new Error('FRAME_URL must be https');
const ha = vars.HA_URL && vars.HA_TOKEN ? new URL(vars.HA_URL) : null;

// 1. The dashboard's TV build.
execFileSync('npm', ['run', '--silent', 'build:tv'], { cwd: join(repo, 'dashboard'), stdio: 'inherit' });
const dist = join(repo, 'dashboard/dist-tv');

// 2. Package files.
const files = [];
(function walk(dir) {
  for (const name of readdirSync(dir).sort()) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) walk(full);
    else files.push({ path: relative(dist, full).split('\\').join('/'), data: readFileSync(full) });
  }
})(dist);

const config = {};
if (api) { config.api = api.origin; config.key = vars.FRAME_KEY || ''; }
if (ha) { config.haUrl = ha.origin; config.haToken = vars.HA_TOKEN; }
config.diag = diag || vars.FRAME_DIAG === '1'; // always written, so a build without it turns the overlay off
// --probe=<https url>: the overlay reports whether a request to it from the packaged app is readable
// (no key is sent), i.e. whether the TV applies CORS to packaged apps.
if (probe) config.probe = new URL(probe).href;
setFile('frame-config.js', '// Written by tizen/build.mjs.' + (config.key ? ' Contains the Worker key: keep the package private.' : ' No Worker key.')
  + '\nwindow.FRAME_CONFIG = ' + JSON.stringify(config) + ';\n');
// Samsung's product API (screen saver control) is provided by the TV under this special path.
const index = get('index.html').toString().replace('<script src="./frame-config.js">', '<script src="$WEBAPIS/webapis/webapis.js"></script>\n  <script src="./frame-config.js">');
setFile('index.html', index);
setFile('icon.png', readFileSync(join(here, 'icon.png')));
setFile('config.xml', configXml());

function get(path) { return files.find((f) => f.path === path).data; }
function setFile(path, data) {
  const buf = Buffer.isBuffer(data) ? data : Buffer.from(data, 'utf8');
  const existing = files.find((f) => f.path === path);
  if (existing) existing.data = buf; else files.push({ path, data: buf });
}

function configXml() {
  // With a Worker built in, the app may only reach that Worker, TheMealDB's photos and (optionally)
  // Home Assistant. Without one, the Connect panel must reach whatever address is typed on the TV,
  // so any https/wss host is allowed (that package contains no key).
  const open = !api;
  const origins = open ? ['*'] : [api.origin, 'wss://' + api.host, 'https://www.themealdb.com', ha && ha.origin, ha && ha.origin.replace(/^http/, 'ws')].filter(Boolean);
  const imgs = ["'self'", 'data:', 'blob:', open ? 'https:' : api.origin, 'https://www.themealdb.com', ha && ha.origin].filter(Boolean).join(' ');
  const connect = ["'self'", open ? 'https: wss:' : api.origin + ' wss://' + api.host, ha && ha.origin, ha && ha.origin.replace(/^http/, 'ws')].filter(Boolean).join(' ');
  const csp = `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src ${imgs}; connect-src ${connect}; media-src 'none'; object-src 'none'; frame-src 'none'; base-uri 'none'; form-action 'none'`;
  return `<?xml version="1.0" encoding="UTF-8"?>
<widget xmlns="http://www.w3.org/ns/widgets" xmlns:tizen="http://tizen.org/ns/widgets" id="https://github.com/huntsyea/kitchen-frame/tv" version="${pkg.version}" viewmodes="maximized">
    <tizen:application id="${APP_ID}" package="${PACKAGE_ID}" required_version="6.0"/>
    <name>Kitchen Frame</name>
    <description>Family calendar, lists, recipes and photos from the kitchen frame.</description>
    <content src="index.html"/>
    <icon src="icon.png"/>
    <tizen:profile name="tv-samsung"/>
${origins.map((o) => `    <access origin="${o}" subdomains="${o === '*' ? 'true' : 'false'}"/>`).join('\n')}
    <tizen:privilege name="http://tizen.org/privilege/internet"/>
    <tizen:privilege name="http://tizen.org/privilege/tv.inputdevice"/>
    <tizen:setting screen-orientation="landscape" context-menu="disable" background-support="disable" encryption="disable" install-location="auto" hwkey-event="enable"/>
${resident ? '    <tizen:metadata key="http://samsung.com/tv/metadata/multitasking.support" value="force"/>\n' : ''}    <tizen:content-security-policy>${csp}</tizen:content-security-policy>
</widget>
`;
}

// 3. Sign: author over the files, distributor over the files plus the author signature.
const keys = await signingMaterial(join(here, '.signing'), 'Kitchen Frame TV');
const author = { path: 'author-signature.xml', data: Buffer.from(signatureXml('AuthorSignature', files, keys.author)) };
verifySignature(author.data.toString(), files);
const signed = [author, ...files]; // author signature first, as Tizen Studio orders it
const distributor = { path: 'signature1.xml', data: Buffer.from(signatureXml('DistributorSignature', signed, keys.distributor)) };
verifySignature(distributor.data.toString(), signed);

// 4. Package.
const wgt = zip([author, distributor, ...files]);
const out = join(here, 'dist');
mkdirSync(out, { recursive: true });
const name = demo ? 'KitchenFrame-demo.wgt' : 'KitchenFrame.wgt';
writeFileSync(join(out, name), wgt, { mode: 0o600 });
const sha = (b) => createHash('sha256').update(b).digest('hex');
writeFileSync(join(out, name.replace('.wgt', '.manifest.json')), JSON.stringify({
  appId: APP_ID, packageId: PACKAGE_ID, version: pkg.version, bytes: wgt.length, sha256: sha(wgt),
  worker: api ? api.origin : null, keyIncluded: !!config.key, homeAssistant: !!ha, resident,
  authorCertificateExpires: keys.authorExpires,
  files: [author, distributor, ...files].map((f) => ({ path: f.path, bytes: f.data.length, sha256: sha(f.data) })),
}, null, 2) + '\n');
console.log(`Built tizen/dist/${name} (${(wgt.length / 1024).toFixed(0)} KiB), ${api ? 'Worker ' + api.host : 'demo data'}${resident ? ', resident' : ''}; signatures verified.`);
console.log('Author certificate valid until ' + keys.authorExpires + ' (the TV refuses updates signed by a different author key).');
