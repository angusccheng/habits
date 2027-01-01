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
const check = (size = 18) => icon(size, path(size === 18 ? 'M4 9.5L7.5 13L14 5.5' : 'M2.5 7.5L5.5 10.5L11.5 4'));
const plus = () => icon(18, path('M9 4V14M4 9H14'));
const settingsButton = () => h('button', { class: 'icon', title: 'Settings', 'aria-label': 'Settings', onClick: () => { habitsBefore = data.habits.length; showSettings(); } },
  icon(18, path('M2 5.5H8M13 5.5H16M2 12.5H5M10 12.5H16'), ['circle', { cx: 10.5, cy: 5.5, r: 2.3 }], ['circle', { cx: 7.5, cy: 12.5, r: 2.3 }]));

// Fades whichever edge of a scrolling list has more behind it.
function fadeEdges(el, axis = 'y') {
  const update = () => {
    const [at, view, all] = axis === 'y' ? [el.scrollTop, el.clientHeight, el.scrollHeight] : [el.scrollLeft, el.clientWidth, el.scrollWidth];
    el.style.setProperty('--before', at > 1 ? '28px' : '0px');
    el.style.setProperty('--after', at + view < all - 1 ? '28px' : '0px');
  };
  el.classList.add('fade-' + axis);
  el.addEventListener('scroll', update, { passive: true });
  new ResizeObserver(update).observe(el);
  return el;
}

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
    const appearing = label.style.opacity !== '1';
    label.style.opacity = button ? 1 : 0;
    if (!button) return;
    label.textContent = core.findOption(data, kind, id).label;
    if (!row.clientWidth) return;
    const middle = button.offsetLeft - row.offsetLeft + button.offsetWidth / 2;
    const left = Math.min(Math.max(middle - label.offsetWidth / 2, 0), row.clientWidth - label.offsetWidth);
    if (appearing) label.style.transition = 'opacity .28s ease'; // fade in where it is, then slide between colors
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
    els: [parts[0].el, rows.length ? fadeEdges(h('div', { class: 'habits' }, rows)) : null],
    update: () => parts.forEach((p) => p.update()),
    forget: () => parts.forEach((p) => p.forget()),
  };
}

// ---------- motion ----------
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const GLIDE = 'cubic-bezier(.4, 0, .15, 1)'; // same curve as --glide in popup.css
// Plays a short animation, or returns null when the user prefers less motion.
const ease = (el, frames, duration = 300) => (calm.matches ? null : el.animate(frames, { duration, easing: GLIDE }));
// Fades old text out and new text in.
function swapText(el, text) {
  if (el.dataset.text === text) return;
  const had = el.textContent;
  el.dataset.text = text;
  const show = () => { el.textContent = el.dataset.text; ease(el, { opacity: [0, 1] }, 240); };
  const leaving = had ? ease(el, { opacity: [1, 0] }, 130) : null;
  if (leaving) leaving.finished.then(show, show);
  else show();
}
const removeAfter = (animation, el) => animation.finished.then(() => el.remove(), () => el.remove());

// Changes screens: the old one fades out, the new one fades in, and the popup eases to its new size.
function showScreen(section, fill) {
  const from = app.getBoundingClientRect();
  const old = [...app.children];
  for (const a of app.getAnimations()) a.cancel();
  for (const el of old) {
    el.inert = true;
    el.classList.add('leaving');
  }
  app.append(section);
  fill();
  if (!old.length || calm.matches) return old.forEach((el) => el.remove());
  const to = section.getBoundingClientRect();
  const size = (box) => ({ width: box.width + 'px', height: box.height + 'px' });
  app.animate([size(from), size(to)], { duration: 460, easing: GLIDE });
  for (const el of old) removeAfter(el.animate({ opacity: 0 }, { duration: 220, easing: 'ease-in-out', fill: 'forwards' }), el);
  section.animate([{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }], { duration: 400, delay: 110, easing: GLIDE, fill: 'backwards' });
}

