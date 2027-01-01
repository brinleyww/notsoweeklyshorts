// Builds polytrack_physics_packed.wasm: the game's physics, plus pack.ts (AssemblyScript), which keeps a big track's
// triangles in a tenth of the memory. Two of the game's own functions ask it first when a track is packed.
// node physics-packed/build.mjs   Needs assemblyscript and binaryen: npm i -D, or set MODULES to a node_modules folder.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url)), dir = process.env.MODULES;
const load = async (name, file) => (await import(dir ? pathToFileURL(path.join(dir, name, file)).href : name + '/' + file)).default;
const asc = await load('assemblyscript', 'dist/asc.js'), binaryen = await load('binaryen', 'index.js');

const files = {};
const { error, stderr } = await asc.main(['pack.ts', '-O3', '--converge', '--runtime', 'stub', '--importMemory', '--importTable', '--noAssert', '--enable', 'bulk-memory', '-o', 'p.wasm', '-t', 'p.wat'], {
  readFile: (name) => { const f = path.join(here, name); return fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : null; },
  writeFile: (name, data) => { files[name] = data; },
  listFiles: () => [],
});
if (error) { console.error(stderr.toString()); throw error; }

const game = binaryen.readBinary(fs.readFileSync(path.join(here, '../polytrack_physics.wasm')));
game.setFeatures(binaryen.Features.All);
const text = game.emitText(), lines = text.split('\n');

// pack.ts's functions, renamed, with the physics' own type for (i32, i32, i32) -> ().
const own = [];
let inside = false;
for (const l of files['p.wat'].split('\n')) {
  if (l.startsWith(' (func ')) inside = true;
  else if (/^ \(|^\)/.test(l)) inside = false;
  if (inside) own.push(l);
}
const type = [...text.matchAll(/\(type (\$\S+) \(func( \(param i32 i32 i32\))?\)\)/g)].find((m) => m[2])[1];
const fns = own.join('\n').replace(/\$pack\//g, '$pack_').replace(/\(type \$\S+\)/g, `(type ${type})`).replace(/ \(export[^)]*\)/g, '');

const funcAt = (n) => lines.findIndex((l) => l.startsWith(` (func $${n} `));
// 142: a ray through the tree.
let at = funcAt(142) + 1;
while (/^\s*\((local|param|result) /.test(lines[at])) at++;
lines.splice(at, 0, '  (if (i32.lt_s (i32.load offset=56 (local.get $0)) (i32.const 0)) (then (call $pack_packRay (i32.load offset=168 (local.get $0)) (local.get $1) (local.get $2) (local.get $3) (local.get $4) (local.get $5)) (return)))');
// 326: a box through the tree, right before the walk over its nodes.
const start = funcAt(326), end = lines.findIndex((l, i) => i > start && l.startsWith(' (func '));
at = -1;
for (let i = start; i < end && at < 0; i++)
  if (/local\.tee \$9/.test(lines[i]) && /i32\.load offset=56/.test(lines[i + 1]) && /local\.get \$4/.test(lines[i + 2])) at = i;
if (at < 0) throw new Error('The physics is laid out another way');
while (!/^\s*\(if\s*$/.test(lines[at])) at--;
const leave = lines.slice(start, end).join('\n').match(/\(block (\$\S+)/)[1];
lines.splice(at, 0, `(if (i32.lt_s (i32.load offset=56 (local.get $4)) (i32.const 0)) (then (call $pack_packBox (i32.load offset=168 (local.get $4)) (i32.add (local.get $5) (i32.const 8)) (local.get $2) (local.get $3)) (br ${leave})))`);

const all = lines.join('\n'), out = binaryen.parseText(all.slice(0, all.lastIndexOf(')')) + fns + '\n)\n');
out.setFeatures(binaryen.Features.All);
if (!out.validate()) throw new Error('The packed physics is not valid');
const file = path.join(here, '../polytrack_physics_packed.wasm');
fs.writeFileSync(file, out.emitBinary());
console.log('polytrack_physics_packed.wasm', fs.statSync(file).size);
