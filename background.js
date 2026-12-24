// Tab Keeper service worker: remembers which tabs to keep and keeps re-applying it.

importScripts('config.js', 'extras.js');

const DEFAULTS = { fullStrength: true, simulateActivity: true, keepPcAwake: false };
const HEARTBEAT = 'heartbeat';

// tabs: { [tabId]: { since, attached, cancelled, error } }
let tabs = {};
let settings = { ...DEFAULTS };

const ready = (async () => {
  const [session, local] = await Promise.all([
    chrome.storage.session.get('tabs'),
    chrome.storage.local.get('settings'),
  ]);
  tabs = session.tabs ?? {};
  settings = { ...DEFAULTS, ...local.settings };
})();

const save = () => chrome.storage.session.set({ tabs });
const isKept = (tabId) => Object.hasOwn(tabs, tabId);
const send = (tabId, method, params = {}) => chrome.debugger.sendCommand({ tabId }, method, params);

// ---------- page guard ----------

const injectGuard = (tabId, frameIds) =>
  chrome.scripting.executeScript({
    target: frameIds ? { tabId, frameIds } : { tabId, allFrames: true },
    files: ['page-guard.js'],
    world: 'MAIN',
    injectImmediately: true,
  }).catch(() => {}); // the frame may already be gone

const releaseGuard = (tabId) =>
  chrome.scripting.executeScript({
    target: { tabId, allFrames: true },
    func: () => window[Symbol.for('tab-keeper.guard')]?.set(false),
    world: 'MAIN',
    injectImmediately: true,
  }).catch(() => {});

// ---------- full strength (Chrome DevTools Protocol) ----------

async function attach(tabId) {
  const entry = tabs[tabId];
  if (!entry || entry.cancelled) return;
  if (!entry.attached) {
    try {
      await chrome.debugger.attach({ tabId }, '1.3');
    } catch (error) {
      // "Already attached" can also mean us, after a worker restart. Test by using it.
      const ours = await send(tabId, 'Page.enable').then(() => true, () => false);
      if (!ours) {
        entry.error = error.message;
        return;
      }
    }
    entry.attached = true;
  }
  try {
    // The key call: the browser treats the tab as visible and focused, so
    // timers and rendering are not throttled.
    await send(tabId, 'Emulation.setFocusEmulationEnabled', { enabled: true });
    await send(tabId, 'Page.setWebLifecycleState', { state: 'active' });
    entry.error = null;
  } catch (error) {
    entry.attached = false; // retried on the next heartbeat
    entry.error = error.message;
    return;
  }
  // Sites using the Idle Detection API see an active user. Optional extra.
  const idle = settings.simulateActivity
    ? send(tabId, 'Emulation.setIdleOverride', { isUserActive: true, isScreenUnlocked: true })
    : send(tabId, 'Emulation.clearIdleOverride');
  await idle.catch(() => {});
}

async function detach(tabId) {
  if (tabs[tabId]) tabs[tabId].attached = false;
  await chrome.debugger.detach({ tabId }).catch(() => {});
}

// ---------- simulated activity ----------

let nudgeStep = 0;
async function nudge(tabId) {
  // Don't interfere while the user is really using this tab.
  const tab = await chrome.tabs.get(tabId);
  if (tab.active) {
    const win = await chrome.windows.get(tab.windowId);
    if (win.focused && (await chrome.idle.queryState(30)) === 'active') return;
  }
  nudgeStep ^= 1;
  const x = 2 + nudgeStep;
  if (tabs[tabId]?.attached) {
    await send(tabId, 'Input.dispatchMouseEvent', { type: 'mouseMoved', x, y: 2 });
    return;
  }
  await chrome.scripting.executeScript({
    target: { tabId },
    world: 'MAIN',
    injectImmediately: true,
    args: [x],
    func: (clientX) => {
      const init = { bubbles: true, clientX, clientY: 2, view: window };
      const target = document.body ?? document.documentElement;
      target.dispatchEvent(new PointerEvent('pointermove', init));
      target.dispatchEvent(new MouseEvent('mousemove', init));
    },
  });
}

// ---------- applying and releasing ----------

async function apply(tabId) {
  let tab;
  try {
    tab = await chrome.tabs.get(tabId);
  } catch {
    delete tabs[tabId];
    return;
  }
  await chrome.tabs.update(tabId, { autoDiscardable: false }).catch(() => {});
  if (tab.discarded) await chrome.tabs.reload(tabId).catch(() => {});
  await injectGuard(tabId);
  if (settings.fullStrength) await attach(tabId);
  else if (tabs[tabId]?.attached) await detach(tabId);
  await badge(tabId);
}