// ---------- check-in ----------
function showAsk(date) {
  let leaving = false;
  const footer = h('button', { class: 'quiet', onClick: () => showGrid() });
  const part = answers(() => date, () => {
    update();
    if (core.isComplete(data, date) && !leaving) {
      leaving = true;
      setTimeout(showGrid, 320); // long enough to see the pick land
    }
  });
  function update() {
    part.update();
    const complete = core.isComplete(data, date);
    footer.inert = complete; // fades out once there is nothing left to skip
    if (!complete) swapText(footer, core.getDay(data, date) ? 'Skip the rest' : 'Later');
  }
  showScreen(h('section', { class: 'form ask' },
    h('div', { class: 'form-head' },
      h('div', {}, h('h1', {}, date === today ? 'How was today?' : 'How was yesterday?'), h('div', { class: 'date' }, core.longDate(date))),
      settingsButton()),
    part.els, footer), update);
}

// ---------- grid ----------
let tab = 'day';
let arrived = false; // squares only pop in one by one the first time
const yearOf = (key) => Number(key.slice(0, 4));
const MIN_YEAR = 1970;
const MAX_YEAR = 2099;

function showGrid() {
  let year = yearOf(today);
  if (tab !== 'day' && !data.habits.some((x) => x.id === tab)) tab = 'day';
  const cells = new Map();
  let open = null;
  let shown = today; // the day in the side panel, kept while it slides away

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

  const names = h('div', {
    class: 'names', role: 'group', 'aria-label': 'What to show',
    onWheel: (e) => { if (!e.deltaX) names.scrollLeft += e.deltaY; }, // a plain mouse wheel works too
  },
    [{ id: 'day', name: 'Day' }, ...data.habits].map((x) => h('button', {
      class: 'name', 'data-id': x.id, 'aria-pressed': String(x.id === tab),
      onClick: () => {
        const before = new Map([...names.children].map((b) => [b, b.getBoundingClientRect().left]));
        tab = x.id;
        for (const b of names.children) b.setAttribute('aria-pressed', String(b.dataset.id === tab));
        names.scrollLeft = 0;
        paint();
        if (calm.matches) return;
        for (const [b, left] of before) { // the chosen name glides to the front
          const moved = left - b.getBoundingClientRect().left;
          if (moved) b.animate([{ transform: `translateX(${moved}px)` }, { transform: 'none' }], { duration: 420, easing: GLIDE });
        }
      },
    }, x.name)));

  fadeEdges(names, 'x');

  // The year is a small text box: click it, type a year, and the grid follows on the fourth digit.
  const yearBox = h('input', {
    class: 'year-box', type: 'text', inputmode: 'numeric', maxlength: 4, title: 'Type a year', 'aria-label': 'Year',
    onFocus: () => yearBox.select(),
    onMouseup: (e) => e.preventDefault(), // keep the whole year selected after a click
    onBlur: () => { yearBox.value = year; },
    onInput: () => {
      yearBox.value = yearBox.value.replace(/\D/g, '');
      if (yearBox.value.length === 4) goToYear(Number(yearBox.value));
    },
    onKeydown: (e) => {
      const step = { ArrowUp: 1, ArrowDown: -1 }[e.key];
      if (step) goToYear(year + step);
      else if (e.key === 'Escape') { yearBox.value = year; yearBox.blur(); }
      else if (e.key === 'Enter') yearBox.blur();
      else return;
      e.preventDefault();
      e.stopPropagation();
    },
  });
  function goToYear(next) {
    if (next < MIN_YEAR || next > MAX_YEAR) {
      yearBox.value = year;
      if (!calm.matches) yearBox.animate({ transform: ['none', 'translateX(-4px)', 'translateX(4px)', 'none'] }, { duration: 260, easing: 'ease-in-out' });
    } else if (next !== year) {
      openDay(null);
      drawYear(next);
    }
    yearBox.select();
  }

  const bands = h('div', { class: 'bands' });
  function drawYear(next) {
    const old = [...bands.children];
    year = next;
    yearBox.value = year;
    cells.clear();
    const fresh = h('div', { class: arrived ? 'bands-year' : 'bands-year arriving' }, core.yearBands(year).map((band) => h('div', { class: 'band' },
      h('div', { class: 'months' }, band.months.map((m) => h('span', { style: { gridColumn: m.column } }, m.name))),
      h('div', { class: 'weekdays', style: { gridColumn: 1 } }, core.WEEKDAYS.map((d) => h('span', {}, d))),
      h('div', { class: 'cells' }, band.days.map((key, i) => {
        const cell = h('button', { class: 'cell', disabled: key > today, tabindex: -1, onClick: () => openDay(open === key ? null : key) });
        cell.style.setProperty('--d', Math.floor((i + band.lead) / 7) * 14 + 'ms');
        if (i === 0) cell.style.gridRowStart = band.lead + 1;
        cells.set(key, cell);
        return cell;
      })))));
    arrived = true;
    bands.append(fresh);
    setTabStop(cells.has(today) ? today : [...cells.keys()].at(-1));
    paint();
    if (!old.length) return;
    if (calm.matches) return old.forEach((el) => el.remove());
    for (const el of old) {
      el.inert = true;
      removeAfter(el.animate({ opacity: 0 }, { duration: 300, easing: 'ease-in-out', fill: 'forwards' }), el);
    }
    fresh.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 380, easing: 'ease-in-out' });
  }

  const title = h('h1', { 'aria-live': 'polite' });
  const arrow = (label, d, step) => h('button', { class: 'icon', title: label, 'aria-label': label, onClick: () => openDay(core.addDays(shown, step)) }, icon(14, path(d)));
  const prev = arrow('Previous day', 'M9 2L4 7L9 12', -1);
  const next = arrow('Next day', 'M5 2L10 7L5 12', 1);
  const part = answers(() => shown, () => { part.update(); paint(); });
  const side = h('aside', { class: 'day-side', inert: true }, h('div', { class: 'day-body' }, h('div', { class: 'day-head' }, title, h('div', {}, prev, next, h('button', { class: 'icon', title: 'Done', 'aria-label': 'Done', onClick: () => openDay(null) }, check()))), part.els));

  function openDay(key) {
    const wasOpen = !!open;
    open = key;
    side.inert = !key;
    root.classList.toggle('opened', !!key);
    if (key) {
      shown = key;
      if (yearOf(key) !== year) drawYear(yearOf(key)); // the arrows can cross into another year
      title.textContent = core.shortDate(key);
      if (wasOpen && !calm.matches) title.animate([{ opacity: .25 }, { opacity: 1 }], { duration: 260, easing: 'ease-out' });
      prev.disabled = key <= `${MIN_YEAR}-01-01`;
      next.disabled = key >= today;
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

  const root = h('section', { class: 'year', onKeydown: onKeyDown, onClick: (e) => { if (open && !e.target.closest('button, input, .day-side')) openDay(null); } },
    h('div', { class: 'grid-side' }, h('div', { class: 'grid-head' }, names, yearBox, settingsButton()), bands), side);
  showScreen(root, () => drawYear(year));
}

// ---------- settings ----------
let pane = 'Habits';
const PANES = { Habits: habitsPane, Colors: colorsPane, Sync: syncPane, More: morePane };

let settings = null; // the open settings screen: { tabs, thumb, stage, more }
let startHabit = () => {}; // opens the name box on the Habits tab

function showSettings() {
  const thumb = h('span', { class: 'thumb' });
  const tabs = h('div', { class: 'tabs' }, thumb, Object.keys(PANES).map((p) => h('button', { 'data-pane': p, onClick: () => { if (p !== pane) openPane(p); } }, p)));
  const stage = h('div', { class: 'stage' });
  const more = h('button', { class: 'icon', title: 'Add a habit', 'aria-label': 'Add a habit', onClick: () => startHabit() }, plus());
  settings = { tabs, thumb, stage, more };
  showScreen(h('section', { class: 'form settings' },
    h('div', { class: 'form-head' }, h('h1', {}, 'Edit'), tabs,
      h('div', { class: 'head-actions' }, more,
        h('button', { class: 'icon', title: 'Done', 'aria-label': 'Done', onClick: closeSettings }, check()))),
    stage), () => openPane(pane));
}

// Slides the highlight to the tab while the old and new content cross over in the same direction.
async function openPane(name) {
  const { tabs, thumb, stage, more } = settings;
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

  more.inert = name !== 'Habits'; // fades out on the other tabs, so nothing shifts

  const body = h('div', { class: 'pane' });
  const ready = PANES[name](body);
  if (ready) await ready;
  if (pane !== name || settings?.stage !== stage) return; // another tab was clicked meanwhile
  const old = [...stage.children];
  const section = stage.parentElement;
  const before = section.offsetHeight;
  for (const el of old) Object.assign(el.style, { position: 'absolute', inset: '0 0 auto', height: el.offsetHeight + 'px' });
  stage.append(body);
  if (first || calm.matches) return old.forEach((el) => el.remove());
  const after = section.offsetHeight;
  if (after !== before) ease(section, { height: [before + 'px', after + 'px'], minHeight: [before + 'px', after + 'px'] }, 440);
  const shift = (x) => ({ opacity: 0, transform: `translateX(${x * 32}px)` });
  const still = { opacity: 1, transform: 'none' };
  for (const el of old) {
    el.inert = true;
    removeAfter(el.animate([still, shift(-direction)], { duration: 260, easing: 'ease-in-out', fill: 'forwards' }), el);
  }
  body.animate([shift(direction), still], { duration: 440, easing: GLIDE });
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
  const input = h('input', {
    type: 'text', placeholder: 'Name', maxlength: 24, 'aria-label': 'New habit name',
    onKeydown: (e) => {
      if (e.key === 'Enter') { if (!add()) showInput(false); }
      if (e.key === 'Escape') { e.preventDefault(); input.value = ''; showInput(false); }
    },
    onBlur: () => showInput(false, add()),
  });
  const row = h('div', { class: 'row new', hidden: true }, input,
    h('button', { title: 'Add', 'aria-label': 'Add', onMousedown: (e) => e.preventDefault(), onClick: () => showInput(false, add()) }, check()));
  const empty = h('p', { class: 'note' }, 'No habits yet.');
  let typing = false;
  function showEmpty() {
    const show = !typing && !data.habits.length;
    if (show && empty.hidden) ease(empty, { opacity: [0, 1] });
    empty.hidden = !show;
  }
  function growBox() {
    const reveal = () => row.scrollIntoView({ block: 'nearest', behavior: calm.matches ? 'auto' : 'smooth' });
    const growing = ease(row, { opacity: [0, 1], height: ['0px', '48px'], minHeight: ['0px', '48px'], marginTop: ['-8px', '0px'] }, 340);
    if (growing) growing.finished.then(reveal, () => {});
    else reveal();
  }
  function showInput(on, added = false) {
    if (typing === on) return;
    typing = on;
    for (const a of row.getAnimations()) a.cancel();
    if (on) {
      empty.hidden = true;
      row.hidden = false;
      input.focus();
      growBox();
      return;
    }
    const finish = () => { if (!typing) { row.hidden = true; showEmpty(); } };
    // A saved name turns into a habit in the same spot, so only an unused box needs to fade.
    const leaving = added ? null : ease(row, { opacity: [1, 0], height: ['48px', '0px'], minHeight: ['48px', '0px'], marginTop: ['0px', '-8px'] }, 320);
    if (leaving) leaving.finished.then(finish, () => {});
    else finish();
  }
  startHabit = () => showInput(true);
  const list = h('div', { style: { display: 'contents' } });
  function add() {
    const name = input.value.trim();
    if (!name) return false;
    data.habits.push({ id: newId(), name });
    input.value = '';
    save();
    draw();
    // The new habit settles in where the box was, and the box moves down a spot.
    const made = list.lastElementChild;
    ease(made, { backgroundColor: ['transparent', getComputedStyle(made).backgroundColor], boxShadow: ['0 0 0 2px #f3f5f7', '0 0 0 2px transparent'] }, 420);
    ease(made.lastElementChild, { opacity: [0, 1] }, 420);
    growBox();
    return true;
  }
  // A name left in the box when Done is pressed still counts.
  finishPane = () => { if (input.isConnected) add(); };
  function draw() {
    showEmpty();
    list.replaceChildren(...data.habits.map(habitRow));
  }
  function habitRow(habit) {
    const el = h('div', { class: 'row' });
    const fill = (...children) => {
      el.replaceChildren(...children);
      for (const child of children) if (el.isConnected) ease(child, { opacity: [0, 1] }, 280);
    };
    const normal = () => fill(renameInput(habit), h('button', { 'aria-label': 'Delete ' + habit.name, onClick: confirm }, 'Delete'));
    const confirm = () => fill(h('span', {}, `Delete ${habit.name} and its history?`),
      h('button', { onClick: normal }, 'Keep'), h('button', { class: 'danger', onClick: remove }, 'Delete'));
    const remove = () => {
      core.deleteHabit(data, habit.id);
      save();
      el.inert = true;
      el.style.overflow = 'hidden';
      const done = () => { el.remove(); showEmpty(); };
      const height = el.offsetHeight + 'px'; // the rows below glide up to close the gap
      const closing = ease(el, { height: [height, '0px'], minHeight: [height, '0px'], marginBottom: ['0px', '-8px'], opacity: [1, 0] }, 380);
      if (closing) closing.finished.then(done, done);
      else done();
    };
    normal();
    return el;
  }
  function renameInput(habit) {
    const box = h('input', { type: 'text', maxlength: 24, 'aria-label': 'Rename ' + habit.name, onInput: () => { if (box.value.trim()) { habit.name = box.value.trim(); save(); } }, onBlur: () => { box.value = habit.name; } });
    box.value = habit.name;
    return box;
  }
  draw();
  body.append(empty, list, row);
}

function colorsPane(body) {
  let kind = 'day';
  let id = core.activeOptions(data, 'day').at(-1).id;
  const select = (k, next) => { kind = k; id = next; draw(); };

  // One row of categories. Squares are kept and moved, so changes can ease instead of jumping.
  function group(k, caption) {
    const squares = new Map();
    const more = h('button', {
      class: 'swatch add', title: 'Add', 'aria-label': 'Add to ' + caption,
      onClick: () => {
        const option = core.addOption(data, k, k === kind ? id : null, newId());
        if (!option) return;
        save();
        select(k, option.id);
        label.select();
      },
    }, plus());
    const box = h('div', { class: 'swatches' }, more);
    let drawn = false;
    function update() {
      const active = core.activeOptions(data, k);
      for (const [key, square] of squares) {
        if (active.some((o) => o.id === key)) continue;
        squares.delete(key);
        square.inert = true;
        square.dataset.leaving = '';
        const closing = ease(square, { flexGrow: [1, 0], marginRight: ['0px', '-10px'], opacity: [1, 0] }, 380);
        if (closing) removeAfter(closing, square);
        else square.remove();
      }
      let at = box.firstElementChild;
      const skipLeaving = () => { while ('leaving' in at.dataset) at = at.nextElementSibling; };
      for (const o of active) {
        skipLeaving();
        let square = squares.get(o.id);
        if (!square) {
          square = h('button', { class: 'swatch', onClick: () => select(k, o.id) });
          squares.set(o.id, square);
          box.insertBefore(square, at);
          if (drawn) ease(square, { flexGrow: [0, 1], marginRight: ['-10px', '0px'], opacity: [0, 1] }, 380);
        } else if (square === at) at = at.nextElementSibling;
        else box.insertBefore(square, at);
        square.style.setProperty('--c', o.color);
        square.title = o.label;
        square.setAttribute('aria-label', o.label);
        square.setAttribute('aria-pressed', String(k === kind && o.id === id));
      }
      more.inert = active.length >= core.LIMITS[k].max;
      drawn = true;
    }
    return { el: h('div', {}, h('div', { class: 'caption' }, caption), box), update };
  }
  const groups = [group('day', 'Your day'), group('habit', 'Habit answers')];

  const current = () => core.findOption(data, kind, id);
  const label = h('input', { type: 'text', maxlength: 10, 'aria-label': 'Label', onInput: () => { current().label = label.value.trim() || 'New'; save(); groups.forEach((g) => g.update()); } });
  const removeButton = h('button', {
    class: 'fades',
    onClick: () => {
      const at = core.activeOptions(data, kind).findIndex((o) => o.id === id);
      if (!core.removeOption(data, kind, id)) return;
      save();
      select(kind, core.activeOptions(data, kind)[Math.max(0, at - 1)].id);
    },
  }, 'Remove');
  const resetButton = h('button', { title: 'Back to the original colors and labels', onClick: () => { core.resetScale(data); save(); shown = ''; select('day', '5'); } }, 'Reset');

  const setColor = (color) => { current().color = color; save(); draw(); };
  const dots = core.PALETTE.map(([name, color]) => h('button', { class: 'dot', color, title: name, 'aria-label': name, onClick: () => setColor(color) }));
  const any = h('input', { type: 'color', 'aria-label': 'Pick any color', onInput: () => setColor(any.value) });

  let shown = '';
  function draw() {
    groups.forEach((g) => g.update());
    const option = current();
    if (shown !== kind + id) { // a different category: bring its label in
      if (shown && label.value !== option.label) ease(label, { opacity: [0, 1] }, 280);
      shown = kind + id;
      label.value = option.label;
    }
    any.value = option.color;
    removeButton.inert = core.activeOptions(data, kind).length <= core.LIMITS[kind].min;
    dots.forEach((dot, i) => dot.setAttribute('aria-pressed', String(core.PALETTE[i][1] === option.color)));
  }
  body.append(groups[0].el, groups[1].el, h('div', { class: 'row new' }, label, removeButton, resetButton),
    h('div', { class: 'dots' }, dots, h('label', { class: 'dot any', title: 'Pick any color' }, plus(), any)));
  draw();
}

async function syncPane(body) {
  let sync = await read('sync');
  if (!sync?.token) {
    sync = { token: crypto.randomUUID() + crypto.randomUUID(), url: '' };
    await chrome.storage.local.set({ sync });
  }
  const status = h('p', { class: 'note', role: 'status' });
  const say = (text, bad = false) => { swapText(status, text); status.classList.toggle('bad', bad); };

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

  const copy = h('button', { class: 'strong', onClick: async () => { await navigator.clipboard.writeText(sheetScript(sync.token)); swapText(copy, 'Copied'); } }, 'Copy script');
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
      if (!next) { swapText(status, 'That isn’t a Habit Tracker backup.'); status.classList.add('bad'); return; }
      swapText(status, '');
      const count = Object.keys(next.days).length;
      restore.replaceChildren(h('span', {}, `Replace everything here with this backup (${count} ${count === 1 ? 'day' : 'days'})?`),
        h('button', { onClick: () => refreshPane('More') }, 'Cancel'),
        h('button', { class: 'danger', onClick: async () => { data = next; await save(); refreshPane('More'); } }, 'Replace'));
      for (const child of restore.children) ease(child, { opacity: [0, 1] }, 280);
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
