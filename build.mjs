import { build } from 'esbuild';
import fs from 'fs';
const debug = process.argv.includes('--debug');
/* the About window's Licences list: the libraries bundled into the page, plus the desktop app's own (shown only there) */
/* licence files are hard-wrapped at ~80 columns: join each paragraph into one line so the window wraps it to its own width */
const reflow = t => t.replace(/\r/g, '').trim().split(/\n\s*\n/).map(p => p.replace(/\s*\n\s*/g, ' ')).join('\n\n');
/* a side copy (worktree) inside the project has no libraries of its own: it uses the nearest node_modules above it, as Node does */
let NM = 'node_modules'; while (!fs.existsSync(NM + '/three') && NM.length < 60) NM = '../' + NM;
const lic = (name, desktop) => {
  const dir = NM + '/' + name;
  const file = ['LICENSE', 'LICENSE.md', 'LICENSE.txt'].map(f => dir + '/' + f).find(f => fs.existsSync(f));
  if (!file) { console.error('ShotRef build: no licence file in ' + dir); process.exit(1); }
  return { name, version: JSON.parse(fs.readFileSync(dir + '/package.json', 'utf8')).version, desktop, text: reflow(fs.readFileSync(file, 'utf8')) };
};
/* the last seven are bundled into the connector's bridge (scripts/build-connector.mjs), which ships beside the desktop app */
const LICENSES = [lic('three', false), lic('mp4-muxer', false), lic('@anthropic-ai/sdk', false), lic('electron', true), lic('electron-updater', true),
  ...['@modelcontextprotocol/sdk', 'zod', 'ajv', 'ajv-formats', 'fast-uri', 'fast-deep-equal', 'json-schema-traverse'].map(n => lic(n, true))];
const BUILD_DATE = new Date().toISOString().slice(0, 10);
/* the car chase demo (gear menu, first-run window) travels in the page: the sample project as a JSON value */
let DEMO;
try { DEMO = JSON.parse(fs.readFileSync('samples/street-chase.shotref', 'utf8')); if (!DEMO || DEMO.app !== 'ShotRef' || !DEMO.state) throw new Error('not a project'); }
catch (e) { console.error('ShotRef build: samples/street-chase.shotref is missing or is not a project file'); process.exit(1); }
/* What's new: the page has the notes in it, and dist/version.json tells the hosted page about a newer version (src/web-updates.js) */
const VERSION = JSON.parse(fs.readFileSync('package.json', 'utf8')).version, NOTES = JSON.parse(fs.readFileSync('electron/whats-new.json', 'utf8'));
const r = await build({ entryPoints: ['src/main.js'], bundle: true, minify: !debug, sourcemap: debug ? 'inline' : false, format: 'iife', write: false, loader: { '.webp': 'dataurl' }, target: 'es2020', legalComments: 'none', define: { __APP_VERSION__: JSON.stringify(VERSION), __NOTES__: JSON.stringify(NOTES), __BUILD_DATE__: JSON.stringify(BUILD_DATE), __LICENSES__: JSON.stringify(LICENSES), __DEMO__: JSON.stringify(DEMO) } });
const js = r.outputFiles[0].text.replace(/<\/script/gi, '<\\/script'); /* the JS string '<\\/script' is the 8 characters <\/script */
const html = fs.readFileSync('src/index.html', 'utf8').replace('<script>/*APP*/</script>', () => '<script>' + js + '</script>')
  .replace('<title>ShotRef</title>', m => m + '\n<meta name="version" content="' + VERSION + '">'); /* scripts/publish-web.mjs checks it */
fs.mkdirSync('dist', { recursive: true });
const out = debug ? 'dist/ShotRef.debug.html' : 'dist/ShotRef.html';
fs.writeFileSync(out, html);
if (!debug) fs.writeFileSync('dist/version.json', JSON.stringify({ version: VERSION, notes: NOTES }) + '\n');
console.log('ok', (html.length/1024).toFixed(0) + ' KB' + (debug ? ' (debug: ' + out + ')' : ''));
/* the connector another AI app installs (the desktop app ships it beside itself; the page never loads it) */
if (!debug) { const { buildConnector } = await import('./scripts/build-connector.mjs'); const c = await buildConnector(); console.log('ok connector', (c.bridge / 1024).toFixed(0) + ' KB bridge,', (c.pack / 1024).toFixed(0) + ' KB ShotRef.mcpb'); }