async function badge(tabId) {
  const kept = isKept(tabId);
  await chrome.action.setBadgeText({ tabId, text: kept ? 'ON' : null }).catch(() => {});
  if (kept) await chrome.action.setBadgeBackgroundColor({ tabId, color: '#1F7A4D' }).catch(() => {});
}

async function syncGlobals() {
  const any = Object.keys(tabs).length > 0;
  if (any) {
    if (!(await chrome.alarms.get(HEARTBEAT))) {
      await chrome.alarms.create(HEARTBEAT, { periodInMinutes: 0.5 });
    }
  } else {
    await chrome.alarms.clear(HEARTBEAT);
  }
  if (any && settings.keepPcAwake) chrome.power.requestKeepAwake('system');
  else chrome.power.releaseKeepAwake();
  await save();
}

const STORES = /^https:\/\/(chromewebstore\.google\.com|chrome\.google\.com\/webstore|microsoftedge\.microsoft\.com\/addons)/;
function canKeep(tab) {
  const url = tab?.url || tab?.pendingUrl || ''; // a tab that is still loading only has pendingUrl
  return /^(https?|file):/.test(url) && !STORES.test(url);
}

async function keep(tabId) {
  const tab = await chrome.tabs.get(tabId);
  if (!canKeep(tab)) return;
  tabs[tabId] = { since: Date.now(), attached: false, cancelled: false, error: null };
  await apply(tabId);
  await syncGlobals();
}

async function release(tabId) {
  await detach(tabId);
  delete tabs[tabId];
  await releaseGuard(tabId);
  await chrome.tabs.update(tabId, { autoDiscardable: true }).catch(() => {});
  await badge(tabId);
  await syncGlobals();
}

const toggle = (tabId) => (isKept(tabId) ? release(tabId) : keep(tabId));
const keptIds = () => Object.keys(tabs).map(Number);

// ---------- events ----------

chrome.alarms.onAlarm.addListener(async ({ name }) => {
  if (name !== HEARTBEAT) return;
  await ready;
  for (const tabId of keptIds()) {
    await apply(tabId);
    if (settings.simulateActivity && isKept(tabId)) await nudge(tabId).catch(() => {});
  }
  await syncGlobals();
});

chrome.webNavigation.onCommitted.addListener(async ({ tabId, frameId }) => {
  await ready;
  if (!isKept(tabId)) return;
  injectGuard(tabId, [frameId]);
  if (frameId !== 0) return;
  await apply(tabId);
  await save();
});

chrome.tabs.onRemoved.addListener(async (tabId) => {
  await ready;
  if (!isKept(tabId)) return;
  delete tabs[tabId];
  await syncGlobals();
});

chrome.tabs.onReplaced.addListener(async (addedId, removedId) => {
  await ready;
  if (!isKept(removedId)) return;
  tabs[addedId] = { ...tabs[removedId], attached: false };
  delete tabs[removedId];
  await apply(addedId);
  await save();
});

chrome.debugger.onDetach.addListener(async ({ tabId }, reason) => {
  await ready;
  if (!isKept(tabId)) return;
  tabs[tabId].attached = false;
  // The user pressed Cancel on Chrome's bar: respect it until they ask again.
  if (reason === 'canceled_by_user') tabs[tabId].cancelled = true;
  await save();
});

chrome.commands.onCommand.addListener(async (command) => {
  if (command !== 'toggle-tab') return;
  await ready;
  const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  if (tab) await toggle(tab.id);
});

// ---------- popup ----------

async function describe() {
  const [current] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  const kept = [];
  for (const id of keptIds()) {
    const tab = await chrome.tabs.get(id).catch(() => null);
    if (tab) kept.push({ ...tabs[id], id, title: tab.title, icon: tab.favIconUrl });
  }
  return {
    ...describeExtras(),
    settings,
    kept,
    current: current && { id: current.id, title: current.title, allowed: canKeep(current) },
  };
}

const actions = {
  ...extraActions,
  state: () => {},
  toggle: ({ tabId }) => toggle(tabId),
  async show({ tabId }) {
    const tab = await chrome.tabs.update(tabId, { active: true });
    await chrome.windows.update(tab.windowId, { focused: true });
  },
  async retry() {
    for (const id of keptIds()) {
      tabs[id].cancelled = false;
      await apply(id);
    }
    await save();
  },
  async settings({ change }) {
    settings = { ...settings, ...change };
    await chrome.storage.local.set({ settings });
    for (const id of keptIds()) {
      if (change.fullStrength) tabs[id].cancelled = false;
      await apply(id);
    }
    await syncGlobals();
  },
};

chrome.runtime.onMessage.addListener((message, _sender, respond) => {
  (async () => {
    await Promise.all([ready, extrasReady]);
    try {
      await actions[message.type]?.(message);
    } catch (error) {
      console.warn('Tab Keeper:', error);
    }
    respond(await describe());
  })();
  return true;
});
