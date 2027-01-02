/*
 * The TAS window: the input editor (editor.js) and the bruteforce (brute.js), one at a time or both side by
 * side. This is what they share: which part shows (the tabs, Ctrl+1/2/3, and the game's "Open the input
 * editor" and "Open the bruteforce" keys), the split between them, staying on top of the game, the notice
 * that no Replay Editor is open, and which part keys go to when both show (the one you last clicked or typed in).
 *
 * Talks to the main process through window.tasWindow (electron/window-preload.js).
 */
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const host = window.tasWindow || { setOnTop() {}, onShow() {} };
  const store = {
    get(k) { try { return localStorage.getItem(k); } catch { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch { } },
  };
  const VIEWS = ['inputs', 'brute', 'both', 'ai'];
  const panes = $('panes');
  let view = VIEWS.includes(store.get('tas-window-view')) ? store.get('tas-window-view') : 'inputs';
  let lastPart = view === 'both' ? 'inputs' : view;
  const WIDE = 820;                 // both show side by side only from this width
  const viewers = [];
  const detached = { inputs: false, brute: false, ai: false };

  function setView(v) {
    if (!VIEWS.includes(v)) return;
    if (v === 'both' && window.innerWidth < WIDE) v = lastPart;
    view = v;
    panes.className = 'view-' + v;
    for (const b of document.querySelectorAll('#tabs .tab')) b.classList.toggle('on', b.dataset.view === v);
    store.set('tas-window-view', v);
    if (v !== 'both') lastPart = v;
    paintDetached();
    for (const fn of viewers) { try { fn(v); } catch (e) { console.error(e); } }
  }
  const shows = (part) => view === part || (view === 'both' && part !== 'ai');
  /** Whether keys go to a part: it shows, and with both showing, the keyboard is in it (or it was clicked last). */
  function active(part) {
    if (!shows(part)) return false;
    if (view !== 'both') return true;
    const a = document.activeElement, pane = a && a.closest ? a.closest('.pane') : null;
    if (pane) return pane.id === (part === 'inputs' ? 'paneInputs' : 'paneBrute');
    return lastPart === part;
  }
  function paintDetached() { $('detached').classList.toggle('hidden', !((shows('inputs') && detached.inputs) || (shows('brute') && detached.brute) || (shows('ai') && detached.ai))); }

  for (const b of document.querySelectorAll('#tabs .tab')) b.addEventListener('click', () => setView(b.dataset.view));
  document.addEventListener('keydown', (e) => {
    if (e.ctrlKey && !e.shiftKey && !e.altKey && /^Digit[1234]$/.test(e.code)) { e.preventDefault(); e.stopPropagation(); setView(VIEWS[Number(e.code.slice(5)) - 1]); }
  }, true);
  $('paneInputs').addEventListener('mousedown', () => { lastPart = 'inputs'; }, true);
  $('paneBrute').addEventListener('mousedown', () => { lastPart = 'brute'; }, true);
  // the game's keys: its part shows (both stay both), and gets the keys
  host.onShow((part) => {
    if (!VIEWS.includes(part) || part === 'both') return;
    if (view !== 'both' || part === 'ai') setView(part);
    lastPart = part;
    if (part === 'inputs') $('text').focus();
    else if (document.activeElement && document.activeElement.closest && document.activeElement.closest('#paneInputs')) document.activeElement.blur();
  });

  // too narrow for both: the one last used
  const sized = () => {
    document.body.classList.toggle('wide', window.innerWidth >= WIDE);
    if (view === 'both' && window.innerWidth && window.innerWidth < WIDE) setView(lastPart);
  };
  window.addEventListener('resize', sized);

  // the lists under View and More: one open at a time, closed by a pick or a click elsewhere
  const menus = [...document.querySelectorAll('details.menu')];
  document.addEventListener('pointerdown', (e) => { for (const m of menus) if (!m.contains(e.target)) m.open = false; }, true);
  window.addEventListener('blur', () => { for (const m of menus) m.open = false; });
  for (const m of menus) m.addEventListener('click', (e) => { if (e.target.closest('.menu > div > button')) m.open = false; });
  $('hide').addEventListener('click', () => host.hide && host.hide());

  // after a click the game's keys work again: nothing but a text field keeps the keyboard, and other keys go to the game
  const typing = (t) => !!t && (t.tagName === 'TEXTAREA' || (t.tagName === 'INPUT' && /^(text|number|search)$/.test(t.type)));
  document.addEventListener('click', (e) => { if (e.detail && !typing(document.activeElement) && document.activeElement.tagName !== 'SELECT') document.activeElement.blur(); });
  document.addEventListener('change', (e) => { if (e.target.tagName === 'SELECT') e.target.blur(); });
  for (const type of ['keydown', 'keyup']) window.addEventListener(type, (e) => {
    if (e.defaultPrevented || !host.key || document.activeElement !== document.body || e.key === 'Escape' || e.metaKey || (e.ctrlKey && !/^Bracket/.test(e.code))) return;
    if (document.querySelector('.overlay:not(.hidden)')) return;
    e.preventDefault();
    host.key({ type, key: e.key, code: e.code, shiftKey: e.shiftKey, ctrlKey: e.ctrlKey, altKey: e.altKey, repeat: e.repeat });
  });

  // on top of the game (it was each window's own setting before they were one)
  const onTop = $('onTop');
  let top = store.get('tas-window-on-top');
  if (top == null) { let ed = {}; try { ed = JSON.parse(store.get('tas-v1-editor') || '{}'); } catch { } top = (store.get('tas-brute-on-top') || ed.onTop) ? '1' : ''; }
  onTop.checked = top === '1';
  host.setOnTop(onTop.checked);
  onTop.addEventListener('change', () => { host.setOnTop(onTop.checked); store.set('tas-window-on-top', onTop.checked ? '1' : ''); });

  // the split, with both showing: drag it (double-click: back to 42 %)
  const split = $('split');
  const share = Number(store.get('tas-window-split'));
  if (share > 0.1 && share < 0.9) document.documentElement.style.setProperty('--split', (share * 100).toFixed(2) + '%');
  split.addEventListener('mousedown', (e) => {
    e.preventDefault();
    split.classList.add('drag');
    const r = panes.getBoundingClientRect();
    const move = (ev) => {
      const x = Math.max(300, Math.min(r.width - 420, ev.clientX - r.left));
      document.documentElement.style.setProperty('--split', (100 * x / r.width).toFixed(2) + '%');
      store.set('tas-window-split', String(x / r.width));
      window.dispatchEvent(new Event('resize'));
    };
    const up = () => { split.classList.remove('drag'); window.removeEventListener('mousemove', move); window.removeEventListener('mouseup', up); };
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', up);
  });
  split.addEventListener('dblclick', () => { document.documentElement.style.setProperty('--split', '42%'); store.set('tas-window-split', ''); window.dispatchEvent(new Event('resize')); });

  window.TASWindow = {
    get view() { return view; }, setView, shows, active,
    /** fn(view) whenever which part shows changes. */
    onView(fn) { viewers.push(fn); },
    /** A part says whether it has a Replay Editor to work on (the notice shows while a showing part has none). */
    detached(part, on) { detached[part] = !!on; paintDetached(); },
    setTitle(track) { document.title = 'TAS' + (track ? ' — ' + track : ''); },
  };
  setView(view);
  sized();
})();
