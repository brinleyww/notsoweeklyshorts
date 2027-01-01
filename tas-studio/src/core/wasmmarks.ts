// Rewrites the game's physics binary so it notes every 4 KB page of memory it writes: before each store, one byte at
// marksBase + (address >>> shift) is set. The code is otherwise the same, so results are bit for bit the game's.
// Until arm() is called shift is 31 and the byte lands in the unused first words of memory.
//
// Exports added: tas_mb and tas_sh (the two globals above) and tas_sp (the stack pointer, put back after a trap).

const PARKED_BASE = 16;
const PARKED_SHIFT = 31;
export const PAGE_SHIFT = 12;
export const PAGE_BYTES = 1 << PAGE_SHIFT;

class Out {
  buf = new Uint8Array(1 << 20);
  n = 0;
  room(k: number) {
    if (this.n + k <= this.buf.length) return;
    const b = new Uint8Array(Math.max(this.buf.length * 2, this.n + k));
    b.set(this.buf.subarray(0, this.n));
    this.buf = b;
  }
  u8(...v: number[]) {
    this.room(v.length);
    for (const x of v) this.buf[this.n++] = x;
  }
  bytes(b: Uint8Array) {
    this.room(b.length);
    this.buf.set(b, this.n);
    this.n += b.length;
  }
  u32(v: number) {
    this.room(5);
    do {
      const b = v & 127;
      v >>>= 7;
      this.buf[this.n++] = v ? b | 128 : b;
    } while (v);
  }
  s32(v: number) {
    this.room(5);
    for (;;) {
      const b = v & 127;
      v >>= 7;
      if ((v === 0 && !(b & 64)) || (v === -1 && b & 64)) {
        this.buf[this.n++] = b;
        return;
      }
      this.buf[this.n++] = b | 128;
    }
  }
  name(s: string) {
    this.u32(s.length);
    for (let i = 0; i < s.length; i++) this.u8(s.charCodeAt(i));
  }
  done() {
    return this.buf.slice(0, this.n);
  }
}

const I32 = 0x7f, I64 = 0x7e, F32 = 0x7d, F64 = 0x7c;
// Store opcode -> type of the value stored.
const STORES: Record<number, number> = { 0x36: I32, 0x37: I64, 0x38: F32, 0x39: F64, 0x3a: I32, 0x3b: I32, 0x3c: I64, 0x3d: I64, 0x3e: I64 };

