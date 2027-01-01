// A run's keys. Everywhere in the studio they are one byte per millisecond (bits below); text is how people read,
// write and share them:
//   0,w                      from 0 ms W is held
//   1000,wd                  from 1000 ms W and D (a line lists everything held)
//   2000,none
//   tap 3000 3400 a 20 30    A for 20 ms, then 30 ms of what was held before, over and over until 3400
//   # a note
export const W = 1, A = 2, S = 4, D = 8, R = 16;
export const KEY_NAMES = ['w', 'a', 's', 'd', 'r'] as const;
export const MAX_TICKS = 5999999;

export interface Change { t: number; k: number }
export interface Note { t: number; text: string }
export interface Problem { line: number; bad: boolean; text: string }
export interface Script { changes: Change[]; notes: Note[]; problems: Problem[]; lines: { line: number; from: number; to: number }[] }

export function keysText(k: number): string {
  let s = '';
  for (let b = 0; b < 5; b++) if (k & (1 << b)) s += KEY_NAMES[b];
  return s || 'none';
}
export function readKeys(text: string): number | null {
  const t = text.trim().toLowerCase();
  if (t === 'none' || t === '-' || t === '') return 0;
  let k = 0;
  for (const c of t) {
    const b = KEY_NAMES.indexOf(c as 'w');
    if (b < 0) return null;
    k |= 1 << b;
  }
  return k;
}

const whole = (s: string) => (/^\d+$/.test(s) ? Number(s) : NaN);

export function parse(text: string): Script {
  const problems: Problem[] = [], notes: Note[] = [], lines: Script['lines'] = [];
  const items: { line: number; t: number; k: number; to: number; on: number; off: number }[] = [];
  let loose: string[] = [];
  const say = (line: number, bad: boolean, text: string) => problems.push({ line, bad, text });
  text.split(/\r\n|\r|\n/).forEach((raw, n) => {
    const line = n + 1, cut = raw.indexOf('#'), body = (cut < 0 ? raw : raw.slice(0, cut)).trim(), note = cut < 0 ? '' : raw.slice(cut + 1).trim();
    let at = -1;
    if (body) {
      const tap = /^tap\b/i.test(body);
      const f = tap ? body.split(/[\s,]+/) : body.split(/\s*[,;\t ]\s*/);
      if (tap) {
        const [, a, b, keys, on, off] = f, k = readKeys(keys ?? 'x');
        const v = [a, b, on, off].map((x) => whole(x ?? ''));
        if (f.length !== 6 || v.some((x) => x !== x)) say(line, true, 'A tap is: tap start end keys on off, e.g. tap 3000 3400 a 20 30');
        else if (k === null) say(line, true, `“${keys}” has a key that isn't w a s d r`);
        else if (v[1] <= v[0]) say(line, true, 'This tap ends before it starts');
        else if (v[2] < 1 || v[3] < 1) say(line, true, 'A tap needs at least 1 ms on and 1 ms off');
        else if (v[1] > MAX_TICKS) say(line, true, `Runs end at ${MAX_TICKS} ms`);
        else items.push({ line, t: (at = v[0]), k, to: v[1], on: v[2], off: v[3] });
      } else {
        const t = whole(f[0]), k = readKeys(f.slice(1).join(''));
        if (t !== t) say(line, true, `“${f[0]}” isn't a time in ms`);
        else if (f.length < 2) say(line, true, 'Write the keys after the time, e.g. 1000,wd (or none)');
        else if (k === null) say(line, true, `“${f.slice(1).join('')}” has a key that isn't w a s d r`);
        else if (t > MAX_TICKS) say(line, true, `Runs end at ${MAX_TICKS} ms`);
        else items.push({ line, t: (at = t), k, to: -1, on: 0, off: 0 });
      }
    }
    if (note) at >= 0 ? notes.push({ t: at, text: note }) : loose.push(note);
    if (at >= 0) {
      for (const l of loose) notes.push({ t: at, text: l });
      loose = [];
    }
  });
  const order = items.map((x, i) => ({ x, i })).sort((p, q) => p.x.t - q.x.t || p.i - q.i).map((p) => p.x);
  const out: Change[] = [];
  let held = 0;
  const put = (t: number, k: number) => {
    while (out.length && out[out.length - 1].t >= t) out.pop();
    if ((out.length ? out[out.length - 1].k : 0) !== k) out.push({ t, k });
  };
  order.forEach((x, i) => {
    const next = i + 1 < order.length ? order[i + 1].t : Infinity;
    if (x.to < 0) {
      if (next === x.t) say(x.line, false, 'Another line has the same time: the later one counts');
      put(x.t, (held = x.k));
      lines.push({ line: x.line, from: x.t, to: next });
      return;
    }
    const to = Math.min(x.to, next);
    if (to < x.to) say(x.line, false, 'The next line cuts this tap short');
    for (let t = x.t; t < to; t += x.on + x.off) {
      put(t, x.k);
      if (t + x.on < to) put(t + x.on, held);
    }
    put(to, held);
    lines.push({ line: x.line, from: x.t, to });
  });
  for (const l of loose) notes.push({ t: out.length ? out[out.length - 1].t : 0, text: l });
  return { changes: out, notes, problems: problems.sort((p, q) => p.line - q.line), lines };
}

