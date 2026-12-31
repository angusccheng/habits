// Pure logic: dates, categories, and what to ask next. No browser APIs, so it can be tested in Node.

export const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
export const PALETTE = [
  ['Red', '#f0625f'], ['Orange', '#f59c52'], ['Yellow', '#f3d250'], ['Green', '#4fc47c'], ['Teal', '#3cc4c0'],
  ['Blue', '#629fff'], ['Purple', '#a78bfa'], ['Pink', '#f28bc1'], ['Forest', '#2c7a4b'], ['Silver', '#c3c9d1'],
];
export const LIMITS = { day: { min: 2, max: 7 }, habit: { min: 2, max: 4 } };

const DEFAULT_SCALE = {
  day: [
    { id: '1', label: 'Awful', color: '#f0625f' },
    { id: '2', label: 'Bad', color: '#f59c52' },
    { id: '3', label: 'Okay', color: '#f3d250' },
    { id: '4', label: 'Good', color: '#4fc47c' },
    { id: '5', label: 'Great', color: '#629fff' },
  ],
  habit: [
    { id: 'done', label: 'Done', color: '#4fc47c' },
    { id: 'partly', label: 'Partly', color: '#f3d250' },
    { id: 'missed', label: 'Missed', color: '#f0625f' },
  ],
};

export const defaultScale = () => structuredClone(DEFAULT_SCALE);

export function newData(today) {
  return { version: 1, start: today, days: {}, habits: [], scale: defaultScale(), reminder: { on: true, time: '21:00' } };
}

// ---------- dates ----------
// Days are stored as local "YYYY-MM-DD" keys, so changing time zone never moves a rating.
const pad = (n) => String(n).padStart(2, '0');
export const toKey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export function fromKey(key) {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d, 12); // noon, so daylight saving can't shift the date
}
export function addDays(key, n) {
  const d = fromKey(key);
  d.setDate(d.getDate() + n);
  return toKey(d);
}
export const longDate = (key) => fromKey(key).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' });
export const shortDate = (key) => fromKey(key).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });

// The year as two GitHub-style halves: weeks are columns, Sunday to Saturday are rows.
export function yearBands(year) {
  return [0, 6].map((firstMonth) => {
    const lead = new Date(year, firstMonth, 1, 12).getDay();
    const days = [];
    const months = [];
    for (let m = firstMonth; m < firstMonth + 6; m++) {
      months.push({ name: MONTHS[m], column: Math.floor((lead + days.length) / 7) + 1 });
      const count = new Date(year, m + 1, 0).getDate();
      for (let d = 1; d <= count; d++) days.push(`${year}-${pad(m + 1)}-${pad(d)}`);
    }
    return { lead, days, months, columns: Math.ceil((lead + days.length) / 7) };
  });
}

// ---------- ratings ----------
export const getDay = (data, key) => data.days[key]?.day ?? null;
export const getHabit = (data, key, habitId) => data.days[key]?.habits?.[habitId] ?? null;

export function setDay(data, key, id) {
  const entry = (data.days[key] ??= { habits: {} });
  entry.day = id;
}
export function setHabit(data, key, habitId, id) {
  const entry = (data.days[key] ??= { habits: {} });
  (entry.habits ??= {})[habitId] = id;
}
export const isComplete = (data, key) => !!getDay(data, key) && data.habits.every((h) => getHabit(data, key, h.id));

export function yearsWithData(data, currentYear) {
  const years = new Set(Object.keys(data.days).map((k) => Number(k.slice(0, 4))));
  years.add(currentYear);
  return [...years].sort((a, b) => a - b);
}

// Which day to ask about when the popup opens. Before noon, a missed yesterday comes first.
export function askTarget(data, now) {
  const today = toKey(now);
  const yesterday = addDays(today, -1);
  if (now.getHours() < 12 && yesterday >= data.start && !getDay(data, yesterday)) return yesterday;
  return isComplete(data, today) || getDay(data, today) ? null : today;
}

// ---------- categories ----------
export const findOption = (data, kind, id) => data.scale[kind].find((o) => o.id === id) ?? null;

// Active choices, plus the current answer if its category was removed later.
export const options = (data, kind, current) => data.scale[kind].filter((o) => !o.removed || o.id === current);
export const activeOptions = (data, kind) => data.scale[kind].filter((o) => !o.removed);

function isUsed(data, kind, id) {
  return Object.values(data.days).some((e) => (kind === 'day' ? e.day === id : Object.values(e.habits ?? {}).includes(id)));
}

export function addOption(data, kind, afterId, id) {
  const active = activeOptions(data, kind);
  if (active.length >= LIMITS[kind].max) return null;
  const used = active.map((o) => o.color);
  const color = (PALETTE.find(([, c]) => !used.includes(c)) ?? PALETTE[0])[1];
  const list = data.scale[kind];
  const at = list.findIndex((o) => o.id === afterId);
  const option = { id, label: 'New', color };
  list.splice(at < 0 ? list.length : at + 1, 0, option);
  return option;
}

