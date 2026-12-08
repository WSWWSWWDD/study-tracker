import test from 'node:test';
import assert from 'node:assert/strict';
import { HOUR, emptyState, weekBounds, duration, journalEntry, totals, transition, validState, awayToConfirm, resizeSegments, manualSegment } from './public/model.mjs';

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

test('switching a running timer saves the previous category and starts the next without overlap', () => {
  const now = +new Date(2026, 11, 9, 12);
  let state = transition(emptyState(), { type: 'start', kind: 'general' }, now - 3 * HOUR, 'general');
  state = transition(state, { type: 'switch', kind: 'act' }, now, 'act');
  assert.deepEqual(state.sessions, [{ id: 'general', kind: 'general', segments: [[now - 3 * HOUR, now]] }]);
  assert.deepEqual(state.active, { id: 'act', kind: 'act', segments: [], runningSince: now });
  assert.deepEqual(transition(state, { type: 'switch', kind: 'act' }, now + HOUR, 'unused'), state);
  assert.deepEqual(totals(state, now + 3 * HOUR), { total: 6 * HOUR, act: 3 * HOUR });
});

test('switching while paused keeps the next category paused and never saves empty sessions', () => {
  const now = +new Date(2026, 11, 9, 12);
  let state = transition(emptyState(), { type: 'start', kind: 'act' }, now - 2 * HOUR, 'act');
  state = transition(state, { type: 'pause' }, now - HOUR);
  state = transition(state, { type: 'switch', kind: 'general' }, now, 'general');
  assert.equal(state.active.kind, 'general');
  assert.equal(state.active.runningSince, null);
  assert.deepEqual(totals(state, now + HOUR), { total: HOUR, act: HOUR });
  state = transition(state, { type: 'switch', kind: 'act' }, now + HOUR, 'next-act');
  assert.ok(validState(state));
  assert.deepEqual(state.sessions.map(session => session.id), ['act']);
});

test('journal entries report the start and elapsed time within the selected week', () => {
  const monday = +new Date(2026, 11, 7);
  const session = { id: 'act', kind: 'act', segments: [
    [monday - HOUR, monday + HOUR],
    [monday + 2 * HOUR, monday + 3 * HOUR]
  ] };
  assert.deepEqual(journalEntry(session, weekBounds(monday, -1)), { session, start: monday - HOUR, elapsed: HOUR });
  assert.deepEqual(journalEntry(session, weekBounds(monday)), { session, start: monday, elapsed: 2 * HOUR });
  assert.equal(journalEntry(session, weekBounds(monday, 1)), null);
});

test('a timer left running while the app was closed can be stopped at the moment the student left', () => {
  const start = +new Date(2026, 11, 8, 20);
  const left = start + 45 * 60_000, back = left + 14 * HOUR;
  let state = transition(emptyState(), { type: 'start', kind: 'act' }, start, 'forgotten');
  assert.equal(awayToConfirm(state, left, back), 14 * HOUR);
  assert.equal(awayToConfirm(state, left, left + 20 * 60_000), 0);
  assert.equal(awayToConfirm(transition(state, { type: 'pause' }, left), left, back), 0);
  assert.equal(awayToConfirm(state, start - HOUR, back), 0);
  state = transition(state, { type: 'pause', at: left }, back);
  assert.equal(duration(state.active, back), 45 * 60_000);
  assert.equal(totals(state, back).act, 45 * 60_000);
  state = transition(state, { type: 'finish' }, back + HOUR);
  assert.equal(duration(state.sessions[0]), 45 * 60_000);
});

test('stopping at an earlier moment never ends before the timer started or after now', () => {
  const now = +new Date(2026, 11, 9, 12);
  const state = transition(emptyState(), { type: 'start', kind: 'general' }, now - HOUR, 'a');
  assert.equal(duration(transition(state, { type: 'pause', at: now - 2 * HOUR }, now).active, now), 0);
  assert.equal(duration(transition(state, { type: 'finish', at: now + HOUR }, now).sessions[0]), HOUR);
});

