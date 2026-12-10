/* Builds the connector another AI app installs (docs/ARCHITECTURE.md, Connector):
 *   dist/connector/bridge.cjs     connector/bridge.mjs and what it imports, as one file
 *   dist/connector/ShotRef.mcpb   that file with connector/manifest.json and the icon, zipped the way the Claude desktop app takes it
 * build.mjs runs it after the page; `node scripts/build-connector.mjs` runs it alone. The files are the same for the same sources
 * (fixed dates inside the zip), so a rebuild changes nothing.
 */
import { build } from 'esbuild';
import fs from 'fs';
import zlib from 'zlib';
import { fileURLToPath } from 'url';
import path from 'path';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const at = (...p) => path.join(root, ...p);

/* CRC-32 of a Buffer: Node's own where it has one (20.15, 22.2 and later), else worked out here */
let crcTable = null;
const crc32 = buf => {
  if (typeof zlib.crc32 === 'function') return zlib.crc32(buf);
  if (!crcTable) { crcTable = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; crcTable[n] = c >>> 0; } }
  let c = 0xFFFFFFFF; for (let i = 0; i < buf.length; i++) c = crcTable[(c ^ buf[i]) & 0xFF] ^ (c >>> 8);
  return (c ^ 0xFFFFFFFF) >>> 0;
};
/* a zip of [name, Buffer] entries (deflate; no folders' own entries, no dates that change) */
export function zip(entries) {
  const parts = [], central = [];
  let offset = 0;
  for (const [name, data] of entries) {
    const nm = Buffer.from(name, 'utf8'), body = zlib.deflateRawSync(data, { level: 9 }), crc = crc32(data);
    const head = Buffer.alloc(30);
    head.writeUInt32LE(0x04034b50, 0); head.writeUInt16LE(20, 4); head.writeUInt16LE(0x0800, 6); head.writeUInt16LE(8, 8);
    head.writeUInt16LE(0, 10); head.writeUInt16LE(0x21, 12); /* 1980-01-01 */
    head.writeUInt32LE(crc, 14); head.writeUInt32LE(body.length, 18); head.writeUInt32LE(data.length, 22); head.writeUInt16LE(nm.length, 26); head.writeUInt16LE(0, 28);
    const cen = Buffer.alloc(46);
    cen.writeUInt32LE(0x02014b50, 0); cen.writeUInt16LE(20, 4); cen.writeUInt16LE(20, 6); cen.writeUInt16LE(0x0800, 8); cen.writeUInt16LE(8, 10);
    cen.writeUInt16LE(0, 12); cen.writeUInt16LE(0x21, 14);
    cen.writeUInt32LE(crc, 16); cen.writeUInt32LE(body.length, 20); cen.writeUInt32LE(data.length, 24); cen.writeUInt16LE(nm.length, 28);
    cen.writeUInt32LE(0, 38); /* attributes */ cen.writeUInt32LE(offset, 42);
    parts.push(head, nm, body); central.push(cen, nm);
    offset += head.length + nm.length + body.length;
  }
  const cd = Buffer.concat(central), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10); end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, cd, end]);
}

export async function buildConnector({ debug = false } = {}) {
  const version = JSON.parse(fs.readFileSync(at('package.json'), 'utf8')).version;
  const r = await build({ entryPoints: [at('connector/bridge.mjs')], bundle: true, minify: !debug, platform: 'node', format: 'cjs', target: 'node18', write: false, legalComments: 'none', logLevel: 'warning', define: { __BRIDGE_VERSION__: JSON.stringify(version) } });
  const js = Buffer.from(r.outputFiles[0].text, 'utf8');
  /* the tool list, read through a bundle too (the sources are ES modules in a package that is not marked as one) */
  const lib = await build({ stdin: { contents: "export { AI_TOOLS } from './src/ai/tools.js'; export { linkTools } from './src/ai/connector.js';", resolveDir: root }, bundle: true, format: 'esm', write: false, logLevel: 'warning' });
  const { AI_TOOLS, linkTools } = await import('data:text/javascript;base64,' + Buffer.from(lib.outputFiles[0].text, 'utf8').toString('base64'));
  const manifest = JSON.parse(fs.readFileSync(at('connector/manifest.json'), 'utf8'));
  manifest.version = version;
  /* the list the app shows before the connector runs: each tool's name and its first sentence */
  manifest.tools = linkTools(AI_TOOLS).map(t => ({ name: t.name, description: String(t.description).split(/(?<=\.)\s/)[0].slice(0, 240) }));
  fs.mkdirSync(at('dist/connector'), { recursive: true });
  fs.writeFileSync(at('dist/connector/bridge.cjs'), js);
  const pack = zip([
    ['manifest.json', Buffer.from(JSON.stringify(manifest, null, 2) + '\n', 'utf8')],
    ['icon.png', fs.readFileSync(at('branding/png/app-icon-256.png'))],
    ['server/index.js', js],
  ]);
  fs.writeFileSync(at('dist/connector/ShotRef.mcpb'), pack);
  return { bridge: js.length, pack: pack.length };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const r = await buildConnector({ debug: process.argv.includes('--debug') });
  console.log('ok connector', (r.bridge / 1024).toFixed(0) + ' KB bridge,', (r.pack / 1024).toFixed(0) + ' KB ShotRef.mcpb');
}
