/* 1000% Awesome TRAIN — records and progression.
   Storage is owned by app.js. Imported 531 / Krypteia data remains an intact archive. */
(function (global) {
  'use strict';
  const L = typeof module !== 'undefined' && module.exports ? require('./logic.js') : global.AwesomeLogic;
  const VERSION = 1, PROGRAM = 'awesome-3day', SET_COUNT = 5;
  const LIFTS = ['squat', 'bench', 'dead', 'press'];
  const SLOTS = ['push', 'pull', 'core'];
  const clone = value => JSON.parse(JSON.stringify(value));
  const object = value => !!value && typeof value === 'object' && !Array.isArray(value);
  const own = (value, key) => Object.prototype.hasOwnProperty.call(value, key);
  const finite = value => (typeof value === 'number' || typeof value === 'string') &&
    String(value).trim() !== '' && Number.isFinite(Number(value));
  const numeric = value => typeof value === 'number' && Number.isFinite(value);
  const time = (value, fallback = Date.now()) => finite(value) && Number(value) >= 0 ? Number(value) : fallback;
  const count = value => finite(value) && Number.isSafeInteger(Number(value)) && Number(value) >= 0 && Number(value) <= 9999 ? Number(value) : null;
  const weight = value => finite(value) && Number(value) >= 0 && Number(value) <= 9999 ? Number(value) : null;
  const done = session => session?.completedAt !== null && session?.completedAt !== undefined;
  const timestamp = value => value === null || (numeric(value) && value >= 0);
  const exerciseById = id => L.exerciseById ? L.exerciseById(id) : (L.EXERCISES || []).find(exercise => exercise.id === id);
  const defaultsFor = dayIndex => L.defaultExercises ? L.defaultExercises(dayIndex) :
    { push: 'incline-pushup', pull: 'inverted-row', core: 'deadbug' };
  const allowedExercise = (slot, id) => SLOTS.includes(slot) && (id === null ||
    (typeof id === 'string' && (L.optionsFor ? L.optionsFor(slot).some(exercise => exercise.id === id) : exerciseById(id)?.slot === slot)));
  const safeId = id => typeof id === 'string' && id.length > 0 && !['__proto__', 'prototype', 'constructor'].includes(id);
  const positionValid = value => object(value) && Number.isSafeInteger(Number(value.block)) && Number(value.block) > 0 &&
    Number.isInteger(Number(value.week)) && Number(value.week) >= 1 && Number(value.week) <= 11 && [0, 1, 2].includes(Number(value.dayIndex));
  const DEFAULT = {
    version: VERSION, program: PROGRAM, block: 1, week: 1, dayIndex: 0,
    tm: { squat: 127.5, bench: 82.5, dead: 135, press: 65 }, tmReviewed: false, reviewReason: 'initial',
    settings: {
      mode: '351', supplementalPct: { squat: 0.8, bench: 0.8, press: 0.8 },
      sound: true, vibrate: true, restWarm: 60, restWork: 180, restAssist: 60,
      tabWork: 20, tabRest: 10, tabRounds: 8, tabSets: 1, tabBetween: 60
    },
    assistanceSelections: Object.fromEntries([0, 1, 2].map(dayIndex => [dayIndex, defaultsFor(dayIndex)])),
    sessions: {}, history: [], legacyArchives: [], timer: null
  };
  const SETTING_LIMITS = {
    restWarm: [0, 600], restWork: [0, 600], restAssist: [0, 600],
    tabWork: [5, 180], tabRest: [0, 120], tabRounds: [1, 30], tabSets: [1, 10], tabBetween: [0, 300]
  };

  function validTM(tm) {
    return object(tm) && LIFTS.every(lift => finite(tm[lift]) && Number(tm[lift]) >= 1 && Number(tm[lift]) <= 2000);
  }

  function validSettings(settings) {
    return object(settings) && ['531', '351'].includes(settings.mode) && object(settings.supplementalPct) &&
      ['squat', 'bench', 'press'].every(lift => [0.8, 0.85].includes(Number(settings.supplementalPct[lift]))) &&
      ['sound', 'vibrate'].every(key => typeof settings[key] === 'boolean') &&
      Object.entries(SETTING_LIMITS).every(([key, [min, max]]) => finite(settings[key]) &&
        Number.isInteger(Number(settings[key])) && Number(settings[key]) >= min && Number(settings[key]) <= max);
  }

  function normalizeSettings(raw) {
    const source = object(raw) ? raw : {}, settings = clone(DEFAULT.settings);
    if (['531', '351'].includes(source.mode)) settings.mode = source.mode;
    for (const lift of ['squat', 'bench', 'press']) {
      const value = Number(source.supplementalPct?.[lift]);
      if ([0.8, 0.85].includes(value)) settings.supplementalPct[lift] = value;
    }
    for (const key of ['sound', 'vibrate']) if (typeof source[key] === 'boolean') settings[key] = source[key];
    for (const [key, [min, max]] of Object.entries(SETTING_LIMITS)) {
      const value = Number(source[key]);
      if (finite(source[key]) && Number.isInteger(value) && value >= min && value <= max) settings[key] = value;
    }
    return settings;
  }

  function validLegacy(raw) {
    if (!object(raw) || raw.program === PROGRAM || !validTM(raw.tm) || !object(raw.sessions) ||
      !Object.values(raw.sessions).every(object) || !Array.isArray(raw.history) || !raw.history.every(object)) return false;
    if (raw.program === 'krypteia-2day') return Number(raw.version) === 1;
    if (raw.program !== undefined && raw.program !== null && !['531', '531-train', '531_train', '5/3/1', '351'].includes(raw.program)) return false;
    return !own(raw, 'version') || (finite(raw.version) && Number.isInteger(Number(raw.version)) && Number(raw.version) >= 1 && Number(raw.version) <= 6);
  }

  function validTimer(timer) {
    if (timer === null || timer === undefined) return true;
    if (!object(timer) || !['rest', 'tabata'].includes(timer.kind) || typeof timer.label !== 'string' ||
      !numeric(timer.durationMs) || timer.durationMs <= 0 || !numeric(timer.remainingMs) || timer.remainingMs < 0 ||
      !numeric(timer.endAt) || timer.endAt < 0 || !['running', 'finished', 'alerted'].every(key => typeof timer[key] === 'boolean')) return false;
    if (timer.kind === 'rest') return timer.phases === null;
    return Array.isArray(timer.phases) && timer.phases.length > 0 && timer.phases.every(phase =>
      object(phase) && typeof phase.name === 'string' && numeric(phase.seconds) && phase.seconds > 0 &&
      (!own(phase, 'kind') || ['prep', 'work', 'rest', 'between'].includes(phase.kind)));
  }

  function validPlan(plan) {
    if (!object(plan) || typeof plan.label !== 'string' || !object(plan.phase) ||
      !['leader', 'anchor', 'deload', 'test'].includes(plan.phase.kind) || typeof plan.phase.label !== 'string' ||
      count(plan.phase.prepReps) === null || count(plan.assistMin) === null || count(plan.assistMax) === null ||
      Number(plan.assistMin) > Number(plan.assistMax) ||
      !Array.isArray(plan.rows) || plan.rows.length === 0 || !Array.isArray(plan.sections) || plan.sections.length === 0) return false;
    const ids = new Set();
    if (!plan.rows.every(row => {
      if (!object(row) || !safeId(row.id) || ids.has(row.id) || !LIFTS.includes(row.lift) ||
        !safeId(row.sectionId) || !['warm', 'main', 'supplemental', 'deload', 'test'].includes(row.stage) ||
        typeof row.label !== 'string' || weight(row.kg) === null || weight(row.exactKg) === null || count(row.reps) === null ||
        !finite(row.pct) || Number(row.pct) < 0 || Number(row.pct) > 2 || row.pr !== false ||
        !finite(row.rest) || Number(row.rest) < 0 || Number(row.rest) > 3600) return false;
      ids.add(row.id);
      return true;
    })) return false;
    const sectionIds = new Set(), flat = [];
    const roles = ['leader', 'anchor'].includes(plan.phase.kind) ? ['main', 'supplemental'] : [plan.phase.kind];
    if (!plan.sections.every(section => {
      if (!object(section) || !safeId(section.id) || sectionIds.has(section.id) || !LIFTS.includes(section.lift) ||
        !roles.includes(section.role) || typeof section.name !== 'string' || !finite(section.tm) || Number(section.tm) <= 0 ||
        Number(section.tm) > 2000 || !Array.isArray(section.warm) || !Array.isArray(section.work) || section.work.length === 0) return false;
      sectionIds.add(section.id);
      if (!section.warm.every(row => object(row) && row.stage === 'warm') ||
        !section.work.every(row => object(row) && row.stage === section.role)) return false;
      const rows = [...section.warm, ...section.work];
      if (!rows.every(row => row.sectionId === section.id && row.lift === section.lift)) return false;
      flat.push(...rows);
      return true;
    }) || flat.length !== plan.rows.length) return false;
    // The UI renders sections; history uses rows. Both views must describe the same ordered work.
    const fields = ['id', 'sectionId', 'lift', 'stage', 'label', 'pct', 'exactKg', 'kg', 'reps', 'pr', 'rest'];
    return flat.every((row, index) => fields.every(field => row[field] === plan.rows[index][field]));
  }

  function validBarbell(entry) {
    return object(entry) && typeof entry.done === 'boolean' && (entry.draft === '' || count(entry.draft) !== null) &&
      (entry.done ? count(entry.reps) !== null && numeric(entry.recordedAt) && entry.recordedAt >= 0 : entry.reps === null && entry.recordedAt === null);
  }

  function validAssistance(entry, exercise) {
    if (!object(entry) || entry.exercise !== exercise || !Array.isArray(entry.sets) || entry.sets.length !== SET_COUNT ||
      !Array.isArray(entry.drafts) || entry.drafts.length !== SET_COUNT ||
      (entry.previous !== null && (!Array.isArray(entry.previous) || entry.previous.length !== SET_COUNT))) return false;
    const weighted = exerciseById(exercise)?.weighted === true;
    const validValue = value => object(value) && count(value.reps) !== null &&
      (value.kg === null ? !weighted : weight(value.kg) !== null);
    return entry.sets.every(set => set === null || (validValue(set) && numeric(set.recordedAt) && set.recordedAt >= 0)) &&
      entry.drafts.every(draft => object(draft) && (draft.reps === '' || count(draft.reps) !== null) && (draft.kg === '' || weight(draft.kg) !== null)) &&
      (entry.previous === null || entry.previous.every(value => value === null || validValue(value)));
  }

  function validSession(session) {
    if (!object(session) || session.program !== PROGRAM || Number(session.version) !== VERSION || !positionValid(session) ||
      session.key !== keyFor(session) || !validTM(session.tm) || !validSettings(session.settings) || !validPlan(session.plan) ||
      !object(session.barbell) || !object(session.choices) || !object(session.assistance) ||
      !timestamp(session.startedAt) || !timestamp(session.runningSince) || !timestamp(session.completedAt) ||
      !numeric(session.elapsedMs) || session.elapsedMs < 0 || (done(session) && session.runningSince !== null) ||
      (session.runningSince !== null && session.startedAt === null) || (done(session) && session.startedAt === null)) return false;
    const ids = new Set(session.plan.rows.map(row => row.id));
    if (Object.keys(session.barbell).length !== ids.size || !Object.entries(session.barbell).every(([id, entry]) => ids.has(id) && validBarbell(entry))) return false;
    return SLOTS.every(slot => allowedExercise(slot, session.choices[slot]) &&
      (session.choices[slot] === null ? session.assistance[slot] === null : validAssistance(session.assistance[slot], session.choices[slot])));
  }

  function validState(raw) {
    return object(raw) && raw.program === PROGRAM && Number(raw.version) === VERSION && positionValid(raw) && validTM(raw.tm) &&
      typeof raw.tmReviewed === 'boolean' && [null, 'initial', 'cycle', 'test'].includes(raw.reviewReason) && validSettings(raw.settings) &&
      object(raw.assistanceSelections) && [0, 1, 2].every(dayIndex => object(raw.assistanceSelections[dayIndex]) &&
        SLOTS.every(slot => allowedExercise(slot, raw.assistanceSelections[dayIndex][slot]))) &&
      object(raw.sessions) && Object.entries(raw.sessions).every(([key, session]) => validSession(session) && key === session.key) &&
      Array.isArray(raw.history) && raw.history.every(validSession) && Array.isArray(raw.legacyArchives) && raw.legacyArchives.every(validLegacy) && validTimer(raw.timer);
  }

  function migrateState(raw) {
    if (raw === null || raw === undefined) return clone(DEFAULT);
    if (!validState(raw)) throw new TypeError('Invalid 1000% Awesome backup');
    const state = clone(raw);
    state.version = VERSION;
    state.block = Number(state.block); state.week = Number(state.week); state.dayIndex = Number(state.dayIndex);
    state.tm = Object.fromEntries(LIFTS.map(lift => [lift, Number(state.tm[lift])]));
    state.settings = normalizeSettings(state.settings);
    // Session plans, completed records and imported original objects are deliberately not recalculated.
    return state;
  }

  function addLegacyArchive(state, raw) {
    if (!object(state) || !Array.isArray(state.legacyArchives) || !validLegacy(raw)) return false;
    const serialized = JSON.stringify(raw);
    if (state.legacyArchives.some(archive => JSON.stringify(archive) === serialized)) return false;
    state.legacyArchives.push(JSON.parse(serialized));
    return true;
  }

  function importLegacy(raw) {
    if (!validLegacy(raw)) throw new TypeError('Invalid 531 or Krypteia backup');
    const state = clone(DEFAULT);
    state.tm = Object.fromEntries(LIFTS.map(lift => [lift, Number(raw.tm[lift])]));
    addLegacyArchive(state, raw);
    state.migrationNotice = '기존 TM과 전체 기록을 별도로 보관했습니다. 1000% Awesome은 첫 훈련부터 시작합니다. 시작 전 TM을 확인해 주세요.';
    return state;
  }

  function keyFor(state) { return `a1:${state.block}:${state.week}:${state.dayIndex}`; }
  function blankBarbell() { return { reps: null, draft: '', done: false, recordedAt: null }; }
  function blankAssistance(exercise) {
    return exercise === null ? null : { exercise, sets: Array(SET_COUNT).fill(null),
      drafts: Array.from({ length: SET_COUNT }, () => ({ reps: '', kg: '' })), previous: null };
  }
  function normalizedChoices(dayIndex, selected) {
    const defaults = defaultsFor(dayIndex);
    return Object.fromEntries(SLOTS.map(slot => [slot, allowedExercise(slot, selected?.[slot]) ? selected[slot] : defaults[slot]]));
  }
  function getSession(state, create = false) {
    if (!object(state) || !positionValid(state) || !object(state.sessions)) return null;
    const key = keyFor(state);
    if (!own(state.sessions, key) && create) {
      const choices = normalizedChoices(state.dayIndex, state.assistanceSelections?.[state.dayIndex]);
      const settings = normalizeSettings(state.settings), tm = clone(state.tm);
      const plan = clone(L.buildPlan(Number(state.dayIndex), Number(state.week), tm, settings));
      if (!validPlan(plan)) throw new TypeError('Invalid training plan');
      state.sessions[key] = {
        key, version: VERSION, program: PROGRAM, block: Number(state.block), week: Number(state.week), dayIndex: Number(state.dayIndex),
        tm, settings, plan, choices,
        barbell: Object.fromEntries(plan.rows.map(row => [row.id, blankBarbell()])),
        assistance: Object.fromEntries(SLOTS.map(slot => [slot, blankAssistance(choices[slot])])),
        startedAt: null, runningSince: null, elapsedMs: 0, completedAt: null, notes: '', condition: '미입력'
      };
    }
    return own(state.sessions, key) ? state.sessions[key] : null;
  }

  function ownsSession(state, session) {
    return object(state) && object(state.sessions) && object(session) && session.key === keyFor(state) && state.sessions[session.key] === session;
  }
  function editableSession(state, session) { return ownsSession(state, session) && !done(session); }
  function editableBarbell(state, session, rowId) {
    return editableSession(state, session) && safeId(rowId) && own(session.barbell, rowId) && session.plan.rows.some(row => row.id === rowId);
  }
  function setBarbellDraft(state, session, rowId, value) {
    if (!editableBarbell(state, session, rowId) || (value !== '' && count(value) === null)) return false;
    session.barbell[rowId].draft = value === '' ? '' : String(count(value));
    return true;
  }
  function recordBarbellSet(state, session, rowId, value, now = Date.now()) {
    if (state.tmReviewed !== true || !editableBarbell(state, session, rowId) || count(value) === null) return false;
    session.barbell[rowId] = { reps: count(value), draft: String(count(value)), done: true, recordedAt: time(now) };
    return true;
  }

  function confirmTM(state, tm) {
    if (!validTM(tm)) return { ok: false, reason: 'invalid-tm' };
    const session = getSession(state, false);
    if (session && (session.startedAt !== null || Object.values(session.barbell).some(entry => entry.done) ||
      activeSlots(session).some(slot => session.assistance[slot].sets.some(set => set !== null)))) return { ok: false, reason: 'session-started' };
    const nextTM = Object.fromEntries(LIFTS.map(lift => [lift, Number(tm[lift])]));
    // Only an unstarted preview may be rebuilt. Drafts and chosen assistance remain available.
    if (session) {
      const settings = normalizeSettings(state.settings), plan = clone(L.buildPlan(session.dayIndex, session.week, nextTM, settings));
      if (!validPlan(plan)) return { ok: false, reason: 'invalid-plan' };
      const previous = session.barbell;
      session.tm = clone(nextTM); session.settings = settings; session.plan = plan;
      session.barbell = Object.fromEntries(plan.rows.map(row => [row.id, { ...blankBarbell(), draft: previous[row.id]?.draft || '' }]));
    }
    state.tm = nextTM; state.tmReviewed = true; state.reviewReason = null;
    return { ok: true, tm: clone(nextTM) };
  }

  function uniqueRecords(records) {
    const result = new Map(); let anonymous = 0;
    for (const record of records) if (object(record)) result.set(record.key || record.id || `anonymous-${anonymous++}`, record);
    return [...result.values()];
  }
  const LEGACY_EXERCISES = {
    inverted: 'inverted-row', db_bench: 'db-bench', db_incline: 'db-incline', db_press: 'db-press', db_row: 'db-row',
    band_pullapart: 'band-pullapart', facepull: 'face-pull', knee: 'hanging-knee-raise', leg: 'hanging-leg-raise',
    abwheel: 'ab-wheel', stepup: 'stepup', bulgarian: 'split-squat'
  };
  function legacyExercise(id) { return LEGACY_EXERCISES[id] || id; }

  function lastAssistanceSets(state, exercise, excludeKey) {
    const result = Array(SET_COUNT).fill(null), times = Array(SET_COUNT).fill(-Infinity), meta = exerciseById(exercise);
    if (!meta) return result;
    const offer = (index, reps, kg, at) => {
      if (index < 0 || index >= SET_COUNT || count(reps) === null || !finite(at) || Number(at) < 0 || Number(at) < times[index]) return;
      // An assisted / negative load must never become an unassisted bodyweight record.
      if (kg !== null && kg !== undefined && kg !== '' && weight(kg) === null) return;
      const load = weight(kg);
      if (meta.weighted && load === null) return;
      result[index] = { reps: count(reps), kg: load }; times[index] = Number(at);
    };
    const entriesFrom = (row, legacy = false) => {
      for (const entry of Object.values(object(row.assistance) ? row.assistance : {})) {
        if (!object(entry) || (legacy ? legacyExercise(entry.exercise) : entry.exercise) !== exercise || !Array.isArray(entry.sets)) continue;
        for (let i = 0; i < SET_COUNT; i++) {
          const set = entry.sets[i];
          if (object(set)) offer(i, set.reps, set.kg, set.recordedAt);
        }
      }
    };
    const seen = new Set();
    const visitArchive = (archive, depth = 0) => {
      if (!validLegacy(archive) || seen.has(archive) || depth > 10) return;
      seen.add(archive);
      if (validLegacy(archive.legacy)) visitArchive(archive.legacy, depth + 1);
      if (Array.isArray(archive.legacyArchives)) for (const nested of archive.legacyArchives) visitArchive(nested, depth + 1);
      for (const row of uniqueRecords([...archive.history, ...Object.values(archive.sessions)])) {
        const fallback = time(row.completedAt, time(row.timestamp, time(row.startedAt, 0)));
        if (exercise === 'pullup' && Array.isArray(row.pullupSets)) {
          for (let i = 0; i < SET_COUNT; i++) {
            const at = row.pullupFormat === 'five-sets-v1' ? row.pullupRecordedAt?.[i] : fallback;
            offer(i, row.pullupSets[i], null, at);
          }
        }
        entriesFrom(row, true);
        // v5 only committed checked entries count. lastAssistance and input drafts are not evidence of completion.
        for (const entry of Object.values(object(row.assistanceEntries) ? row.assistanceEntries : {})) {
          if (!object(entry) || legacyExercise(entry.exerciseId) !== exercise || !Array.isArray(entry.actualReps) || !Array.isArray(entry.checked)) continue;
          for (let i = 0; i < Math.min(SET_COUNT, entry.actualReps.length); i++) {
            if (entry.checked[i] === true) offer(i, entry.actualReps[i], entry.kg, entry.recordedAt?.[i] ?? fallback);
          }
        }
      }
    };
    for (const archive of state.legacyArchives || []) visitArchive(archive);
    for (const row of uniqueRecords([...(state.history || []), ...Object.values(state.sessions || {})])) {
      if (excludeKey && (row.key === excludeKey || row.id === excludeKey)) continue;
      entriesFrom(row);
    }
    return result;
  }

  function assistReference(state, session, slot) {
    const entry = session?.assistance?.[slot];
    if (!entry) return Array(SET_COUNT).fill(null);
    return Array.isArray(entry.previous) ? clone(entry.previous) : lastAssistanceSets(state, entry.exercise, session.key);
  }
  function editableSet(state, session, slot, index) {
    return editableSession(state, session) && SLOTS.includes(slot) && Number.isInteger(index) && index >= 0 && index < SET_COUNT && object(session.assistance?.[slot]);
  }
  function setAssistanceDraft(state, session, slot, index, value) {
    if (!editableSet(state, session, slot, index) || !object(value)) return false;
    const reps = value.reps ?? '', kg = value.kg ?? '';
    if ((reps !== '' && count(reps) === null) || (kg !== '' && weight(kg) === null)) return false;
    const entry = session.assistance[slot];
    if (!Array.isArray(entry.previous)) entry.previous = lastAssistanceSets(state, entry.exercise, session.key);
    entry.drafts[index] = { reps: reps === '' ? '' : String(count(reps)), kg: kg === '' ? '' : String(weight(kg)) };
    return true;
  }
  function recordAssistanceSet(state, session, slot, index, value, now = Date.now()) {
    if (state.tmReviewed !== true || !editableSet(state, session, slot, index) || !object(value) || count(value.reps) === null) return false;
    const entry = session.assistance[slot], exercise = exerciseById(entry.exercise), kg = weight(value.kg);
    if (!exercise || (exercise.weighted && kg === null) ||
      (value.kg !== undefined && value.kg !== null && value.kg !== '' && kg === null)) return false;
    if (!Array.isArray(entry.previous)) entry.previous = lastAssistanceSets(state, entry.exercise, session.key);
    entry.sets[index] = { reps: count(value.reps), kg, recordedAt: time(now) };
    entry.drafts[index] = { reps: String(count(value.reps)), kg: kg === null ? '' : String(kg) };
    return true;
  }
  function setAssistanceChoice(state, session, slot, exercise) {
    if (!editableSession(state, session) || !allowedExercise(slot, exercise)) return false;
    if (session.choices[slot] === exercise) return true;
    const entry = session.assistance[slot];
    if (entry && entry.sets.some(set => set !== null)) return false;
    session.choices[slot] = exercise;
    session.assistance[slot] = blankAssistance(exercise);
    if (!object(state.assistanceSelections)) state.assistanceSelections = {};
    if (!object(state.assistanceSelections[session.dayIndex])) state.assistanceSelections[session.dayIndex] = defaultsFor(session.dayIndex);
    state.assistanceSelections[session.dayIndex][slot] = exercise;
    return true;
  }
  function activeSlots(session) {
    return SLOTS.filter(slot => session?.choices?.[slot] !== null && object(session?.assistance?.[slot]));
  }
  function sessionProgress(session) {
    const rows = session?.plan?.rows || [], assistance = {};
    const barbellTotal = rows.length, barbellDone = rows.filter(row => session?.barbell?.[row.id]?.done === true).length;
    let assistanceDone = 0, assistanceTotal = 0;
    for (const slot of activeSlots(session)) {
      const entry = session.assistance[slot], meta = exerciseById(entry.exercise), sets = entry.sets.filter(set => set !== null);
      const recordedReps = sets.reduce((sum, set) => sum + (count(set.reps) || 0), 0);
      assistance[slot] = { setsDone: sets.length, setsTotal: SET_COUNT, recordedReps,
        reps: recordedReps * (meta?.repMultiplier || 1), min: session.plan.assistMin ?? 25, max: session.plan.assistMax ?? 50 };
      assistanceDone += sets.length; assistanceTotal += SET_COUNT;
    }
    const totalDone = barbellDone + assistanceDone, total = barbellTotal + assistanceTotal;
    return { barbellDone, barbellTotal, assistanceDone, assistanceTotal, assistance, totalDone, total, percent: total ? Math.round(totalDone / total * 100) : 0 };
  }

  function sessionDuration(session, now = Date.now()) {
    if (!session) return 0;
    const elapsed = Math.max(0, Number(session.elapsedMs) || 0);
    return elapsed + (finite(session.runningSince) ? Math.max(0, time(now) - Number(session.runningSince)) : 0);
  }
  function pauseSession(session, now = Date.now()) {
    if (!object(session) || done(session)) return;
    if (finite(session.runningSince)) { session.elapsedMs = sessionDuration(session, now); session.runningSince = null; }
  }
  function startSession(state, session, now = Date.now()) {
    if (!editableSession(state, session) || state.tmReviewed !== true) return false;
    const at = time(now);
    for (const other of Object.values(state.sessions)) if (other !== session) pauseSession(other, at);
    if (!finite(session.startedAt)) session.startedAt = at;
    if (!finite(session.runningSince)) session.runningSince = at;
    return true;
  }
  function summaryFor(session) {
    const plan = session?.plan?.rows || [], liftLabels = { squat: '스쿼트', bench: '벤치프레스', dead: '데드리프트', press: 'OHP' };
    const rowText = row => {
      const actual = session.barbell[row.id];
      return `${row.kg}kg × ${actual?.done && count(actual.reps) !== null ? actual.reps + '회' : '미기록'}`;
    };
    const details = plan.map(row => `${liftLabels[row.lift] || row.lift} · ${row.label || row.id}: ${rowText(row)}`);
    for (const slot of activeSlots(session)) {
      const entry = session.assistance[slot], exercise = exerciseById(entry.exercise), label = exercise?.label || exercise?.name || entry.exercise;
      details.push(`${label}${exercise?.unilateral ? ' (한쪽 횟수)' : ''}: ${entry.sets.map(set =>
        set ? `${set.kg === null ? '맨몸' : set.kg + 'kg'} × ${set.reps}회` : '미기록').join(' / ')}`);
    }
    const main = plan.filter(row => row.stage === 'main' || row.stage === 'test'), last = main[main.length - 1] || plan.filter(row => row.stage !== 'warm').at(-1);
    return { last: last ? `${liftLabels[last.lift] || last.lift} ${rowText(last)}` : '', details: details.join('\n') };
  }
  function finishSession(state, now = Date.now(), expectedKey) {
    const session = getSession(state, false);
    const rejected = reason => ({ session, advanced: false, newBlock: false, newWeek: false, reviewReason: null, reason });
    if (expectedKey && expectedKey !== keyFor(state)) return rejected('stale-session');
    if (!session || !finite(session.startedAt)) return rejected('not-started');
    if (done(session)) return rejected('already-completed');
    const at = time(now);
    pauseSession(session, at); session.completedAt = at; session.summary = summaryFor(session);
    const record = { ...clone(session), id: session.key, timestamp: at,
      date: new Date(at).toLocaleDateString('ko-KR', { year: 'numeric', month: '2-digit', day: '2-digit', timeZone: 'Asia/Seoul' }), durationMs: session.elapsedMs };
    const previous = state.history.findIndex(row => row.key === session.key || row.id === session.key);
    if (previous === -1) state.history.push(record); else state.history[previous] = record;
    const next = L.nextPosition({ block: Number(state.block), week: Number(state.week), dayIndex: Number(state.dayIndex) }, state.settings);
    state.block = next.block; state.week = next.week; state.dayIndex = next.dayIndex; state.timer = null;
    if (next.reviewReason) { state.tmReviewed = false; state.reviewReason = next.reviewReason; }
    return { session, ...next, advanced: true };
  }

  const api = { VERSION, PROGRAM, SET_COUNT, LIFTS, SLOTS, DEFAULT, clone, validTM, validSettings, normalizeSettings,
    validState, validLegacy, validSession, validTimer, validPlan, migrateState, importLegacy, addLegacyArchive,
    keyFor, getSession, setBarbellDraft, recordBarbellSet, confirmTM, lastAssistanceSets, assistReference,
    setAssistanceDraft, recordAssistanceSet, setAssistanceChoice, activeSlots, sessionProgress,
    sessionDuration, startSession, pauseSession, summaryFor, finishSession };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.AwesomeModel = api;
})(typeof window !== 'undefined' ? window : globalThis);
