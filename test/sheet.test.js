// Runs the real Apps Script against a small stand-in for Google Sheets.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import * as core from '../core.js';
import { sheetScript } from '../sheet-script.js';

class Sheet {
  constructor(name) { this.name = name; this.cells = new Map(); this.cols = 26; this.rows = 20; }
  at(r, c) { const k = r + ',' + c; if (!this.cells.has(k)) this.cells.set(k, { v: '', bg: '#ffffff', fg: '#000000', note: '' }); return this.cells.get(k); }
  setName(n) { this.name = n; }
  getMaxColumns() { return this.cols; }
  getMaxRows() { return this.rows; }
  insertColumnsAfter(_, n) { this.cols += n; }
  insertRowsAfter(_, n) { this.rows += n; }
  setHiddenGridlines() {} setColumnWidth() {} setColumnWidths() {} setFrozenColumns() {} setRowHeights() {}
  getRange(r, c, rows = 1, cols = 1) {
    assert.ok(c + cols - 1 <= this.cols && r + rows - 1 <= this.rows, 'range is outside the sheet');
    const get = (f) => () => Array.from({ length: rows }, (_, i) => Array.from({ length: cols }, (_, j) => this.at(r + i, c + j)[f]));
    const set = (f) => (m) => { assert.equal(m.length, rows); m.forEach((row, i) => { assert.equal(row.length, cols); row.forEach((v, j) => { this.at(r + i, c + j)[f] = v; }); }); return range; };
    const range = {
      getValue: () => this.at(r, c).v, getValues: get('v'), getBackgrounds: get('bg'), getNotes: get('note'),
      setValues: set('v'), setBackgrounds: set('bg'), setFontColors: set('fg'),
      setValue: (v) => { this.at(r, c).v = v; return range; }, setNote: (v) => { this.at(r, c).note = v; return range; },
    };
    for (const style of ['FontWeight', 'FontSize', 'FontColor', 'HorizontalAlignment', 'VerticalAlignment', 'WrapStrategy', 'Border']) range['set' + style] = () => range;
    return range;
  }
}

function setup() {
  const sheets = [new Sheet('2026')];
  const book = { getSheetByName: (n) => sheets.find((s) => s.name === n) ?? null, getSheets: () => sheets, insertSheet: (n) => { const s = new Sheet(n); sheets.push(s); return s; } };
  const context = vm.createContext({
    SpreadsheetApp: { getActiveSpreadsheet: () => book, WrapStrategy: { CLIP: 'clip' }, BorderStyle: { SOLID_MEDIUM: 'medium' } },
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    ContentService: { MimeType: { JSON: 'json' }, createTextOutput: (t) => ({ setMimeType: () => t }) },
  });
  vm.runInContext(sheetScript('secret'), context);
  const send = (data, token = 'secret') => JSON.parse(context.doPost({ postData: { contents: JSON.stringify(core.sheetPayload(data, token)) } }));
  return { sheets, send, tab: (n = 'Day Tracker 2027') => sheets.find((s) => s.name === n) };
}

function sample() {
  const data = core.newData('2027-01-01');
  data.habits.push({ id: 'gym', name: 'Gym' });
  core.setDay(data, '2027-03-31', '4');
  core.setHabit(data, '2027-03-31', 'gym', 'missed');
  return data;
}

test('draws one block per rating, months down and days across', () => {
  const { sheets, send, tab } = setup();
  assert.deepEqual(send(sample()), { ok: true });
  const t = tab();
  // Day block starts on row 1, Gym on row 16. March 31 is row +4, column 32.
  assert.equal(t.at(1, 1).v, 'Day');
  assert.equal(t.at(2, 32).v, 31);
  assert.equal(t.at(5, 1).v, 'Mar');
  assert.deepEqual(t.at(5, 32), { v: 'Good', bg: '#4fc47c', fg: '#4fc47c', note: '' });
  assert.equal(t.at(16, 1).v, 'Gym');
  assert.equal(t.at(20, 32).v, 'Missed');
  assert.equal(t.at(4, 29).bg, '#e8eaed', 'Feb 28 is an empty square');
  assert.equal(t.at(4, 30).bg, '#ffffff', 'Feb 29 does not exist in 2027');
  assert.equal(sheets[0].cells.size, 0, 'other tabs are untouched');
});

test('renames in place, adds new habits below, and never erases history', () => {
  const { send, tab } = setup();
  const data = sample();
  send(data);
  data.habits[0].name = '=GYM()';
  data.habits.push({ id: 'read', name: 'Read' });
  send(data);
  assert.equal(tab().at(16, 1).v, "'=GYM()", 'a formula-looking name stays text');
  assert.equal(tab().at(31, 1).v, 'Read');

  assert.deepEqual(send(core.newData('2027-01-01')), { ok: true }); // an empty copy, say after a reinstall
  core.deleteHabit(data, 'gym');
  send(data);
  assert.equal(tab().at(5, 32).v, 'Good');
  assert.equal(tab().at(20, 32).v, 'Missed');
  assert.equal(tab().at(31, 1).v, 'Read');
});

test('keeps a tab made by the earlier list version', () => {
  const { sheets, send, tab } = setup();
  const old = new Sheet('Day Tracker 2027');
  old.at(1, 1).v = 'Date';
  sheets.push(old);
  assert.deepEqual(send(sample()), { ok: true });
  assert.equal(old.name, 'Day Tracker 2027 (list)');
  assert.equal(tab().at(1, 1).v, 'Day');
});

test('refuses the wrong key', () => {
  const { sheets, send } = setup();
  assert.deepEqual(send(sample(), 'guess'), { ok: false, error: 'token' });
  assert.equal(sheets.length, 1);
});
