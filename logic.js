/* 1000% AWESOME — program calculations, independent of browser storage/UI.
 * Source: the user's copy of Jim Wendler, 5/3/1 Forever, printed pp. 74–77,
 * with programming and 7th Week guidance on pp. 17 and 19–23.
 * See PROGRAM_NOTES.md for the distinction between source rules and app choices.
 * Barbell kilograms include the bar. No function changes a training max.
 */
(function (global) {
  'use strict';

  const LOAD_STEP = 2.5;
  const BAR_WEIGHT = 20;
  const ASSISTANCE_SET_COUNT = 5;
  const ORDER = Object.freeze(['squat', 'bench', 'dead', 'press']);
  const LIFTS = Object.freeze({
    squat: Object.freeze({ label: '스쿼트', short: 'SQ', defaultTM: 127.5, region: 'lower' }),
    bench: Object.freeze({ label: '벤치프레스', short: 'BP', defaultTM: 82.5, region: 'upper' }),
    dead: Object.freeze({ label: '데드리프트', short: 'DL', defaultTM: 135, region: 'lower' }),
    press: Object.freeze({ label: '오버헤드 프레스', short: 'OHP', defaultTM: 65, region: 'upper' })
  });

  function exercise(id, label, category, options = {}) {
    const bodyweight = options.bodyweight !== false;
    const unilateral = options.unilateral === true;
    return Object.freeze({
      id, label, name: label, category, slot: category,
      bodyweight, weighted: !bodyweight,
      unit: bodyweight ? 'bodyweight' : 'kg',
      weightMode: bodyweight ? 'none' : 'load',
      weightLabel: bodyweight ? '맨몸' : '중량 kg',
      unilateral, repMultiplier: unilateral ? 2 : 1,
      countNote: unilateral ? '양쪽을 수행한 뒤 한쪽 횟수를 기록합니다.' : '실제로 수행한 횟수를 기록합니다.',
      defaultReps: 5,
      ...options
    });
  }

  const EXERCISES = Object.freeze([
    exercise('incline-pushup', '높은 지지대 푸시업', 'push', {
      tip: '안정된 지지대를 사용하고 높이로 난이도를 조절하세요.'
    }),
    exercise('pushup', '푸시업', 'push', {
      tip: '몸통을 곧게 유지하고 일정한 깊이로 반복하세요.'
    }),
    exercise('dips', '딥스', 'push', {
      tip: '어깨가 편안하고 동작을 제어할 수 있을 때 선택하세요.'
    }),
    exercise('db-bench', '덤벨 벤치프레스', 'push', {
      bodyweight: false, unit: 'kg-per-hand', weightLabel: '덤벨 한 손당 kg',
      tip: '덤벨 하나의 중량을 기록합니다. 양손 합계가 아닙니다.'
    }),
    exercise('db-incline', '인클라인 덤벨 프레스', 'push', {
      bodyweight: false, unit: 'kg-per-hand', weightLabel: '덤벨 한 손당 kg',
      tip: '덤벨 하나의 중량을 기록하고 제어 가능한 범위로 수행하세요.'
    }),
    exercise('triceps-pushdown', '트라이셉스 푸시다운', 'push', {
      bodyweight: false, unit: 'machine-kg', weightLabel: '머신 표시 kg',
      tip: '같은 머신과 손잡이를 사용하면 지난 기록과 비교하기 쉽습니다.'
    }),
    exercise('inverted-row', '인버티드 로우', 'pull', {
      tip: '바의 높이와 발 위치로 난이도를 조절하세요.'
    }),
    exercise('pullup', '풀업', 'pull', {
      defaultReps: 1, tip: '가능한 실제 횟수를 기록하고 자세가 무너지기 전에 마치세요.'
    }),
    exercise('chinup', '친업', 'pull', {
      defaultReps: 1, tip: '손바닥이 몸을 향하는 그립으로 수행하세요.'
    }),
    exercise('db-row', '원암 덤벨 로우', 'pull', {
      bodyweight: false, unilateral: true, unit: 'kg-single-dumbbell',
      weightLabel: '덤벨 한 개 kg',
      tip: '양쪽을 수행하고 한쪽 횟수와 덤벨 하나의 무게를 기록하세요.'
    }),
    exercise('lat-pulldown', '랫풀다운', 'pull', {
      bodyweight: false, unit: 'machine-kg', weightLabel: '머신 표시 kg',
      tip: '머신의 표시 중량을 기록하세요. 풀업의 보조 중량과는 다른 값입니다.'
    }),
    exercise('face-pull', '페이스 풀', 'pull', {
      bodyweight: false, unit: 'machine-kg', weightLabel: '머신 표시 kg',
      tip: '가벼운 저항으로 몸통과 어깨를 제어하세요.'
    }),
    exercise('deadbug', '데드버그', 'core', {
      unilateral: true,
      tip: '좌우를 모두 수행하고 한쪽 횟수를 기록하세요. 허리가 과하게 들리지 않는 범위로 움직입니다.'
    }),
    exercise('hanging-knee-raise', '행잉 니레이즈', 'core', {
      tip: '반동을 줄이고 무릎을 천천히 올리세요.'
    }),
    exercise('hanging-leg-raise', '행잉 레그레이즈', 'core', {
      tip: '몸통이 흔들리지 않는 범위까지만 다리를 올리세요.'
    }),
    exercise('reverse-crunch', '리버스 크런치', 'core', {
      tip: '반동 없이 골반을 가볍게 말아 올리세요.'
    }),
    exercise('ab-wheel', '앱 휠 롤아웃', 'core', {
      tip: '무릎을 대고 시작해 몸통을 제어할 수 있는 거리까지만 뻗으세요.'
    }),
    exercise('split-squat', '스플릿 스쿼트', 'core', {
      unilateral: true,
      tip: '양쪽을 수행하고 한쪽 횟수를 기록하세요. 필요하면 지지대를 잡습니다.'
    }),
    exercise('stepup', '스텝업', 'core', {
      unilateral: true,
      tip: '흔들리지 않는 낮은 발판을 사용하고 양쪽을 수행하세요.'
    })
  ]);

  function finiteNumber(value, fallback) {
    if (value === '' || value === null || value === undefined) return fallback;
    const number = Number(value);
    return Number.isFinite(number) ? number : fallback;
  }

  function boundedInteger(value, minimum, maximum, fallback) {
    const number = finiteNumber(value, fallback);
    return Number.isSafeInteger(number) ? Math.min(maximum, Math.max(minimum, number)) : fallback;
  }

  const weekNumber = value => boundedInteger(value, 1, 11, 1);
  const dayNumber = value => boundedInteger(value, 0, 2, 0);

  function nfmt(value) {
    const number = finiteNumber(value, NaN);
    if (!Number.isFinite(number)) return '—';
    return Number.isInteger(number) ? String(number) : number.toFixed(1);
  }

  function roundLoad(value) {
    const number = finiteNumber(value, 0);
    return Math.max(0, Math.round((number + 1e-9) / LOAD_STEP) * LOAD_STEP);
  }

  function exerciseById(id) {
    return EXERCISES.find(item => item.id === id) || null;
  }

  function optionsFor(slot) {
    return EXERCISES.filter(item => item.category === slot);
  }

  function defaultExercises(_dayIndex) {
    return { push: 'incline-pushup', pull: 'inverted-row', core: 'deadbug' };
  }

  function phaseInfo(week) {
    const w = weekNumber(week);
    if (w <= 6) {
      const leaderIndex = w <= 3 ? 1 : 2;
      const cycleWeek = ((w - 1) % 3) + 1;
      return { kind: 'leader', label: `리더 ${leaderIndex} · ${cycleWeek}주차`, cycleWeek,
        leaderIndex, assistMin: 25, assistMax: 50, prepReps: 10 };
    }
    if (w === 7) return { kind: 'deload', label: '디로드', cycleWeek: null,
      leaderIndex: null, assistMin: 25, assistMax: 50, prepReps: 10 };
    if (w <= 10) return { kind: 'anchor', label: `앵커 · ${w - 7}주차`, cycleWeek: w - 7,
      leaderIndex: null, assistMin: 50, assistMax: 100, prepReps: 20 };
    return { kind: 'test', label: 'TM 확인', cycleWeek: null,
      leaderIndex: null, assistMin: 25, assistMax: 50, prepReps: 10 };
  }

  // `week` is the full block week (1–11), not an elapsed calendar date.
  function scheme(mode = '351', week = 1) {
    const phase = phaseInfo(week);
    if (phase.kind === 'deload') return { label: '7th Week · 디로드', name: '7th Week · 디로드',
      kind: phase.kind, pcts: [.7, .8, .9, 1], reps: [5, 3, 1, 1], pr: false };
    if (phase.kind === 'test') return { label: '7th Week · TM 확인', name: '7th Week · TM 확인',
      kind: phase.kind, pcts: [.7, .8, .9, 1], reps: [5, 5, 5, 5], pr: false };
    const waves = mode === '531'
      ? [[.65, .75, .85], [.7, .8, .9], [.75, .85, .95]]
      : [[.7, .8, .9], [.65, .75, .85], [.75, .85, .95]];
    const label = `5’s PRO · ${phase.cycleWeek}주차`;
    return { label, name: label, kind: phase.kind,
      pcts: waves[phase.cycleWeek - 1].slice(), reps: [5, 5, 5], pr: false };
  }

  function tmFor(lift, values) {
    const number = finiteNumber(values && values[lift], LIFTS[lift].defaultTM);
    return number > 0 ? number : LIFTS[lift].defaultTM;
  }

  function supplementalPercent(settings, lift) {
    const selected = finiteNumber(settings && settings.supplementalPct && settings.supplementalPct[lift], .8);
    return Math.abs(selected - .85) < 1e-9 ? .85 : .8;
  }

  function restSeconds(value, fallback) {
    const seconds = finiteNumber(value, fallback);
    return Number.isSafeInteger(seconds) && seconds >= 0 && seconds <= 600 ? seconds : fallback;
  }

  function makeRow(sectionId, lift, stage, index, label, pct, reps, tm, rest) {
    const exactKg = Number((tm * pct).toFixed(6));
    return {
      id: `${sectionId}-${stage}-${index + 1}`, sectionId, lift, stage,
      label, pct, exactKg, kg: Math.max(BAR_WEIGHT, roundLoad(exactKg)),
      reps, pr: false, rest
    };
  }

  function buildPlan(dayIndex = 0, week = 1, tm = {}, settings = {}) {
    const day = dayNumber(dayIndex);
    const w = weekNumber(week);
    const phase = phaseInfo(w);
    const wave = scheme(settings.mode, w);
    const restWarm = restSeconds(settings.restWarm, 60);
    const restWork = restSeconds(settings.restWork, 180);
    const isProtocol = phase.kind === 'deload' || phase.kind === 'test';
    const split = isProtocol
      ? [[['squat', phase.kind]], [['bench', phase.kind]], [['dead', phase.kind], ['press', phase.kind]]]
      : [[['squat', 'main'], ['bench', 'supplemental']],
        [['dead', 'main'], ['press', 'supplemental']],
        [['squat', 'supplemental'], ['bench', 'main']]];

    const sections = split[day].map(([lift, role], sectionIndex) => {
      const id = `${String.fromCharCode(97 + day)}-${sectionIndex + 1}-${lift}-${role}`;
      const name = LIFTS[lift].label;
      const trainingMax = tmFor(lift, tm);
      const warm = [[.4, 5], [.5, 5], [.6, 3]].map(([pct, reps], index) =>
        makeRow(id, lift, 'warm', index, `${name} · 워밍업 ${index + 1}`, pct, reps, trainingMax, restWarm));
      let work;
      if (role === 'supplemental') {
        const pct = phase.kind === 'anchor' ? wave.pcts[0] : supplementalPercent(settings, lift);
        const title = phase.kind === 'anchor' ? 'FSL' : '보충';
        work = Array.from({ length: 5 }, (_, index) => makeRow(id, lift, role, index,
          `${name} · ${title} ${index + 1}/5`, pct, 5, trainingMax, restWork));
      } else {
        const title = role === 'deload' ? '디로드' : role === 'test' ? 'TM 확인' : '5’s PRO';
        work = wave.pcts.map((pct, index) => makeRow(id, lift, role, index,
          `${name} · ${title} ${index + 1}`, pct, wave.reps[index], trainingMax, restWork));
      }
      return { id, lift, role, name, tm: trainingMax, warm, work };
    });
    const label = `${String.fromCharCode(65 + day)} · ${sections.map(section => LIFTS[section.lift].label).join(' + ')}`;
    return { label, phase, sections,
      rows: sections.flatMap(section => [...section.warm, ...section.work]),
      assistMin: phase.assistMin, assistMax: phase.assistMax };
  }

  // Advancing the schedule never changes loads or approves a TM increase.
  function nextPosition(position = {}, _settings = {}) {
    const block = boundedInteger(position.block, 1, Number.MAX_SAFE_INTEGER - 1, 1);
    const week = weekNumber(position.week);
    const dayIndex = dayNumber(position.dayIndex);
    if (dayIndex < 2) return { block, week, dayIndex: dayIndex + 1,
      newWeek: false, newBlock: false, reviewReason: null };
    if (week === 11) return { block: block + 1, week: 1, dayIndex: 0,
      newWeek: true, newBlock: true, reviewReason: 'test' };
    return { block, week: week + 1, dayIndex: 0, newWeek: true, newBlock: false,
      reviewReason: [3, 6, 10].includes(week) ? 'cycle' : null };
  }

  const api = { LOAD_STEP, BAR_WEIGHT, ASSISTANCE_SET_COUNT, ORDER, LIFTS, EXERCISES,
    nfmt, roundLoad, exerciseById, optionsFor, defaultExercises, phaseInfo, scheme, buildPlan, nextPosition };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.AwesomeLogic = api;
})(typeof window !== 'undefined' ? window : globalThis);
