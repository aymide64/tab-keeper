const $ = (id) => document.getElementById(id);
const boxes = document.querySelectorAll('[data-setting]');
let current;

async function call(type, extra = {}) {
  render(await chrome.runtime.sendMessage({ type, ...extra }));
}

function render({ settings, kept, current: tab, version, update, coffee }) {
  current = tab;
  const mine = kept.find((k) => k.id === tab?.id);

  $('title').textContent = tab?.title || 'No tab selected';
  $('status').textContent = mine
    ? (mine.attached ? 'Kept active at full strength' : 'Kept active in basic mode')
    : (tab?.allowed ? 'Not being kept active' : 'The browser doesn’t let extensions run on this page');
  $('toggle').textContent = mine ? 'Stop keeping this tab active' : 'Keep this tab active';
  $('toggle').classList.toggle('on', Boolean(mine));
  $('toggle').disabled = !mine && !tab?.allowed;

  const weak = settings.fullStrength ? kept.find((k) => !k.attached) : null;
  $('warning').hidden = !weak;
  if (weak) {
    $('warning-text').textContent = weak.cancelled
      ? 'Full strength stopped because the browser’s debugging bar was cancelled. Kept tabs may slow down in the background.'
      : `Full strength isn’t working on “${weak.title}”: ${weak.error ?? 'reconnecting'}`;
  }

  $('kept-section').hidden = kept.length === 0;
  $('kept').replaceChildren(...kept.map((k) => {
    const go = Object.assign(document.createElement('button'), { className: 'go', textContent: k.title, title: 'Go to this tab' });
    go.onclick = () => call('show', { tabId: k.id });
    const stop = Object.assign(document.createElement('button'), { textContent: 'Stop' });
    stop.setAttribute('aria-label', `Stop keeping ${k.title} active`);
    stop.onclick = () => call('toggle', { tabId: k.id });
    const item = document.createElement('li');
    item.append(go, stop);
    return item;
  }));

  $('update').hidden = !update.available;
  $('update-text').textContent = `Version ${update.latest} is out. You have ${version}.`;
  $('coffee-card').hidden = !coffee.remind;
  $('coffee-link').hidden = !coffee.enabled || coffee.remind;
  $('version').textContent = `Version ${version}`;
  $('check').hidden = !update.enabled || update.available;

  for (const box of boxes) box.checked = settings[box.dataset.setting];
}

$('toggle').onclick = () => current && call('toggle', { tabId: current.id });
$('retry').onclick = () => call('retry');
for (const box of boxes) {
  box.onchange = () => call('settings', { change: { [box.dataset.setting]: box.checked } });
}

$('update-open').onclick = () => call('openUpdate');
$('coffee-buy').onclick = () => call('buyCoffee');
$('coffee-link').onclick = () => call('buyCoffee');
$('coffee-later').onclick = () => call('coffeeLater');
$('coffee-never').onclick = () => call('coffeeNever');
$('check').onclick = async () => {
  $('check').textContent = 'Checking…';
  const state = await chrome.runtime.sendMessage({ type: 'checkUpdate' });
  render(state);
  $('check').textContent = state.update.status === 'ok' ? 'You’re up to date' : 'Couldn’t check. Try again';
};

call('state');
