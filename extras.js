// Public-version extras: GitHub update checks and the coffee reminder.
// Loaded by background.js. Nothing here can affect kept tabs.

const DAY = 24 * 60 * 60 * 1000;
const UPDATE_ALARM = 'update-check';
const repoOk = /^[\w.-]+\/[\w.-]+$/.test(CONFIG.githubRepo);
const coffeeOk = /^https:\/\//.test(CONFIG.coffeeUrl);
const currentVersion = chrome.runtime.getManifest().version;

// update: { latest, status }   coffee: { nextAt, never }
let update = { latest: null, status: 'unknown' };
let coffee = null;

const extrasReady = (async () => {
  const saved = await chrome.storage.local.get(['update', 'coffee']);
  update = saved.update ?? update;
  coffee = saved.coffee;
  if (!coffee) {
    coffee = { nextAt: Date.now() + CONFIG.firstReminderDays * DAY, never: false };
    await chrome.storage.local.set({ coffee });
  }
  if (repoOk && !(await chrome.alarms.get(UPDATE_ALARM))) {
    await chrome.alarms.create(UPDATE_ALARM, { delayInMinutes: 1, periodInMinutes: 24 * 60 });
  }
  await showUpdateBadge();
})();

function isNewer(a, b) {
  const [x, y] = [a, b].map((v) => v.split('.').map(Number));
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) > (y[i] ?? 0);
  }
  return false;
}
const hasUpdate = () => Boolean(update.latest) && isNewer(update.latest, currentVersion);

// The default badge; kept tabs show ON over it.
async function showUpdateBadge() {
  await chrome.action.setBadgeBackgroundColor({ color: '#1F5FA8' });
  await chrome.action.setBadgeText({ text: hasUpdate() ? 'NEW' : '' });
}

async function checkForUpdate() {
  if (!repoOk) return;
  try {
    const response = await fetch(`https://api.github.com/repos/${CONFIG.githubRepo}/releases/latest`, {
      headers: { Accept: 'application/vnd.github+json' },
      cache: 'no-store',
      credentials: 'omit',
    });
    if (response.status === 404) {
      update = { latest: null, status: 'ok' }; // nothing released yet
    } else {
      if (!response.ok) throw new Error(`GitHub answered ${response.status}`);
      const version = /^v?(\d+(?:\.\d+){0,3})$/.exec((await response.json()).tag_name ?? '')?.[1];
      if (!version) throw new Error('Release tag is not a version number');
      update = { latest: version, status: 'ok' };
    }
  } catch (error) {
    console.warn('Tab Keeper update check:', error);
    update = { ...update, status: 'failed' };
  }
  await chrome.storage.local.set({ update });
  await showUpdateBadge();
}

chrome.alarms.onAlarm.addListener(async ({ name }) => {
  if (name !== UPDATE_ALARM) return;
  await extrasReady;
  await checkForUpdate();
});

async function setCoffee(change) {
  coffee = { ...coffee, ...change };
  await chrome.storage.local.set({ coffee });
}

const extraActions = {
  checkUpdate: () => checkForUpdate(),
  // Built from CONFIG, never from GitHub's reply.
  openUpdate: () => chrome.tabs.create({ url: `https://github.com/${CONFIG.githubRepo}/releases/latest` }),
  async buyCoffee() {
    if (!coffeeOk) return;
    await setCoffee({ nextAt: Date.now() + CONFIG.repeatReminderDays * DAY });
    await chrome.tabs.create({ url: CONFIG.coffeeUrl });
  },
  coffeeLater: () => setCoffee({ nextAt: Date.now() + CONFIG.repeatReminderDays * DAY }),
  coffeeNever: () => setCoffee({ never: true }),
};

const describeExtras = () => ({
  version: currentVersion,
  update: { enabled: repoOk, available: hasUpdate(), ...update },
  coffee: { enabled: coffeeOk, remind: coffeeOk && !coffee.never && Date.now() >= coffee.nextAt },
});
