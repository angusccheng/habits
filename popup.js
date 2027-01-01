import * as core from './core.js';
import { sheetScript } from './sheet-script.js';

const app = document.getElementById('app');
const read = async (key) => (await chrome.storage.local.get(key))[key];
const newId = () => 'x' + crypto.randomUUID().slice(0, 8);

let data;
let today;
const save = () => chrome.storage.local.set({ data });

// ---------- small helpers ----------
function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (key.startsWith('on')) el.addEventListener(key.slice(2).toLowerCase(), value);
    else if (key === 'color') el.style.setProperty('--c', value);
    else if (key === 'style') Object.assign(el.style, value);
    else if (typeof value === 'boolean' && !key.startsWith('aria')) el.toggleAttribute(key, value);
    else el.setAttribute(key, value);
  }
  el.append(...children.flat().filter((c) => c !== null && c !== undefined));
  return el;
}

function icon(size, ...shapes) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  const box = { width: size, height: size, viewBox: `0 0 ${size} ${size}`, fill: 'none', stroke: 'currentColor', 'stroke-width': 1.7, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': true };
  for (const [k, v] of Object.entries(box)) svg.setAttribute(k, v);
  for (const [name, attrs] of shapes) {
    const shape = document.createElementNS(ns, name);
    for (const [k, v] of Object.entries(attrs)) shape.setAttribute(k, v);
    svg.append(shape);
  }
  return svg;
}
const path = (d) => ['path', { d }];
const plus = () => icon(12, path('M6 1.5V10.5M1.5 6H10.5'));
const settingsButton = () => h('button', { class: 'icon', title: 'Settings', 'aria-label': 'Settings', onClick: () => { habitsBefore = data.habits.length; showSettings(); } },
  icon(18, path('M2 5.5H8M13 5.5H16M2 12.5H5M10 12.5H16'), ['circle', { cx: 10.5, cy: 5.5, r: 2.3 }], ['circle', { cx: 7.5, cy: 12.5, r: 2.3 }]));

// A row of color buttons. The optional label sits under the chosen or hovered color.
function choices({ kind, name, value, pick, withLabel }) {
  const row = h('div', { class: 'choices', role: 'group', 'aria-label': name });
  const label = h('span', { class: 'label', 'aria-hidden': 'true' });
  const el = withLabel ? h('div', {}, row, h('div', { class: 'label-row' }, label)) : row;
  let shown = '';
  let peek = null;

  function placeLabel() {
    if (!withLabel) return;
    const id = peek ?? value();
    const button = [...row.children].find((b) => b.dataset.id === id);
    const appearing = !label.textContent;
    label.textContent = button ? core.findOption(data, kind, id).label : '';
    if (!button || !row.clientWidth) return;
    const middle = button.offsetLeft - row.offsetLeft + button.offsetWidth / 2;
    const left = Math.min(Math.max(middle - label.offsetWidth / 2, 0), row.clientWidth - label.offsetWidth);
    if (appearing) label.style.transition = 'none'; // appear in place, then slide between colors
    label.style.transform = `translateX(${left}px)`;
    if (appearing) { label.offsetWidth; label.style.transition = ''; }
  }
  function update() {
    const current = value();
    const list = core.options(data, kind, current);
    const ids = list.map((o) => o.id).join();
    if (ids !== shown) {
      shown = ids;
      row.replaceChildren(...list.map((o) => h('button', {
        class: 'choice', color: o.color, 'data-id': o.id, 'aria-label': o.label, ...(withLabel ? {} : { title: o.label }),
        onClick: () => pick(o.id),
        onMouseenter: () => { peek = o.id; placeLabel(); },
        onFocus: () => { peek = o.id; placeLabel(); },
        onBlur: () => { peek = null; placeLabel(); },
      })));
    }
    row.classList.toggle('answered', !!current);
    for (const b of row.children) b.setAttribute('aria-pressed', String(b.dataset.id === current));
    placeLabel();
  }
  row.addEventListener('mouseleave', () => { peek = null; placeLabel(); });
  return { el, update, forget: () => { peek = null; } };
}

