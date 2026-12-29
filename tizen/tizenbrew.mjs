// Builds the TizenBrew "application module": the same TV build, as an npm package TizenBrew can
// load. Output: tizen/dist/tizenbrew/ and tizen/dist/kitchen-frame-tv-<version>.tgz.
//
// How TizenBrew loads it (TizenBrew 2.x source, service-nextgen): a module is added by name,
// "npm/<package>" or "gh/<user>/<repo>", and every file is fetched from cdn.jsdelivr.net, then
// served to the TV at http://127.0.0.1:8081/module/<name>/<appPath>. So installing it means
// publishing this package (npm, or a public GitHub repo/tag). Nothing here publishes anything.
//
// The package never contains a Worker address or key: on the TV it starts with demo data and the
// Connect panel (Red key) takes the address and key, stored on that TV.
import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MEDIA_KEYS } from '../dashboard/src/platform/tv/tizen.js';

const here = dirname(fileURLToPath(import.meta.url));
const repo = join(here, '..');
const version = JSON.parse(readFileSync(join(here, 'package.json'), 'utf8')).version;

execFileSync('npm', ['run', '--silent', 'build:tv'], { cwd: join(repo, 'dashboard'), stdio: 'inherit' });
const out = join(here, 'dist/tizenbrew');
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
cpSync(join(repo, 'dashboard/dist-tv'), join(out, 'app'), { recursive: true });
// The placeholder config (no Worker) from the build; make sure nothing private slipped in.
const cfg = readFileSync(join(out, 'app/frame-config.js'), 'utf8');
if (!/FRAME_CONFIG = \{\};/.test(cfg)) throw new Error('frame-config.js is not the empty placeholder');

writeFileSync(join(out, 'package.json'), JSON.stringify({
  name: 'kitchen-frame-tv',
  version,
  description: 'Kitchen frame family dashboard (calendar, lists, recipes, photos) for Samsung TVs, as a TizenBrew app module.',
  license: 'MIT',
  packageType: 'app',
  appName: 'Kitchen Frame',
  appPath: 'app/index.html',
  keys: MEDIA_KEYS,
  files: ['app', 'README.md'],
}, null, 2) + '\n');
writeFileSync(join(out, 'README.md'), `# Kitchen Frame for TizenBrew

The kitchen frame dashboard as a TizenBrew application module. It starts with demo data; press the
Red key (or accept the first-run prompt) to enter your Worker address and DASHBOARD_KEY.

Source: https://github.com/huntsyea/kitchen-frame (tizen/).
`);
const tgz = execFileSync('npm', ['pack', '--silent', '--pack-destination', join(here, 'dist')], { cwd: out, encoding: 'utf8' }).trim();
console.log(`Built tizen/dist/tizenbrew/ and tizen/dist/${tgz} (not published).`);
