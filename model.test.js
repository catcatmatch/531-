'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const M = require('./model.js');
const L = require('./logic.js');
const fresh = () => M.migrateState(null);
const begin = (state, now = 1000) => { const session = M.getSession(state, true); M.startSession(state, session, now); return session; };
const finish = (state, now = 2000) => { const session = begin(state, now - 500); return M.finishSession(state, now, session.key); };

test('fresh state keeps explicit TM review and independent five-set records', () => {
  const state = fresh(), other = fresh();
  assert.equal(state.tm.press, 65);
  assert.equal(state.tmReviewed, false);
  assert.equal(state.settings.autoTM, false);
  assert.equal(state.settings.deload, false);
  const session = M.getSession(state, true);
  assert.deepEqual(session.assistance.a.sets, Array(5).fill(null));
  session.assistance.a.drafts[0].reps = '4';
  assert.equal(session.assistance.a.drafts[1].reps, '');
  assert.equal(other.sessions[session.key], undefined);
  assert.equal(M.DEFAULT.sessions[session.key], undefined);
});

test('twelve sequential workouts cover all four lifts in three waves over six planned weeks', () => {
  const state = fresh(), observed = [];
  for (let i = 0; i < 12; i++) {
    const s = begin(state, i * 1000);
    observed.push([s.lift, s.wave, L.calendarWeek(s.wave, s.liftIndex)]);
    assert.equal(M.finishSession(state, i * 1000 + 500, s.key).advanced, true);
  }
  assert.deepEqual(observed.slice(0, 4), [['squat', 1, 1], ['bench', 1, 1], ['dead', 1, 2], ['press', 1, 2]]);
  assert.deepEqual(observed.slice(-4), [['squat', 3, 5], ['bench', 3, 5], ['dead', 3, 6], ['press', 3, 6]]);
  assert.deepEqual([state.cycle, state.wave, state.liftIndex], [2, 1, 0]);
  assert.equal(state.history.length, 12);
  assert.equal(state.tm.squat, 127.5);
});

test('optional deload adds four workouts and auto TM changes exactly at rollover', () => {
  const state = fresh(); state.settings.deload = true; state.settings.autoTM = true;
  for (let i = 0; i < 12; i++) finish(state, i * 1000 + 1000);
  assert.deepEqual([state.cycle, state.wave, state.liftIndex], [1, 4, 0]);
  assert.equal(state.tm.squat, 127.5);
  for (let i = 0; i < 4; i++) {
    const s = begin(state, 13000 + i * 1000);
    assert.equal(L.blocks(s.lift, s.wave, s.tm[s.lift]).length, 3);
    M.finishSession(state, 13500 + i * 1000, s.key);
  }
  assert.deepEqual(state.tm, { squat: 132.5, bench: 85, dead: 140, press: 67.5 });
  assert.deepEqual([state.cycle, state.wave, state.liftIndex], [2, 1, 0]);
  assert.equal(state.history.length, 16);
});

test('completion is idempotent for a stale button and never advances a blank next workout', () => {
  const state = fresh(), s = begin(state);
  M.finishSession(state, 2000, s.key);
  assert.equal(M.finishSession(state, 2001, s.key).reason, 'stale-session');
  assert.equal(M.finishSession(state, 2002).reason, 'not-started');
  M.getSession(state, true);
  assert.equal(M.finishSession(state, 2003).reason, 'not-started');
  assert.equal(state.liftIndex, 1);
  assert.equal(state.history.length, 1);
});

test('session snapshots preserve TM and selected exercises while future workouts use updated settings', () => {
  const state = fresh(), s = begin(state);
  state.tm.squat = 135;
  assert.equal(s.tm.squat, 127.5);
  assert.equal(M.setAssistanceChoice(state, s, 'b', 'pullup'), true);
  assert.equal(s.choices.b, 'pullup');
  assert.equal(state.assistanceSelections.squat.b, 'pullup');
  assert.equal(M.recordAssistanceSet(state, s, 'b', 0, { reps: 1, kg: '' }, 1500), true);
  assert.equal(M.setAssistanceChoice(state, s, 'b', 'inverted-row'), false);
  assert.equal(M.setAssistanceChoice(state, s, 'a', 'db-rdl'), false);
  assert.equal(M.setAssistanceChoice(state, s, 'b', '__proto__'), false);
});

