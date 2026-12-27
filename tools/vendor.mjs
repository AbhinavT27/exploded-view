// Rebuilds vendor/: three.js, bundled and minified with only what the page uses, so
// that it needs no build step and no outside server.   node tools/vendor.mjs
import { build } from 'esbuild';
import { copyFileSync, mkdirSync, readFileSync, readdirSync } from 'node:fs';

mkdirSync('vendor', { recursive: true });
// three.js: only what src/ actually uses
const names = new Set();
const walk = (d) => { for (const f of readdirSync(d, { withFileTypes: true })) { const p = `${d}/${f.name}`; if (f.isDirectory()) walk(p); else if (p.endsWith('.js')) for (const m of readFileSync(p, 'utf8').matchAll(/\bTHREE\.([A-Za-z0-9_]+)/g)) names.add(m[1]); } };
walk('src');
const all = await import('three');
const used = [...names].filter((n) => n in all).sort();
const common = { bundle: true, format: 'esm', platform: 'browser', minify: true, legalComments: 'none', target: 'es2022' };
await build({ ...common, stdin: { contents: `export { ${used.join(', ')} } from 'three';`, resolveDir: '.' }, outfile: 'vendor/three.min.js', banner: { js: '/*! three.js 0.188.0, MIT, https://threejs.org */' } });
copyFileSync('node_modules/three/LICENSE', 'vendor/three.LICENSE');
console.log(used.length, 'names from three.js');