// Day rating plus one row per habit, for whichever date `key()` returns.
function answers(key, changed) {
  const parts = [choices({
    kind: 'day', name: 'Your day', withLabel: true,
    value: () => core.getDay(data, key()),
    pick: (id) => { core.setDay(data, key(), id); save(); changed(); },
  })];
  const rows = data.habits.map((habit) => {
    const part = choices({
      kind: 'habit', name: habit.name,
      value: () => core.getHabit(data, key(), habit.id),
      pick: (id) => { core.setHabit(data, key(), habit.id, id); save(); changed(); },
    });
    parts.push(part);
    return h('div', { class: 'habit' }, h('span', { title: habit.name }, habit.name), part.el);
  });
  return {
    els: [parts[0].el, rows.length ? h('div', { class: 'habits' }, rows) : null],
    update: () => parts.forEach((p) => p.update()),
    forget: () => parts.forEach((p) => p.forget()),
  };
}

// ---------- check-in ----------
function showAsk(date) {
  let leaving = false;
  const footer = h('button', { class: 'quiet', onClick: () => showGrid() });
  const part = answers(() => date, () => {
    update();
    if (core.isComplete(data, date) && !leaving) {
      leaving = true;
      setTimeout(showGrid, 240); // long enough to see the pick land
    }
  });
  function update() {
    part.update();
    footer.textContent = core.getDay(data, date) ? 'Skip the rest' : 'Later';
    footer.style.visibility = core.isComplete(data, date) ? 'hidden' : '';
  }
  app.replaceChildren(h('section', { class: 'form' },
    h('div', { class: 'form-head' },
      h('div', {}, h('h1', {}, date === today ? 'How was today?' : 'How was yesterday?'), h('div', { class: 'date' }, core.longDate(date))),
      settingsButton()),
    part.els, footer));
  update();
}

// ---------- grid ----------
let tab = 'day';

