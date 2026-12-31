import test from 'node:test';
import assert from 'node:assert/strict';
import * as core from '../core.js';

const fresh = () => core.newData('2027-01-01');

test('every year lays out all its days on the right weekday', () => {
  for (let year = 2024; year <= 2040; year++) {
    const bands = core.yearBands(year);
    const days = bands.flatMap((b) => b.days);
    assert.equal(days.length, new Date(year, 1, 29).getMonth() === 1 ? 366 : 365);
    assert.equal(days[0], `${year}-01-01`);
    assert.equal(days.at(-1), `${year}-12-31`);
    for (const b of bands) b.days.forEach((key, i) => assert.equal((i + b.lead) % 7, core.fromKey(key).getDay()));
  }
});

test('stepping days crosses months, years and daylight saving', () => {
  assert.equal(core.addDays('2027-12-31', 1), '2028-01-01');
  assert.equal(core.addDays('2027-03-13', 1), '2027-03-14');
  assert.equal(core.addDays('2027-03-14', 1), '2027-03-15');
  assert.equal(core.addDays('2028-03-01', -1), '2028-02-29');
});

test('asks about today, or a missed yesterday before noon', () => {
  const data = fresh();
  assert.equal(core.askTarget(data, new Date(2027, 0, 1, 9)), '2027-01-01'); // nothing before the start date
  assert.equal(core.askTarget(data, new Date(2027, 0, 2, 9)), '2027-01-01');
  assert.equal(core.askTarget(data, new Date(2027, 0, 2, 13)), '2027-01-02');
  core.setDay(data, '2027-01-02', '4');
  assert.equal(core.askTarget(data, new Date(2027, 0, 2, 13)), null);
});

test('a removed category stays on past days but is not offered again', () => {
  const data = fresh();
  core.setDay(data, '2027-01-01', '4');
  assert.ok(core.removeOption(data, 'day', '4'));
  assert.ok(core.removeOption(data, 'day', '2'));
  assert.equal(core.findOption(data, 'day', '4').label, 'Good');
  assert.equal(core.findOption(data, 'day', '2'), null);
  assert.deepEqual(core.options(data, 'day', null).map((o) => o.id), ['1', '3', '5']);
  assert.deepEqual(core.options(data, 'day', '4').map((o) => o.id), ['1', '3', '4', '5']);
});

test('category limits hold, and reset keeps used custom ones', () => {
  const data = fresh();
  assert.ok(core.addOption(data, 'day', '1', 'a'));
  assert.equal(core.activeOptions(data, 'day')[1].id, 'a');
  assert.ok(core.addOption(data, 'day', '5', 'b'));
  assert.equal(core.addOption(data, 'day', '5', 'c'), null);
  core.setDay(data, '2027-01-01', 'a');
  core.resetScale(data);
  assert.equal(core.activeOptions(data, 'day').length, 5);
  assert.ok(core.findOption(data, 'day', 'a').removed);
  assert.equal(core.findOption(data, 'day', 'b'), null);
  while (core.removeOption(data, 'day', core.activeOptions(data, 'day')[0].id));
  assert.equal(core.activeOptions(data, 'day').length, 2);
});

test('deleting a habit erases its answers', () => {
  const data = fresh();
  data.habits.push({ id: 'gym', name: 'Gym' });
  core.setHabit(data, '2027-01-01', 'gym', 'done');
  core.deleteHabit(data, 'gym');
  assert.deepEqual(data.days['2027-01-01'].habits, {});
});

test('reminder is due only after its time on an unrated day', () => {
  const data = fresh();
  assert.equal(core.reminderDue(data, new Date(2027, 0, 1, 20, 59)), false);
  assert.equal(core.reminderDue(data, new Date(2027, 0, 1, 21)), true);
  core.setDay(data, '2027-01-01', '3');
  assert.equal(core.reminderDue(data, new Date(2027, 0, 1, 22)), false);
  assert.equal(core.toKey(core.nextReminder(new Date(2027, 0, 1, 21), '21:00')), '2027-01-02');
});

test('backups round-trip and bad files are refused', () => {
  const data = fresh();
  data.habits.push({ id: 'gym', name: 'Gym' });
  core.setDay(data, '2027-01-01', '4');
  core.setHabit(data, '2027-01-01', 'gym', 'done');
  assert.deepEqual(core.parseBackup(JSON.stringify(data)), data);
  for (const bad of ['', 'null', '[]', '{}', '{"version":1,"days":{},"habits":[],"scale":{"day":[],"habit":[]}}']) assert.equal(core.parseBackup(bad), null);
  const odd = structuredClone(data);
  odd.days['2027-02-31'] = { day: '4' };
  odd.days['2027-01-02'] = { day: 'nope' };
  const clean = core.parseBackup(JSON.stringify(odd));
  assert.equal(clean.days['2027-02-31'], undefined);
  assert.equal(clean.days['2027-01-02'].day, undefined);
});

test('only Google web app addresses are accepted', () => {
  assert.ok(core.isScriptUrl('https://script.google.com/macros/s/AKfy_c-b/exec'));
  assert.ok(core.isScriptUrl('https://script.google.com/a/macros/school.edu/s/AKfy/exec'));
  assert.ok(!core.isScriptUrl('https://script.google.com/macros/s/AKfy/dev'));
  assert.ok(!core.isScriptUrl('https://evil.com/https://script.google.com/macros/s/A/exec'));
});
