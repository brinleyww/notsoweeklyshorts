// fx.ts names Better Editor's numbers ($SLIDE.pull, and $s(f, drag) for a row of a table): this makes them loads from the
// table at T, and lists them for tas/tas-fx.js, which fills that table. The list goes into the wasm itself (section "fx").
const ROWS = { s: 9, i: 11, t: 11, v: 4, b: 3, r: 4, p: 6, k: 2, w: 2 };
export function numbers(source) {
  const at = new Map(), scalars = [], rows = {};
  const OR = String.raw`(?:\?(-?[\d.]+(?:e\d+)?))?`;
  const row = new RegExp(String.raw`\$([${Object.keys(ROWS).join('')}])\(([^,()]+), ([\w.]+)(?:\[(\d+)\])?${OR}(?:, ([^()]+))?\)`, 'g'), one = new RegExp(String.raw`\$([A-Z][A-Z_]*(?:\.\w+)*)${OR}`, 'g');
  const code = source.replace(/^\s*\/\/.*$/gm, '');
  for (const [, path, or] of code.matchAll(one)) {
    if (!at.has(path)) at.set(path, scalars.push([path, or ? +or : 0]) - 1);
    else if (scalars[at.get(path)][1] !== (or ? +or : 0)) throw new Error(`fx.ts: ${path} has two stand-ins`);
  }
  for (const [, t, , path, n = '1', or] of code.matchAll(row)) {
    const r = (rows[t] ??= { fields: [], width: 0, n: ROWS[t] }), was = r.fields.find((f) => f[0] === path), or1 = or ? +or : 0;
    if (!was) r.fields.push([path, +n, or1, r.width]), (r.width += +n);
    else if (was[1] !== +n || was[2] !== or1) throw new Error(`fx.ts: ${t} ${path} is written two ways`);
  }
  let size = scalars.length;
  for (const r of Object.values(rows)) (r.at = size), (size += r.n * r.width);
  const js = code
    .replace(row, (_, t, r, path, n, or, k) => { const q = rows[t], f = q.fields.find((x) => x[0] === path); return `load<f64>(T + (${r}) * ${q.width * 8}${k ? ` + ((${k}) << 3)` : ''}, ${(q.at + f[3]) * 8})`; })
    .replace(one, (_, path) => `load<f64>(T, ${at.get(path) * 8})`);
  const own = /class Rec \{([^}]*)\}/.exec(code)[1].match(/\w+(?=: f64)/g);
  return { code: js, list: { scalars, rows, size, own } };
}
export function withList(wasm, list) {
  const body = Buffer.concat([Buffer.from([2]), Buffer.from('fx'), Buffer.from(JSON.stringify(list))]), n = [];
  for (let v = body.length; ; ) { const b = v & 127; v >>>= 7; n.push(v ? b | 128 : b); if (!v) break; }
  return Buffer.concat([wasm, Buffer.from([0, ...n]), body]);
}
