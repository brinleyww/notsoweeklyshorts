// The TAS tool's physics workers: lanes (the cars you edit) and the bruteforce. Both parts are from hwadz's PolyTrack TAS
// (credited on the tool's page); what is new here is that a car steps the way the site's own simulation steps it,
// so Better Editor blocks and Royale resets work, and that a try can come from the graphics card.
// Loaded by simulation_worker.bundle.js in a worker named tas-lane or tas-brute, inside the tool's sealed frame only.
importScripts("tas/tas-brute-core.js", "tas/tas-fx.js");
(() => {
const I = self.__nswsSimInternals, t = I.module, e = I.cars, i = I.stateAddr, Qa = I.Recording, tr = I.Controls, Ki = { UpdateResult: I.UpdateResult };
const own = onmessage;
onmessage = (ev) => { const d = ev.data; d && d.__tas ? __tasMsg(d) : own(ev); };

/* What a car's state holds outside the physics' memory: Better Editor's record of it, and how far Royale's resets are. */
function __tasOwn(c) {
  const r = I.royale.get(c.id), fx = __tasFxOf(c);
  return { tm: fx ? null : I.active.has(c.id) ? self.TM.fxSave(c.id) : null, fx: fx ? fx.save() : null, royale: r ? r.passed : 0 };
}
function __tasOwnBack(c, o) {
  if (null != o.fx) __tasFxOf(c).load(o.fx);
  if (null != o.tm) self.TM.fxLoad(c.id, o.tm);
  const r = I.royale.get(c.id);
  if (r) r.passed = o.royale;
}
/* Better Editor's effects on this car when the fast frame makes them (tas-fx.js). */
function __tasFxOf(c) { const F = self.__tasFastOn; return F && F.fx && F.car === c.id ? F.fx : null; }
/* One frame for the bruteforce, its state left at i. An ordinary track's car needs nothing but the physics' own call. */
const KEYS = { up: !1, right: !1, down: !1, left: !1, reset: !1, rocket: 0 };
// The state's 227 bytes and the 9 of the modes after them (i is a multiple of 8).
const STATE = { heap: null, words: new Int32Array(59) };
// The same bytes where the physics left them, for a Better Editor that takes them there (be-fast.js).
const PLACE = { b: null, v: null, u: null,
  at() { const b = t.HEAPU8.buffer; if (this.b !== b) { this.b = b; this.v = new DataView(b, i, 236); this.u = new Uint8Array(b, i, 236); } return this; },
  get view() { return this.at().v; }, get bytes() { return this.at().u; }, slice() { return this.at().u.slice().buffer; } };
function __tasDrive(c, k) {
  const id = c.id;
  if (!I.active.has(id) && !I.royale.has(id)) return void t._updateCarModel(id, 0 != (1 & k), 0 != (8 & k), 0 != (4 & k), 0 != (2 & k), 0 != (16 & k), i);
  if (__tasFxOf(c)) { const F = __tasFastMem(self.__tasFastOn); F.keys[0] = k; F.k.run(id, 1, i); return; }
  KEYS.up = 0 != (1 & k); KEYS.left = 0 != (2 & k); KEYS.down = 0 != (4 & k); KEYS.right = 0 != (8 & k); KEYS.reset = 0 != (16 & k);
  if (I.royale.has(id) || I.det.has(id)) {
    const s = I.step(c, KEYS);
    if (s.buffer !== t.HEAPU8.buffer) t.HEAPU8.set(s.subarray(0, 227), i);
    return;
  }
  // What the worker's own step does for a Better Editor car, without the objects it makes for each frame.
  const TM = self.TM, h = t.HEAPU8;
  const q = TM.fxControls(id, KEYS), held = TM.fxSkip(id, h);
  if (null != held) { h.set(new Uint8Array(held, 0, 227), i); return; }
  t._updateCarModel(id, !!q.up, !!q.right, !!q.down, !!q.left, !!q.reset, i);
  if (TM.fxStep.inPlace?.(id)) return void TM.fxStep(id, t.HEAPU8, PLACE);
  let w = STATE.heap;
  if (null == w || w.buffer !== t.HEAPU8.buffer) w = STATE.heap = new Int32Array(t.HEAPU8.buffer);
  const a = STATE.words, o = i >> 2;
  for (let n = 0; n < 57; n++) a[n] = w[o + n];
  TM.fxStep(id, t.HEAPU8, a.buffer);
  for (let n = 0; n < 57; n++) w[o + n] = a[n];
}

/*
 * The fast frame (tas-studio/src/fast, built to tas/tas-fast.wasm): the same sums as the physics' own frame, to the last bit,
 * for the frames where the car's body touches nothing; any other frame it hands to the original. It works in the
 * physics' memory and keeps its own list of the pages it wrote. Null when it did not load.
 */
function __tasFastOf(c) {
  const P = self.__tasPhys, m = self.__tasFast;
  if (!P || !m || !P.tab || 'function' == typeof m.then) return null;
  let F = self.__tasFastOn;
  if (!F) {
    const g = { ray: P.tab.get(482), near: P.tab.get(2), tri: P.tab.get(130), update: t._updateCarModel, wake: P.wake, gate: P.gate, malloc: t._malloc, free: t._free,
      atan2: Math.atan2, asin: Math.asin, exp: Math.exp, tan: Math.tan, sin: Math.sin, pow: (a, b) => a ** b, need: (kind, x, y, z) => F.fx.need(kind, x, y, z) };
    const k = new WebAssembly.Instance(m, { g, env: { memory: P.j, table: P.tab, abort() { throw new Error('the fast frame stopped'); } } }).exports;
    F = self.__tasFastOn = { k, list: self.__tasFx.listOf(m), at: 0, room: 0, block: 0, p0: 0, p1: 0, fx: null, car: -1, mem: null, res: null, resf: null, keys: null, notes: null };
    P.tab.set(482, k.ray); P.tab.set(2, k.near); P.tab.set(130, k.tri);
    t._updateCarModel = k.update;
    // The game's sine (a table of a whole turn with straight lines between) without its two divisions' remainders, where they change nothing.
    const sine = Math.sin, sines = Float64Array.from(I.sines), N = sines.length, turn = 2 * Math.PI;
    Math.sin = (x) => {
      if (!(x > -turn && x < turn)) return sine(x);
      let e = (x < 0 ? x + turn : x) / turn * N;
      if (e >= N) e %= N;
      const k = Math.floor(e), s = e - k;
      return sines[k] * (1 - s) + sines[k + 1 === N ? 0 : k + 1] * s;
    };
    // The worker's own Math.hypot (the game's, not the browser's) is the root of the squares added in order: the same sums without the list.
    const root = k.root;
    Math.sqrt = (x) => root(x);
    if (/^\(\.\.\.t\) ?=> ?\{\s*let e = 0;/.test(String(Math.hypot))) Math.hypot = (a, b, c = 0, d = 0) => root(a * a + b * b + c * c + d * d);
  }
  const own = F.k.blockBytes(), parts = I.active.has(c.id) && !I.royale.has(c.id) && !I.det.has(c.id) && I.sines.length === 360 ? self.__tasFx.partsOf(self.TM, c.id) : null;
  const bytes = own + (parts ? self.__tasFx.Fx.bytes(F.k, F.list, parts) : 0);
  if (bytes > F.room) {
    if (F.at) t._free(F.at);
    F.at = t._malloc(bytes + 16384); F.room = bytes; F.mem = null;
    F.block = (F.at + 8191) & ~4095; F.p0 = (F.block >> 12) - 1; F.p1 = ((F.block + bytes) >> 12) + 2;
  }
  F.k.setup(F.block, I.carPointer(c.id));
  F.k.bind(c.id);
  F.car = c.id; F.fx = null;
  if (parts) F.fx = new self.__tasFx.Fx(F.k, F.list, parts, () => t.HEAPU8, F.block + own, I.sines);
  else F.k.fxSetup(0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0);
  return F;
}
/** Where its many frames in one call are to watch for the car (the tracker's spots). */
function __tasFastSpots(F, list) {
  const at = F.k.spots(), b = t.HEAPU8.buffer, ok = list.length <= 64;
  new Int32Array(b, at, 1)[0] = ok ? list.length : -1;
  if (ok) new Float32Array(b, at + 16, 4 * list.length).set(list.flat());
}
/** Its keys, results and notes, as they are in the memory now (growing it makes new ones). */
function __tasFastMem(F) {
  const b = t.HEAPU8.buffer;
  if (F.mem !== b) { F.mem = b; F.res = new Int32Array(b, F.k.results(), 2560); F.resf = new Float32Array(b, F.k.results(), 2560); F.keys = new Uint8Array(b, F.k.keys(), 256); F.notes = new Int32Array(b, F.k.noteList(), 2048); }
  return F;
}

function __tasS(){return self.__tasS||(self.__tasS={L:null,port:null,busy:!1})}
function __tasMsg(m){
  const S=__tasS();
  try{
    if("lane"===m.__tas){
      const c=e.find((x=>x.id===m.carId));
      if(null==c)throw new Error("no car "+m.carId);
      S.L={car:c,target:m.target,every:Math.max(1000,0|m.every),budget:m.budget||134217728,pts:[],base:null,bytes:0,saveMs:0,saves:0,t0:performance.now(),f0:0,next:0,quick:!0,id:m.id,doneId:null};
      c.controls=__tasControls(m.channels);
      __tasSave(S.L);
      S.L.next=__tasNext(S.L,0);
      __tasGo();
    }else if("restore"===m.__tas){
      const L=S.L;
      if(null==L||L.car.id!==m.carId)throw new Error("no lane for car "+m.carId);
      const c=L.car,at=Math.max(0,Math.min(m.frame,m.target)),r0=performance.now();
      let from=c.frames;
      if(at<c.frames){
        let k=L.pts.length-1;
        for(;k>0&&L.pts[k].frame>at;)k--;
        const p=L.pts[k];
        __tasLoad(L,p);
        for(let j=k+1;j<L.pts.length;j++)L.bytes-=L.pts[j].bytes;
        L.pts.length=k+1;
        c.frames=from=p.frame;
      }
      c.controls=__tasControls(m.channels),L.target=m.target,L.id=m.id,L.t0=performance.now(),L.f0=from,L.s0=L.saveMs,L.next=__tasNext(L,from),L.quick=!0;
      postMessage({__tas:"restored",carId:c.id,id:m.id,frame:from,ms:performance.now()-r0});
      __tasGo();
    }else if("drive"===m.__tas){
      const L=S.L;
      if(null==L||L.car.id!==m.carId)throw new Error("no lane for car "+m.carId);
      const c=L.car,k={up:!!(1&m.keys),right:!!(8&m.keys),down:!!(4&m.keys),left:!!(2&m.keys),reset:!!(16&m.keys)},out=[];
      for(let j=0;j<m.n&&c.frames<Qa.maxFrames;j++)out.push(__tasStep(c,k)),c.frames++,c.frames>=L.next&&(__tasSave(L),L.next=__tasNext(L,c.frames));
      L.target=c.frames;
      out.length&&postMessage({messageType:Ki.UpdateResult,carStateBuffers:out},{transfer:out.map((x=>x.buffer))});
    }else if(0===String(m.__tas).indexOf("brute")){
      __tasBruteMsg(m);
    }else if("info"===m.__tas){
      const L=S.L;
      postMessage({__tas:"info",id:m.id,heap:t.HEAPU8.length,base:L&&L.base?L.base.length:0,points:L?L.pts.length:0,every:L?L.every:0,bytes:L?L.bytes:0,saves:L?L.saves:0,saveMs:L?L.saveMs:0,frames:L?L.car.frames:0});
    }
  }catch(x){postMessage({__tas:"error",id:m.id,message:String(x&&x.message||x)})}
}
/* a run's keys, read as the game reads them (simulation_worker's recording getFrame) but from where the
   last frame left off instead of from the start of every list: the same answer for lists that only go up,
   which is all the TAS makes; anything else gets the game's own reader */
function __tasControls(ch){
  const L=[ch.up,ch.right,ch.down,ch.left,ch.reset];
  for(const a of L)for(let i=1;i<a.length;i++)if(!(a[i]>a[i-1]))return new tr(new Qa(ch));
  const c=[0,0,0,0,0];
  let last=-1;
  const up=(a,f)=>{let lo=0,hi=a.length;for(;lo<hi;){const md=lo+hi>>1;a[md]<=f?lo=md+1:hi=md}return lo};
  return{dispose(){},getControls(f){
    const r=[!1,!1,!1,!1,!1];
    for(let k=0;k<5;k++){const a=L[k];let i=f<last?up(a,f):c[k];for(;i<a.length&&a[i]<=f;)i++;c[k]=i,r[k]=1==(1&i)}
    return last=f,{up:r[0],right:r[1],down:r[2],left:r[3],reset:r[4]}}}
}
/* the next save point after frame f: every 1 000 frames for the first 4 000 after where the run resumed,
   then every L.every (4 000, doubling when the memory budget is reached) */
function __tasNext(L,f){
  const s=f-L.f0<4e3?1e3:L.every;
  return(Math.floor(f/s)+1)*s;
}
/* the lane's loop: slices of ~12 ms (the first after a start or resume ~2 ms, so its frames show at once),
   the next one queued straight away (a MessageChannel, no timer delay), so messages still get in between */
function __tasGo(){
  const S=__tasS();
  if(null==S.port){const ch=new MessageChannel;ch.port1.onmessage=__tasSlice,S.port=ch.port2}
  S.busy||(S.busy=!0,S.port.postMessage(0));
}
/* one frame of the car, as the game's own simulation steps it */
function __tasStep(c,k){
  return I.step(c,k).slice();
}
function __tasDone(L){
  L.doneId!==L.id&&(L.doneId=L.id,postMessage({__tas:"done",carId:L.car.id,id:L.id,frames:L.car.frames,ms:performance.now()-L.t0,simulated:L.car.frames-L.f0,points:L.pts.length,every:L.every,bytes:L.bytes,saveMs:L.saveMs-(L.s0||0),saves:L.saves}));
}
function __tasSlice(){
  const S=__tasS(),L=S.L;
  if(S.busy=!1,null==L)return;
  const c=L.car,end=Math.min(L.target,Qa.maxFrames);
  if(c.frames>=end)return void __tasDone(L);
  const out=[],t0=performance.now(),lim=L.quick?2:12;
  L.quick=!1;
  try{
    for(;c.frames<end;){
      out.push(__tasStep(c,c.controls.getControls(c.frames))),c.frames++;
      c.frames>=L.next&&(__tasSave(L),L.next=__tasNext(L,c.frames));
      if(0==(63&c.frames)&&performance.now()-t0>lim)break;
    }
  }catch(x){return void postMessage({__tas:"error",id:L.id,message:String(x&&x.message||x)})}
  out.length&&postMessage({messageType:Ki.UpdateResult,carStateBuffers:out},{transfer:out.map((x=>x.buffer))});
  c.frames>=end?__tasDone(L):__tasGo();
}
/* a save point: the 4 KB pages of physics memory that differ from the first one's (compared as 32-bit
   words: exact, unlike floats), in one block; over the memory budget, the ones off the sparse spacing go
   and that spacing doubles. (The memory is always a whole number of 64 KB wasm pages.) */
function __tasSave(L){
  const t0=performance.now(),h=t.HEAPU8,len=h.length,P=4096,W=1024;
  if(null==L.base)L.base=h.slice();
  else if(L.base.length<len){const b=new Uint8Array(len);b.set(L.base),L.base=b}
  const a=new Int32Array(h.buffer,0,len>>2),b=new Int32Array(L.base.buffer,0,len>>2),idx=[];
  for(let q=0;q<a.length;q+=W){const qe=q+W;for(let i=q;i<qe;i++)if(a[i]!==b[i]){idx.push(q<<2);break}}
  const data=new Uint8Array(idx.length*P);
  for(let j=0;j<idx.length;j++)data.set(h.subarray(idx[j],idx[j]+P),j*P);
  if(L.pts.push({frame:L.car.frames,idx:idx,data:data,bytes:data.length,own:__tasOwn(L.car)}),L.bytes+=data.length,L.saves++,L.saveMs+=performance.now()-t0,L.bytes>L.budget&&L.pts.length>2){
    const e2=2*L.every,keep=[];
    L.bytes=0;
    for(const p of L.pts)(0===p.frame||p.frame%e2==0)&&(keep.push(p),L.bytes+=p.bytes);
    L.pts=keep,L.every=e2;
  }
}
/* back to a save point: the whole memory as the first one had it (memory added since is zero, as new
   memory is), then that save point's own pages */
function __tasLoad(L,p){
  const h=t.HEAPU8,B=L.base,P=4096;
  B.length===h.length?h.set(B):(h.set(B),h.fill(0,B.length));
  for(let j=0;j<p.idx.length;j++)h.set(p.data.subarray(j*P,j*P+P),p.idx[j]);
  __tasOwnBack(L.car,p.own);
}

/*
 * PolyTrack TAS — the bruteforce inside a physics worker. Not loaded on its own: tools/patches.mjs puts it into
 * the game's simulation worker after the lane code (it uses the same names: t the physics module, e its cars,
 * i where a frame's state is written), with tas-brute-core.js and tas-brute-physics.js before it.
 *
 * One car in the worker. It drives the run's own inputs up to the start time and keeps a copy of the whole
 * physics memory there. The worker's physics is polytrack_physics_tas.wasm: the game's own, which also notes
 * every 4 KB page of memory it writes (tools/wasm-marks.mjs). So after a try the memory is put back exactly by
 * copying back only the pages it wrote, and the population's best is kept at moments through the window
 * ("saved states"): a try starts at the last one before its first change, since every frame before it would only
 * repeat what the best did. Each try is scored (tas-brute-core.js); one that beats its population's best is run
 * again from a full copy of the memory, with saved states of its own, and that run's score is the one reported.
 */
function __tasBruteMsg(m) {
  const S0 = __tasS(), K = self.TASBruteCore;
  if ('brute-stop' === m.__tas) { if (S0.B) { S0.B.stopped = !0; postMessage({ __tas: 'brute-stopped', id: S0.B.id }); } return; }
  if ('brute-best' === m.__tas) {
    const B = S0.B, p = B && B.pops.find((x) => x.id === m.pop);
    if (p && K.better(m.score, p.score)) { if (p.was) __tasBruteDrop(B, p); else if (p.snaps) { p.was = { win: p.win, snaps: p.snaps }; p.snaps = null; } p.win = new Uint8Array(m.win); p.score = m.score; }
    return;
  }
  // the share of the time this worker may keep the processor busy
  if ('brute-duty' === m.__tas) { if (S0.B) S0.B.duty = m.duty; return; }
  // tries the graphics card picked out (the AI tab's engine drives them in a close copy of the physics): driven here like any other
  if ('brute-picks' === m.__tas) { if (S0.B && S0.B.id === m.id) S0.B.picks.push(...m.list); return; }
  // the next part of a run done part by part (tas-parts.js): the same search at another time, from the memory as it is
  const old = 'brute-next' === m.__tas ? S0.B : null;
  if ('brute' !== m.__tas && !old) return;
  const c = old ? old.car : e.find((x) => x.id === m.carId);
  if (null == c) throw new Error('no car ' + m.carId);
  const P = self.__tasPhys;
  if (!P) { postMessage({ __tas: 'brute-error', id: m.id, message: 'the bruteforce\'s physics did not load' + (self.__tasPhysError ? ' (' + self.__tasPhysError + ')' : '') }); return; }
  const t0 = performance.now();
  for (const g of m.groups) for (const mb of g.members) { if (mb.box) K.fixBox(mb.box); if (mb.boxes) mb.boxes.forEach(K.fixBox); }
  for (const ng of m.nogos) K.fixBox(ng.box);
  for (const mb of m.near || []) { if (mb.box) K.fixBox(mb.box); if (mb.boxes) mb.boxes.forEach(K.fixBox); }
  (m.cpBoxes || []).forEach((l) => l.forEach(K.fixBox));
  (m.finBoxes || []).forEach(K.fixBox);
  const S = m.S, E = m.E, C = m.C;
  const B = {
    id: m.id, car: c, S, E, C, base: m.base, stopped: !1, dv: null,
    win0: K.statesOf(m.base, S, E), tail: K.statesOf(m.base, E + 1, C - 1),
    ctx: K.mutationContext({ inputs: m.inputs, S, E, changes: m.base, weights: m.weights, insert: m.insert, shift: m.shift, per: m.per }),
    tracker: new K.Tracker({ groups: m.groups, nogos: m.nogos, S, C, alpha: m.alpha, mode: m.scoreMode, vref: 0, speed: m.speed, near: m.near, cost: m.cost, from: m.from, cpBoxes: m.cpBoxes, finBoxes: m.finBoxes }),
    search: m.search, rng: K.rng(m.seed >>> 0), seen: old ? old.seen.fill(0) : m.search === 'random' ? new Float64Array(1 << 19) : null, repeats: 0, idle: 0,
    tries: 0, frames: 0, skipped: 0, keeps: 0, busy: 0, restore: 0, lastReport: 0, port: null, scratch: null,
    marks: new Uint8Array(P.tasmarks.buffer), marks32: new Uint32Array(P.tasmarks.buffer), sp: P.tassp, sp0: 0,
    state: null, gen: 0, cap: 0, tgt: null, slot: null, done: null, pool: [], fulls: 0, traps: 0, lastTrap: null, mismatches: 0,
    check: !!m.check, checked: 0, badPages: 0, lost: 0, spared: 0, fullAt: 0, carAt: null, gain: null,
    duty: m.duty > 0 ? m.duty : 1, picks: [], picked: 0, tried: [], line: null, followed: 0, gained: 0,
  };
  B.scratch = new Uint8Array(B.win0.length);
  const back = old ? __tasBruteBack(old, S, m.base) : null;
  if (old) for (const k of CARRIED) B[k] = old[k];
  // the run's own inputs up to the start time (no-gos before it do not count)
  const tr = B.tracker;
  tr.reset();
  if (back) tr.load(Object.assign({}, back.tr, { g: 0, lastHitFrame: tr.lastHitFrame, hitT: [], hitV: [] }));
  else {
    tr.begin(m.start.p[0], m.start.p[1], m.start.p[2], m.start.q[0], m.start.q[1], m.start.q[2], m.start.q[3], 0);
    B.fast = __tasFastOf(c);
    B.plain = null != B.fast && (!I.active.has(c.id) && !I.royale.has(c.id) || null != B.fast.fx);
  }
  B.spots = Float64Array.from(B.tracker.spots().flat());
  B.fast && __tasFastSpots(B.fast, B.tracker.spots());
  const ctl = __tasControls(m.channels);
  for (let f = back ? back.f : 0; f < S; f++) {
    const k = ctl.getControls(f);
    __tasDrive(c, (k.up ? 1 : 0) | (k.left ? 2 : 0) | (k.down ? 4 : 0) | (k.right ? 8 : 0) | (k.reset ? 16 : 0));
    __tasBruteRead(B, f + 1, !1);
  }
  if (old) __tasBruteMove(B); else B.snap = t.HEAPU8.slice();
  B.basePages = B.snap.length >> 12;
  B.marks.fill(0);
  self.__tasJsTouched = !1;
  B.sp0 = B.sp.value;
  B.s0 = tr.save();
  B.own0 = __tasOwn(c);
  if (!old) B.home = { S, own: B.own0, tr: B.s0, pages: new Map() };
  else if (B.fast) { B.fast.k.wipe(!0); B.fast.k.forget(); }
  // saved states: up to 32 through the window, at least 16 ms apart (more populations on this thread: fewer)
  const per = Math.max(1, m.pops.length);
  B.every = Math.max(16, Math.ceil((E - S + 1) / Math.max(4, Math.floor(32 / Math.min(4, per)))));
  // the run itself, kept: its score, and the speed the distance is converted at (vref: where it reached the last objective, or at the check time)
  if (m.line) __tasBruteLine(B, m.line);
  const own = __tasBruteKeep(B, B.win0, m.search !== 'exhaustive');
  const n = m.groups.length;
  tr.cfg.vref = Math.max(10, n > 0 && own.score.hits === n ? own.score.speeds[n - 1] : own.score.V);
  const base = tr.result();
  B.baseSnaps = own.snaps || [];
  B.pops = m.pops.map((p) => ({ id: p.id, win: B.win0.slice(), score: base, snaps: B.baseSnaps, budget: p.budget, tries: old ? (old.pops.find((x) => x.id === p.id) || p).tries || 0 : 0 }));
  if (B.search === 'exhaustive') {
    // this worker's patterns: one block of them [from, to), in order (neighbours share everything but their last ticks);
    // BigInts, so a block can be any size, and the next pattern comes from the last one's digits
    B.vars = K.exhaustiveVariables(B.ctx, B.win0);
    const c = K.patternCount(B.vars), from = BigInt(m.from), to = BigInt(m.to) < c.big ? BigInt(m.to) : c.big;
    B.total = c.total; B.left = to > from ? to - from : 0n; B.k = 0;
    B.digits = K.patternDigits(B.vars, from, new Int32Array(B.vars.length));
    B.at = new Array(B.vars.length).fill(null); B.atOk = 0;     // the saved state at each variable's tick, good for the first atOk
    // saved states only at the last 32 variables (memory stays bounded however long the window): one before them
    // changes once in 2^32 patterns or more, and that try starts at the start time
    B.keepFrom = Math.max(0, B.vars.length - 32);
  }
  S0.B = B;
  postMessage({ __tas: 'brute-ready', id: m.id, base, vref: tr.cfg.vref, before: B.s0.g, ms: performance.now() - t0, heap: t.HEAPU8.length,
    vars: B.vars ? B.vars.length : null, total: B.total || null, every: B.every, saved: B.baseSnaps.length });
  if (!old) {
    const ch = new MessageChannel();
    ch.port1.onmessage = __tasBruteSlice;
    B.port = ch.port2;
  }
  const rest = B.duty < 1 ? (performance.now() - t0) * (1 / B.duty - 1) : 0;
  if (rest >= 1) setTimeout(() => B.port.postMessage(B.id), rest); else B.port.postMessage(B.id);
}

// What goes on from one part to the next: the copies of the memory, the buffers, and the counts.
const CARRIED = ['line', 'pool', 'snap', 'home', 'fast', 'plain', 'carAt', 'gain', 'port', 'tgt', 'slot', 'done', 'gen', 'cap', 'duty', 'sp0',
  'tries', 'frames', 'skipped', 'keeps', 'busy', 'restore', 'repeats', 'fulls', 'traps', 'lastTrap', 'mismatches', 'checked', 'badPages', 'lost', 'spared', 'picked', 'gained'];
/** The memory as it was where the last part began, or the first one when S is before that or the run was another up to there; which frame that is, and the score's state there. */
function __tasBruteBack(B, S, base) {
  const mine = new Set(B.baseSnaps);
  for (const p of B.pops) for (const l of [p.snaps, p.was && p.was.snaps]) for (const s of l || []) mine.add(s);
  for (const s of mine) if (B.pool.length < 64) B.pool.push(s.data);
  __tasBruteRestore(B, null, !0);
  const K = self.TASBruteCore, was = K.statesOf(B.base, B.home.S, B.S - 1), is = K.statesOf(base, B.home.S, B.S - 1);
  if (S >= B.S && was.every((k, j) => k === is[j])) return { f: B.S, tr: B.s0 };
  for (const [q, d] of B.home.pages) t.HEAPU8.set(d, q << 12);
  __tasOwnBack(B.car, B.home.own);
  return { f: B.home.S, tr: B.home.tr };
}
/** The full copy brought to where this part begins. The pages that changes keep what they held at the first part's start. */
function __tasBruteMove(B) {
  const h = t.HEAPU8, n = h.length >> 12, F = B.fast, first = B.home.pages;
  if (h.length > B.snap.length) { const s = new Uint8Array(h.length); s.set(B.snap); B.snap = s; }
  const a = new Int32Array(h.buffer, 0, h.length >> 2), b = new Int32Array(B.snap.buffer, 0, h.length >> 2);
  for (let q = 0; q < n; q++) {
    if (F && q >= F.p0 && q < F.p1) continue;
    for (let j = q << 10, e = j + 1024; j < e; j++) if (a[j] !== b[j]) {
      const o = q << 12;
      if (!first.has(q)) first.set(q, B.snap.slice(o, o + 4096));
      B.snap.set(h.subarray(o, o + 4096), o);
      break;
    }
  }
}

/** Frame f's state, from where the physics wrote it, into the tracker (returns true when the try is over). */
function __tasBruteRead(B, f, live, far) {
  const h = t.HEAPU8, tr = B.tracker;
  let dv = B.dv;
  if (null == dv || dv.buffer !== h.buffer) dv = B.dv = new DataView(h.buffer);
  const o = i + 4, v = dv.getFloat32(o + 3, !0), fl = h[o + 7];
  let p = o + 8 + (2 & fl ? 3 : 0);
  const nci = dv.getUint16(p, !0), fin = 0 != (2 & fl);
  p += 2;
  const x = dv.getFloat32(p, !0), y = dv.getFloat32(p + 4, !0), z = dv.getFloat32(p + 8, !0), a = dv.getFloat32(p + 12, !0), b = dv.getFloat32(p + 16, !0), c = dv.getFloat32(p + 20, !0), d = dv.getFloat32(p + 24, !0);
  // far: a frame near no spot may be passed over (Tracker.spots).
  if (far && nci === tr.prevNci && fin === tr.prevFin) {
    const l = B.spots;
    let n = 0;
    for (; n < l.length; n += 4) { const dx = x - l[n], dy = y - l[n + 1], dz = z - l[n + 2]; if (!(dx * dx + dy * dy + dz * dz > l[n + 3])) break; }
    if (n >= l.length) return tr.pass(x, y, z, a, b, c, d, v), !1;
  }
  return tr.frame(f, x, y, z, a, b, c, d, v, nci, fin, live);
}

/*
 * Putting the memory back. A saved state is the pages that differ from the start time (with their contents);
 * the start time itself is the full copy. To go from what the last try left to a state `to`: every page written
 * since the last time (and the page after each), every page the last state had of its own, and every page `to`
 * has of its own get `to`'s contents — its own page, or else the start time's (zeros past it: memory added since
 * is zero). `full`: all of the memory, whatever the marks say; and always when something wrote memory without
 * marks (the physics' own JavaScript, tas-brute-physics.js) or a try left the stack pointer elsewhere (a trap).
 */
function __tasBruteRestore(B, to, full) {
  const r0 = performance.now(), h = t.HEAPU8, snap = B.snap, marks = B.marks, n = h.length >> 12, F = B.fast, p0 = F ? F.p0 : -1, p1 = F ? F.p1 : -1, noted = F ? F.k.notes() : 0;
  if (full || noted < 0 || self.__tasJsTouched || B.sp.value !== B.sp0) {
    if (!full) B.fulls++;
    B.sp.value = B.sp0; self.__tasJsTouched = !1;
    // The fast frame's own block stays: it holds nothing of the car's, and its notes are its own.
    if (F) { h.set(snap.subarray(0, p0 << 12)); h.set(snap.subarray(p1 << 12), p1 << 12); } else h.set(snap);
    if (h.length > snap.length) h.fill(0, snap.length);
    marks.fill(0);
    if (to) for (let k = 0; k < to.pages.length; k++) h.set(to.data.subarray(k << 12, (k + 1) << 12), to.pages[k] << 12);
    if (F) { F.k.wipe(!0); F.k.forget(); }
  } else {
    const G = __tasBruteGen(B, n), tgt = B.tgt, slot = B.slot, done = B.done, bp = B.basePages, prev = B.state;
    if (to) for (let k = 0; k < to.pages.length; k++) { tgt[to.pages[k]] = G; slot[to.pages[k]] = k; }
    const put = (q) => {
      if (q >= n || done[q] === G || (q >= p0 && q < p1)) return;
      done[q] = G;
      const o = q << 12;
      if (tgt[q] === G) { const s = slot[q] << 12; h.set(to.data.subarray(s, s + 4096), o); }
      else if (q < bp) h.set(snap.subarray(o, o + 4096), o);
      else h.fill(0, o, o + 4096);
    };
    // A mark is for the page a store began in: of the page after it, no more than the first 7 bytes can have changed.
    const lip = (q) => {
      if (q >= n || done[q] === G || (q >= p0 && q < p1)) return;
      const o = q << 12, from = tgt[q] === G ? to.data : q < bp ? snap : null, s = tgt[q] === G ? slot[q] << 12 : o;
      for (let k = 0; k < 8; k++) h[o + k] = from ? from[s + k] : 0;
    };
    const m32 = B.marks32, words = (n + 3) >> 2;
    for (let w = 0; w < words; w++) {
      const v = m32[w];
      if (0 === v) continue;
      m32[w] = 0;
      const q = w << 2;                                       // four pages a word, the first in the low byte
      if (v & 0xff) { put(q); lip(q + 1); }
      if (v & 0xff00) { put(q + 1); lip(q + 2); }
      if (v & 0xff0000) { put(q + 2); lip(q + 3); }
      if (v & 0xff000000) { put(q + 3); lip(q + 4); }
    }
    if (F) { const l = __tasFastMem(F).notes; for (let k = 0; k < noted; k++) { put(l[k]); put(l[k] + 1); } F.k.wipe(!1); F.k.forget(); }
    if (prev && prev !== to) for (let k = 0; k < prev.pages.length; k++) put(prev.pages[k]);
    if (to && to !== prev) for (let k = 0; k < to.pages.length; k++) put(to.pages[k]);
  }
  __tasOwnBack(B.car, to ? to.own : B.own0);
  B.state = to;
  B.restore += performance.now() - r0;
  if (B.check) __tasBruteVerify(B, to);
}

/** What the try's inputs cost it, before it is driven. */
function __tasBruteCount(B, win) { if (B.tracker.cfg.cost) B.tracker.inputs = self.TASBruteCore.countInputs(win, B.ctx.before, B.ctx.after); }

/** A new mark for the per-page tables (tgt, slot, done), made big enough for n pages: a page holds the mark when it is in this round's set. */
function __tasBruteGen(B, n) {
  if (n + 2 > B.cap) { B.cap = n + 256; B.tgt = new Int32Array(B.cap); B.slot = new Int32Array(B.cap); B.done = new Int32Array(B.cap); B.gen = 0; }
  if (++B.gen > 1e9) { B.gen = 1; B.tgt.fill(0); B.done.fill(0); }
  return B.gen;
}

/** Tests only (m.check): the whole memory against what `to` should be, page by page. */
function __tasBruteVerify(B, to) {
  const h = t.HEAPU8, n = h.length >> 12, snap = B.snap, mine = new Map();
  if (to) for (let k = 0; k < to.pages.length; k++) mine.set(to.pages[k], k);
  const a = new Int32Array(h.buffer, 0, h.length >> 2), b = new Int32Array(snap.buffer, 0, snap.length >> 2);
  for (let q = 0; q < n; q++) {
    if (B.fast && q >= B.fast.p0 && q < B.fast.p1) continue;
    const o = q << 10, k = mine.get(q);
    const want = k != null ? new Int32Array(to.data.buffer, to.data.byteOffset + (k << 12), 1024) : null;
    for (let j = 0; j < 1024; j++) {
      const x = a[o + j], y = want ? want[j] : q < B.basePages ? b[o + j] : 0;
      if (x !== y) { B.badPages++; break; }
    }
  }
  B.checked++;
}

/** A buffer for a saved state's pages (from the ones given back, when one is big enough). */
function __tasBruteBuf(B, bytes) {
  for (let j = 0; j < B.pool.length; j++) { const b = B.pool[j]; if (b.length >= bytes && b.length <= 2 * bytes) { B.pool.splice(j, 1); return b; } }
  return new Uint8Array(Math.ceil(bytes / 65536) * 65536);
}
// A state can be in the lists of several bests (uses): its buffer is free after the last of them.
function __tasBruteRelease(B, snaps) { if (snaps && snaps !== B.baseSnaps) for (const s of snaps) if (0 === --s.uses && B.pool.length < 64) B.pool.push(s.data); }
/** A population's saved states no longer fit its best (another one replaced it): given back, kept again when next needed. */
function __tasBruteDrop(B, p) { __tasBruteRelease(B, p.snaps); p.snaps = null; if (p.was) __tasBruteRelease(B, p.was.snaps), p.was = null; }

/**
 * A saved state at frame f: the pages that differ from the start time — those of the state the memory was put
 * back to, and those written since (and the page after each) — with their contents, and the score so far.
 */
function __tasBruteTake(B, f) {
  const h = t.HEAPU8, marks = B.marks, n = h.length >> 12, list = [], own = B.state, G = __tasBruteGen(B, n), mine = B.done;
  if (own) for (let k = 0; k < own.pages.length; k++) mine[own.pages[k]] = G;
  const F = B.fast, p0 = F ? F.p0 : -1, p1 = F ? F.p1 : -1;
  if (F) { const l = __tasFastMem(F).notes; for (let k = 0, e = F.k.notes(); k < e; k++) mine[l[k]] = mine[l[k] + 1] = G; }
  const snap = B.snap, lip = (q) => { const o = q << 12; for (let k = 0; k < 8; k++) if (h[o + k] !== (q < B.basePages ? snap[o + k] : 0)) return !0; return !1; };
  for (let q = 0; q < n; q++) if ((mine[q] === G || marks[q] || (q > 0 && marks[q - 1] && lip(q))) && !(q >= p0 && q < p1)) list.push(q);
  const pages = Int32Array.from(list), data = __tasBruteBuf(B, pages.length << 12);
  for (let k = 0; k < pages.length; k++) { const o = pages[k] << 12; data.set(h.subarray(o, o + 4096), k << 12); }
  return { f, pages, data, tr: B.tracker.save(), own: __tasOwn(B.car), uses: 1 };
}

/**
 * A window run from a full copy of the memory at the start time (exact whatever the marks say), saving its
 * state every B.every frames inside the window when `save`: its score and its saved states.
 * near: a best whose saved states are at hand ({ win, snaps }). The run then starts at the last of them that is this
 * window's too, as a try does, and shares the ones up to there.
 */
function __tasBruteKeep(B, win, save, near) {
  const from = near ? __tasBruteFrom(near.snaps, near.win, win, B.S) : null;
  __tasBruteCount(B, win);
  __tasBruteRestore(B, from, !near);
  const tr = B.tracker, snaps = save ? [] : null;
  tr.load(from ? from.tr : B.s0);
  const S = B.S, E = B.E, C = B.C, tail = B.tail, every = B.every, f0 = from ? from.f : S;
  if (snaps && from) for (const s of near.snaps) { if (s.f > f0) break; s.uses++; snaps.push(s); }
  let f = f0, next = f0 + every;
  try {
    while (f < C) {
      if (snaps && f === next && f <= E) { snaps.push(__tasBruteTake(B, f)); next += every; }
      const g = __tasBruteGo(B, win, f, snaps && next > f && next <= E ? next : C);
      if (g < 0) { f = -g; break; }
      f = g;
    }
  } catch (x) { B.frames += f - f0; __tasBruteRelease(B, snaps); return { score: __tasBruteTrap(B, x), snaps: null }; }
  B.frames += f - f0; B.keeps++;
  // the physics' own JavaScript wrote memory on the way: these states could miss a page
  if (self.__tasJsTouched) { __tasBruteRelease(B, snaps); return { score: tr.result(), snaps: null }; }
  return { score: tr.result(), snaps };
}

/** Frames from f on with the try's keys, up to frame `to` at most; the frame it got to, or minus the frame the try was over at. */
function __tasBruteGo(B, win, f, to) {
  const S = B.S, E = B.E, tail = B.tail, F = B.plain ? __tasFastMem(B.fast) : null;
  if (!F) {
    for (const n = Math.min(64, to - f) + f; f < n; f++) {
      __tasDrive(B.car, f <= E ? win[f - S] : tail[f - E - 1]);
      if (__tasBruteRead(B, f + 1, !0, f < n - 1)) return -(f + 1);
    }
    return f;
  }
  const n = Math.min(64, to - f), keys = F.keys;
  for (let k = 0; k < n; k++) { const g = f + k; keys[k] = g <= E ? win[g - S] : tail[g - E - 1]; }
  F.k.run(B.car.id, n, i);
  const { res, resf } = __tasFastMem(F), tr = B.tracker;
  // The last frame of the call is always looked at, for the pose a try ends on.
  for (let k = 0, q = 0, was = !0; k < n; k++, q += 10) {
    if (k < n - 1 && res[q + 1] < 256 && res[q + 2] === tr.prevNci && 0 != (2 & res[q + 1]) === tr.prevFin) { was = !1; continue; }
    if (!was) { const p = q - 10; tr.pass(resf[p + 3], resf[p + 4], resf[p + 5], resf[p + 6], resf[p + 7], resf[p + 8], resf[p + 9], resf[p]); was = !0; }
    if (tr.frame(f + k + 1, resf[q + 3], resf[q + 4], resf[q + 5], resf[q + 6], resf[q + 7], resf[q + 8], resf[q + 9], resf[q], res[q + 2], 0 != (2 & res[q + 1]), !0)) return -(f + k + 1);
  }
  return f + n;
}

// What a car may still gain, when a try is judged hopeless: m/s at once, and m/s each second. Far over what driving gives:
// an engine pulls 20 at most and a fall 16, Better Editor's strongest plates push 110 and its bumpers throw 60 at once.
const GAIN = [20, 60], GAIN_BE = [75, 160];
const LOST = { clean: !1, hits: -1, n: 0, D: -Infinity, V: 0, T: Infinity, gap: null, at: 0, touch: -1, touchT: 0, value: -Infinity, times: [], speeds: [], lost: !0 };
/** Whether a try can be left at frame f: it cannot beat `best` any more. A respawn moves the car anywhere, so not with one to come. */
function __tasBruteLost(B, win, f, best) {
  const h = t.HEAPU8;
  if (null == B.carAt) { B.carAt = I.carPointer(B.car.id); B.gain = I.active.has(B.car.id) ? GAIN_BE : GAIN; }
  if (!B.carAt) return !1;
  let dv = B.dv;
  if (null == dv || dv.buffer !== h.buffer) dv = B.dv = new DataView(h.buffer);
  const rb = dv.getInt32(B.carAt + 36, !0), x = dv.getFloat32(rb + 312, !0), y = dv.getFloat32(rb + 316, !0), z = dv.getFloat32(rb + 320, !0);
  if (!B.tracker.hopeless(best, f, Math.sqrt(x * x + y * y + z * z), B.gain[0], B.gain[1])) return !1;
  for (let k = f - B.S; k < win.length; k++) if (16 & win[k]) return !1;
  for (let k = Math.max(0, f - B.E - 1); k < B.tail.length; k++) if (16 & B.tail[k]) return !1;
  if (B.gain === GAIN_BE) { const fx = __tasFxOf(B.car), own = fx ? { fragile: fx.get('fragile'), pulseReset: fx.get('pulseReset') } : self.TM.fxSave(B.car.id); if (own && (own.fragile || own.pulseReset)) return !1; }
  B.lost++; B.spared += B.C - f;
  return !0;
}

/** One try: from a saved state (null: the start time), the try's keys inside the window and the run's own after it, to the check time (or until it cannot beat `best`). */
function __tasBruteTry(B, win, from, best) {
  __tasBruteRestore(B, from);
  __tasBruteCount(B, win);
  const tr = B.tracker;
  tr.load(from ? from.tr : B.s0);
  const S = B.S, E = B.E, C = B.C, tail = B.tail, f0 = from ? from.f : S;
  let f = f0;
  try {
    while (f < C) {
      const g = __tasBruteGo(B, win, f, C);
      if (g < 0) { f = -g; break; }
      f = g;
      if (best && f < C && __tasBruteLost(B, win, f, best)) { B.frames += f - f0; B.skipped += f0 - S; return LOST; }
    }
  } catch (x) { B.frames += f - f0; return __tasBruteTrap(B, x); }
  B.frames += f - f0; B.skipped += f0 - S;
  return tr.result();
}

/**
 * An exhaustive pattern: from the saved state at variable `from`'s tick (-1: the start time), saving the
 * state at each later variable's tick as it gets there (from keepFrom on; the next pattern starts at one of them).
 */
function __tasBrutePattern(B, win, from, best) {
  const st = from >= 0 ? B.at[from] : null;
  __tasBruteRestore(B, st);
  __tasBruteCount(B, win);
  const tr = B.tracker;
  tr.load(st ? st.tr : B.s0);
  const S = B.S, E = B.E, C = B.C, tail = B.tail, vars = B.vars, V = vars.length, f0 = st ? st.f : S;
  let f = f0, next = from + 1, lost = !1;
  B.atOk = from + 1;
  try {
    while (f < C) {
      if (next < V && f === vars[next].t) {
        if (next >= B.keepFrom) {
          if (B.at[next] && B.pool.length < 64) B.pool.push(B.at[next].data);
          B.at[next] = __tasBruteTake(B, f);
        }
        next++; B.atOk = next;
      }
      const g = __tasBruteGo(B, win, f, next < V && vars[next].t > f ? Math.min(C, vars[next].t) : C);
      if (g < 0) { f = -g; break; }
      f = g;
      if (best && next >= V && f < C && __tasBruteLost(B, win, f, best)) { lost = !0; break; }
    }
  } catch (x) { B.frames += f - f0; B.atOk = from + 1; return __tasBruteTrap(B, x); }
  B.frames += f - f0; B.skipped += f0 - S;
  // the physics' own JavaScript wrote memory on the way: the states saved here could miss a page
  if (self.__tasJsTouched) B.atOk = from + 1;
  return lost ? LOST : tr.result();
}

/** A try that stopped the physics (it trapped): the memory and the stack put back whole, and a score that never wins. */
function __tasBruteTrap(B, x) {
  B.traps++; B.lastTrap = String((x && x.message) || x);
  __tasBruteRestore(B, null, !0);
  return { clean: !1, hits: -1, n: B.tracker.n, D: -Infinity, V: 0, T: Infinity, gap: null, at: 0, touch: -1, touchT: 0, value: -Infinity, times: [], speeds: [], trap: !0 };
}

/** The saved state a try starts at: the last one at or before the first tick where it differs from its parent. */
function __tasBruteFrom(snaps, parent, win, S) {
  if (null == snaps || 0 === snaps.length) return null;
  const n = win.length;
  let d = 0;
  while (d < n && win[d] === parent[d]) d++;
  const tick = S + d;
  let lo = 0, hi = snaps.length - 1, at = -1;
  while (lo <= hi) { const mid = (lo + hi) >> 1; if (snaps[mid].f <= tick) { at = mid; lo = mid + 1; } else hi = mid - 1; }
  return at >= 0 ? snaps[at] : null;
}

/** The last saved state at or before frame f. */
function __tasBruteBefore(snaps, f) { let s = null; for (const x of snaps || []) if (x.f <= f) s = x; return s; }

/** A try that beat its population's best, run again from a full copy (with saved states of its own when `save`): the score that is reported. */
function __tasBruteConfirm(B, win, fast, save, near, theirs) {
  // From a full copy once every ten seconds; the ones in between from the saved states, and again from a full copy when the
  // score differs. theirs: another thread's best, which coming out the same here is a check of both.
  const now = performance.now();
  if (near && near.snaps && (theirs || now - B.fullAt < 10000)) {
    const c = __tasBruteKeep(B, win, save, near);
    if (JSON.stringify(c.score) === JSON.stringify(fast)) return c;
    __tasBruteRelease(B, c.snaps);
  }
  B.fullAt = now;
  const c = __tasBruteKeep(B, win, save);
  if (JSON.stringify(c.score) !== JSON.stringify(fast)) B.mismatches++;
  return c;
}

/*
 * Following the run's line. In a run done part by part, the keys after an early change no longer fit: the car is somewhere
 * else. So some tries steer: after their change they press what the run pressed at that place, and turn back towards its
 * line when they are off it. The keys they pressed are the try, so it replays like any other.
 */
function __tasBruteLine(B, keys) {
  const n = keys.length, at = new Float32Array(10 * (n + 1)), tr = B.tracker;
  __tasBruteRestore(B, null, !0);
  tr.load(B.s0);
  const put = (k) => {
    const p = tr.prev, o = 10 * k, x = p[3], y = p[4], z = p[5], w = p[6];
    at[o] = p[0]; at[o + 1] = p[1]; at[o + 2] = p[2]; at[o + 9] = p[7];
    const fx = 2 * (x * z + w * y), fy = 2 * (y * z - w * x), fz = 1 - 2 * (x * x + y * y), ux = 2 * (x * y - w * z), uy = 1 - 2 * (x * x + z * z), uz = 2 * (y * z + w * x);
    at[o + 3] = fx; at[o + 4] = fy; at[o + 5] = fz;
    at[o + 6] = fy * uz - fz * uy; at[o + 7] = fz * ux - fx * uz; at[o + 8] = fx * uy - fy * ux;
  };
  put(0);
  for (let k = 0; k < n; k++) { __tasDrive(B.car, keys[k]); __tasBruteRead(B, B.S + k + 1, !1); put(k + 1); }
  B.frames += n;
  B.line = { S: B.S, n, at, keys };
}
/** The place on the line nearest to the car, looking from a to b. */
function __tasBruteNear(L, p, a, b, step) {
  const at = L.at;
  let best = Infinity, r = a;
  for (let k = Math.max(0, a), e = Math.min(L.n, b); k <= e; k += step) {
    const o = 10 * k, x = p[0] - at[o], y = p[1] - at[o + 1], z = p[2] - at[o + 2], d = x * x + y * y + z * z;
    if (d < best) { best = d; r = k; }
  }
  return r;
}
/** One try that follows the line from frame `start` on; win gets the keys it pressed. */
function __tasBruteFollow(B, win, from, start, best) {
  __tasBruteRestore(B, from);
  const tr = B.tracker, L = B.line, S = B.S, E = B.E, C = B.C, f0 = from ? from.f : S, r = B.rng;
  tr.load(from ? from.tr : B.s0);
  const hold = 4 << Math.floor(4 * r()), ahead = Math.floor(200 * r() * r()), slack = 0.03 + 1.5 * r() * r() * r(), turn = 2 + 14 * r(), side = (r() - 0.5) * 2 * r();
  let f = f0, at = -1;
  try {
    while (f < C) {
      const aim = f >= start && f <= E, to = aim ? Math.min(f + hold, E + 1) : f < start ? Math.min(start, C) : C;
      if (aim) {
        const p = tr.prev;
        if (at < 0) at = __tasBruteNear(L, p, __tasBruteNear(L, p, f - L.S - 1500, f - L.S + 1500, 10) - 10, __tasBruteNear(L, p, f - L.S - 1500, f - L.S + 1500, 10) + 10, 1);
        else at = __tasBruteNear(L, p, at, at + 3 * hold + 20, 1);
        const a = L.at, o = 10 * at, q = 10 * Math.min(L.n, at + ahead), x = p[3], y = p[4], z = p[5], w = p[6];
        const fx = 2 * (x * z + w * y), fy = 2 * (y * z - w * x), fz = 1 - 2 * (x * x + y * y);
        const off = (p[0] - a[o]) * a[o + 6] + (p[1] - a[o + 1]) * a[o + 7] + (p[2] - a[o + 2]) * a[o + 8] - side;
        const err = off + turn * (fx * a[q + 6] + fy * a[q + 7] + fz * a[q + 8]);
        for (let k = f; k < to; k++) {
          let b = L.keys[Math.min(L.n - 1, at + k - f)];
          if (err > slack) b = b & ~8 | 2; else if (err < -slack) b = b & ~2 | 8;
          win[k - S] = b;
        }
      }
      const g = __tasBruteGo(B, win, f, to);
      if (g < 0) { f = -g; break; }
      f = g;
      if (best && f < C && __tasBruteLost(B, win, f, best)) { B.frames += f - f0; B.skipped += f0 - S; return LOST; }
    }
  } catch (x) { B.frames += f - f0; return __tasBruteTrap(B, x); }
  B.frames += f - f0; B.skipped += f0 - S;
  __tasBruteCount(B, win);
  return tr.result();
}

/** The next try: a change on a population's best (random), or the next pattern (exhaustive). False when this worker is done. */
function __tasBruteStep(B) {
  const K = self.TASBruteCore;
  if (B.search === 'exhaustive') {
    if (B.left === 0n) return !1;
    // the next pattern (the block's first as it is). The first variable that changed: every tick before it is
    // the same as last time, so the try starts at the saved state of that variable's tick (or the latest good one before it)
    const j = B.k === 0 ? 0 : K.nextPattern(B.vars, B.digits);
    if (j < 0) return !1;
    B.left--; B.k++;
    const win = K.patternWindow(B.win0, B.S, B.vars, B.digits, B.scratch), p = B.pops[0], at = Math.min(j, B.atOk - 1);
    const s = __tasBrutePattern(B, win, at >= B.keepFrom ? at : -1, p.score);
    B.tries++; p.tries++;
    if (K.better(s, p.score)) {
      const c = __tasBruteConfirm(B, win, s, !1);
      if (K.better(c.score, p.score)) { p.win = win.slice(); p.score = c.score; postMessage({ __tas: 'brute-found', id: B.id, pop: p.id, win: p.win, score: c.score, tries: p.tries }); }
    }
    return !0;
  }
  const open = B.pops.filter((p) => !(p.budget > 0) || p.tries < p.budget);
  if (!open.length) return !1;
  const p = open[B.tries % open.length], pick = B.picks.length ? B.picks.shift() : null;
  // a best from another thread: its saved states, once
  if (null == p.snaps) {
    const c = __tasBruteConfirm(B, p.win, p.score, !0, p.was, !0);
    if (p.was) __tasBruteRelease(B, p.was.snaps), p.was = null;
    p.snaps = c.snaps || [];
  }
  // a run done in parts: some of the tries follow its line after their change (the first ones from the start of the part)
  if (B.line && !pick && (B.followed < 12 || B.rng() < 0.35)) {
    let win = K.mutate(p.win, B.ctx, B.rng, B.scratch), at = 0;
    if (!win || B.followed++ < 12) (win = B.scratch).set(p.win);
    else { at = win.length; while (at > 0 && win[at - 1] === p.win[at - 1]) at--; }
    at = Math.min(B.E, B.S + at + Math.floor(300 * B.rng() * B.rng()));
    const from = __tasBruteFrom(p.snaps, p.win, win, B.S), s = __tasBruteFollow(B, win, from && from.f > at ? __tasBruteBefore(p.snaps, at) : from, at, p.score);
    return __tasBruteScored(B, p, win, s, !0);
  }
  const win = pick || K.mutate(p.win, B.ctx, B.rng, B.scratch);
  // the low input strategy has taken out all there was, or tried all that is left
  if ((B.idle >= 5000 || B.same > 20000) && B.ctx.types.some((x) => 'drop' === x.type)) return !1;
  if (null == win) { if (++B.idle > 5000) if (B.tracker.cfg.from >= 0) return !1; else throw new Error('no change fits the settings (check the keys, their times and the change types)'); return !0; }
  B.idle = 0;
  const hk = K.hashWindow(win) || 1, slot = hk % B.seen.length;
  if (B.seen[slot] === hk) { B.repeats++; B.same = (B.same || 0) + 1; if (pick) B.tried.push({ win: pick, score: null }); return !0; }
  B.seen[slot] = hk; B.same = 0;
  const s = __tasBruteTry(B, win, __tasBruteFrom(p.snaps, p.win, win, B.S), pick ? null : p.score);
  if (pick) { B.picked++; B.tried.push({ win: pick, score: s }); }
  return __tasBruteScored(B, p, win, s);
}
/** A try's score against its population's best, which it replaces when it is better (and is again when run from a full copy). */
function __tasBruteScored(B, p, win, s, followed) {
  const K = self.TASBruteCore;
  B.tries++; p.tries++;
  if (K.better(s, p.score)) {
    const c = __tasBruteConfirm(B, win, s, !0, p);
    if (K.better(c.score, p.score)) {
      __tasBruteDrop(B, p);
      p.win = win.slice(); p.score = c.score; p.snaps = c.snaps || [];
      if (followed) B.gained++;
      postMessage({ __tas: 'brute-found', id: B.id, pop: p.id, win: p.win, score: c.score, tries: p.tries });
    } else __tasBruteRelease(B, c.snaps);
  }
  return !0;
}

/** A slice of tries (~25 ms), a progress report now and then, and the next slice straight after (messages get in between). */
function __tasBruteSlice(ev) {
  const B = __tasS().B;
  if (null == B || B.stopped || ev.data !== B.id) return;
  const t0 = performance.now();
  let more = !0;
  try {
    while (more && performance.now() - t0 < 25) more = __tasBruteStep(B);
  } catch (x) {
    B.stopped = !0;
    postMessage({ __tas: 'brute-error', id: B.id, message: String((x && x.message) || x) });
    return;
  }
  const now = performance.now();
  B.busy += now - t0;
  if (B.tried.length) postMessage({ __tas: 'brute-tried', id: B.id, list: B.tried.splice(0) });
  if (!more || now - B.lastReport > 250) {
    B.lastReport = now;
    let saved = 0;
    const seenSnaps = new Set();
    for (const p of B.pops) if (p.snaps && !seenSnaps.has(p.snaps)) { seenSnaps.add(p.snaps); for (const s of p.snaps) saved += s.data.length; }
    if (B.at) for (const s of B.at) if (s) saved += s.data.length;
    postMessage({ __tas: 'brute-progress', id: B.id, tries: B.tries, frames: B.frames, skipped: B.skipped, keeps: B.keeps, busy: B.busy, restore: B.restore, repeats: B.repeats,
      pops: B.pops.map((p) => [p.id, p.tries]), k: B.k, heap: t.HEAPU8.length, saved, fulls: B.fulls, traps: B.traps, lastTrap: B.lastTrap, mismatches: B.mismatches,
      checked: B.checked, badPages: B.badPages, lost: B.lost, spared: B.spared, js: self.__tasJsCalls || 0, picked: B.picked, gained: B.gained });
  }
  if (!more) { B.stopped = !0; postMessage({ __tas: 'brute-done', id: B.id }); return; }
  const rest = B.duty < 1 ? (now - t0) * (1 / B.duty - 1) : 0;
  if (rest >= 1) setTimeout(() => B.port.postMessage(B.id), rest); else B.port.postMessage(B.id);
}
})();
