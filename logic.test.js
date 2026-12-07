'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const L = require('./logic.js');

test('the two-day rotation covers four different main lifts over two weeks', () => {
  assert.deepEqual(L.ORDER, ['squat', 'bench', 'dead', 'press']);
  assert.deepEqual(L.ORDER.map((_, index) => L.calendarWeek(1, index)), [1, 1, 2, 2]);
  assert.deepEqual(L.ORDER.map((_, index) => L.calendarWeek(3, index)), [5, 5, 6, 6]);
});

test('5s PRO has five repetitions at every percentage and no PR set', () => {
  const expected = [[.65, .75, .85], [.7, .8, .9], [.75, .85, .95]];
  expected.forEach((pcts, index) => {
    const plan = L.scheme(index + 1);
    assert.deepEqual(plan.pcts, pcts);
    assert.deepEqual(plan.reps, [5, 5, 5]);
    assert.equal(plan.deload, false);
    assert.ok(L.mainSets(index + 1, 100).every(row => row.reps === 5 && row.pr === false));
  });
});

test('every regular session has two preparation, three main and five FSL sets', () => {
  for (const lift of L.ORDER) for (const wave of [1, 2, 3]) {
    const rows = L.blocks(lift, wave, L.LIFTS[lift].defaultTM);
    assert.equal(rows.length, 10);
    assert.equal(new Set(rows.map(row => row.id)).size, 10);
    assert.equal(rows.filter(row => row.stage === 'warm').length, 2);
    assert.equal(rows.filter(row => row.stage === 'main').length, 3);
    assert.equal(rows.filter(row => row.stage === 'fsl').length, 5);
    assert.ok(rows.every(row => row.reps === 5 && !row.pr));
  }
});

test('alternating assistance gives exactly five distinct set positions per movement', () => {
  const rows = L.blocks('squat', 1, 127.5);
  assert.deepEqual(rows.map(row => row.assistSlot), ['a', 'b', 'a', 'b', 'a', 'b', 'a', 'b', 'a', 'b']);
  for (const slot of ['a', 'b']) assert.deepEqual(rows.filter(row => row.assistSlot === slot).map(row => row.assistIndex), [0, 1, 2, 3, 4]);
});

test('FSL is five by five for upper and lower body and uses the first main load', () => {
  for (const lift of L.ORDER) for (const wave of [1, 2, 3]) {
    const tm = L.LIFTS[lift].defaultTM;
    const first = L.mainSets(wave, tm)[0];
    const fsl = L.fslSets(wave, tm);
    assert.equal(fsl.length, 5);
    assert.ok(fsl.every(row => row.kg === first.kg && row.pct === first.pct && row.reps === 5));
  }
});

test('warmup and main load rounding matches 2.5kg plates, including half steps', () => {
  assert.equal(L.roundLoad(81.25), 82.5);
  assert.equal(L.roundLoad(127.5 * .9), 115);
  assert.equal(L.roundLoad(-10), 0);
  assert.equal(L.roundLoad(NaN), 0);
  assert.deepEqual(L.warmup(127.5).map(row => row.kg), [50, 65]);
  assert.deepEqual(L.mainSets(1, 82.5).map(row => row.kg), [52.5, 62.5, 70]);
  assert.ok(L.warmup(20).every(row => row.kg >= 20));
});

test('default rests are explicit app settings and no separate Joker block exists', () => {
  const rows = L.blocks('bench', 2, 82.5);
  assert.ok(rows.filter(row => row.stage === 'warm').every(row => row.rest === 60));
  assert.ok(rows.filter(row => row.stage !== 'warm').every(row => row.rest === 180));
  assert.ok(rows.every(row => !row.id.includes('joker')));
  assert.equal(typeof L.IMPLEMENTATION_NOTES.rest, 'string');
});

test('squat and deadlift permit push and pull assistance, upper days two lower movements', () => {
  for (const lift of ['squat', 'dead']) {
    assert.ok(L.optionsFor(lift, 'a').every(exercise => exercise.category === 'push'));
    assert.ok(L.optionsFor(lift, 'b').every(exercise => exercise.category === 'pull'));
  }
  for (const lift of ['bench', 'press']) for (const slot of ['a', 'b']) {
    assert.ok(L.optionsFor(lift, slot).every(exercise => exercise.category === 'lower'));
  }
  for (const lift of L.ORDER) for (const slot of ['a', 'b']) {
    assert.ok(L.optionsFor(lift, slot).some(exercise => exercise.id === L.defaultExercises(lift)[slot]));
  }
  assert.deepEqual(L.optionsFor('unknown', 'a'), []);
  assert.deepEqual(L.optionsFor('squat', 'c'), []);
  assert.deepEqual(L.blocks('unknown', 1, 100), []);
});

test('bodyweight, one-dumbbell, per-hand and unilateral units are unambiguous', () => {
  assert.equal(L.exerciseById('pullup').bodyweight, true);
  assert.equal(L.exerciseById('goblet-squat').weightLabel, '덤벨 한 개 kg');
  assert.equal(L.exerciseById('db-rdl').weightLabel, '덤벨 한 손당 kg');
  assert.equal(L.exerciseById('db-row').unilateral, true);
  assert.equal(L.exerciseById('split-squat').unilateral, true);
  assert.equal(new Set(L.EXERCISES.map(exercise => exercise.id)).size, L.EXERCISES.length);
});

test('four consecutive sessions advance one wave and twelve start the next cycle', () => {
  let position = { cycle: 1, wave: 1, liftIndex: 0 };
  const visits = [];
  for (let i = 0; i < 12; i++) {
    visits.push(`${position.wave}:${L.ORDER[position.liftIndex]}`);
    position = L.nextPosition(position, false);
    if (i === 3) assert.deepEqual(position, { cycle: 1, wave: 2, liftIndex: 0, newCycle: false });
  }
  assert.equal(new Set(visits).size, 12);
  assert.deepEqual(position, { cycle: 2, wave: 1, liftIndex: 0, newCycle: true });
});

test('optional deload adds one four-session wave without FSL or assistance', () => {
  const afterThirdWave = L.nextPosition({ cycle: 2, wave: 3, liftIndex: 3 }, true);
  assert.deepEqual(afterThirdWave, { cycle: 2, wave: 4, liftIndex: 0, newCycle: false });
  assert.equal(L.calendarWeek(4, 3), 8);
  for (const lift of L.ORDER) {
    const rows = L.blocks(lift, 4, 100);
    assert.deepEqual(rows.map(row => row.kg), [40, 50, 60]);
    assert.equal(rows.length, 3);
    assert.ok(rows.every(row => row.assistSlot === null && row.assistIndex === null));
    assert.deepEqual(L.fslSets(4, 100), []);
  }
  assert.deepEqual(L.nextPosition({ cycle: 2, wave: 4, liftIndex: 3 }, true), { cycle: 3, wave: 1, liftIndex: 0, newCycle: true });
});

test('returned plans and defaults cannot mutate the next generated plan', () => {
  const first = L.scheme(1);
  first.pcts[0] = 0;
  first.reps[0] = 999;
  assert.equal(L.scheme(1).pcts[0], .65);
  assert.equal(L.scheme(1).reps[0], 5);
  const defaults = L.defaultExercises('squat');
  defaults.a = 'dips';
  assert.equal(L.defaultExercises('squat').a, 'incline-pushup');
});
