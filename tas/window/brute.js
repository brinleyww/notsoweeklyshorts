/*
 * The bruteforce, one part of the TAS window (window.js): what to aim for (objectives), what may change, how
 * tries are scored, and the search; and every new best it finds. What it works on lives in the game window
 * (tas/tas-brute.js) — the objectives and settings are kept there, per track — so this part only shows them
 * and sends changes back. It follows the car you watch in the Replay Editor.
 *
 * Talks to the game window through window.tasBruteBridge (electron/window-preload.js).
 */
(function () {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const K = window.TASBruteCore, I = window.TASInputs, W = window.TASWindow;
  const bridge = window.tasBruteBridge;
  const fmtInt = (n) => Math.round(n).toLocaleString('en-US');
  const fmtTime = (ms) => (ms / 1000).toFixed(3);
  const COLORS = { cp: '#ffd54a', fin: '#81c784', trigger: '#4fc3f7', nogo: '#ff5252', off: '#666' };

  let state = null;                 // the game's last 'state'
  let time = 0;                     // the replay's moment (ms)
  let running = false, haveResults = false, lastRate = null;
  const lines = new Map();          // result n → its line in the log

  // ================================================================ to the game
  // Each change is numbered (seq) and the game tells the last one it has (ack) in every state and brief.
  // A state written before it had them gets the newer changes put back over it, so nothing typed is undone.
  let seq = 0, settingsSeq = 0;
  const inflight = new Map();       // seq → the objective changes sent with it, until the game has them
  let objPending = new Map(), objTimer = 0;   // id → changes not sent yet (typing: sent 60 ms after the last key)
  function flushObj() {
    clearTimeout(objTimer); objTimer = 0;
    if (!objPending.size) return;
    const list = [...objPending.values()];
    objPending = new Map();
    inflight.set(++seq, list);
    if (bridge) bridge.send({ type: 'set', objectives: list, quiet: true, seq });
  }
  /** A message to the game. Changes still waiting go first, so everything arrives in the order it was done. */
  function send(msg) {
    flushObj();
    if (msg.type === 'set') {
      msg.seq = ++seq;
      if (msg.objectives) inflight.set(seq, msg.objectives);
      if (msg.settings) settingsSeq = seq;
    }
    if (bridge) bridge.send(msg);
  }
  /** A change to an objective, sent a moment later: { name: 'Gate' }, or one number of x, y, z: { c: [null, 12.5, null] }. */
  function queueObj(id, change) {
    const p = objPending.get(id) || { id };
    for (const k in change) {
      if (!Array.isArray(change[k])) { p[k] = change[k]; continue; }
      p[k] = p[k] || [null, null, null];
      change[k].forEach((v, i) => { if (v != null) p[k][i] = v; });
    }
    objPending.set(id, p);
    clearTimeout(objTimer);
    objTimer = setTimeout(flushObj, 60);
  }
  function applyChange(o, p) {
    for (const k of ['enabled', 'nogo', 'same']) if (p[k] != null) o[k] = !!p[k];
    if (p.name != null && String(p.name).trim()) o.name = String(p.name);
    for (const k of ['c', 'rot', 'size']) if (Array.isArray(p[k]) && Array.isArray(o[k])) p[k].forEach((v, i) => { if (v != null) o[k][i] = v; });
    if (o.nogo) o.same = false;
  }
  function acked(ack) { for (const s of [...inflight.keys()]) if (s <= ack) inflight.delete(s); }

  // ================================================================ settings
  const num = (id) => Number($(id).value);
  const TYPES = ['toggle', 'insert', 'shift'];
  const rows = $('inputRows');
  const field = (tr, t) => tr.querySelector('[data-t="' + t + '"]');
  // the place each objective is about, kept apart so that going from one to another and back loses nothing
  let aims = {}, aimPicks = {};      // aimPicks: the ones you chose since the last send
  let picked = false;                // you chose an objective or times yourself (else they follow the run)
  // Start, End and Check as the game worked them out: change one and they are set by hand from then on
  // (but the check time is yours to say when the speed at it is the objective)
  let given = [];
  const timesNow = () => ['tS', 'tE', 'tC'].map((id) => $(id).value);
  const ownTimes = () => timesNow().some((v, i) => v !== given[i] && !(i === 2 && $('objective').value === 'speed' && $('aim').value === 'check'));
  const fillTimes = (s) => { for (const [id, v] of [['tS', s.S], ['tE', s.E], ['tC', s.C]]) { const e = $(id); if (e !== document.activeElement && String(e.value) !== String(v)) e.value = v; } given = timesNow(); };
  function readSettings() {
    if (timesNow().some((v, i) => v !== given[i])) picked = true;
    if ($('times').value !== 'hand' && ownTimes()) $('times').value = 'hand';
    const inputs = [...rows.children].map((tr) => ({ keys: field(tr, 'keys').value.trim(), toggle: field(tr, 'toggle').checked, insert: field(tr, 'insert').checked, shift: field(tr, 'shift').checked, ranges: field(tr, 'ranges').value.trim() }));
    return {
      S: num('tS'), E: num('tE'), C: num('tC'),
      weights: { toggle: num('wToggle'), insert: num('wInsert'), shift: num('wShift'), drop: num('wDrop') },
      times: $('times').value, mode: $('mode').value, lis: num('lis'), objective: $('objective').value, aims: aimPicks, picked,
      insert: [num('insMin'), num('insMax')], shift: [num('shMin'), num('shMax')], per: [num('perMin'), num('perMax')],
      inputs, alpha: num('alpha'),
      scoreMode: (document.querySelector('input[name=scoreMode]:checked') || {}).value || 'check',
      speed: (document.querySelector('input[name=speedKind]:checked') || {}).value || 'raw',
      search: (document.querySelector('input[name=search]:checked') || {}).value || 'random',
      populations: num('pops'), iterations: num('iters'), threads: num('threads'),
      auto: $('autoSeg').checked, partLength: num('partLen'), partTime: num('partTime'),
      live: $('live').checked, showBoxes: $('showBoxes').checked,
    };
  }

  // ---- the inputs: one row each — the keys held together, the changes that may use them, and when
  function inputRow(r) {
    const tr = el('tr'), cell = (child, cls) => { const td = el('td', cls); td.append(child); return td; };
    const keys = el('input'); keys.type = 'text'; keys.dataset.t = 'keys'; keys.maxLength = 12; keys.spellcheck = false; keys.placeholder = 'keys';
    keys.title = 'Keys held together: wd is W and D, none is no keys';
    keys.value = r.keys || '';
    const ranges = el('input'); ranges.type = 'text'; ranges.dataset.t = 'ranges'; ranges.placeholder = 'any time'; ranges.spellcheck = false;
    ranges.title = 'In ms, like 2300-2500, 4100-4300. Empty is the whole time above';
    ranges.value = r.ranges || '';
    const del = el('button', 'icon', '✕'); del.title = 'Remove';
    del.addEventListener('click', () => { tr.remove(); settingsChanged(); });
    tr.append(cell(keys, 'k'));
    for (const t of TYPES) { const c = el('input'); c.type = 'checkbox'; c.dataset.t = t; c.checked = !!r[t]; c.addEventListener('change', settingsChanged); tr.append(cell(c)); }
    tr.append(cell(ranges, 'r'), cell(del));
    for (const e of [keys, ranges]) e.addEventListener('input', settingsChanged);
    return tr;
  }
  $('addInput').addEventListener('click', () => {
    const tr = inputRow({ keys: '', toggle: true, insert: true, shift: true, ranges: '' });
    rows.appendChild(tr);
    field(tr, 'keys').focus();
    settingsChanged();
  });

  /** The fields from the game's settings (never the one you are typing in). */
  function fillSettings(s) {
    const set = (id, v) => { const e = $(id); if (e !== document.activeElement && String(e.value) !== String(v)) e.value = v; };
    picked = !!s.picked; set('times', s.times || 'hand'); fillTimes(s);
    set('wToggle', s.weights.toggle); set('wInsert', s.weights.insert); set('wShift', s.weights.shift);
    set('wDrop', s.weights.drop == null ? 1 : s.weights.drop); set('mode', s.mode); set('lis', s.lis); set('objective', s.objective);
    set('insMin', s.insert[0]); set('insMax', s.insert[1]); set('shMin', s.shift[0]); set('shMax', s.shift[1]);
    set('perMin', s.per[0]); set('perMax', s.per[1]);
    const list = s.inputs || [];
    if (rows.children.length !== list.length) { rows.textContent = ''; for (const r of list) rows.appendChild(inputRow(r)); }
    else list.forEach((r, j) => {
      const tr = rows.children[j];
      for (const t of ['keys', 'ranges']) { const e = field(tr, t); if (e !== document.activeElement && e.value !== (r[t] || '')) e.value = r[t] || ''; }
      for (const t of TYPES) field(tr, t).checked = !!r[t];
    });
    set('alpha', s.alpha);
    for (const r of document.querySelectorAll('input[name=scoreMode]')) r.checked = r.value === s.scoreMode;
    for (const r of document.querySelectorAll('input[name=speedKind]')) r.checked = r.value === (s.speed || 'raw');
    for (const r of document.querySelectorAll('input[name=search]')) r.checked = r.value === s.search;
    set('pops', s.populations); set('iters', s.iterations); set('threads', s.threads);
    set('partLen', s.partLength); set('partTime', s.partTime); $('autoSeg').checked = !!s.auto;
    $('live').checked = !!s.live; $('showBoxes').checked = !!s.showBoxes;
    hints();
  }

  /** The list of places the objective can be about: the run's checkpoints, finish and trigger boxes. */
  function fillAims(objective) {
    const sel = $('aim'), none = objective === 'all' || !state;
    sel.classList.toggle('hidden', none); $('aimName').classList.toggle('hidden', none);
    if (none) return;
    $('aimName').textContent = { cp: 'Which one', finish: 'Time at', speed: 'Speed at', dist: 'Distance to' }[objective];
    const list = state.objectives.filter((o) => !(o.kind === 'box' && o.nogo)).map((o) => [o.id, labelOf(o)]);
    if (objective === 'speed') list.unshift(['check', 'The check time']);
    while (sel.options.length > list.length) sel.remove(list.length);
    list.forEach(([id, text], j) => { const o = sel.options[j] || sel.appendChild(el('option')); if (o.value !== id) o.value = id; if (o.textContent !== text) o.textContent = text; });
    if (aims[objective] && sel.value !== aims[objective]) sel.value = aims[objective];
  }
  /** You chose an objective, a place or the times: what the objective is about stays as it shows now. */
  function pick() {
    const o = $('objective').value;
    if (aims[o]) aimPicks = Object.assign({}, aimPicks, { [o]: aims[o] });
    picked = true; given = timesNow(); settingsChanged();
  }
  $('aim').addEventListener('change', () => { aims = Object.assign({}, aims, { [$('objective').value]: $('aim').value }); pick(); });
  for (const id of ['objective', 'times']) $(id).addEventListener('change', pick);
  $('mode').addEventListener('change', settingsChanged);
  $('fullRun').addEventListener('click', () => { $('times').value = 'full'; pick(); });
  // (from the start, unless a Start was typed in)
  $('autoSeg').addEventListener('change', () => { if ($('autoSeg').checked && $('times').value !== 'hand') { $('times').value = 'full'; pick(); } else settingsChanged(); });
  const goals = [...$('goals').children];
  goals.forEach((b, i) => {
    b.addEventListener('click', () => { $('objective').value = b.dataset.goal; pick(); });
    b.addEventListener('keydown', (e) => {
      const d = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
      if (!d) return;
      e.preventDefault(); e.stopPropagation();
      const to = goals[(i + d + goals.length) % goals.length];
      to.focus(); to.click();
    });
  });
  $('goalAuto').addEventListener('click', () => { picked = false; aimPicks = {}; given = timesNow(); settingsChanged(); });

  let settingsTimer = 0;
  function settingsChanged() {
    hints();
    clearTimeout(settingsTimer);
    settingsTimer = setTimeout(sendSettings, 120);
  }
  function sendSettings() { clearTimeout(settingsTimer); settingsTimer = 0; send({ type: 'set', settings: readSettings(), quiet: true }); aimPicks = {}; }

  /** The lines under the fields: what the time window means, the slider, the search's size. */
  function hints() {
    const s = readSettings();
    const th = $('timeHint');
    if (!(s.E >= s.S)) { th.textContent = 'End has to be after Start.'; th.className = 'hint bad'; }
    else {
      th.className = 'hint';
      th.textContent = 'Changes inputs from ' + fmtTime(s.S) + ' to ' + fmtTime(s.E) + ' s, compares at ' + fmtTime(Math.max(s.C, s.E + 1)) + ' s. The replay is at ' + fmtTime(time) + ' s.';
      const f = s.times !== 'hand' && state && state.fit;
      if (f && f.to) th.textContent = 'From ' + (f.from || 'the start') + ' to ' + f.to + '. ' + th.textContent + (f.missed ? ' The run does not reach ' + f.to + ' yet, so this goes to where it comes closest.' : '');
    }
    const noSeg = s.search === 'exhaustive' ? 'For a random search only.' : s.mode === 'lis' ? 'Not with the low input strategy. This one is about time.' : s.objective === 'speed' || s.objective === 'dist' ? 'For objectives with a place to get to: a finish time, a checkpoint or all triggers.' : '', seg = s.auto && !noSeg;
    $('autoSeg').disabled = !!noSeg;
    $('segHint').textContent = noSeg || (seg ? 'Goes from ' + fmtTime(s.S) + ' s to the end of the objective, part by part, over and over until you stop it. After each change it drives the rest of the run again. Every faster run goes on the list. Uses the processor only.'
      : 'In a long run a change near the start ruins everything after it, so only the end gets faster. This speeds up one part at a time and drives the rest again.');
    for (const e of document.querySelectorAll('.seg-on')) e.classList.toggle('hidden', !seg);
    fillAims(s.objective);
    $('fullRun').classList.toggle('hidden', s.objective !== 'finish');
    for (const [cls, on] of [['m-lis', s.mode === 'lis'], ['m-new', s.mode === 'mixed' || s.mode === 'inputs'], ['m-time', s.mode !== 'inputs'],
      ['o-mix', ['all', 'cp', 'dist'].includes(s.objective)], ['o-when', s.objective === 'all' || s.objective === 'cp']]) for (const e of document.querySelectorAll('.' + cls)) e.classList.toggle('hidden', !on);
    $('modeHint').textContent = s.search === 'exhaustive' ? 'For a random search. An exhaustive one tries every pattern.' : {
      mixed: 'Puts new inputs in and moves the ones that are there.', inputs: 'Puts new inputs in. Every other timing stays.',
      timing: 'Moves the inputs of the run, and adds none.', lis: 'Takes inputs out, and moves the ones left to make up for it.' }[s.mode];
    const cost = s.lis / (100 - s.lis), share = { finish: 0, speed: 1 }[s.objective] ?? s.alpha / 100, two = (v) => +v.toFixed(v < 1 ? 2 : 1);
    $('lisHint').textContent = s.lis >= 100 ? 'Fewer inputs always win. The result only decides between equals.' : s.lis <= 0 ? 'An input goes only if the run is no worse without it.'
      : 'One input less counts as much as ' + (share < 1 ? two(cost / (1 - share)) + ' m' : '') + (share > 0 && share < 1 ? ' or ' : '') + (share > 0 ? two(cost / share) + ' km/h' : '') + '.';
    const at = $('aim').selectedOptions[0], where = at ? at.textContent : 'it';
    $('objectiveHint').textContent = {
      all: 'Every ticked trigger below, one after the other.', cp: 'Reaches ' + where + ', as early and as fast as the slider says. Ticked triggers before it still count.',
      finish: 'The earliest time at ' + where + '.', speed: $('aim').value === 'check' ? 'The highest speed at the check time, wherever the car is.' : 'The highest speed where it reaches ' + where + '.',
      dist: 'How close it is to ' + where + ' at the check time, and how fast. Put a trigger anywhere to aim at that spot.' }[s.objective];
    for (const b of goals) { const on = b.dataset.goal === s.objective; b.setAttribute('aria-checked', on); b.tabIndex = on ? 0 : -1; }
    const fit = state && state.fit;
    $('goalWhy').textContent = s.picked || !state ? '' : 'Picked for you: ' + { all: 'you changed the triggers.', speed: 'this track has no checkpoints or finish.',
      cp: 'the run has not reached it yet.', finish: fit && fit.missed ? 'the run does not finish yet.' : 'the run finishes, so now make it faster.' }[s.objective];
    $('goalAuto').classList.toggle('hidden', !s.picked);
    const name = $('objective').selectedOptions[0].textContent;
    $('goalNow').textContent = !state || running ? '' : 'Objective: ' + name + (s.objective === 'all' || (s.objective === 'finish' && where === 'Finish') ? '' : ' (' + where + ')');
    const a = s.alpha, ah = $('alphaHint');
    ah.textContent = a <= 0 ? 'Only how far it gets counts.'
      : a >= 100 ? (s.objective === 'dist' ? 'Only speed counts.' : 'Only speed counts, once the triggers are reached.')
        : 'Being 1 m further counts as much as ' + (+((100 - a) / a).toFixed(2)) + ' km/h more speed.';
    // the inputs: keys that do not read, one listed twice, times that do not read (checked as the game will)
    const seen = new Set();
    let problem = null;
    [...rows.children].forEach((tr, j) => {
      const kin = field(tr, 'keys'), rin = field(tr, 'ranges'), text = kin.value.trim();
      let bad = null;
      if (!text) bad = 'Write keys in the empty box, like wd, or none.';
      else {
        const k = I.parseKeys(text);
        if (k.error) bad = '"' + text + '": ' + k.error + '.';
        else if (k.dup) bad = '"' + text + '" has a key twice.';
        else if (seen.has(k.bits)) bad = I.keysText(k.bits) + ' is in the list twice.';
        else seen.add(k.bits);
      }
      kin.classList.toggle('bad', !!bad);
      let rbad = null;
      try { K.parseRanges(rin.value); } catch (e) { rbad = e.message; }
      rin.classList.toggle('bad', !!rbad);
      problem = problem || bad || (rbad ? (text || 'Keys ' + (j + 1)) + ': ' + rbad + '.' : null);
    });
    const ih = $('inputsHint');
    ih.textContent = problem || (rows.children.length ? 'WD is W and D together. Write NONE for no keys.' : 'Add an input it may use, like WD.');
    ih.className = 'hint' + (problem || !rows.children.length ? ' bad' : '');
    // Iterations is the random search's: the exhaustive one goes until every pattern is tried or you stop it
    const exh = s.search === 'exhaustive';
    for (const e of document.querySelectorAll('.r-only')) e.classList.toggle('hidden', exh);
    $('iters').disabled = seg; $('iters').title = seg ? 'Auto-segment goes on until you stop it' : '';
    $('threads').title = '0 picks ' + ((state && state.threadsAuto) || 'a number') + ' for this computer';
    const sh = $('searchHint');
    sh.className = 'hint';
    const auto = (state && state.threadsAuto) || 1, T = s.threads || auto;
    if (exh) {
      const x = state && state.exhaustive;
      if (!x || x.error) { sh.textContent = x && x.error ? x.error : ''; sh.className = 'hint bad'; }
      else if (x.total <= 1) { sh.textContent = 'Nothing to try. Add keys that differ from the run in that time.'; sh.className = 'hint bad'; }
      else {
        let t = patterns(x.total, x.bits) + ' to try';
        // the last run's speed, per thread, times the threads this one would have
        if (lastRate) t += ', ' + allTaking(x, lastRate.rate / lastRate.threads * Math.min(T, x.total)) + ' at the last speed';
        sh.textContent = t + '.';
      }
    } else sh.textContent = '';
    if (window.TASPowerSay) window.TASPowerSay(T);
  }
  const big = (n) => (n >= 1e6 ? (n / 1e6).toFixed(2) + ' million' : fmtInt(n));
  const duration = (sec) => (sec < 90 ? Math.max(1, Math.round(sec)) + ' s' : sec < 5400 ? Math.round(sec / 60) + ' min' : sec < 172800 ? (sec / 3600).toFixed(1) + ' h'
    : sec < 63072000 ? Math.round(sec / 86400) + ' days' : fmtInt(sec / 31557600) + ' years');
  /** A count of patterns: in full, or as a power of 2 when it is past what a number writes exactly. */
  const count = (total, bits) => (total > 1e15 ? 'about 2^' + Math.round(bits) : fmtInt(total));
  const patterns = (total, bits) => count(total, bits) + (total === 1 ? ' pattern' : ' patterns');
  /** How long all of them would take at `perSec` (past a million years, as a power of ten). */
  function allTaking(x, perSec) {
    const sec = x.total / perSec;
    if (sec < 3.15576e13) return 'about ' + duration(sec);
    return 'about 10^' + Math.floor(x.bits * Math.log10(2) - Math.log10(perSec * 31557600)) + ' years';
  }

  for (const e of document.querySelectorAll('.section-settings input, #live, #showBoxes')) {
    e.addEventListener('input', settingsChanged);
    e.addEventListener('change', settingsChanged);
  }
  const more = (on) => { $('paneBrute').classList.toggle('more', on); $('advanced').textContent = on ? 'Show fewer options' : 'Show all options'; };
  let advanced = true;
  try { advanced = localStorage.getItem('tas-brute-less') !== '1'; } catch { }
  more(advanced);
  $('advanced').addEventListener('click', () => { advanced = !advanced; more(advanced); try { localStorage.setItem('tas-brute-less', advanced ? '' : '1'); } catch { } });
  $('around').addEventListener('click', () => {
    $('tS').value = Math.max(0, time - 500); $('tE').value = time + 500; $('tC').value = time + 1500;
    settingsChanged();
  });
  for (const b of document.querySelectorAll('button.now')) b.addEventListener('click', () => { $(b.dataset.for).value = time; settingsChanged(); });

  // number fields: the wheel steps them (Shift ×10, Ctrl ×0.1), without having to click in first
  function wheelStep(input, after) {
    input.addEventListener('wheel', (ev) => {
      if (input.disabled) return;
      const d = ev.deltaY || ev.deltaX;               // with Shift held, Windows turns the wheel sideways
      const now = input.value === '' ? NaN : Number(input.value);
      if (!d || !isFinite(now)) return;               // half typed: no number to step from
      ev.preventDefault();
      const step = Number(input.step) || 1, mul = ev.shiftKey ? 10 : ev.ctrlKey ? 0.1 : 1;
      let v = now + (d < 0 ? 1 : -1) * step * mul;
      if (input.min !== '' && v < Number(input.min)) v = Number(input.min);
      if (input.max !== '' && v > Number(input.max)) v = Number(input.max);
      const dec = Math.max(0, (String(step).split('.')[1] || '').length + (ev.ctrlKey ? 1 : 0));
      input.value = Number(v.toFixed(Math.min(6, dec)));
      after();
    }, { passive: false });
  }
  for (const e of document.querySelectorAll('.section-settings input[type=number]')) wheelStep(e, settingsChanged);

  // ================================================================ objectives
  // The list and the editor are built again only when what they show changes shape (another objective
  // picked; one added, removed, moved, left out, made a no-go). Otherwise their values change in place,
  // never in the field being typed in: a field keeps the keyboard, and a click never lands on a rebuild.
  const byId = (id) => (state ? state.objectives.find((o) => o.id === id) : null);
  const selectedObj = () => byId(state && state.selected);
  const labelOf = (o) => (o.kind === 'box' ? o.name || (o.nogo ? 'No-go' : 'Trigger') : o.label);
  function colorOf(o) { return !o.enabled ? COLORS.off : o.kind === 'cp' ? COLORS.cp : o.kind === 'fin' ? COLORS.fin : o.nogo ? COLORS.nogo : COLORS.trigger; }
  function renderObjectives() { renderList(); syncEditor(); $('dropAlong').classList.toggle('hidden', !state || !state.objectives.some((o) => o.along)); }

  let listKey = null;
  function renderList() {
    const list = $('objList');
    if (!state) { list.textContent = ''; listKey = null; return; }
    const order = new Map();
    state.groups.forEach((g, i) => { for (const id of g.ids) order.set(id, i + 1); });
    const key = JSON.stringify([state.selected, state.objectives.map((o) => [o.id, labelOf(o), !!o.enabled, !!o.nogo, !!o.same, order.get(o.id) || 0])]);
    if (key === listKey) return;
    listKey = key;
    list.textContent = '';
    state.objectives.forEach((o, i) => {
      const id = o.id;
      const row = el('div', 'obj-item' + (id === state.selected ? ' sel' : '') + (o.enabled ? '' : ' off'));
      row.dataset.id = id;
      const cb = el('input'); cb.type = 'checkbox'; cb.checked = !!o.enabled;
      cb.title = o.enabled ? 'Click to leave it out' : 'Click to use it';
      cb.addEventListener('click', (ev) => {
        ev.stopPropagation();
        const x = byId(id); if (x) x.enabled = cb.checked;
        send({ type: 'set', objectives: [{ id, enabled: cb.checked }] });
        renderList();
      });
      const dot = el('span', 'obj-color'); dot.style.background = colorOf(o);
      const ord = el('span', 'obj-order', o.kind === 'box' && o.nogo ? '✕' : order.has(id) ? String(order.get(id)) : '–');
      ord.title = o.kind === 'box' && o.nogo ? 'A no-go: stay out of it' : order.has(id) ? 'Its place in the order' + (o.same ? ' (or the one above)' : '') : 'Not in use';
      const name = el('span', 'obj-name', (o.same && !o.nogo ? 'or ' : '') + labelOf(o));
      const icons = el('span', 'icons');
      const up = el('button', 'icon', '▲'), down = el('button', 'icon', '▼');
      up.title = 'Earlier in the order'; down.title = 'Later in the order';
      const builtinAt = (j) => state.objectives[j] && state.objectives[j].kind !== 'box';
      up.disabled = i === 0 || (o.kind !== 'box' && builtinAt(i - 1));
      down.disabled = i === state.objectives.length - 1 || (o.kind !== 'box' && builtinAt(i + 1));
      up.addEventListener('click', (ev) => { ev.stopPropagation(); send({ type: 'move', id, dir: -1 }); });
      down.addEventListener('click', (ev) => { ev.stopPropagation(); send({ type: 'move', id, dir: 1 }); });
      icons.append(up, down);
      row.append(cb, dot, ord, name, icons);
      row.addEventListener('click', () => { if (!state) return; state.selected = id; send({ type: 'select', id }); renderObjectives(); });
      list.appendChild(row);
    });
  }

  let editKey = null, refreshEditor = null;
  /** The picked objective's editor: built when another one is picked (or it turns trigger / no-go), else refreshed. */
  function syncEditor() {
    const box = $('objEdit'), o = selectedObj();
    const key = !o ? '' : o.kind === 'box' ? o.id + (o.nogo ? ':nogo' : ':trigger') : o.id + ':' + JSON.stringify([state.track.shared, state.track.finishes]);
    if (key === editKey) { if (refreshEditor) refreshEditor(); return; }
    editKey = key; refreshEditor = null;
    box.textContent = '';
    if (!o) return;
    if (o.kind !== 'box') {
      const n = o.kind === 'cp' ? state.track.shared[o.k] : state.track.finishes;
      box.appendChild(el('div', 'about', o.kind === 'cp'
        ? 'The track\'s own checkpoint' + (n > 1 ? ' with ' + n + ' gates, and any of them counts' : '') + '. Untick it to leave it out.'
        : 'The track\'s finish' + (n > 1 ? ' with ' + n + ' lines, and any of them counts' : '') + '. Untick it to leave it out.'));
            return;
    }
    const id = o.id, cur = () => byId(id);
    const bound = [];                 // [element, its value now, a checkbox?]: shown again when the game says otherwise
    const nameRow = el('div', 'row');
    const nameIn = el('input'); nameIn.type = 'text'; nameIn.maxLength = 40; nameIn.spellcheck = false;
    nameIn.addEventListener('input', () => {
      const x = cur();
      if (!x || !nameIn.value.trim()) return;           // emptied: it keeps its name
      x.name = nameIn.value;
      queueObj(id, { name: nameIn.value });
      renderList();
    });
    nameIn.addEventListener('blur', () => { const x = cur(); if (x) nameIn.value = x.name || ''; });
    nameIn.addEventListener('keydown', (e) => { if (e.key === 'Enter') { flushObj(); nameIn.select(); } });
    bound.push([nameIn, () => cur().name || '']);
    nameRow.append(nameIn);
    box.appendChild(nameRow);
    const kind = el('div', 'row');
    const mk = (label, nogo) => {
      const l = el('label', 'check'), r = el('input'); r.type = 'radio'; r.name = 'objKind'; r.checked = !!o.nogo === nogo;
      r.addEventListener('change', () => {
        const x = cur(); if (!x) return;
        x.nogo = nogo; if (nogo) x.same = false;
        send({ type: 'set', objectives: [{ id, nogo, same: !!x.same }] });
        renderObjectives();
      });
      l.append(r, ' ' + label); return l;
    };
    kind.append(mk('Trigger: go through it', false), mk('No-go: stay out of it', true));
    box.appendChild(kind);
    let same = null;
    if (!o.nogo) {
      const l = el('label', 'check');
      same = el('input'); same.type = 'checkbox';
      same.addEventListener('change', () => { const x = cur(); if (x) x.same = same.checked; send({ type: 'set', objectives: [{ id, same: same.checked }] }); renderList(); });
      l.append(same, ' This or the one above it, either counts');
      box.appendChild(l);
      bound.push([same, () => !!cur().same, true]);
    }
    const xyz = el('div', 'xyz');
    xyz.append(el('span'), el('span', null, 'x'), el('span', null, 'y'), el('span', null, 'z'));
    const field = (prop, i, step, min) => {
      const inp = el('input'); inp.type = 'number'; inp.step = step;
      if (min != null) inp.min = min;
      const typed = () => { const s = inp.value.trim(); if (s === '' || inp.validity.badInput) return null; const v = Number(s); return isFinite(v) ? v : null; };
      const upd = () => {
        const x = cur(), v0 = typed();
        if (!x || v0 == null) return;                   // half typed ("-", "2e"): not a number yet
        const v = prop === 'size' ? Math.max(0.05, Math.abs(v0)) : v0;
        x[prop][i] = v;
        const change = [null, null, null]; change[i] = v;
        queueObj(id, { [prop]: change });
      };
      inp.addEventListener('input', upd);
      inp.addEventListener('blur', () => { const x = cur(); if (x) inp.value = x[prop][i]; });   // left half typed or empty: what it is
      inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { flushObj(); inp.select(); } });
      wheelStep(inp, upd);
      bound.push([inp, () => cur()[prop][i]]);
      return inp;
    };
    const rowOf = (label, prop, step, min, names) => {
      const l = el('label', null, label); if (names) l.title = names;
      xyz.append(l, field(prop, 0, step, min), field(prop, 1, step, min), field(prop, 2, step, min));
    };
    rowOf('Position', 'c', '0.1');
    rowOf('Turn', 'rot', '1', null, 'yaw (about up), pitch, roll — in degrees');
    rowOf('Size', 'size', '0.1', '0.05');
    box.appendChild(xyz);
    box.appendChild(el('div', 'hint', 'Size is width, height and depth in metres. Turn is in degrees. The mouse wheel changes a number.'));
    const btns = el('div', 'row');
    const put = el('button', '', 'Move to car'), turn = el('button', '', 'Turn like car'), del = el('button', '', 'Delete');
    put.title = 'Move it to where the car is at the replay\'s moment, facing the way it drives';
    turn.title = 'Keep it where it is, turned the way the car drives at the replay\'s moment';
    del.title = 'Remove it (the Delete key does too)';
    put.addEventListener('click', () => send({ type: 'place', id }));
    turn.addEventListener('click', () => send({ type: 'place', id, turnOnly: true }));
    del.addEventListener('click', () => send({ type: 'remove', id }));
    btns.append(put, turn, el('span', 'grow'), del);
    box.appendChild(btns);
    refreshEditor = () => {
      const x = cur();
      if (!x) return;
      for (const [e, get, check] of bound) {
        if (e === document.activeElement) continue;     // never under the hands
        const v = get();
        if (check) e.checked = v; else if (e.value !== String(v)) e.value = v;
      }
      if (same) same.disabled = state.objectives.indexOf(x) === 0;
    };
    refreshEditor();
  }

  $('addTrigger').addEventListener('click', () => send({ type: 'add', nogo: false }));
  $('addNogo').addEventListener('click', () => send({ type: 'add', nogo: true }));
  $('addAlong').addEventListener('click', () => send({ type: 'along', every: num('alongEvery') }));
  $('dropAlong').addEventListener('click', () => send({ type: 'along', every: 0 }));

  // ================================================================ the run and its output
  function setRunning(on) {
    running = on;
    $('start').disabled = on || !state;
    $('stop').disabled = !on;
    $('useBest').disabled = !haveResults;
  }
  $('start').addEventListener('click', () => { sendSettings(); send({ type: 'start' }); });
  $('stop').addEventListener('click', () => send({ type: 'stop' }));
  $('useBest').addEventListener('click', () => send({ type: 'apply', n: 'best' }));

  const log = $('log');
  const atBottom = () => log.scrollHeight - log.scrollTop - log.clientHeight < 30;
  function addInfo(text, cls) {
    const stick = atBottom();
    log.appendChild(el('div', cls || 'info', text));
    if (stick) log.scrollTop = log.scrollHeight;
  }
  function addResult(r) {
    const stick = atBottom();
    const d = el('div', r.start ? 'start' : !r.clean ? 'nogo' : r.overall ? 'gold' : '', r.text);
    d.appendChild(el('small', '', r.start ? 'The run it started from' : 'After ' + (r.at / 1000).toFixed(1) + ' s and ' + fmtInt(r.tries) + (r.tries === 1 ? ' try' : ' tries') + (readSettings().populations > 1 ? ', search ' + (r.pop + 1) : '')));
    d.title = 'Put this run on the car';
    d.dataset.n = r.n;
    d.addEventListener('click', () => send({ type: 'apply', n: r.n }));
    lines.set(r.n, d);
    log.appendChild(d);
    haveResults = true;
    $('useBest').disabled = false;
    if (stick) log.scrollTop = log.scrollHeight;
  }
  function markVerify(v) {
    for (const d of lines.values()) { const c = d.querySelector('.chk'); if (c) c.remove(); }
    const d = lines.get(v.n);
    if (!d) return;
    const c = el('span', 'chk' + (v.pending ? ' wait' : v.ok ? '' : ' no'), v.pending ? 'checking…' : v.ok ? '✓ checked in the game' : '✗ ' + (v.detail || 'different in the game'));
    c.title = v.pending ? 'The Replay Editor is running these inputs from the start' : v.ok ? 'The Replay Editor\'s own run of these inputs, from the start, scores exactly the same' : 'Please report this: the result did not replay the same';
    d.appendChild(c);
  }
  function showProgress(r) {
    if (!r) { $('progress').textContent = $('fps').textContent = ''; return; }
    let t = fmtInt(r.tries) + ' tries, ' + fmtInt(r.rate) + ' a second';
    $('fps').textContent = r.frames ? 'Physics frames a second: ' + big(r.fps) : '';
    const p = r.parts;
    if (p) t += '. Pass ' + p.pass + ', part ' + p.at + ' of ' + p.count + (Math.abs(p.ahead) < 0.5 ? '' : ', ' + (Math.abs(p.ahead) / 1000).toFixed(3) + ' s ' + (p.ahead > 0 ? 'ahead of' : 'behind') + ' the best run there');
    if (r.total > 1e15) t += ', of ' + patterns(r.total, r.bits);
    else if (r.total) t += ', ' + (100 * r.tries / r.total).toFixed(r.tries / r.total < 0.1 ? 2 : 1) + ' % of ' + fmtInt(r.total);
    $('progress').textContent = t;
    if (r.tries > 50 && r.threads > 0) lastRate = { rate: r.rate, threads: r.threads };
  }

  // keys, while the bruteforce is the part in use: Ctrl+Enter starts, Delete removes the picked trigger box
  // (not while typing in a field); Escape stops a run whenever the bruteforce shows (and nothing else is open)
  window.addEventListener('keydown', (e) => {
    const t = e.target, typing = t && (t.tagName === 'TEXTAREA' || (t.tagName === 'INPUT' && /^(text|number|search)$/.test(t.type)));
    const overlay = document.querySelector('.overlay:not(.hidden)');
    if (e.key === 'Escape' && running && !overlay && (!W || W.shows('brute'))) { e.preventDefault(); $('stop').click(); return; }
    if (W && !W.active('brute')) return;
    if (e.ctrlKey && e.key === 'Enter') { e.preventDefault(); if (!running) $('start').click(); }
    else if (e.key === 'Delete' && !typing && !e.repeat) {
      const o = selectedObj();
      if (o && o.kind === 'box') { e.preventDefault(); send({ type: 'remove', id: o.id }); }
    }
  });
  // the game shows the checkpoints' hitboxes, the car's and the time bar's mark while this part shows
  if (W) W.onView(() => send({ type: 'shown', on: W.shows('brute') }));

  // ================================================================ the game
  function onState(msg) {
    acked(msg.ack || 0);
    state = msg;
    // changes the game did not have yet when it wrote this, over it
    for (const list of inflight.values()) for (const p of list) { const o = byId(p.id); if (o) applyChange(o, p); }
    for (const p of objPending.values()) { const o = byId(p.id); if (o) applyChange(o, p); }
    if (W) W.detached('brute', false);
    $('runNote').textContent = msg.runCar === -1 ? 'The run\'s car is not in this Replay Editor' : msg.runCar != null && msg.runCar !== msg.car.index ? 'The run is on another car' : '';
    if (!settingsTimer && (msg.ack || 0) >= settingsSeq) { aims = msg.aims; fillSettings(msg.settings); }
    else hints();
    renderObjectives();
    setRunning(!!(msg.run && msg.run.running));
    showProgress(msg.run);
  }

  if (bridge) bridge.onMessage((msg) => {
    switch (msg.type) {
      case 'state': onState(msg); break;
      case 'brief': acked(msg.ack || 0); if (state) { if (!settingsTimer && (msg.ack || 0) >= settingsSeq) { aims = msg.aims; picked = !!msg.times.picked; if (!picked) { $('objective').value = msg.times.objective; $('times').value = msg.times.times; } if (msg.times.times !== 'hand') fillTimes(msg.times); } state.fit = msg.fit; state.groups = msg.groups; state.exhaustive = msg.exhaustive; renderObjectives(); hints(); } break;
      case 'time': time = msg.t; hints(); break;
      case 'added': if (state) state.selected = msg.id; break;
      case 'results':
        log.textContent = ''; lines.clear(); haveResults = false;
        for (const r of msg.lines) addResult(r);
        if (msg.verify) markVerify(msg.verify);
        break;
      case 'started':
        log.textContent = ''; lines.clear(); haveResults = false;
        addInfo('Changing ' + (msg.carName === 'TAS' ? 'your TAS' : msg.carName) + ' from ' + fmtTime(msg.S) + ' to ' + fmtTime(msg.E) + ' s' + (msg.parts ? ', in ' + msg.parts + (msg.parts === 1 ? ' part' : ' parts') + '. Every faster run' : '. Every new best') + ' shows here. Click one to put it on the car.');
        setRunning(true);
        break;
      case 'result': addResult(msg.line); break;
      case 'progress': showProgress(msg.run); break;
      case 'finished':
        setRunning(false);
        showProgress(msg.run);
        addInfo((msg.complete ? 'Done' : 'Stopped') + ' after ' + fmtInt(msg.run.tries) + ' tries in ' + (msg.run.elapsed / 1000).toFixed(1) + ' s (' + fmtInt(msg.run.rate) + ' a second, ' + big(msg.run.fps) + ' physics frames a second).');
        hints();
        break;
      case 'verify': markVerify(msg); break;
      case 'log': addInfo(msg.text, msg.cls === 'bad' ? 'bad' : 'info'); break;
      case 'detached':
        state = null; inflight.clear(); objPending = new Map(); clearTimeout(objTimer);
        if (W) W.detached('brute', true);
        $('runNote').textContent = ''; setRunning(false); renderObjectives();
        break;
    }
  });
  setRunning(false);
  hints();
  send({ type: 'hello' });
  send({ type: 'shown', on: !W || W.shows('brute') });
  window.TASBruteWindow = { get state() { return state; }, readSettings, send, lines, log };
})();