test('drafts are retained without promoting them to performed repetitions', () => {
  const state = fresh(), s = begin(state);
  assert.equal(M.setAssistanceDraft(state, s, 'b', 2, { reps: '0', kg: '' }), true);
  assert.equal(M.setAssistanceDraft(state, s, 'b', 3, { reps: '4', kg: '' }), true);
  assert.deepEqual(M.lastAssistanceSets(state, 'inverted-row'), Array(5).fill(null));
  M.finishSession(state, 2000, s.key);
  assert.deepEqual(state.history[0].assistance.b.sets, Array(5).fill(null));
  assert.equal(state.history[0].assistance.b.drafts[2].reps, '0');
});

test('assistance saves latest per-set values immediately, including zero, across lift days', () => {
  const state = fresh(), first = begin(state);
  assert.equal(M.recordAssistanceSet(state, first, 'b', 0, { reps: 4, kg: '' }, 1100), true);
  assert.equal(M.recordAssistanceSet(state, first, 'b', 1, { reps: 3, kg: '' }, 1200), true);
  assert.deepEqual(M.lastAssistanceSets(state, 'inverted-row').slice(0, 2), [{ reps: 4, kg: null }, { reps: 3, kg: null }]);
  M.finishSession(state, 1500, first.key); finish(state, 2000);
  const next = begin(state, 3000);
  assert.equal(next.lift, 'dead');
  assert.deepEqual(M.assistReference(state, next, 'b').slice(0, 2), [{ reps: 4, kg: null }, { reps: 3, kg: null }]);
  assert.equal(M.recordAssistanceSet(state, next, 'b', 0, { reps: 0, kg: '' }, 3100), true);
  assert.deepEqual(M.lastAssistanceSets(state, 'inverted-row').slice(0, 3), [{ reps: 0, kg: null }, { reps: 3, kg: null }, null]);
  assert.deepEqual(M.assistReference(state, next, 'b').slice(0, 2), [{ reps: 4, kg: null }, { reps: 3, kg: null }]);
  assert.equal(next.assistance.b.drafts[1].reps, '');
});

test('weighted exercises require an explicit weight and preserve its unit value without doubling it', () => {
  const state = fresh(); state.liftIndex = 1; const s = begin(state);
  assert.equal(M.recordAssistanceSet(state, s, 'a', 0, { reps: 10, kg: '' }), false);
  assert.equal(M.recordAssistanceSet(state, s, 'a', 0, { reps: 10, kg: 0 }, 1100), true);
  assert.equal(M.recordAssistanceSet(state, s, 'b', 0, { reps: 10, kg: 15 }, 1200), true);
  assert.deepEqual(M.lastAssistanceSets(state, 'db-rdl')[0], { reps: 10, kg: 15 });
  assert.equal(M.recordAssistanceSet(state, s, 'b', 5, { reps: 10, kg: 15 }), false);
  assert.equal(M.recordAssistanceSet(state, s, 'b', -1, { reps: 10, kg: 15 }), false);
  assert.equal(M.recordAssistanceSet(state, s, 'b', 1, { reps: '', kg: 15 }), false);
  assert.equal(M.recordAssistanceSet(state, s, 'b', 1, { reps: -1, kg: 15 }), false);
  assert.equal(M.recordAssistanceSet(state, s, 'b', 1, { reps: 1.5, kg: 15 }), false);
  assert.equal(M.recordAssistanceSet(state, s, 'b', 1, { reps: 10, kg: -1 }), false);
});

test('previous references freeze on first input and completed workouts reject modifications', () => {
  const state = fresh(), s = begin(state);
  M.setAssistanceDraft(state, s, 'b', 0, { reps: '2', kg: '' });
  assert.deepEqual(s.assistance.b.previous, Array(5).fill(null));
  state.history.push({ key: 'other', assistance: { b: { exercise: 'inverted-row', sets: [{ reps: 9, kg: null, recordedAt: 1500 }] } } });
  assert.deepEqual(M.assistReference(state, s, 'b'), Array(5).fill(null));
  M.recordAssistanceSet(state, s, 'b', 0, { reps: 2, kg: '' }, 1700);
  M.finishSession(state, 2000, s.key);
  assert.equal(M.setAssistanceDraft(state, s, 'b', 0, { reps: '4', kg: '' }), false);
  assert.equal(M.recordAssistanceSet(state, s, 'b', 0, { reps: 4, kg: '' }), false);
});