export function markWasm(src: Uint8Array): Uint8Array {
  let p = 0;
  const u32 = () => {
    let r = 0, s = 0, b;
    do {
      b = src[p++];
      r |= (b & 127) << s;
      s += 7;
    } while (b & 128);
    return r >>> 0;
  };
  // Not `p += u32()`: that reads p before u32 moves it.
  const skipBytes = () => {
    const n = u32();
    p += n;
  };
  const skipLeb = () => {
    while (src[p++] & 128);
  };

  // First pass: how many types, functions and globals there are, and each function's parameter count.
  const sections: { id: number; from: number; to: number }[] = [];
  p = 8;
  while (p < src.length) {
    const id = src[p++], n = u32();
    sections.push({ id, from: p, to: p + n });
    p += n;
  }
  const typeParams: number[] = [];
  let imports = 0, importGlobals = 0, globals = 0;
  const funcTypes: number[] = [], importTypes: number[] = [];
  for (const s of sections) {
    p = s.from;
    if (s.id === 1) {
      for (let k = u32(); k--; ) {
        if (src[p++] !== 0x60) throw new Error('wasm: a type is not a function');
        const np = u32();
        typeParams.push(np);
        p += np;
        skipBytes();
      }
    } else if (s.id === 2) {
      for (let k = u32(); k--; ) {
        skipBytes();
        skipBytes();
        const kind = src[p++];
        if (kind === 0) {
          importTypes.push(u32());
          imports++;
        } else if (kind === 3) {
          p += 2;
          importGlobals++;
        } else {
          if (kind === 1) p++;
          const fl = u32();
          u32();
          if (fl & 1) u32();
        }
      }
    } else if (s.id === 3) for (let k = u32(); k--; ) funcTypes.push(u32());
    else if (s.id === 6) globals = u32();
  }
  const markType = typeParams.length, markFunc = imports + funcTypes.length;
  const gBase = importGlobals + globals, gShift = gBase + 1;

  const out = new Out();
  out.bytes(src.subarray(0, 8));
  const section = (id: number, body: Out) => {
    out.u8(id);
    out.u32(body.n);
    out.bytes(body.buf.subarray(0, body.n));
  };

  for (const s of sections) {
    p = s.from;
    const b = new Out();
    if (s.id === 1) {
      b.u32(u32() + 1);
      b.bytes(src.subarray(p, s.to));
      b.u8(0x60, 2, I32, I32, 0);
      section(1, b);
    } else if (s.id === 3) {
      b.u32(u32() + 1);
      b.bytes(src.subarray(p, s.to));
      b.u32(markType);
      section(3, b);
    } else if (s.id === 6) {
      b.u32(u32() + 2);
      b.bytes(src.subarray(p, s.to));
      b.u8(I32, 1, 0x41);
      b.s32(PARKED_BASE);
      b.u8(0x0b, I32, 1, 0x41);
      b.s32(PARKED_SHIFT);
      b.u8(0x0b);
      section(6, b);
    } else if (s.id === 7) {
      b.u32(u32() + 3);
      b.bytes(src.subarray(p, s.to));
      for (const [name, g] of [['tas_mb', gBase], ['tas_sh', gShift], ['tas_sp', 0]] as const) {
        b.name(name);
        b.u8(3);
        b.u32(g);
      }
      section(7, b);
    } else if (s.id === 10) {
      const k = u32();
      b.u32(k + 1);
      for (let i = 0; i < k; i++) {
        const n = u32(), end = p + n;
        const f = func(typeParams[funcTypes[i]], end);
        b.u32(f.n);
        b.bytes(f.buf.subarray(0, f.n));
        p = end;
      }
      const f = rangeFunc();
      b.u32(f.n);
      b.bytes(f.buf.subarray(0, f.n));
      section(10, b);
    } else {
      out.u8(s.id);
      out.u32(s.to - s.from);
      out.bytes(src.subarray(s.from, s.to));
    }
  }
  return out.done();

  function func(params: number, end: number): Out {
    const f = new Out();
    const groups = u32(), at = p;
    let locals = params;
    for (let g = groups; g--; ) {
      locals += u32();
      p++;
    }
    f.u32(groups + 4);
    f.bytes(src.subarray(at, p));
    f.u8(3, I32, 1, I64, 1, F32, 1, F64);
    const A = locals, V: Record<number, number> = { [I32]: locals + 1, [I64]: locals + 3, [F32]: locals + 4, [F64]: locals + 5 }, N = locals + 2;
    let from = p;
    const flush = (to: number) => {
      f.bytes(src.subarray(from, to));
    };
    while (p < end) {
      const start = p, op = src[p++];
      const type = STORES[op];
      if (type) {
        skipLeb();
        const offset = u32();
        flush(start);
        const v = V[type];
        f.u8(0x21);
        f.u32(v);
        f.u8(0x21);
        f.u32(A);
        f.u8(0x23);
        f.u32(gBase);
        f.u8(0x20);
        f.u32(A);
        if (offset) {
          f.u8(0x41);
          f.s32(offset | 0);
          f.u8(0x6a);
        }
        f.u8(0x23);
        f.u32(gShift);
        f.u8(0x76, 0x6a, 0x41, 1, 0x3a, 0, 0, 0x20);
        f.u32(A);
        f.u8(0x20);
        f.u32(v);
        from = start;
        continue;
      }
      if (op >= 0x28 && op <= 0x35) {
        skipLeb();
        skipLeb();
      } else if (op === 0x02 || op === 0x03 || op === 0x04) skipLeb();
      else if ((op >= 0x20 && op <= 0x24) || op === 0x0c || op === 0x0d || op === 0x10 || op === 0x41 || op === 0x42 || op === 0xd2) skipLeb();
      else if (op === 0x11) {
        skipLeb();
        skipLeb();
      } else if (op === 0x0e) for (let k = u32() + 1; k--; ) skipLeb();
      else if (op === 0x43) p += 4;
      else if (op === 0x44) p += 8;
      else if (op === 0x3f || op === 0x40) p++;
      else if (op === 0x1c) skipBytes();
      else if (op === 0xfc) {
        const sub = u32();
        if (sub === 10 || sub === 11) {
          // [dest, source or value, length]
          flush(start);
          f.u8(0x21);
          f.u32(N);
          f.u8(0x21);
          f.u32(V[I32]);
          f.u8(0x22);
          f.u32(A);
          f.u8(0x20);
          f.u32(N);
          f.u8(0x10);
          f.u32(markFunc);
          f.u8(0x20);
          f.u32(A);
          f.u8(0x20);
          f.u32(V[I32]);
          f.u8(0x20);
          f.u32(N);
          from = start;
          p += sub === 10 ? 2 : 1;
        } else if (sub > 7) throw new Error('wasm: bulk operation ' + sub);
      } else if (op === 0xfd || op === 0xfe) throw new Error('wasm: vector or atomic code');
    }
    flush(end);
    return f;
  }

  // mark(address, length): every page of the range.
  function rangeFunc(): Out {
    const f = new Out();
    f.u32(0);
    f.u8(0x20, 1, 0x45, 0x04, 0x40, 0x0f, 0x0b);
    // length = (address + length - 1) >>> shift; address >>>= shift
    f.u8(0x20, 0, 0x20, 1, 0x6a, 0x41, 1, 0x6b, 0x23);
    f.u32(gShift);
    f.u8(0x76, 0x21, 1, 0x20, 0, 0x23);
    f.u32(gShift);
    f.u8(0x76, 0x21, 0, 0x03, 0x40, 0x23);
    f.u32(gBase);
    f.u8(0x20, 0, 0x6a, 0x41, 1, 0x3a, 0, 0);
    // address++; continue while address - 1 < length
    f.u8(0x20, 0, 0x41, 1, 0x6a, 0x22, 0, 0x20, 1, 0x4d, 0x0d, 0, 0x0b, 0x0b);
    return f;
  }
}