function showGrid(year = Number(today.slice(0, 4))) {
  if (typeof year !== 'number') year = Number(today.slice(0, 4));
  if (tab !== 'day' && !data.habits.some((x) => x.id === tab)) tab = 'day';
  const cells = new Map();
  let open = null;

  const colorOf = (key) => {
    const kind = tab === 'day' ? 'day' : 'habit';
    return core.findOption(data, kind, tab === 'day' ? core.getDay(data, key) : core.getHabit(data, key, tab));
  };
  function paint() {
    for (const [key, cell] of cells) {
      const option = colorOf(key);
      if (option) cell.style.setProperty('--c', option.color);
      else cell.style.removeProperty('--c');
      const text = core.shortDate(key) + (key > today ? '' : ': ' + (option?.label ?? 'not rated'));
      cell.title = text;
      cell.setAttribute('aria-label', text);
      cell.classList.toggle('ring', key === (open ?? today));
      cell.classList.toggle('open', key === open);
    }
  }

  const names = h('div', { class: 'names', role: 'group', 'aria-label': 'What to show' },
    [{ id: 'day', name: 'Day' }, ...data.habits].map((x) => h('button', {
      class: 'name', 'data-id': x.id, 'aria-pressed': String(x.id === tab),
      onClick: () => {
        tab = x.id;
        for (const b of names.children) b.setAttribute('aria-pressed', String(b.dataset.id === tab));
        names.scrollLeft = 0;
        paint();
      },
    }, x.name)));

  // Only shown once there is more than one year to look at.
  const years = core.yearsWithData(data, Number(today.slice(0, 4)));
  const yearButton = years.length > 1
    ? h('button', { class: 'year-button', title: 'Switch year', onClick: () => showGrid(years[(years.indexOf(year) + years.length - 1) % years.length]) }, String(year))
    : null;

  const bands = core.yearBands(year).map((band) => h('div', { class: 'band' },
    h('div', { class: 'months' }, band.months.map((m) => h('span', { style: { gridColumn: m.column } }, m.name))),
    h('div', { class: 'weekdays', style: { gridColumn: 1 } }, core.WEEKDAYS.map((d) => h('span', {}, d))),
    h('div', { class: 'cells' }, band.days.map((key, i) => {
      const cell = h('button', { class: 'cell', disabled: key > today, tabindex: -1, onClick: () => openDay(open === key ? null : key) });
      cell.style.setProperty('--d', Math.floor((i + band.lead) / 7) * 9 + 'ms');
      if (i === 0) cell.style.gridRowStart = band.lead + 1;
      cells.set(key, cell);
      return cell;
    }))));

  const title = h('h1', { 'aria-live': 'polite' });
  const arrow = (label, d, step) => h('button', { class: 'icon', title: label, 'aria-label': label, onClick: () => openDay(core.addDays(open, step)) }, icon(14, path(d)));
  const prev = arrow('Previous day', 'M9 2L4 7L9 12', -1);
  const next = arrow('Next day', 'M5 2L10 7L5 12', 1);
  const part = answers(() => open, () => { part.update(); paint(); });
  const side = h('aside', { class: 'day-side', hidden: true }, h('div', { class: 'day-head' }, title, h('div', {}, prev, next)), part.els);

  function openDay(key) {
    open = key;
    side.hidden = !key;
    if (key) {
      title.textContent = core.shortDate(key);
      prev.disabled = !cells.has(core.addDays(key, -1));
      next.disabled = key >= today || !cells.has(core.addDays(key, 1));
      setTabStop(key);
      part.forget();
      part.update();
    }
    paint();
  }

  // One tab stop for the whole grid; arrow keys move between days.
  function setTabStop(key) {
    for (const cell of cells.values()) cell.tabIndex = -1;
    cells.get(key).tabIndex = 0;
  }
  function onKeyDown(e) {
    if (e.key === 'Escape' && open) {
      e.preventDefault(); // close the panel, not the popup
      const cell = cells.get(open);
      openDay(null);
      cell.focus();
      return;
    }
    const step = { ArrowUp: -1, ArrowDown: 1, ArrowLeft: -7, ArrowRight: 7 }[e.key];
    if (!step || !e.target.classList.contains('cell')) return;
    e.preventDefault();
    const from = [...cells].find(([, cell]) => cell === e.target)[0];
    const to = core.addDays(from, step);
    if (!cells.has(to) || to > today) return;
    setTabStop(to);
    cells.get(to).focus();
  }

  const root = h('section', { class: 'year', onKeydown: onKeyDown, onClick: (e) => { if (open && !e.target.closest('button, .day-side')) openDay(null); } },
    h('div', { class: 'grid-side' }, h('div', { class: 'grid-head' }, names, yearButton, settingsButton()), bands), side);
  app.replaceChildren(root);
  setTabStop(cells.has(today) ? today : [...cells.keys()].at(-1));
  paint();
}

// ---------- settings ----------
let pane = 'Habits';
const PANES = { Habits: habitsPane, Colors: colorsPane, Sync: syncPane, More: morePane };

const calm = matchMedia('(prefers-reduced-motion: reduce)');
let settings = null; // the open settings screen: { tabs, thumb, stage }

function showSettings() {
  const thumb = h('span', { class: 'thumb' });
  const tabs = h('div', { class: 'tabs' }, thumb, Object.keys(PANES).map((p) => h('button', { 'data-pane': p, onClick: () => { if (p !== pane) openPane(p); } }, p)));
  const stage = h('div', { class: 'stage' });
  settings = { tabs, thumb, stage };
  app.replaceChildren(h('section', { class: 'form settings' },
    h('div', { class: 'form-head' }, h('h1', {}, 'Edit'), tabs,
      h('button', { class: 'icon done', title: 'Done', 'aria-label': 'Done', onClick: closeSettings }, icon(18, path('M4 9.5L7.5 13L14 5.5')))),
    stage));
  openPane(pane);
}