test('JSON round trips preserve blank slots, zero, drafts, previous references and rest timer timestamps', () => {
  const state = fresh(), s = begin(state);
  M.recordAssistanceSet(state, s, 'b', 2, { reps: 0, kg: '' }, 1100);
  M.setAssistanceDraft(state, s, 'b', 4, { reps: '3', kg: '' });
  state.timer = { kind: 'rest', running: true, endAt: 61000, label: '휴식', durationMs: 60000, remainingMs: 60000, finished: false, alerted: false, phases: null };
  const restored = M.migrateState(JSON.parse(JSON.stringify(state))), again = M.getSession(restored);
  assert.deepEqual(again.assistance.b.sets, [null, null, { reps: 0, kg: null, recordedAt: 1100 }, null, null]);
  assert.equal(again.assistance.b.drafts[4].reps, '3');
  assert.equal(again.assistance.b.drafts[0].reps, '');
  assert.deepEqual(restored.timer, state.timer);
  assert.equal(M.sessionDuration(again, 2500), 1500);
});

test('elapsed time uses timestamps and starting another session pauses the previous timer', () => {
  const state = fresh(), first = begin(state, 1000);
  assert.equal(M.sessionDuration(first, 4500), 3500);
  M.pauseSession(first, 5000);
  assert.equal(M.sessionDuration(first, 9000), 4000);
  M.startSession(state, first, 10000);
  state.liftIndex = 1;
  const second = begin(state, 12000);
  assert.equal(first.elapsedMs, 6000);
  assert.equal(first.runningSince, null);
  assert.equal(M.sessionDuration(second, 13000), 1000);
});

test('legacy import retains original full data and every TM but starts independent Krypteia progress', () => {
  const old = { version: 6, mode: '351', cycle: 8, week: 2, tm: { squat: 127.5, bench: 82.5, dead: 135, press: 65 },
    settings: { extra: 'keep' }, timer: { running: true }, sessions: {}, history: [{ key: 'old-1', timestamp: 100, pullupSets: [4, 3, 2, 1, 1, 1, 1] }] };
  const before = JSON.stringify(old), state = M.importLegacy(old);
  assert.equal(JSON.stringify(state.legacy), before);
  assert.equal(JSON.stringify(old), before);
  assert.equal(state.tm.press, 65);
  assert.equal(state.tmReviewed, false);
  assert.deepEqual([state.cycle, state.wave, state.liftIndex], [1, 1, 0]);
  assert.deepEqual(state.history, []);
  assert.deepEqual(state.sessions, {});
  assert.equal(state.timer, null);
  assert.deepEqual(M.lastAssistanceSets(state, 'pullup').map(set => set?.reps), [4, 3, 2, 1, 1]);
  assert.deepEqual(M.lastAssistanceSets(state, 'inverted-row'), Array(5).fill(null));
  const roundtrip = M.migrateState(JSON.parse(JSON.stringify(state)));
  assert.equal(JSON.stringify(roundtrip.legacy), before);
});

test('legacy five-set drafts do not become performed records and newer low reps supersede older highs', () => {
  const old = { version: 6, tm: fresh().tm, sessions: {
    active: { key: 'active', pullupFormat: 'five-sets-v1', pullupSets: [0, null, 1, null, null],
      pullupRecordedAt: [200, null, 300, null, null], pullupDrafts: ['0', '8', '1', '', ''] }
  }, history: [{ key: 'old', timestamp: 100, pullupSets: [5, 4, 3] }] };
  const state = M.importLegacy(old);
  assert.deepEqual(M.lastAssistanceSets(state, 'pullup').map(set => set?.reps ?? null), [0, 4, 1, null, null]);
});

test('per-set timestamps determine the latest value; session data wins over duplicated history', () => {
  const state = fresh(), s = begin(state);
  M.recordAssistanceSet(state, s, 'b', 0, { reps: 8, kg: '' }, 2000);
  state.history.push({ ...M.clone(s), completedAt: 9000, timestamp: 9000 });
  M.recordAssistanceSet(state, s, 'b', 0, { reps: 2, kg: '' }, 3000);
  assert.deepEqual(M.lastAssistanceSets(state, 'inverted-row')[0], { reps: 2, kg: null });
});

