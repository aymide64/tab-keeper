# Tab Keeper

A Chrome and Edge extension that keeps the tabs you choose active while you use other tabs, apps or games.

https://github.com/user-attachments/assets/de04e45d-86fd-449a-a260-50a0c363429a

## Install

1. On this repository's **Releases** page, open the latest release and download **Source code (zip)**.
2. Unzip it somewhere permanent, such as a `Tab Keeper` folder in Documents.
3. Open `chrome://extensions` (or `edge://extensions`) and turn on **Developer mode**.
4. Click **Load unpacked** and choose the folder that contains `manifest.json`.
5. Pin Tab Keeper to the toolbar.

## Update

The extension checks GitHub once a day. When a new version is out, the icon shows **NEW** and the popup links to the download. Browsers don't let extensions installed this way update themselves, so:

1. Download and unzip the new version.
2. Copy its files over the ones in your existing folder. Using the same folder keeps your settings.
3. On `chrome://extensions`, click the reload arrow on Tab Keeper, then choose your tabs again.

## Use

Open the tab, click the Tab Keeper icon, then **Keep this tab active**. The icon shows **ON**. You can also press **Alt+Shift+K**.

| Setting | Default | What it does |
| --- | --- | --- |
| Full strength | On | The browser treats the tab as visible and focused, so it isn't slowed down when covered or minimised. Shows a "started debugging this browser" bar. |
| Simulate activity | On | Sends the tab a tiny mouse movement every 30 seconds. Skipped while you are using the tab. Your real cursor doesn't move. |
| Stop the PC from sleeping | Off | Only applies while a tab is being kept. |

With Full strength off (basic mode), the page still believes it is visible and is never unloaded to save memory, but the browser slows its timers and animation in the background.

## Limits

- Leave the "started debugging" bar alone. **Cancel** drops kept tabs to basic mode; the popup offers to turn full strength back on.
- Choose your tabs again after restarting the browser or reloading the extension.
- It can't run on browser pages (`chrome://…`) or the extension stores.
- It can't help if the browser is closed, the PC sleeps or the internet drops.
- A site can still sign you out on a fixed schedule, or ask for a real click or key press.
- Kept tabs use as much CPU and battery as a tab you are looking at.

## Permissions and privacy

The browser asks for broad access because you can choose any site. Tab Keeper only acts on tabs you choose, doesn't read page content, and collects nothing. The "debugger" permission is what Full strength uses.

Its only network request is the daily version check to GitHub, which, like any website, sees your IP address. The coffee button opens a Paystack page; the extension never sees payment details.

The popup may suggest buying a coffee about once a month. **Don't remind me again** turns that off for good.

## Files

- `config.js`: repository and coffee link
- `extras.js`: update check and coffee reminder
- `background.js`: remembers kept tabs and re-applies protection every 30 seconds
- `page-guard.js`: runs inside the page; uses no extension APIs
- `popup.*`: the toolbar popup
