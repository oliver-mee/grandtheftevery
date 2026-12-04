import * as esbuild from 'esbuild';
import fs from 'node:fs';
const root = new URL('..', import.meta.url).pathname;
const version = JSON.parse(fs.readFileSync(root + 'version.json', 'utf8'));
const branding = process.env.EVERY_BRANDING !== 'false';
const out = process.env.OUT || root + 'dist';
fs.rmSync(out, { recursive: true, force: true }); fs.mkdirSync(out, { recursive: true });
// hashed asset manifest: assets/dist/<k> -> dist/assets/<name>.<hash>.<ext>
import crypto from 'node:crypto';
const manifest = {};
const walk = (d, rel = '') => { if (!fs.existsSync(d)) return; for (const f of fs.readdirSync(d)) { const p = d + '/' + f, r = rel ? rel + '/' + f : f; if (fs.statSync(p).isDirectory()) walk(p, r); else { const buf = fs.readFileSync(p); const hsh = crypto.createHash('sha256').update(buf).digest('hex').slice(0, 10); const dot = r.lastIndexOf('.'); const name = 'assets/' + r.slice(0, dot) + '.' + hsh + r.slice(dot); fs.mkdirSync(out + '/' + name.replace(/\/[^/]+$/, ''), { recursive: true }); fs.writeFileSync(out + '/' + name, buf); manifest[r] = name; } } };
// gte-sim WASM ships as a hashed asset
const wasmSrc = root + 'crates/gte-sim/pkg/gte_sim_bg.wasm'; if (fs.existsSync(wasmSrc)) { fs.mkdirSync(root + 'assets/dist/wasm', { recursive: true }); fs.copyFileSync(wasmSrc, root + 'assets/dist/wasm/gte_sim_bg.wasm'); }
walk(root + 'assets/dist');
fs.writeFileSync(out + '/manifest.json', JSON.stringify(manifest, null, 1));
await esbuild.build({
  entryPoints: [root + 'src/main.ts'], bundle: true, format: 'esm', minify: true, target: 'es2022', outfile: out + '/game.js',
  sourcemap: false, legalComments: 'eof', loader: { '.md': 'text' }, logLevel: 'warning',
  define: { __PHASE__: String(version.phase || 6), __MANIFEST__: JSON.stringify(manifest), __VERSION__: JSON.stringify(version.version), __NOTES__: JSON.stringify(version.notes), __EVERY_BRANDING__: String(branding) },
});
const css = fs.readFileSync(root + 'src/ui/style.css', 'utf8');
fs.writeFileSync(out + '/index.html', fs.readFileSync(root + 'index.html', 'utf8').replace('/*CSS*/', css).replace('/*VERSION*/', version.version));
fs.copyFileSync(root + 'version.json', out + '/version.json');
fs.copyFileSync(root + 'docs/CHANGELOG.md', out + '/CHANGELOG.md');
fs.copyFileSync(root + 'assets/ASSETS.md', out + '/ASSETS.md');
const size = fs.statSync(out + '/game.js').size;
console.log('built', version.version, 'branding=' + branding, 'game.js', (size / 1024 / 1024).toFixed(2) + ' MB');