// Slides the highlight to the tab while the old and new content cross over in the same direction.
async function openPane(name) {
  const { tabs, thumb, stage } = settings;
  const order = Object.keys(PANES);
  const direction = Math.sign(order.indexOf(name) - order.indexOf(pane));
  const first = !stage.firstChild;
  pane = name;
  for (const b of tabs.querySelectorAll('button')) {
    const on = b.dataset.pane === name;
    b.setAttribute('aria-pressed', String(on));
    if (!on) continue;
    if (first) thumb.style.transition = 'none';
    thumb.style.width = b.offsetWidth + 'px';
    thumb.style.transform = `translateX(${b.offsetLeft}px)`;
    if (first) { thumb.offsetWidth; thumb.style.transition = ''; }
  }

  const body = h('div', { class: 'pane' });
  const ready = PANES[name](body);
  if (ready) await ready;
  if (pane !== name || settings?.stage !== stage) return; // another tab was clicked meanwhile
  const old = [...stage.children];
  stage.append(body);
  if (first || calm.matches) return old.forEach((el) => el.remove());
  const shift = (x) => ({ opacity: 0, transform: `translateX(${x * 28}px)` });
  const still = { opacity: 1, transform: 'none' };
  for (const el of old) {
    el.inert = true;
    el.animate([still, shift(-direction)], { duration: 180, easing: 'ease-out', fill: 'forwards' }).finished.then(() => el.remove(), () => el.remove());
  }
  body.animate([shift(direction), still], { duration: 320, easing: 'cubic-bezier(.22, .8, .2, 1)' });
}

// Redraws a tab after its content changes, if it's still the one on screen.
const refreshPane = (name) => { if (settings && pane === name) openPane(name); };

let finishPane = () => {};
let habitsBefore = 0;
function closeSettings() {
  finishPane();
  settings = null;
  // A habit added after today was rated still needs today's answer.
  start(!!core.getDay(data, core.toKey(new Date())) && data.habits.length > habitsBefore);
}

function habitsPane(body) {
  body.classList.add('list');
  const input = h('input', { type: 'text', placeholder: 'Add a habit', maxlength: 24, 'aria-label': 'New habit name', onKeydown: (e) => { if (e.key === 'Enter') add(); } });
  const list = h('div', { style: { display: 'contents' } });
  function add() {
    const name = input.value.trim();
    if (!name) return;
    data.habits.push({ id: newId(), name });
    input.value = '';
    save();
    draw();
    input.focus();
  }
  // A name left in the box when Done is pressed still counts.
  finishPane = () => { if (input.isConnected) add(); };
  function draw(confirming = null) {
    list.replaceChildren(...data.habits.map((habit) => habit.id === confirming
      ? h('div', { class: 'row' }, h('span', {}, `Delete ${habit.name} and its history?`),
        h('button', { onClick: () => draw() }, 'Keep'),
        h('button', { class: 'danger', onClick: () => { core.deleteHabit(data, habit.id); save(); draw(); } }, 'Delete'))
      : h('div', { class: 'row' },
        renameInput(habit),
        h('button', { 'aria-label': 'Delete ' + habit.name, onClick: () => draw(habit.id) }, 'Delete'))));
  }
  function renameInput(habit) {
    const box = h('input', { type: 'text', maxlength: 24, 'aria-label': 'Rename ' + habit.name, onInput: () => { if (box.value.trim()) { habit.name = box.value.trim(); save(); } }, onBlur: () => { box.value = habit.name; } });
    box.value = habit.name;
    return box;
  }
  draw();
  body.append(list, h('div', { class: 'row new' }, input, h('button', { class: 'strong', onClick: add }, 'Add')));
}

