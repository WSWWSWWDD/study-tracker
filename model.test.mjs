import test from 'node:test';
import assert from 'node:assert/strict';
import { HOUR, emptyState, weekBounds, duration, totals, transition, validState } from './public/model.mjs';

test('pause, reload, resume and finish preserve elapsed time without counting pauses', () => {
  let state = transition(emptyState(), { type: 'start', kind: 'act' }, 1_000, 'session-1');
  state = JSON.parse(JSON.stringify(state));
  assert.equal(duration(state.active, 61_000), 60_000);
  state = transition(state, { type: 'pause' }, 61_000);
  assert.equal(duration(state.active, 100_000), 60_000);
  state = transition(state, { type: 'resume' }, 120_000);
  state = transition(state, { type: 'finish' }, 180_000);
  assert.equal(state.active, null);
  assert.equal(duration(state.sessions[0]), 120_000);
  assert.ok(validState(state));
});

test('ACT time counts once toward both weekly goals and General only toward total', () => {
  const now = +new Date(2026, 11, 9, 12);
  const state = { version: 1, active: null, sessions: [
    { id: 'act', kind: 'act', segments: [[now - 3 * HOUR, now - HOUR]] },
    { id: 'general', kind: 'general', segments: [[now - HOUR, now]] }
  ] };
  assert.deepEqual(totals(state, now), { total: 3 * HOUR, act: 2 * HOUR });
});

test('running sessions crossing Monday are split into the correct weeks', () => {
  const monday = +new Date(2026, 11, 7, 0);
  const state = transition(emptyState(), { type: 'start', kind: 'act' }, monday - HOUR, 'overnight');
  assert.deepEqual(totals(state, monday + HOUR), { total: HOUR, act: HOUR });
  assert.deepEqual(totals(state, monday + HOUR, weekBounds(monday, -1)), { total: HOUR, act: HOUR });
});

test('weeks run Monday through Sunday using local midnight, including Sunday', () => {
  const sunday = +new Date(2026, 11, 13, 23, 59);
  const [start, end] = weekBounds(sunday);
  assert.equal(start, +new Date(2026, 11, 7));
  assert.equal(end, +new Date(2026, 11, 14));
  assert.equal(weekBounds(end)[0], end);
});

test('a new week excludes old sessions without deleting history', () => {
  const monday = +new Date(2026, 11, 7);
  let state = transition(emptyState(), { type: 'start', kind: 'general' }, monday - HOUR, 'old');
  state = transition(state, { type: 'finish' }, monday);
  assert.deepEqual(totals(state, monday), { total: 0, act: 0 });
  assert.equal(state.sessions.length, 1);
  assert.equal(totals(state, monday, weekBounds(monday, -1)).total, HOUR);
});

test('deleting ACT time updates both totals; double-start never overwrites an active session', () => {
  const now = +new Date(2026, 11, 9, 12);
  let state = transition(emptyState(), { type: 'start', kind: 'act' }, now - HOUR, 'keep');
  state = transition(state, { type: 'start', kind: 'general' }, now, 'ignore');
  assert.equal(state.active.id, 'keep');
  state = transition(state, { type: 'finish' }, now);
  state = transition(state, { type: 'delete', id: 'keep' }, now);
  assert.deepEqual(totals(state, now), { total: 0, act: 0 });
});

test('malformed saved data is rejected instead of silently overwriting it', () => {
  assert.equal(validState(null), false);
  assert.equal(validState({ version: 1, sessions: [], active: { id: 'a', kind: 'act', segments: [[20, 10]], runningSince: null } }), false);
  assert.equal(validState({ version: 1, sessions: [], active: { id: 'a', kind: 'act', segments: [], runningSince: 'bad' } }), false);
  assert.equal(validState(emptyState()), true);
});

test('cross-day paused gaps are never attributed to either day', () => {
  const midnight = +new Date(2026, 11, 10);
  const session = { id: 'a', kind: 'act', segments: [[midnight - HOUR, midnight - HOUR / 2], [midnight + HOUR / 2, midnight + HOUR]] };
  assert.equal(duration(session, midnight + HOUR, [midnight - 24 * HOUR, midnight]), HOUR / 2);
  assert.equal(duration(session, midnight + HOUR, [midnight, midnight + 24 * HOUR]), HOUR / 2);
});
