import { nextReminder, reminderDue, sheetPayload, toKey } from './core.js';

const read = async (key) => (await chrome.storage.local.get(key))[key];

// ---------- reminder ----------
async function refresh() {
  const data = await read('data');
  const reminder = data?.reminder ?? { on: true, time: '21:00' };
  if (reminder.on) await chrome.alarms.create('reminder', { when: nextReminder(new Date(), reminder.time).getTime() });
  else await chrome.alarms.clear('reminder');
  if (!data) return;

  const now = new Date();
  const due = reminderDue(data, now);
  await chrome.action.setBadgeBackgroundColor({ color: '#629fff' });
  await chrome.action.setBadgeText({ text: due ? '1' : '' });
  if (!due) return chrome.notifications.clear('reminder');
  const today = toKey(now);
  if ((await read('lastReminder')) === today) return; // once a day
  await chrome.storage.local.set({ lastReminder: today });
  chrome.notifications.create('reminder', {
    type: 'basic',
    iconUrl: chrome.runtime.getURL('icons/128.png'),
    title: 'How was today?',
    message: 'Click to rate your day.',
  });
}

chrome.notifications.onClicked.addListener(async () => {
  chrome.notifications.clear('reminder');
  try {
    await chrome.action.openPopup();
  } catch {
    // Older Chrome, or no browser window in front: open it as its own small window.
    chrome.windows.create({ url: 'popup.html', type: 'popup', width: 820, height: 480 });
  }
});

// ---------- Google Sheets ----------
let timer = null;
let running = null;

async function sync() {
  const settings = await read('sync');
  const data = await read('data');
  if (!settings?.url || !data) return { ok: false, error: 'Not connected' };
  let result;
  try {
    const res = await fetch(settings.url, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain' },
      body: JSON.stringify(sheetPayload(data, settings.token)),
      credentials: 'omit',
    });
    const text = await res.text();
    try {
      const answer = JSON.parse(text);
      result = answer.ok ? { ok: true } : { ok: false, error: answer.error === 'token' ? 'Copy the script again, then deploy a new version' : 'The sheet script failed: ' + answer.error };
    } catch {
      // Google answers with a web page when the script isn't open to the extension.
      result = { ok: false, error: 'Set "Who has access" to Anyone, then deploy again' };
    }
  } catch {
    result = { ok: false, error: "Can't reach Google. It will retry" };
  }
  // The user may have disconnected or switched sheets while this ran.
  if ((await read('sync'))?.url !== settings.url) return result;
  await chrome.storage.local.set({ syncStatus: { ...result, at: Date.now() } });
  if (result.ok) await chrome.alarms.clear('sync');
  else await chrome.alarms.create('sync', { delayInMinutes: 30 });
  return result;
}

// One sync at a time, so an older copy can't land after a newer one.
const queueSync = () => (running = (running ?? Promise.resolve()).then(sync, sync));

async function syncSoon() {
  if (!(await read('sync'))?.url) return;
  await chrome.alarms.create('sync', { delayInMinutes: 1 }); // safety net if Chrome stops this worker first
  clearTimeout(timer);
  timer = setTimeout(queueSync, 1500);
}

// ---------- events ----------
chrome.runtime.onInstalled.addListener(refresh);
chrome.runtime.onStartup.addListener(() => { refresh(); syncSoon(); });
chrome.alarms.onAlarm.addListener((alarm) => { if (alarm.name === 'sync') queueSync(); else refresh(); });
chrome.storage.onChanged.addListener((changes) => { if (changes.data) { refresh(); syncSoon(); } });
chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (message === 'sync') { queueSync().then(respond); return true; }
  if (message === 'refresh') refresh();
});