function colorsPane(body) {
  let kind = 'day';
  let id = core.activeOptions(data, 'day').at(-1).id;

  function draw() {
    const option = core.findOption(data, kind, id);
    const group = (k, caption) => h('div', {}, h('div', { class: 'caption' }, caption), h('div', { class: 'swatches' },
      core.activeOptions(data, k).map((o) => h('button', {
        class: 'swatch', color: o.color, title: o.label, 'aria-label': o.label, 'aria-pressed': String(k === kind && o.id === id),
        onClick: () => { kind = k; id = o.id; draw(); },
      })),
      core.activeOptions(data, k).length < core.LIMITS[k].max ? h('button', {
        class: 'swatch add', title: 'Add', 'aria-label': 'Add to ' + caption,
        onClick: () => { const o = core.addOption(data, k, k === kind ? id : null, newId()); kind = k; id = o.id; save(); draw(); body.querySelector('input').select(); },
      }, plus()) : null));

    const setColor = (color) => { option.color = color; save(); };
    const label = h('input', { type: 'text', maxlength: 10, 'aria-label': 'Label', onInput: () => { option.label = label.value.trim() || 'New'; save(); } });
    label.value = option.label;
    const any = h('input', { type: 'color', 'aria-label': 'Pick any color', onInput: () => { setColor(any.value); body.querySelector('.swatch[aria-pressed=true]').style.setProperty('--c', any.value); }, onChange: () => draw() });
    any.value = option.color;

    body.replaceChildren(group('day', 'Your day'), group('habit', 'Habit answers'),
      h('div', { class: 'row new' }, label,
        core.activeOptions(data, kind).length > core.LIMITS[kind].min ? h('button', {
          onClick: () => {
            const list = core.activeOptions(data, kind);
            const at = list.findIndex((o) => o.id === id);
            core.removeOption(data, kind, id);
            id = core.activeOptions(data, kind)[Math.max(0, at - 1)].id;
            save();
            draw();
          },
        }, 'Remove') : null,
        h('button', { title: 'Back to the original colors and labels', onClick: () => { core.resetScale(data); kind = 'day'; id = '5'; save(); draw(); } }, 'Reset')),
      h('div', { class: 'dots' },
        core.PALETTE.map(([name, color]) => h('button', { class: 'dot', color, title: name, 'aria-label': name, 'aria-pressed': String(option.color === color), onClick: () => { setColor(color); draw(); } })),
        h('label', { class: 'dot any', title: 'Pick any color' }, plus(), any)));
  }
  draw();
}

async function syncPane(body) {
  let sync = await read('sync');
  if (!sync?.token) {
    sync = { token: crypto.randomUUID() + crypto.randomUUID(), url: '' };
    await chrome.storage.local.set({ sync });
  }
  const status = h('p', { class: 'note', role: 'status' });
  const say = (text, bad = false) => { status.textContent = text; status.classList.toggle('bad', bad); };

  async function run(button) {
    button.disabled = true;
    say('Syncing…');
    const result = await chrome.runtime.sendMessage('sync');
    button.disabled = false;
    return result;
  }

  if (sync.url) {
    const last = await read('syncStatus');
    const describe = (s) => {
      if (!s) say('Not synced yet.');
      else if (s.ok) say('Last synced ' + new Date(s.at).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) + '.');
      else say(s.error + '.', true);
    };
    describe(last);
    const now = h('button', { class: 'strong', onClick: async () => { await run(now); describe(await read('syncStatus')); } }, 'Sync now');
    body.append(
      h('p', { class: 'note' }, `Your ratings go to a "Habit Tracker ${today.slice(0, 4)}" tab in your Google Sheet a moment after each change.`),
      h('div', { class: 'row' }, h('span', {}, 'Google Sheets'), now,
        h('button', { onClick: async () => { await chrome.storage.local.set({ sync: { ...sync, url: '' } }); await chrome.storage.local.remove('syncStatus'); refreshPane('Sync'); } }, 'Disconnect')),
      status);
    return;
  }

  const copy = h('button', { class: 'strong', onClick: async () => { await navigator.clipboard.writeText(sheetScript(sync.token)); copy.textContent = 'Copied'; } }, 'Copy script');
  const url = h('input', { type: 'text', placeholder: 'Paste the web app URL', 'aria-label': 'Web app URL', spellcheck: 'false' });
  const connect = h('button', {
    class: 'strong',
    onClick: async () => {
      const value = url.value.trim();
      if (!core.isScriptUrl(value)) return say('That should start with https://script.google.com and end in /exec.', true);
      await chrome.storage.local.set({ sync: { ...sync, url: value } });
      const result = await run(connect);
      if (result.ok) return refreshPane('Sync');
      await chrome.storage.local.set({ sync: { ...sync, url: '' } });
      await chrome.storage.local.remove('syncStatus');
      say(result.error + '.', true);
    },
  }, 'Connect');
  body.append(
    h('ol', { class: 'steps' },
      h('li', {}, 'In your Google Sheet, open ', h('b', {}, 'Extensions → Apps Script'), '.'),
      h('li', {}, 'Replace what is there with the script below, then save.'),
      h('li', {}, 'Choose ', h('b', {}, 'Deploy → New deployment → Web app'), '. Set ', h('b', {}, 'Execute as'), ' to Me and ', h('b', {}, 'Who has access'), ' to Anyone.'),
      h('li', {}, 'Approve it, then paste the web app URL here.')),
    h('div', { class: 'row' }, h('span', {}, 'Has a private key. Don’t share it.'), copy),
    h('div', { class: 'row new' }, url, connect),
    status);
}

