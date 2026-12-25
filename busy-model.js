/* Busy-day bodyweight records. This store never reads or advances Awesome progress.
   Two rounds and a 60-second rest are app defaults, not a fixed K Boges prescription. */
(function (global) {
  'use strict';
  const VERSION = 1, PROGRAM = 'kboges-busy', MAX_ROUNDS = 3;
  const SLOTS = ['push', 'pull', 'legs'];
  const clone = value => JSON.parse(JSON.stringify(value));
  const object = value => !!value && typeof value === 'object' && !Array.isArray(value);
  const own = (value, key) => Object.prototype.hasOwnProperty.call(value, key);
  const numeric = value => typeof value === 'number' && Number.isFinite(value);
  const timestamp = value => numeric(value) && value >= 0;
  const nowValue = value => timestamp(value) ? value : Date.now();
  const count = value => (typeof value === 'number' || typeof value === 'string') && String(value).trim() !== '' &&
    Number.isSafeInteger(Number(value)) && Number(value) >= 0 && Number(value) <= 9999 ? Number(value) : null;
  const integer = (value, minimum, maximum) => typeof value === 'number' && Number.isSafeInteger(value) && value >= minimum && value <= maximum;
  const complete = session => session?.completedAt !== null && session?.completedAt !== undefined;
  const EXERCISES = [
    { id: 'incline-pushup', label: '높은 지지대 푸시업', slot: 'push' },
    { id: 'pushup', label: '푸시업', slot: 'push' },
    { id: 'knee-pushup', label: '무릎 푸시업', slot: 'push' },
    { id: 'inverted-row', label: '인버티드 로우', slot: 'pull' },
    { id: 'pullup', label: '풀업', slot: 'pull' },
    { id: 'chinup', label: '친업', slot: 'pull' },
    { id: 'squat', label: '맨몸 스쿼트', slot: 'legs' },
    { id: 'chair-squat', label: '의자 스쿼트', slot: 'legs' },
    { id: 'reverse-lunge', label: '리버스 런지', slot: 'legs', unilateral: true }
  ].map(exercise => Object.freeze({
    ...exercise, name: exercise.label, category: exercise.slot, bodyweight: true, weighted: false,
    unilateral: exercise.unilateral === true, repMultiplier: exercise.unilateral ? 2 : 1,
    countNote: exercise.unilateral ? '양쪽을 수행한 뒤 한쪽 횟수를 기록합니다.' : '실제로 수행한 횟수를 기록합니다.'
  }));
  Object.freeze(EXERCISES);
  const DEFAULT = {
    version: VERSION, program: PROGRAM,
    options: { rounds: 2, rest: 60, sound: true, vibrate: true },
    choices: { push: 'incline-pushup', pull: 'inverted-row', legs: 'squat' },
    current: null, history: [], seq: 1, timer: null
  };
  function defaultState() { return clone(DEFAULT); }
  function exerciseById(id) { return EXERCISES.find(exercise => exercise.id === id) || null; }
  function optionsFor(slot) { return EXERCISES.filter(exercise => exercise.slot === slot); }
  function validChoices(choices) {
    return object(choices) && SLOTS.every(slot => typeof choices[slot] === 'string' && exerciseById(choices[slot])?.slot === slot);
  }
  function validOptions(options) {
    return object(options) && integer(options.rounds, 1, MAX_ROUNDS) && integer(options.rest, 0, 300) &&
      typeof options.sound === 'boolean' && typeof options.vibrate === 'boolean';
  }
  function plan(sessionOrState) {
    const source = sessionOrState || DEFAULT, rounds = source.rounds ?? source.options?.rounds, choices = source.choices;
    if (!integer(rounds, 1, MAX_ROUNDS) || !validChoices(choices)) return [];
    return Array.from({ length: rounds }, (_, index) => SLOTS.map(slot => ({
      id: `r${index + 1}-${slot}`, slot, round: index + 1, exerciseId: choices[slot]
    }))).flat();
  }
  function validTimer(timer) {
    if (timer === null) return true;
    return object(timer) && timestamp(timer.endAt) && numeric(timer.remainingMs) && timer.remainingMs >= 0 && timer.remainingMs <= 300000 &&
      typeof timer.running === 'boolean' && typeof timer.finished === 'boolean' && !(timer.running && timer.finished);
  }
  function sequenceOf(id) {
    if (typeof id !== 'string' || !/^kb1:[1-9]\d*$/.test(id)) return null;
    const sequence = Number(id.slice(4));
    return Number.isSafeInteger(sequence) && sequence > 0 ? sequence : null;
  }
  function validSession(session) {
    if (!object(session) || sequenceOf(session.id) === null || !timestamp(session.startedAt) ||
      !(session.runningSince === null || timestamp(session.runningSince)) || !numeric(session.elapsedMs) || session.elapsedMs < 0 ||
      !(session.completedAt === null || timestamp(session.completedAt)) || (complete(session) && session.runningSince !== null) ||
      !validChoices(session.choices) || !integer(session.rounds, 1, MAX_ROUNDS) || !integer(session.rest, 0, 300) ||
      !object(session.sets) || !object(session.drafts) || typeof session.notes !== 'string' || session.notes.length > 20000) return false;
    const rows = plan(session), ids = new Set(rows.map(row => row.id));
    return Object.entries(session.sets).every(([id, set]) => ids.has(id) && object(set) &&
      typeof set.reps === 'number' && count(set.reps) !== null && timestamp(set.recordedAt)) &&
      Object.keys(session.drafts).length === ids.size && Object.entries(session.drafts).every(([id, value]) =>
        ids.has(id) && typeof value === 'string' && (value === '' || count(value) !== null));
  }
  function validState(state) {
    if (!object(state) || state.version !== VERSION || state.program !== PROGRAM || !validOptions(state.options) ||
      !validChoices(state.choices) || !integer(state.seq, 1, Number.MAX_SAFE_INTEGER - 1) || !Array.isArray(state.history) ||
      !state.history.every(session => validSession(session) && complete(session)) || !validTimer(state.timer) ||
      !(state.current === null || (validSession(state.current) && !complete(state.current)))) return false;
    const ids = state.history.map(session => session.id);
    if (state.current) ids.push(state.current.id);
    return new Set(ids).size === ids.length && ids.every(id => sequenceOf(id) < state.seq);
  }
  function migrateState(raw) {
    if (raw === null || raw === undefined) return defaultState();
    if (!validState(raw)) throw new TypeError('Invalid busy-day backup');
    return clone(raw);
  }
  function setChoices(state, choices) {
    if (!object(state) || state.current !== null || !validChoices(choices)) return false;
    state.choices = clone(choices);
    return true;
  }
  function start(state, now = Date.now()) {
    if (!validState(state)) return null;
    const at = nowValue(now);
    if (state.current) {
      if (state.current.runningSince === null) state.current.runningSince = at;
      return state.current;
    }
    if (state.seq >= Number.MAX_SAFE_INTEGER - 1) return null;
    const current = {
      id: `kb1:${state.seq}`, startedAt: at, runningSince: at, elapsedMs: 0,
      choices: clone(state.choices), rounds: state.options.rounds, rest: state.options.rest,
      sets: {}, drafts: {}, completedAt: null, notes: ''
    };
    current.drafts = Object.fromEntries(plan(current).map(row => [row.id, '']));
    state.current = current; state.seq += 1;
    return current;
  }
  function duration(session, now = Date.now()) {
    if (!object(session)) return 0;
    const elapsed = Math.max(0, Number(session.elapsedMs) || 0);
    return elapsed + (timestamp(session.runningSince) ? Math.max(0, nowValue(now) - session.runningSince) : 0);
  }
  function pause(state, now = Date.now()) {
    const session = state?.current;
    if (!object(session) || complete(session)) return false;
    if (timestamp(session.runningSince)) { session.elapsedMs = duration(session, now); session.runningSince = null; }
    return true;
  }
  function editableRow(state, rowId) {
    const session = state?.current;
    return object(session) && !complete(session) && typeof rowId === 'string' && own(session.drafts, rowId) && plan(session).some(row => row.id === rowId);
  }
  function setDraft(state, rowId, value) {
    if (!editableRow(state, rowId) || (value !== '' && count(value) === null)) return false;
    state.current.drafts[rowId] = value === '' ? '' : String(count(value));
    return true;
  }
  function record(state, rowId, value, now = Date.now()) {
    if (!editableRow(state, rowId) || count(value) === null) return false;
    state.current.sets[rowId] = { reps: count(value), recordedAt: nowValue(now) };
    state.current.drafts[rowId] = String(count(value));
    return true;
  }
  function finish(state, now = Date.now(), expectedId) {
    const current = state?.current;
    if (!object(current)) return { ok: false, reason: 'no-active-session' };
    if (expectedId && expectedId !== current.id) return { ok: false, reason: 'stale-session' };
    if (complete(current)) return { ok: false, reason: 'already-completed' };
    if (Object.keys(current.sets).length === 0) return { ok: false, reason: 'no-records' };
    const at = nowValue(now);
    pause(state, at); current.completedAt = at;
    const session = { ...clone(current), durationMs: current.elapsedMs,
      date: new Date(at).toLocaleDateString('ko-KR', { year: 'numeric', month: '2-digit', day: '2-digit', timeZone: 'Asia/Seoul' }) };
    const previous = state.history.findIndex(row => row.id === current.id);
    if (previous === -1) state.history.push(session); else state.history[previous] = session;
    state.current = null; state.timer = null;
    return { ok: true, session };
  }
  function lastSets(state, exerciseId, excludeSessionId) {
    const result = Array(MAX_ROUNDS).fill(null), times = Array(MAX_ROUNDS).fill(-Infinity);
    if (!exerciseById(exerciseId)) return result;
    const records = new Map();
    for (const session of [...(state.history || []), ...(state.current ? [state.current] : [])]) if (object(session)) records.set(session.id, session);
    for (const session of records.values()) {
      if (session.id === excludeSessionId) continue;
      for (const row of plan(session)) {
        if (row.exerciseId !== exerciseId) continue;
        const set = session.sets[row.id], index = row.round - 1;
        if (!object(set) || count(set.reps) === null || !timestamp(set.recordedAt) || set.recordedAt < times[index]) continue;
        result[index] = { reps: count(set.reps), recordedAt: set.recordedAt }; times[index] = set.recordedAt;
      }
    }
    return result;
  }
  const api = { VERSION, PROGRAM, MAX_ROUNDS, SLOTS, EXERCISES, DEFAULT, clone, defaultState,
    validState, validSession, validTimer, validChoices, validOptions, migrateState,
    exerciseById, optionsFor, plan, setChoices, start, pause, duration, setDraft, record, finish, lastSets };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.BusyModel = api;
})(typeof window !== 'undefined' ? window : globalThis);