test('runaway active timer can be trimmed and saved or discarded', () => {
  const now = +new Date(2026, 11, 9, 16);
  let state = transition(emptyState(), { type: 'start', kind: 'general' }, now - 4 * HOUR, 'runaway');
  const trimmed = transition(state, { type: 'finish', kind: 'act', durationMs: 45 * 60_000 }, now);
  assert.equal(trimmed.active, null);
  assert.equal(trimmed.sessions.length, 1);
  assert.equal(trimmed.sessions[0].kind, 'act');
  assert.equal(duration(trimmed.sessions[0]), 45 * 60_000);
  assert.equal(trimmed.sessions[0].segments[0][0], now - 4 * HOUR);
  assert.ok(validState(trimmed));

  const discarded = transition(state, { type: 'discard', id: 'runaway' }, now);
  assert.equal(discarded.active, null);
  assert.equal(discarded.sessions.length, 0);
  assert.ok(validState(discarded));

  assert.equal(transition(state, { type: 'discard', id: 'other-id' }, now).active.id, 'runaway');
  assert.equal(transition(state, { type: 'finish', id: 'other-id', durationMs: 30 * 60_000 }, now).active.id, 'runaway');
});

test('editing a finished session switches category, trims runaway time, and keeps order', () => {
  const now = +new Date(2026, 11, 9, 15);
  const state = {
    version: 1,
    active: null,
    sessions: [
      { id: 's1', kind: 'general', segments: [[now - 3 * HOUR, now - 2.5 * HOUR], [now - 2 * HOUR, now]] }
    ]
  };
  const edited = transition(state, { type: 'edit', id: 's1', kind: 'act', durationMs: 45 * 60_000 }, now);
  assert.equal(edited.sessions[0].kind, 'act');
  assert.equal(duration(edited.sessions[0]), 45 * 60_000);
  assert.deepEqual(edited.sessions[0].segments, [[now - 3 * HOUR, now - 2.5 * HOUR], [now - 2 * HOUR, now - 1.75 * HOUR]]);
  assert.deepEqual(totals(edited, now), { total: 45 * 60_000, act: 45 * 60_000 });
  assert.ok(validState(edited));

  const extended = transition(edited, { type: 'edit', id: 's1', durationMs: HOUR }, now);
  assert.equal(duration(extended.sessions[0]), HOUR);
  assert.ok(validState(extended));

  const subMinute = { version: 1, active: null, sessions: [{ id: 's2', kind: 'general', segments: [[now - 90_500, now]] }] };
  const reclassified = transition(subMinute, { type: 'edit', id: 's2', kind: 'act' }, now);
  assert.equal(reclassified.sessions[0].kind, 'act');
  assert.equal(duration(reclassified.sessions[0]), 90_500);
});

test('adding a manual session updates totals and keeps sessions sorted newest first', () => {
  const wed = +new Date(2026, 11, 9, 15);
  const tueSeg = manualSegment('2026-12-08', 90 * 60_000, wed);
  const wedSeg = manualSegment('2026-12-09', 30 * 60_000, wed);
  assert.ok(tueSeg && wedSeg);
  assert.equal(tueSeg[1] - tueSeg[0], 90 * 60_000);
  assert.equal(wedSeg[1] - wedSeg[0], 30 * 60_000);

  let state = transition(emptyState(), { type: 'add', kind: 'general', start: wedSeg[0], durationMs: 30 * 60_000 }, wed, 'wed');
  state = transition(state, { type: 'add', kind: 'act', start: tueSeg[0], durationMs: 90 * 60_000 }, wed, 'tue');
  assert.deepEqual(state.sessions.map(s => s.id), ['wed', 'tue']);
  assert.deepEqual(totals(state, wed), { total: 2 * HOUR, act: 90 * 60_000 });
  assert.ok(validState(state));

  assert.equal(manualSegment('2026-12-10', 30 * 60_000, wed), null);
  const earlyMorning = +new Date(2026, 11, 9, 0, 30);
  const earlySeg = manualSegment('2026-12-09', 2 * HOUR, earlyMorning);
  assert.ok(earlySeg && earlySeg[1] <= earlyMorning && earlySeg[1] - earlySeg[0] === 2 * HOUR);
});

test('resizeSegments trims from the end and handles empty/invalid inputs safely', () => {
  assert.deepEqual(resizeSegments([[0, 100], [200, 500]], 150), [[0, 100], [200, 250]]);
  assert.deepEqual(resizeSegments([], 100), []);
  assert.deepEqual(resizeSegments([[0, 100]], 0), []);
});