function morePane(body) {
  const time = h('input', { type: 'time', 'aria-label': 'Reminder time', onChange: () => { if (time.value) { data.reminder.time = time.value; save(); } } });
  time.value = data.reminder.time;
  const on = h('input', { type: 'checkbox', class: 'toggle', id: 'reminder', onChange: () => { data.reminder.on = on.checked; save(); } });
  on.checked = data.reminder.on;

  const status = h('p', { class: 'note', role: 'status' });
  const file = h('input', {
    type: 'file', accept: 'application/json,.json', hidden: true,
    onChange: async () => {
      const next = file.files[0] && core.parseBackup(await file.files[0].text());
      file.value = '';
      if (!next) { status.textContent = 'That isn’t a Habit Tracker backup.'; status.classList.add('bad'); return; }
      status.classList.remove('bad');
      const count = Object.keys(next.days).length;
      restore.replaceChildren(h('span', {}, `Replace everything here with this backup (${count} ${count === 1 ? 'day' : 'days'})?`),
        h('button', { onClick: () => refreshPane('More') }, 'Cancel'),
        h('button', { class: 'danger', onClick: async () => { data = next; await save(); refreshPane('More'); } }, 'Replace'));
    },
  });
  const download = () => {
    const link = h('a', { href: URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })), download: `habit-tracker-${today}.json` });
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  };
  const restore = h('div', { class: 'row' }, h('span', {}, 'Backup file'),
    h('button', { onClick: download }, 'Save'), h('button', { onClick: () => file.click() }, 'Restore'));
  body.append(
    h('div', { class: 'row' }, on, h('span', {}, h('label', { for: 'reminder' }, 'Remind me to rate the day')), time),
    restore, file, status,
    h('p', { class: 'note' }, 'Your ratings are saved in this browser. Removing the extension erases them, so save a backup or connect a Google Sheet.'));
}

// ---------- start ----------
function start(askHabits = false) {
  finishPane = () => {};
  today = core.toKey(new Date());
  const ask = core.askTarget(data, new Date());
  if (ask) showAsk(ask);
  else if (askHabits) showAsk(today);
  else showGrid();
}

async function init() {
  const now = new Date();
  data = await read('data');
  if (!data) {
    data = core.newData(core.toKey(now));
    await save();
  }
  chrome.runtime.sendMessage('refresh').catch(() => {});
  await document.fonts.load('600 26px Geist').catch(() => {});
  start();
}
init();
