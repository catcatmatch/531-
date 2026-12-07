/* Krypteia TRAIN — pure record, progression and legacy import model.
   Browser storage is owned by app.js; this module never overwrites old 531 data. */
(function (global) {
  'use strict';
  const L = typeof module !== 'undefined' && module.exports ? require('./logic.js') : global.KrypteiaLogic;
  const VERSION = 1, PROGRAM = 'krypteia-2day', SET_COUNT = 5;
  const LIFTS = ['squat', 'bench', 'dead', 'press'];
  const SLOTS = ['a', 'b'];
  const clone = value => JSON.parse(JSON.stringify(value));
  const object = value => !!value && typeof value === 'object' && !Array.isArray(value);
  const own = (value, key) => Object.prototype.hasOwnProperty.call(value, key);
  const finite = value => value !== null && value !== '' && value !== undefined && Number.isFinite(Number(value));
  const time = (value, fallback = Date.now()) => finite(value) ? Number(value) : fallback;
  const count = value => (typeof value === 'number' || typeof value === 'string') &&
    String(value).trim() !== '' && Number.isSafeInteger(Number(value)) && Number(value) >= 0 && Number(value) <= 9999 ? Number(value) : null;
  const weight = value => (typeof value === 'number' || typeof value === 'string') &&
    String(value).trim() !== '' && Number.isFinite(Number(value)) && Number(value) >= 0 && Number(value) <= 9999 ? Number(value) : null;
  const done = session => session?.completedAt !== null && session?.completedAt !== undefined;
  const exerciseById = id => (L.EXERCISES || []).find(exercise => exercise.id === id);
  const defaultsFor = lift => L.defaultExercises ? L.defaultExercises(lift) :
    (lift === 'squat' || lift === 'dead' ? { a: 'incline-pushup', b: 'inverted-row' } : { a: 'goblet-squat', b: 'db-rdl' });
  const allowedExercise = (lift, slot, id) => SLOTS.includes(slot) &&
    (L.optionsFor ? L.optionsFor(lift, slot).some(exercise => exercise.id === id) : !!exerciseById(id));
  const DEFAULT = {
    version: VERSION, program: PROGRAM, cycle: 1, wave: 1, liftIndex: 0,
    tm: { squat: 127.5, bench: 82.5, dead: 135, press: 65 }, tmReviewed: false,
    settings: {
      deload: false, autoTM: false, sound: true, vibrate: true, restWarm: 60, restWork: 180,
      tabWork: 20, tabRest: 10, tabRounds: 8, tabSets: 1, tabBetween: 60
    },
    assistanceSelections: Object.fromEntries(LIFTS.map(lift => [lift, defaultsFor(lift)])),
    sessions: {}, history: [], legacy: null, timer: null
  };

  function validTM(tm) {
    return object(tm) && LIFTS.every(lift => finite(tm[lift]) && Number(tm[lift]) >= 1 && Number(tm[lift]) <= 2000);
  }

  function validLegacy(raw) {
    return object(raw) && raw.program !== PROGRAM && validTM(raw.tm) && object(raw.sessions) &&
      Object.values(raw.sessions).every(object) && Array.isArray(raw.history) && raw.history.every(object) &&
      (!own(raw, 'version') || (finite(raw.version) && Number(raw.version) >= 1 && Number(raw.version) <= 6));
  }

  function validSession(session) {
    if (!object(session) || session.program !== PROGRAM || Number(session.version) !== VERSION ||
      !LIFTS.includes(session.lift) || !validTM(session.tm) || typeof session.key !== 'string' ||
      !object(session.barbell) || !Object.values(session.barbell).every(object) ||
      !object(session.choices) || !object(session.assistance) || session.choices.a === session.choices.b) return false;
    return SLOTS.every(slot => {
      const entry = session.assistance[slot];
      if (!allowedExercise(session.lift, slot, session.choices[slot]) || !object(entry) || entry.exercise !== session.choices[slot] ||
        !Array.isArray(entry.sets) || entry.sets.length !== SET_COUNT || !Array.isArray(entry.drafts) || entry.drafts.length !== SET_COUNT ||
        (entry.previous !== null && (!Array.isArray(entry.previous) || entry.previous.length !== SET_COUNT))) return false;
      return entry.sets.every(set => set === null || (object(set) && count(set.reps) !== null &&
        (set.kg === null || weight(set.kg) !== null) && finite(set.recordedAt))) &&
        entry.drafts.every(draft => object(draft) && (draft.reps === '' || count(draft.reps) !== null) && (draft.kg === '' || weight(draft.kg) !== null));
    });
  }

  function validTimer(timer) {
    if (timer === null || timer === undefined) return true;
    const numeric = value => typeof value === 'number' && Number.isFinite(value);
    if (!object(timer) || !['rest', 'tabata'].includes(timer.kind) || typeof timer.label !== 'string' ||
      !numeric(timer.durationMs) || timer.durationMs <= 0 || !numeric(timer.remainingMs) || timer.remainingMs < 0 ||
      !numeric(timer.endAt) || timer.endAt < 0 ||
      !['running', 'finished', 'alerted'].every(key => typeof timer[key] === 'boolean')) return false;
    if (timer.kind === 'rest') return timer.phases === null;
    return Array.isArray(timer.phases) && timer.phases.length > 0 && timer.phases.every(phase =>
      object(phase) && typeof phase.name === 'string' && numeric(phase.seconds) && phase.seconds > 0 &&
      (!own(phase, 'kind') || ['prep', 'work', 'rest', 'between'].includes(phase.kind)));
  }

  function validState(raw) {
    return object(raw) && raw.program === PROGRAM && Number(raw.version) === VERSION && validTM(raw.tm) &&
      Number.isSafeInteger(Number(raw.cycle)) && Number(raw.cycle) > 0 &&
      [1, 2, 3, 4].includes(Number(raw.wave)) && [0, 1, 2, 3].includes(Number(raw.liftIndex)) &&
      object(raw.settings) && object(raw.sessions) && Object.values(raw.sessions).every(validSession) &&
      Array.isArray(raw.history) && raw.history.every(validSession) &&
      validTimer(raw.timer) &&
      (raw.legacy === null || raw.legacy === undefined || validLegacy(raw.legacy));
  }

  function normalizeSettings(raw) {
    const settings = { ...clone(DEFAULT.settings), ...(object(raw) ? raw : {}) };
    for (const key of ['deload', 'autoTM', 'sound', 'vibrate']) settings[key] = typeof settings[key] === 'boolean' ? settings[key] : DEFAULT.settings[key];
    const limits = { restWarm: [0, 600], restWork: [0, 600], tabWork: [5, 180], tabRest: [0, 120], tabRounds: [1, 30], tabSets: [1, 10], tabBetween: [0, 300] };
    for (const [key, [min, max]] of Object.entries(limits)) {
      const value = Number(settings[key]);
      settings[key] = Number.isSafeInteger(value) && value >= min && value <= max ? value : DEFAULT.settings[key];
    }
    return settings;
  }

  function blankAssistance(exercise) {
    return { exercise, sets: Array(SET_COUNT).fill(null), drafts: Array.from({ length: SET_COUNT }, () => ({ reps: '', kg: '' })), previous: null };
  }

  function normalizeChoices(lift, selected) {
    const defaults = defaultsFor(lift);
    const choices = Object.fromEntries(SLOTS.map(slot => [slot,
      allowedExercise(lift, slot, selected?.[slot]) ? selected[slot] : defaults[slot]]));
    if (choices.a === choices.b) {
      choices.b = [defaults.b, defaults.a, ...L.optionsFor(lift, 'b').map(exercise => exercise.id)]
        .find(id => id !== choices.a && allowedExercise(lift, 'b', id));
    }
    return choices;
  }

  function normalizedSet(value, fallbackTime) {
    if (!object(value) || count(value.reps) === null) return null;
    return { reps: count(value.reps), kg: weight(value.kg), recordedAt: time(value.recordedAt, fallbackTime) };
  }

  function normalizeSession(session) {
    if (!object(session) || session.program !== PROGRAM || done(session)) return session;
    session.barbell = object(session.barbell) ? session.barbell : {};
    session.choices = object(session.choices) ? session.choices : defaultsFor(session.lift);
    session.assistance = object(session.assistance) ? session.assistance : {};
    for (const slot of SLOTS) {
      const id = allowedExercise(session.lift, slot, session.choices[slot]) ? session.choices[slot] : defaultsFor(session.lift)[slot];
      session.choices[slot] = id;
      const old = object(session.assistance[slot]) ? session.assistance[slot] : blankAssistance(id);
      old.exercise = id;
      old.sets = Array.from({ length: SET_COUNT }, (_, i) => normalizedSet(old.sets?.[i], time(session.startedAt, 0)));
      old.drafts = Array.from({ length: SET_COUNT }, (_, i) => {
        const draft = object(old.drafts?.[i]) ? old.drafts[i] : old.sets[i];
        return { reps: count(draft?.reps) === null ? '' : String(count(draft.reps)), kg: weight(draft?.kg) === null ? '' : String(weight(draft.kg)) };
      });
      old.previous = Array.isArray(old.previous) ? Array.from({ length: SET_COUNT }, (_, i) =>
        object(old.previous[i]) && count(old.previous[i].reps) !== null ? { reps: count(old.previous[i].reps), kg: weight(old.previous[i].kg) } : null) : null;
      session.assistance[slot] = old;
    }
    session.elapsedMs = Math.max(0, Number(session.elapsedMs) || 0);
    session.runningSince = finite(session.runningSince) ? Number(session.runningSince) : null;
    session.startedAt = finite(session.startedAt) ? Number(session.startedAt) : null;
    return session;
  }

  function migrateState(raw) {
    if (raw === null || raw === undefined) return clone(DEFAULT);
    if (!validState(raw)) throw new TypeError('Invalid Krypteia backup');
    const state = { ...clone(DEFAULT), ...clone(raw) };
    state.version = VERSION;
    state.program = PROGRAM;
    state.cycle = Number(raw.cycle); state.wave = Number(raw.wave); state.liftIndex = Number(raw.liftIndex);
    state.tm = Object.fromEntries(LIFTS.map(lift => [lift, Number(raw.tm[lift])]));
    state.tmReviewed = raw.tmReviewed === true;
    state.settings = normalizeSettings(raw.settings);
    state.assistanceSelections = Object.fromEntries(LIFTS.map(lift => [lift, normalizeChoices(lift, raw.assistanceSelections?.[lift])]));
    for (const session of Object.values(state.sessions)) normalizeSession(session);
    state.legacy = raw.legacy ? clone(raw.legacy) : null;
    return state;
  }

  function importLegacy(raw) {
    if (!validLegacy(raw)) throw new TypeError('Invalid 531 backup');
    const state = clone(DEFAULT);
    state.tm = Object.fromEntries(LIFTS.map(lift => [lift, Number(raw.tm[lift])]));
    state.legacy = clone(raw);
    state.migrationNotice = '기존 TM과 531 기록을 보관했습니다. 크립테이아는 첫 훈련부터 시작합니다. 5회 반복에 맞는 TM을 확인해 주세요.';
    return state;
  }

  function keyFor(state) { return `k1:${state.cycle}:${state.wave}:${state.liftIndex}`; }
  function getSession(state, create = false) {
    const key = keyFor(state), lift = (L.ORDER || LIFTS)[state.liftIndex];
    if (!lift) return null;
    if (!state.sessions[key] && create) {
      const choices = clone(state.assistanceSelections[lift] || defaultsFor(lift));
      state.sessions[key] = {
        key, version: VERSION, program: PROGRAM, cycle: state.cycle, wave: state.wave, liftIndex: state.liftIndex,
        lift, tm: clone(state.tm), choices, barbell: {},
        assistance: { a: blankAssistance(choices.a), b: blankAssistance(choices.b) },
        startedAt: null, runningSince: null, elapsedMs: 0, completedAt: null, notes: '', condition: '보통'
      };
    }
    return state.sessions[key] || null;
  }

  function uniqueRecords(records) {
    const map = new Map(); let anonymous = 0;
    for (const record of records) {
      if (!object(record)) continue;
      map.set(record.key || record.id || `anonymous-${anonymous++}`, record);
    }
    return [...map.values()];
  }

  function lastAssistanceSets(state, exercise, excludeKey) {
    const result = Array(SET_COUNT).fill(null), times = Array(SET_COUNT).fill(-Infinity);
    const offer = (index, reps, kg, at) => {
      if (count(reps) === null || !finite(at) || Number(at) < times[index]) return;
      result[index] = { reps: count(reps), kg: weight(kg) }; times[index] = Number(at);
    };
    // Only exact pullup records can seed the new pullup choice. Other exercises are never inferred.
    if (exercise === 'pullup' && validLegacy(state.legacy)) {
      const old = state.legacy;
      for (const row of uniqueRecords([...old.history, ...Object.values(old.sessions)])) {
        if (!Array.isArray(row.pullupSets)) continue;
        const fallback = time(row.completedAt, time(row.timestamp, time(row.startedAt, 0)));
        for (let i = 0; i < SET_COUNT; i++) {
          const at = row.pullupFormat === 'five-sets-v1' ? row.pullupRecordedAt?.[i] : fallback;
          offer(i, row.pullupSets[i], null, at);
        }
      }
    }
    for (const row of uniqueRecords([...state.history, ...Object.values(state.sessions)])) {
      if (excludeKey && (row.key === excludeKey || row.id === excludeKey)) continue;
      for (const slot of SLOTS) {
        const entry = row.assistance?.[slot];
        if (!object(entry) || entry.exercise !== exercise || !Array.isArray(entry.sets)) continue;
        for (let i = 0; i < SET_COUNT; i++) {
          const set = entry.sets[i];
          if (object(set)) offer(i, set.reps, set.kg, set.recordedAt);
        }
      }
    }
    return result;
  }

  function assistReference(state, session, slot) {
    const entry = session?.assistance?.[slot];
    if (!entry) return Array(SET_COUNT).fill(null);
    return Array.isArray(entry.previous) ? clone(entry.previous) : lastAssistanceSets(state, entry.exercise, session.key);
  }

  function editableSet(session, slot, index) {
    return object(session) && !done(session) && SLOTS.includes(slot) && Number.isInteger(index) && index >= 0 && index < SET_COUNT && object(session.assistance?.[slot]);
  }

  function setAssistanceDraft(state, session, slot, index, value) {
    if (!editableSet(session, slot, index) || !object(value)) return false;
    const reps = value.reps ?? '', kg = value.kg ?? '';
    if ((reps !== '' && count(reps) === null) || (kg !== '' && weight(kg) === null)) return false;
    const entry = session.assistance[slot];
    if (!Array.isArray(entry.previous)) entry.previous = lastAssistanceSets(state, entry.exercise, session.key);
    entry.drafts[index] = { reps: reps === '' ? '' : String(count(reps)), kg: kg === '' ? '' : String(weight(kg)) };
    return true;
  }

  function recordAssistanceSet(state, session, slot, index, value, now = Date.now()) {
    if (!editableSet(session, slot, index) || !object(value) || count(value.reps) === null) return false;
    const entry = session.assistance[slot], exercise = exerciseById(entry.exercise);
    if (!exercise) return false;
    const kg = weight(value.kg);
    if (!exercise.bodyweight && kg === null) return false;
    if (value.kg !== undefined && value.kg !== null && value.kg !== '' && kg === null) return false;
    if (!Array.isArray(entry.previous)) entry.previous = lastAssistanceSets(state, entry.exercise, session.key);
    entry.sets[index] = { reps: count(value.reps), kg, recordedAt: time(now) };
    entry.drafts[index] = { reps: String(count(value.reps)), kg: kg === null ? '' : String(kg) };
    return true;
  }

  function setAssistanceChoice(state, session, slot, exercise) {
    if (!object(session) || done(session) || !allowedExercise(session.lift, slot, exercise)) return false;
    const entry = session.assistance?.[slot];
    if (!entry || entry.sets.some(Boolean)) return false;
    if (session.choices[slot === 'a' ? 'b' : 'a'] === exercise) return false;
    session.choices[slot] = exercise;
    session.assistance[slot] = blankAssistance(exercise);
    state.assistanceSelections[session.lift][slot] = exercise;
    return true;
  }

  function sessionDuration(session, now = Date.now()) {
    if (!session) return 0;
    const elapsed = Math.max(0, Number(session.elapsedMs) || 0);
    return elapsed + (finite(session.runningSince) ? Math.max(0, time(now) - Number(session.runningSince)) : 0);
  }
  function pauseSession(session, now = Date.now()) {
    if (!object(session)) return;
    if (finite(session.runningSince)) { session.elapsedMs = sessionDuration(session, now); session.runningSince = null; }
  }
  function startSession(state, session, now = Date.now()) {
    if (!object(session) || done(session)) return false;
    const at = time(now);
    for (const other of Object.values(state.sessions)) if (other !== session) pauseSession(other, at);
    if (!finite(session.startedAt)) session.startedAt = at;
    if (!finite(session.runningSince)) session.runningSince = at;
    return true;
  }

  function summaryFor(session) {
    const plan = L.blocks(session.lift, session.wave, session.tm[session.lift]);
    const details = plan.map(row => {
      const actual = session.barbell[row.id];
      return `${row.label || row.id}: ${row.kg}kg × ${actual?.done && count(actual.reps) !== null ? actual.reps + '회' : '미기록'}`;
    });
    for (const slot of SLOTS) {
      const entry = session.assistance[slot];
      const label = exerciseById(entry.exercise)?.label || entry.exercise;
      details.push(`${label}: ${entry.sets.map(set => set ? `${set.kg === null ? '맨몸' : set.kg + 'kg'} × ${set.reps}회` : '미기록').join(' / ')}`);
    }
    const main = plan.filter(row => row.stage === 'main'), last = main[main.length - 1];
    const actual = last && session.barbell[last.id];
    return { last: last ? `${last.kg}kg × ${actual?.done && count(actual.reps) !== null ? actual.reps + '회' : '미기록'}` : '', details: details.join('\n') };
  }

  function finishSession(state, now = Date.now(), expectedKey) {
    const session = getSession(state, false);
    if (expectedKey && expectedKey !== keyFor(state)) return { session, advanced: false, newCycle: false, reason: 'stale-session' };
    if (!session || !finite(session.startedAt)) return { session, advanced: false, newCycle: false, reason: 'not-started' };
    if (done(session)) return { session, advanced: false, newCycle: false, reason: 'already-completed' };
    const at = time(now);
    pauseSession(session, at); session.completedAt = at; session.summary = summaryFor(session);
    const record = { ...clone(session), id: session.key, timestamp: at,
      date: new Date(at).toLocaleDateString('ko-KR', { year: 'numeric', month: '2-digit', day: '2-digit', timeZone: 'Asia/Seoul' }), durationMs: session.elapsedMs };
    const previous = state.history.findIndex(row => row.key === session.key || row.id === session.key);
    if (previous === -1) state.history.push(record); else state.history[previous] = record;
    const next = L.nextPosition({ cycle: state.cycle, wave: state.wave, liftIndex: state.liftIndex }, state.settings.deload);
    state.cycle = next.cycle; state.wave = next.wave; state.liftIndex = next.liftIndex; state.timer = null;
    if (next.newCycle && state.settings.autoTM) {
      state.tm.squat += 5; state.tm.dead += 5; state.tm.bench += 2.5; state.tm.press += 2.5;
    }
    return { session, ...next, advanced: true };
  }

  const api = { VERSION, PROGRAM, SET_COUNT, LIFTS, SLOTS, DEFAULT, clone, validState, validLegacy, validSession, validTimer, migrateState, importLegacy,
    keyFor, getSession, lastAssistanceSets, assistReference, setAssistanceDraft, recordAssistanceSet, setAssistanceChoice,
    sessionDuration, startSession, pauseSession, summaryFor, finishSession };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.KrypteiaModel = api;
})(typeof window !== 'undefined' ? window : globalThis);