// A used category is only hidden, so past days keep their color and label.
export function removeOption(data, kind, id) {
  if (activeOptions(data, kind).length <= LIMITS[kind].min) return false;
  if (isUsed(data, kind, id)) findOption(data, kind, id).removed = true;
  else data.scale[kind] = data.scale[kind].filter((o) => o.id !== id);
  return true;
}

export function resetScale(data) {
  for (const kind of ['day', 'habit']) {
    const base = defaultScale()[kind];
    const custom = data.scale[kind].filter((o) => !base.some((b) => b.id === o.id) && isUsed(data, kind, o.id));
    data.scale[kind] = [...base, ...custom.map((o) => ({ ...o, removed: true }))];
  }
}

export function deleteHabit(data, id) {
  data.habits = data.habits.filter((h) => h.id !== id);
  for (const entry of Object.values(data.days)) delete entry.habits?.[id];
}

// ---------- reminder ----------
function atTime(now, time) {
  const [h, m] = time.split(':').map(Number);
  return new Date(now.getFullYear(), now.getMonth(), now.getDate(), h, m);
}
export function nextReminder(now, time) {
  const at = atTime(now, time);
  if (at <= now) at.setDate(at.getDate() + 1);
  return at;
}
export const reminderDue = (data, now) => data.reminder.on && now >= atTime(now, data.reminder.time) && !getDay(data, toKey(now));

// ---------- backup ----------
const isObject = (x) => !!x && typeof x === 'object' && !Array.isArray(x);
const safeId = (x) => typeof x === 'string' && /^[\w-]{1,64}$/.test(x) && !['__proto__', 'constructor', 'prototype'].includes(x);

// Accepts only the shape this extension writes, so a wrong or damaged file can't break anything.
export function parseBackup(text) {
  let raw;
  try { raw = JSON.parse(text); } catch { return null; }
  if (!isObject(raw) || raw.version !== 1 || !isObject(raw.days) || !Array.isArray(raw.habits) || !isObject(raw.scale)) return null;
  const isDate = (k) => /^\d{4}-\d{2}-\d{2}$/.test(k) && toKey(fromKey(k)) === k;
  const scale = {};
  for (const kind of ['day', 'habit']) {
    if (!Array.isArray(raw.scale[kind])) return null;
    scale[kind] = raw.scale[kind]
      .filter((o) => isObject(o) && safeId(o.id) && /^#[0-9a-f]{6}$/i.test(o.color))
      .map((o) => ({ id: o.id, label: String(o.label ?? '').slice(0, 10), color: o.color, ...(o.removed ? { removed: true } : {}) }));
    if (scale[kind].filter((o) => !o.removed).length < LIMITS[kind].min) return null;
  }
  const habits = raw.habits.filter((h) => isObject(h) && safeId(h.id)).map((h) => ({ id: h.id, name: String(h.name ?? '').slice(0, 24) }));
  const known = (kind, id) => scale[kind].some((o) => o.id === id);
  const days = {};
  for (const [key, entry] of Object.entries(raw.days)) {
    if (!isDate(key) || !isObject(entry)) continue;
    const clean = { habits: {} };
    if (known('day', entry.day)) clean.day = entry.day;
    for (const h of habits) if (known('habit', entry.habits?.[h.id])) clean.habits[h.id] = entry.habits[h.id];
    days[key] = clean;
  }
  const time = /^([01]\d|2[0-3]):[0-5]\d$/.test(raw.reminder?.time) ? raw.reminder.time : '21:00';
  const start = typeof raw.start === 'string' && isDate(raw.start) ? raw.start : toKey(new Date());
  return { version: 1, start, days, habits, scale, reminder: { on: raw.reminder?.on !== false, time } };
}

// ---------- Google Sheets ----------
export const isScriptUrl = (url) => /^https:\/\/script\.google\.com\/(a\/macros\/[\w.-]+|macros)\/s\/[\w-]+\/exec$/.test(url);

// One entry per year. Each column holds { date: [label, color] }.
export function sheetPayload(data, token) {
  const years = {};
  const cell = (kind, id) => { const o = findOption(data, kind, id); return o && [o.label, o.color]; };
  for (const [date, entry] of Object.entries(data.days)) {
    const year = (years[date.slice(0, 4)] ??= [
      { id: 'day', name: 'Day', cells: {} },
      ...data.habits.map((h) => ({ id: h.id, name: h.name, cells: {} })),
    ]);
    for (const column of year) {
      const value = column.id === 'day' ? cell('day', entry.day) : cell('habit', entry.habits?.[column.id]);
      if (value) column.cells[date] = value;
    }
  }
  return { token, years };
}
