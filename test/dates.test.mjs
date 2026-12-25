// The days a rule falls on.
import test from 'node:test';
import assert from 'node:assert/strict';
import { datesOf, sayRule, slotOf } from '../src/dates.mjs';

const at = (y, m, d, h = 0, min = 0) => new Date(y, m - 1, d, h, min).getTime();
const rule = (more = {}) => ({ id: 'r1', days: [2], dates: [], time: '19:00', every: 1, from: '2026-12-24', ...more });
const list = (r, a, b) => datesOf(r, a, b).map((ms) => { const d = new Date(ms); return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()} ${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`; });

test('every Tuesday, over the end of the year', () => {
  assert.deepEqual(list(rule(), at(2026, 12, 24), at(2027, 1, 13)), ['2026-12-29 19:00', '2027-1-5 19:00', '2027-1-12 19:00']);
  // The moment itself counts, what is before it does not.
  assert.deepEqual(list(rule(), at(2026, 12, 29, 19, 0), at(2026, 12, 30)), ['2026-12-29 19:00']);
  assert.deepEqual(list(rule(), at(2026, 12, 29, 19, 1), at(2026, 12, 30)), []);
});
test('never before the day it was made, and every second week over New Year', () => {
  assert.deepEqual(list(rule({ from: '2026-12-30' }), at(2026, 12, 1), at(2027, 1, 6)), ['2027-1-5 19:00']);
  assert.deepEqual(list(rule({ every: 2, days: [2, 5] }), at(2026, 12, 24), at(2027, 1, 23)), ['2026-12-25 19:00', '2027-1-5 19:00', '2027-1-8 19:00', '2027-1-19 19:00', '2027-1-22 19:00']);
});
test('days of the month; what a month does not have is its last day, once', () => {
  assert.deepEqual(list(rule({ days: [], dates: [15, 29, 31], time: '08:05', from: '2027-01-01' }), at(2027, 2, 1), at(2027, 4, 1)), ['2027-2-15 8:05', '2027-2-28 8:05', '2027-3-15 8:05', '2027-3-29 8:05', '2027-3-31 8:05']);
  assert.deepEqual(list(rule({ days: [], dates: [29], from: '2027-01-01' }), at(2028, 2, 1), at(2028, 3, 1)), ['2028-2-29 19:00']);
});
test('a day is known by its date, whatever the hour becomes', () => {
  const [ms] = datesOf(rule(), at(2026, 12, 24), at(2027, 1, 1));
  assert.equal(slotOf(rule(), ms), 'r1:2026-12-29');
  assert.equal(slotOf(rule({ time: '08:00' }), ms - 5 * 3_600_000), 'r1:2026-12-29');
});
test('in words', () => {
  assert.equal(sayRule(rule()), 'Her salı 19:00');
  assert.equal(sayRule(rule({ days: [5, 2, 7] })), 'Her salı, cuma ve pazar 19:00');
  assert.equal(sayRule(rule({ days: [1, 2, 3, 4, 5] })), 'Hafta içi her gün 19:00');
  assert.equal(sayRule(rule({ days: [1, 2, 3, 4, 5, 6, 7] })), 'Her gün 19:00');
  assert.equal(sayRule(rule({ every: 2 })), 'İki haftada bir salı 19:00');
  assert.equal(sayRule(rule({ every: 3, days: [2, 4] })), '3 haftada bir salı ve perşembe 19:00');
  assert.equal(sayRule(rule({ days: [], dates: [15, 1] })), 'Her ayın 1. ve 15. günü 19:00');
});
