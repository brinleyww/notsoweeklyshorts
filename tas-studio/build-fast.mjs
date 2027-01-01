// Builds tas/tas-fast.wasm from src/fast/ (AssemblyScript), and gives tas/polytrack_physics_tas.wasm the exports it uses.
// node tas-studio/build-fast.mjs   Needs assemblyscript: npm i -D assemblyscript, or set ASC to an assemblyscript package folder.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { numbers, withList } from './src/fast/numbers.mjs';

const here = path.dirname(fileURLToPath(import.meta.url)), dir = process.env.ASC;
const asc = (await import(dir ? pathToFileURL(path.join(dir, 'dist/asc.js')).href : 'assemblyscript/asc')).default;
const files = {}, src = path.join(here, 'src/fast'), fx = numbers(fs.readFileSync(path.join(src, 'fx.ts'), 'utf8'));
const { error, stderr } = await asc.main(['frame.ts', '-O3', '--converge', '--runtime', 'stub', '--importMemory', '--importTable', '--noAssert', '--enable', 'simd', '-o', 'out.wasm'], {
  readFile: (name) => { const f = path.join(src, name); return name === 'fx.ts' ? fx.code : fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : null; },
  writeFile: (name, data) => { files[name] = data; },
  listFiles: () => [],
});
if (error) { console.error(stderr.toString()); throw error; }
fs.writeFileSync(path.join(here, '../tas/tas-fast.wasm'), withList(files['out.wasm'], fx.list));
console.log('tas-fast.wasm', files['out.wasm'].length);

const phys = path.join(here, '../tas/polytrack_physics_tas.wasm'), was = fs.readFileSync(phys);
const { expose, FAST_EXPORTS } = await import('./src/core/expose.ts');
const now = expose(was, FAST_EXPORTS);
if (now) { fs.writeFileSync(phys, now); console.log('polytrack_physics_tas.wasm', was.length, '->', now.length); }
