// The Google Apps Script the user pastes into their spreadsheet. "Copy script" fills in the secret.
// It only ever writes to tabs named "Day Tracker <year>", and it never deletes anything.

export const sheetScript = (token) => `const TOKEN = '${token}'; // Keep this private.

function doPost(e) {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const body = JSON.parse(e.postData.contents);
    if (body.token !== TOKEN) return reply({ ok: false, error: 'token' });
    Object.keys(body.years).forEach(function (year) {
      if (/^\\d{4}$/.test(year)) writeYear(Number(year), body.years[year]);
    });
    return reply({ ok: true });
  } catch (err) {
    return reply({ ok: false, error: String(err) });
  } finally {
    lock.releaseLock();
  }
}

function reply(result) {
  return ContentService.createTextOutput(JSON.stringify(result)).setMimeType(ContentService.MimeType.JSON);
}

// Each rating gets its own block: a title, the days 1 to 31 across, and one row per month.
const BLOCK_ROWS = 15; // title, day numbers, 12 months, one blank row
const EMPTY = '#e8eaed';

function writeYear(year, columns) {
  const book = SpreadsheetApp.getActiveSpreadsheet();
  const name = 'Day Tracker ' + year;
  let sheet = book.getSheetByName(name);
  if (sheet && sheet.getRange(1, 1).getValue() === 'Date') {
    sheet.setName(freeName(book, name + ' (list)')); // made by an earlier version of this script
    sheet = null;
  }
  if (!sheet) sheet = createYear(book, name);

  // A note on each title holds its id, so renaming a habit keeps its block.
  const rowOf = {};
  let next = 1;
  sheet.getRange(1, 1, sheet.getMaxRows(), 1).getNotes().forEach(function (row, i) {
    if (row[0].indexOf('day-tracker:') !== 0) return;
    rowOf[row[0]] = i + 1;
    next = i + 1 + BLOCK_ROWS;
  });

  columns.forEach(function (column) {
    const note = 'day-tracker:' + column.id;
    if (!rowOf[note]) {
      createBlock(sheet, year, next, note);
      rowOf[note] = next;
      next += BLOCK_ROWS;
    }
    const top = rowOf[note];
    sheet.getRange(top, 1).setValue(plain(column.name));
    const range = sheet.getRange(top + 2, 2, 12, 31);
    const values = range.getValues();
    const colors = range.getBackgrounds();
    Object.keys(column.cells).forEach(function (date) {
      const m = Number(date.slice(5, 7)) - 1;
      const d = Number(date.slice(8, 10)) - 1;
      values[m][d] = plain(column.cells[date][0]);
      colors[m][d] = column.cells[date][1];
    });
    // The label is there but matches the square's color. Click a square to read it.
    range.setValues(values).setBackgrounds(colors).setFontColors(colors);
  });
}

function freeName(book, name) {
  let free = name;
  for (let n = 2; book.getSheetByName(free); n++) free = name + ' ' + n;
  return free;
}

function createYear(book, name) {
  const sheet = book.insertSheet(name, book.getSheets().length);
  if (sheet.getMaxColumns() < 32) sheet.insertColumnsAfter(sheet.getMaxColumns(), 32 - sheet.getMaxColumns());
  sheet.setHiddenGridlines(true);
  sheet.setColumnWidth(1, 56);
  sheet.setColumnWidths(2, 31, 22);
  sheet.setFrozenColumns(1);
  return sheet;
}

function createBlock(sheet, year, top, note) {
  const need = top + BLOCK_ROWS - 1;
  if (sheet.getMaxRows() < need) sheet.insertRowsAfter(sheet.getMaxRows(), need - sheet.getMaxRows());
  sheet.getRange(top, 1).setNote(note).setFontWeight('bold').setFontSize(12);
  const days = [];
  for (let d = 1; d <= 31; d++) days.push(d);
  sheet.getRange(top + 1, 2, 1, 31).setValues([days]).setFontSize(8).setFontColor('#5f6368').setHorizontalAlignment('center');
  sheet.getRange(top + 2, 1, 12, 1).setFontSize(9).setFontColor('#5f6368').setVerticalAlignment('middle')
    .setValues(['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'].map(function (m) { return [m]; }));
  const colors = [];
  for (let m = 0; m < 12; m++) {
    const count = new Date(year, m + 1, 0).getDate();
    colors.push(days.map(function (d) { return d <= count ? EMPTY : '#ffffff'; }));
  }
  sheet.setRowHeights(top + 2, 12, 22);
  sheet.getRange(top + 2, 2, 12, 31).setBackgrounds(colors).setFontSize(8)
    .setWrapStrategy(SpreadsheetApp.WrapStrategy.CLIP)
    .setBorder(true, true, true, true, true, true, '#ffffff', SpreadsheetApp.BorderStyle.SOLID_MEDIUM);
}

// Stops a name like "=SUM(1)" from being run as a formula.
function plain(text) {
  text = String(text);
  return /^[=+\\-@]/.test(text) ? "'" + text : text;
}
`;
