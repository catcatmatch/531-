/* KRY PTEIA TRAIN — browser-independent program calculations.
 * Core split and set counts: Jim Wendler, "Krypteia - 2 Days/Week".
 * The two warm-up percentages, wave calendar, deload and rest defaults are
 * explicit app choices; this is not the complete Forever multi-phase program.
 * All barbell loads include the bar. Dumbbell units belong to each exercise.
 */
(function (global) {
  'use strict';

  const LOAD_STEP = 2.5;
  const ASSISTANCE_SET_COUNT = 5;
  const ORDER = Object.freeze(['squat', 'bench', 'dead', 'press']);
  const LIFTS = Object.freeze({
    squat: Object.freeze({ label: '스쿼트', short: 'SQ', defaultTM: 127.5, region: 'lower' }),
    bench: Object.freeze({ label: '벤치프레스', short: 'BP', defaultTM: 82.5, region: 'upper' }),
    dead: Object.freeze({ label: '데드리프트', short: 'DL', defaultTM: 135, region: 'lower' }),
    press: Object.freeze({ label: '오버헤드 프레스', short: 'OHP', defaultTM: 65, region: 'upper' })
  });
  const EXERCISES = Object.freeze([
    { id: 'incline-pushup', label: '높은 지지대 푸시업', category: 'push', bodyweight: true, unilateral: false, weightLabel: '맨몸', defaultReps: 10, tip: '흔들리지 않는 지지대를 사용하고 높이로 난이도를 조절하세요.' },
    { id: 'pushup', label: '푸시업', category: 'push', bodyweight: true, unilateral: false, weightLabel: '맨몸', defaultReps: 10, tip: '몸통을 곧게 유지하고 같은 깊이로 반복하세요.' },
    { id: 'db-bench', label: '덤벨 벤치프레스', category: 'push', bodyweight: false, unilateral: false, weightLabel: '덤벨 한 손당 kg', defaultReps: 10, tip: '표시 중량은 덤벨 하나의 무게입니다. 두 개의 합계가 아닙니다.' },
    { id: 'db-incline', label: '인클라인 덤벨 프레스', category: 'push', bodyweight: false, unilateral: false, weightLabel: '덤벨 한 손당 kg', defaultReps: 10, tip: '가벼운 중량부터 시작하고 어깨가 편안한 범위로 수행하세요.' },
    { id: 'dips', label: '딥스', category: 'push', bodyweight: true, unilateral: false, weightLabel: '맨몸', defaultReps: 10, tip: '동작을 안정적으로 제어할 수 있을 때 선택하세요. 어려우면 푸시업을 선택하세요.' },
    { id: 'inverted-row', label: '인버티드 로우', category: 'pull', bodyweight: true, unilateral: false, weightLabel: '맨몸', defaultReps: 10, tip: '바의 높이와 발 위치로 난이도를 조절하세요. 몸통을 곧게 유지하세요.' },
    { id: 'pullup', label: '풀업', category: 'pull', bodyweight: true, unilateral: false, weightLabel: '맨몸', defaultReps: 10, tip: '목표 10회는 조절할 수 있습니다. 실제 수행 횟수를 기록하고 자세가 흐트러지기 전에 마치세요.' },
    { id: 'chinup', label: '친업', category: 'pull', bodyweight: true, unilateral: false, weightLabel: '맨몸', defaultReps: 10, tip: '손바닥이 몸을 향하는 그립으로 수행합니다. 가능한 실제 횟수를 기록하세요.' },
    { id: 'db-row', label: '원암 덤벨 로우', category: 'pull', bodyweight: false, unilateral: true, weightLabel: '덤벨 한 개 kg', defaultReps: 10, tip: '횟수는 한쪽 기준입니다. 양쪽을 수행한 뒤 한 세트로 기록하세요.' },
    { id: 'lat-pulldown', label: '랫풀다운', category: 'pull', bodyweight: false, unilateral: false, weightLabel: '머신 표시 kg', defaultReps: 10, tip: '같은 머신과 설정을 사용해야 지난 중량과 비교하기 쉽습니다.' },
    { id: 'goblet-squat', label: '고블릿 스쿼트', category: 'lower', bodyweight: false, unilateral: false, weightLabel: '덤벨 한 개 kg', defaultReps: 10, tip: '덤벨 하나를 가슴 앞에 들고 수행하세요. 표시 중량은 그 덤벨 하나의 무게입니다.' },
    { id: 'db-rdl', label: '덤벨 루마니안 데드리프트', category: 'lower', bodyweight: false, unilateral: false, weightLabel: '덤벨 한 손당 kg', defaultReps: 10, tip: '덤벨 하나의 중량을 입력하세요. 무릎을 약간 굽히고 엉덩이를 뒤로 보내며 제어합니다.' },
    { id: 'split-squat', label: '스플릿 스쿼트', category: 'lower', bodyweight: true, unilateral: true, weightLabel: '맨몸', defaultReps: 10, tip: '횟수는 한쪽 기준입니다. 필요하면 지지대를 잡고 양쪽을 수행하세요.' },
    { id: 'stepup', label: '스텝업', category: 'lower', bodyweight: true, unilateral: true, weightLabel: '맨몸', defaultReps: 10, tip: '흔들리지 않는 낮은 발판부터 시작하세요. 양쪽 수행 후 한쪽 횟수를 기록합니다.' },
    { id: 'bodyweight-squat', label: '맨몸 스쿼트', category: 'lower', bodyweight: true, unilateral: false, weightLabel: '맨몸', defaultReps: 10, tip: '동작을 제어하고 편안한 깊이에서 반복하세요.' },
    { id: 'back-raise', label: '백 익스텐션', category: 'lower', bodyweight: true, unilateral: false, weightLabel: '맨몸', defaultReps: 10, tip: '몸통을 과하게 젖히지 말고 엉덩이와 몸통을 제어하세요.' }
  ].map(Object.freeze));
  const SOURCE_URL = 'https://www.jimwendler.com/blogs/jimwendler-com/krypteia-2-days-week';
  const IMPLEMENTATION_NOTES = Object.freeze({
    warmup: '앱 준비세트는 TM 40%와 50%로 정했습니다. 필요하면 그 전에 빈 봉 등 추가 준비를 하세요.',
    wave: '네 종목을 모두 마치면 다음 파동으로 이동합니다. 주 2회 기준 3파동은 12회·약 6주입니다.',
    deload: '선택 디로드는 네 종목의 40/50/60% 5회 세트만 수행하는 앱 운영 설정입니다. 기본값은 꺼짐입니다.',
    rest: '휴식 기본값은 워밍업 1분, 메인·FSL 3분입니다. 공식 프로그램의 고정 휴식 규정으로 제시하지 않습니다.'
  });

  const nfmt = value => Number.isInteger(Number(value)) ? String(Number(value)) : Number(value).toFixed(1);
  const numberOr = (value, fallback) => Number.isFinite(Number(value)) ? Number(value) : fallback;
  const integer = (value, fallback) => Number.isSafeInteger(Number(value)) ? Number(value) : fallback;
  const waveNumber = wave => Math.min(4, Math.max(1, integer(wave, 1)));
  const roundLoad = value => {
    const weight = Number(value);
    return Number.isFinite(weight) ? Math.max(0, Math.round((weight + 1e-9) / LOAD_STEP) * LOAD_STEP) : 0;
  };
  const exerciseById = id => EXERCISES.find(exercise => exercise.id === id) || null;

  function optionsFor(lift, slot) {
    if (!ORDER.includes(lift) || !['a', 'b'].includes(slot)) return [];
    const category = LIFTS[lift].region === 'upper' ? 'lower' : slot === 'a' ? 'push' : 'pull';
    return EXERCISES.filter(exercise => exercise.category === category);
  }

  function defaultExercises(lift) {
    if (!ORDER.includes(lift)) return null;
    return LIFTS[lift].region === 'lower'
      ? { a: 'incline-pushup', b: 'inverted-row' }
      : { a: 'goblet-squat', b: 'db-rdl' };
  }

  function scheme(wave) {
    const w = waveNumber(wave);
    const pcts = w === 1 ? [.65, .75, .85] : w === 2 ? [.7, .8, .9] : w === 3 ? [.75, .85, .95] : [.4, .5, .6];
    return { label: w === 4 ? '디로드' : `5’s PRO · ${w}파동`, pcts, reps: [5, 5, 5], deload: w === 4 };
  }

  function barbellRow(id, label, stage, pct, reps, tm, rest) {
    const exactKg = Number((Math.max(0, numberOr(tm, 0)) * pct).toFixed(6));
    return { id, label, stage, pct, exactKg, kg: Math.max(20, roundLoad(exactKg)), reps, rest, pr: false };
  }

  function warmup(tm) {
    return [.4, .5].map((pct, index) => barbellRow(`warm${index}`, `준비 ${index + 1} · ${nfmt(pct * 100)}%`, 'warm', pct, 5, tm, 60));
  }

  function mainSets(wave, tm) {
    const plan = scheme(wave);
    return plan.pcts.map((pct, index) => barbellRow(`main${index}`, `${plan.deload ? '디로드' : '메인'} ${index + 1} · ${nfmt(pct * 100)}%`, 'main', pct, 5, tm, plan.deload ? 60 : 180));
  }

  function fslSets(wave, tm) {
    const plan = scheme(wave);
    if (plan.deload) return [];
    return Array.from({ length: 5 }, (_, index) => barbellRow(`fsl${index}`, `FSL ${index + 1}/5 · ${nfmt(plan.pcts[0] * 100)}%`, 'fsl', plan.pcts[0], 5, tm, 180));
  }

  function blocks(lift, wave, tm) {
    if (!ORDER.includes(lift)) return [];
    const deload = scheme(wave).deload;
    const rows = deload ? mainSets(wave, tm) : [...warmup(tm), ...mainSets(wave, tm), ...fslSets(wave, tm)];
    return rows.map((row, index) => ({
      ...row,
      number: index + 1,
      assistSlot: deload ? null : index % 2 === 0 ? 'a' : 'b',
      assistIndex: deload ? null : Math.floor(index / 2)
    }));
  }

  function nextPosition(position, deload = false) {
    const cycle = Math.max(1, integer(position?.cycle, 1));
    const wave = waveNumber(position?.wave);
    const liftIndex = Math.min(3, Math.max(0, integer(position?.liftIndex, 0)));
    if (liftIndex < 3) return { cycle, wave, liftIndex: liftIndex + 1, newCycle: false };
    if (wave < (deload ? 4 : 3)) return { cycle, wave: wave + 1, liftIndex: 0, newCycle: false };
    return { cycle: cycle + 1, wave: 1, liftIndex: 0, newCycle: true };
  }

  function calendarWeek(wave, liftIndex) {
    const index = Math.min(3, Math.max(0, integer(liftIndex, 0)));
    return (waveNumber(wave) - 1) * 2 + Math.floor(index / 2) + 1;
  }

  const api = { LOAD_STEP, ASSISTANCE_SET_COUNT, LIFTS, ORDER, EXERCISES, SOURCE_URL, IMPLEMENTATION_NOTES,
    nfmt, roundLoad, exerciseById, optionsFor, defaultExercises, scheme, warmup, mainSets, fslSets, blocks, nextPosition, calendarWeek };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.KrypteiaLogic = api;
})(typeof window !== 'undefined' ? window : globalThis);
