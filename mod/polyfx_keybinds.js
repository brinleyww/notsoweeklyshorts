// Prism's hotkeys (the effects panel, photo mode, screenshots, effects on/off, next look). The
// bindings are the ones the Settings rows under "Prism" save (main.bundle.js); the storage keys
// keep their earlier names so saved keys and presets carry over.
(function () {
  const fx = window.__PolyFX;
  if (!fx) return;

  // NSWS has no PolyModLoader, so the preset comes from localStorage: Balanced (1) when unset.
  try {
    const stored = localStorage.getItem('_polyfxGraphicsPreset');
    fx.presetOverride = stored != null ? parseInt(stored, 10) : 1;
    // Unset follows the preset, as getPolyFxColorCorrect in main.bundle.js does.
    const colorCorrect = localStorage.getItem('_polyfxColorCorrect');
    fx.colorCorrect = colorCorrect != null ? colorCorrect === 'true' : fx.presetOverride === 4;
    fx.rayTracing = localStorage.getItem('_prismRayTracing') === 'true';
  } catch (e) {
    fx.presetOverride = 1;
  }

  // The panel has two keys: its own and the one the separate effects popup used to have.
  const BINDINGS = {
    panel: [['_polyfxPanelKeyBind', 'KeyL'], ['_visualFxKeyBind', 'KeyV']],
    photo: [['_polyfxPhotoKeyBind', 'F2']],
    screenshot: [['_polyfxScreenshotKeyBind', 'F9']],
    toggle: [['_prismToggleKeyBind', 'F4']],
    look: [['_prismLookKeyBind', 'F8']],
  };

  function codes(id) {
    return BINDINGS[id].map(([storageKey, fallback]) => {
      try {
        return localStorage.getItem(storageKey) || fallback;
      } catch (e) {
        return fallback;
      }
    });
  }

  fx.keyLabel = (id) => {
    const format = window.__nswsKeyBindings ? window.__nswsKeyBindings.format : (code) => code;
    return [...new Set(codes(id))].map((code) => format(code)).join(' / ');
  };

  // Sliders and buttons don't count: only somewhere text goes.
  function isTyping() {
    // A text box inside a shadow root (the cup chat) shows up here as its host element.
    let el = document.activeElement;
    while (el && el.shadowRoot && el.shadowRoot.activeElement) el = el.shadowRoot.activeElement;
    if (!el) return false;
    if (el.tagName === 'TEXTAREA' || el.isContentEditable) return true;
    return el.tagName === 'INPUT' && !['range', 'checkbox', 'radio', 'button', 'color', 'file'].includes(el.type);
  }

  // Bindings can be key combinations ("Shift+KeyL"); main.bundle.js matches them
  // the same way it matches the game's own bindings.
  function hit(e, id) {
    const match = window.__nswsKeyBindingMatches || ((ev, binding) => ev.code === binding);
    return codes(id).some((binding) => match(e, binding));
  }

  const inGame = () => !!document.querySelector('.game-ui');

  window.addEventListener('keydown', (e) => {
    // Don't act on the keypress the settings menu is currently capturing as a new binding.
    if (window.__nswsKeyBindCapturing) return;
    fx.ensureUi();

    // No preventDefault: Escape still reaches the game's own pause menu.
    if (e.code === 'Escape' && fx.panel && fx.panel.visible) fx.panel.toggle();

    const id = Object.keys(BINDINGS).find((key) => hit(e, key));
    if (!id || isTyping()) return;
    const photoOn = !!(fx.photo && fx.photo.active);
    const panelOpen = !!(fx.panel && fx.panel.visible);
    // Turning something off works anywhere; turning it on needs a race or a replay on screen.
    if (!inGame() && !(id === 'panel' && panelOpen) && !photoOn) return;
    e.preventDefault();
    if (e.repeat) return;

    if (id === 'panel') {
      if (fx.panel) fx.panel.toggle();
    } else if (id === 'photo') {
      if (fx.photo) fx.photo.setActive(!photoOn, fx.lastCamera);
    } else if (id === 'screenshot') {
      fx.requestScreenshot();
    } else if (id === 'toggle') {
      fx.toggleUserFx();
    } else if (id === 'look') {
      fx.nextLook();
    }
  }, true);

  setInterval(() => {
    if (fx.panel && fx.panel.visible && !inGame()) fx.panel.toggle();
  }, 500);
})();