// Text for a list of changes. Steady alternations of three taps or more become one tap line.
export function format(changes: Change[], notes: Note[] = [], taps = true): string {
  const out: { t: number; s: string }[] = [], n = changes.length;
  let i = 0;
  while (i < n) {
    if (taps && i > 0) {
      const base = changes[i - 1].k, k = changes[i].k;
      if (i + 1 < n && changes[i + 1].k === base) {
        const on = changes[i + 1].t - changes[i].t, off = i + 2 < n && changes[i + 2].k === k ? changes[i + 2].t - changes[i + 1].t : 0;
        let j = i, count = 0;
        while (off && j + 1 < n && changes[j].k === k && changes[j + 1].k === base && changes[j + 1].t - changes[j].t === on && (j === i || changes[j].t - changes[j - 1].t === off)) {
          j += 2;
          count++;
        }
        if (count >= 3) {
          // Up to where the last one is let go: `held` is base again from there.
          out.push({ t: changes[i].t, s: `tap ${changes[i].t} ${changes[j - 1].t} ${keysText(k)} ${on} ${off}` });
          i = j;
          continue;
        }
      }
    }
    out.push({ t: changes[i].t, s: `${changes[i].t},${keysText(changes[i].k)}` });
    i++;
  }
  for (const x of notes) {
    const at = out.findIndex((o) => o.t >= x.t);
    const text = `# ${x.text}`;
    at < 0 ? out.push({ t: x.t, s: text }) : out[at].t === x.t && !out[at].s.includes('#') ? (out[at].s += '  ' + text) : out.splice(at, 0, { t: x.t, s: text });
  }
  return out.map((o) => o.s).join('\n') + (out.length ? '\n' : '');
}

export function toKeys(changes: Change[], ticks: number): Uint8Array {
  const u = new Uint8Array(ticks);
  for (let i = 0; i < changes.length; i++) {
    const a = changes[i].t, b = i + 1 < changes.length ? changes[i + 1].t : ticks;
    if (a >= ticks) break;
    u.fill(changes[i].k, a, Math.min(b, ticks));
  }
  return u;
}
export function toChanges(keys: Uint8Array): Change[] {
  const out: Change[] = [];
  let k = 0;
  for (let t = 0; t < keys.length; t++)
    if (keys[t] !== k) out.push({ t, k: (k = keys[t]) });
  return out;
}
export function keyAt(changes: Change[], t: number): number {
  let lo = 0, hi = changes.length;
  while (lo < hi) {
    const m = (lo + hi) >> 1;
    if (changes[m].t <= t) lo = m + 1;
    else hi = m;
  }
  return lo ? changes[lo - 1].k : 0;
}
export const lastChange = (c: Change[]) => (c.length ? c[c.length - 1].t : 0);

// The time spans one key is held.
export function holds(changes: Change[], bit: number, end: number): [number, number][] {
  const out: [number, number][] = [];
  let from = -1;
  for (const c of changes) {
    if (c.k & bit) from < 0 && (from = c.t);
    else if (from >= 0) {
      out.push([from, c.t]);
      from = -1;
    }
  }
  if (from >= 0 && end > from) out.push([from, end]);
  return out;
}
// Presses or lets go of one key from a up to b.
export function paint(changes: Change[], bit: number, a: number, b: number, on: boolean): Change[] {
  if (b <= a) return changes;
  const out: Change[] = [], put = (t: number, k: number) => {
    if (out.length && out[out.length - 1].t === t) out.pop();
    if ((out.length ? out[out.length - 1].k : 0) !== k) out.push({ t, k });
  };
  const set = (k: number) => (on ? k | bit : k & ~bit), end = keyAt(changes, b);
  let opened = false, prev = 0;
  for (const c of changes) {
    if (c.t < a) put(c.t, c.k);
    else {
      if (!opened) {
        put(a, set(prev));
        opened = true;
      }
      if (c.t < b) put(c.t, set(c.k));
      else {
        if (prev !== -1) put(b, end);
        prev = -1;
        put(c.t, c.k);
        continue;
      }
    }
    prev = c.k;
  }
  if (!opened) put(a, set(prev));
  if (prev !== -1) put(b, end);
  return out;
}