test('invalid backup shapes reject instead of silently resetting a valid record', () => {
  for (const bad of [{}, [], { ...fresh(), tm: [] }, { ...fresh(), sessions: [] }, { ...fresh(), history: [null] },
    { ...fresh(), program: 'other' }, { ...fresh(), liftIndex: 4 }, { ...fresh(), wave: 0 }, { ...fresh(), tm: { ...fresh().tm, press: 'oops' } }]) {
    assert.equal(M.validState(bad), false);
    assert.throws(() => M.migrateState(bad), TypeError);
  }
  assert.throws(() => M.importLegacy({ tm: fresh().tm, sessions: [], history: [] }), TypeError);
  assert.equal(M.validLegacy(fresh()), false);
  const state = fresh(), session = begin(state);
  assert.equal(M.validState(state), true);
  const missingRows = M.clone(state);
  missingRows.sessions[session.key].assistance.b.sets = 'not an array';
  assert.equal(M.validState(missingRows), false);
  assert.throws(() => M.migrateState(missingRows), TypeError);
  const badEntry = M.clone(state);
  badEntry.sessions[session.key].assistance.b.sets[0] = { reps: 'oops', kg: null, recordedAt: 1000 };
  assert.equal(M.validState(badEntry), false);
  assert.throws(() => M.migrateState(badEntry), TypeError);
});

test('summary reports confirmed barbell values and does not mistake a draft for completion', () => {
  const state = fresh(), s = begin(state);
  s.barbell.main2 = { reps: 5, done: false };
  assert.match(M.summaryFor(s).last, /미기록/);
  s.barbell.main2.done = true;
  assert.match(M.summaryFor(s).last, /5회/);
});

test('timer imports retain real rest and tabata states and reject malformed runtime fields', () => {
  const rest = { kind: 'rest', label: '휴식', durationMs: 60000, remainingMs: 60000, endAt: 61000,
    running: true, finished: false, alerted: false, phases: null };
  const tabata = { ...rest, kind: 'tabata', label: '타바타', durationMs: 35000, remainingMs: 35000, endAt: 36000,
    phases: [{ name: '준비', seconds: 5 }, { name: '운동', seconds: 20 }, { name: '휴식', seconds: 10, kind: 'rest' }] };
  for (const timer of [null, rest, tabata, { ...rest, running: false, finished: true, alerted: true, remainingMs: 0 }]) {
    const state = fresh(); state.timer = timer;
    assert.equal(M.validState(state), true);
    assert.deepEqual(M.migrateState(JSON.parse(JSON.stringify(state))).timer, timer);
  }
  const invalid = [
    {}, { ...rest, kind: 'other' }, { ...rest, label: 7 }, { ...rest, endAt: 'bad' },
    { ...rest, endAt: '61000' }, { ...rest, endAt: Infinity }, { ...rest, durationMs: NaN },
    { ...rest, durationMs: 0 }, { ...rest, remainingMs: -1 }, { ...rest, running: 'true' },
    { ...rest, finished: 0 }, { ...rest, alerted: null }, { ...rest, phases: 'bad' },
    { ...tabata, phases: 'bad' }, { ...tabata, phases: null }, { ...tabata, phases: [] },
    { ...tabata, phases: [null] }, { ...tabata, phases: [{ name: '운동', seconds: '20' }] },
    { ...tabata, phases: [{ name: '휴식', seconds: 0 }] }, { ...tabata, phases: [{ name: {}, seconds: 20 }] },
    { ...tabata, phases: [{ name: '운동', seconds: 20, kind: 'unexpected' }] }
  ];
  for (const timer of invalid) {
    const state = fresh(); state.timer = timer;
    assert.equal(M.validState(state), false);
    assert.throws(() => M.migrateState(state), TypeError);
  }
});

test('upper-day assistance remains distinct in selections, session imports and choice changes', () => {
  const preferences = fresh();
  preferences.assistanceSelections.bench = { a: 'db-rdl', b: 'db-rdl' };
  const restored = M.migrateState(preferences);
  assert.deepEqual(restored.assistanceSelections.bench, { a: 'db-rdl', b: 'goblet-squat' });
  restored.liftIndex = 1;
  const session = begin(restored);
  assert.equal(M.setAssistanceChoice(restored, session, 'b', 'db-rdl'), false);
  assert.equal(session.choices.b, 'goblet-squat');
  assert.equal(M.validSession(session), true);
  const corrupted = M.clone(restored);
  const duplicate = corrupted.sessions[session.key];
  duplicate.choices.b = duplicate.choices.a;
  duplicate.assistance.b.exercise = duplicate.choices.a;
  assert.equal(M.validSession(duplicate), false);
  assert.equal(M.validState(corrupted), false);
  assert.throws(() => M.migrateState(corrupted), TypeError);
});
