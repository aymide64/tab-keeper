// Runs inside the page itself. Makes the page believe it is visible and focused.
// Uses no extension APIs, so a future desktop app can inject this file unchanged.
(() => {
  const KEY = Symbol.for('tab-keeper.guard');
  if (window[KEY]) {
    window[KEY].set(true);
    return;
  }

  let on = false;
  const proto = Document.prototype;
  const getter = (name) => Object.getOwnPropertyDescriptor(proto, name)?.get;
  const realHidden = getter('hidden');
  const isReallyHidden = () => realHidden.call(document);

  // 1. What the page sees when it asks "am I visible / focused?"
  const fakeGetter = (name, value) => {
    const real = getter(name);
    if (!real) return;
    Object.defineProperty(proto, name, {
      configurable: true,
      enumerable: true,
      get() { return on ? value : real.call(this); },
    });
  };
  fakeGetter('hidden', false);
  fakeGetter('visibilityState', 'visible');
  fakeGetter('webkitHidden', false);
  fakeGetter('webkitVisibilityState', 'visible');

  const realHasFocus = proto.hasFocus;
  proto.hasFocus = function hasFocus() { return on || realHasFocus.call(this); };

  // 2. "You were hidden / lost focus" events never reach the page.
  //    Blur on ordinary elements (form fields) is left alone.
  const block = (event) => {
    if (!on || !event.isTrusted) return;
    if (event.type === 'blur' && event.target !== window) return;
    if (event.type === 'visibilitychange') rescueFrames();
    event.stopImmediatePropagation();
  };
  for (const type of ['visibilitychange', 'webkitvisibilitychange', 'blur', 'freeze']) {
    window.addEventListener(type, block, true);
  }

  // 3. Browsers stop requestAnimationFrame in hidden tabs. Fall back to a timer there.
  const nativeRaf = window.requestAnimationFrame.bind(window);
  const nativeCancel = window.cancelAnimationFrame.bind(window);
  const pending = new Map();
  let nextId = 1e9; // far away from ids the browser hands out

  const schedule = (id, entry) => {
    const run = (time) => {
      pending.delete(id);
      entry.callback.call(window, time);
    };
    if (on && isReallyHidden()) entry.timer = setTimeout(() => run(performance.now()), 16);
    else entry.frame = nativeRaf(run);
  };
  window.requestAnimationFrame = function requestAnimationFrame(callback) {
    if (typeof callback !== 'function') return nativeRaf(callback); // native TypeError
    const id = nextId++;
    const entry = { callback };
    pending.set(id, entry);
    schedule(id, entry);
    return id;
  };
  window.cancelAnimationFrame = function cancelAnimationFrame(id) {
    const entry = pending.get(id);
    if (!entry) return nativeCancel(id);
    pending.delete(id);
    if (entry.frame) nativeCancel(entry.frame);
    clearTimeout(entry.timer);
  };
  // Frames requested just before the tab was hidden would otherwise never run.
  const rescueFrames = () => {
    if (!on || !isReallyHidden()) return;
    for (const [id, entry] of pending) {
      if (!entry.frame) continue;
      nativeCancel(entry.frame);
      entry.frame = 0;
      schedule(id, entry);
    }
  };

  const set = (value) => {
    if (on === value) return;
    on = value;
    // If the page already knew it was hidden, let it re-check.
    if (isReallyHidden()) document.dispatchEvent(new Event('visibilitychange', { bubbles: true }));
    rescueFrames();
  };
  Object.defineProperty(window, KEY, { value: { set } });

  set(true);
})();
