/* 1000% AWESOME TRAIN — mobile UI. All records stay in this browser. */
(function () {
  'use strict';
  const L = window.AwesomeLogic, M = window.AwesomeModel;
  if (!L || !M) {
    document.body.textContent = '앱 파일을 모두 올려주세요. logic.js · model.js · app.js가 필요합니다.';
    return;
  }
  const STORAGE = 'awesome_train_kr_v1';
  const LEGACY_KEYS = ['krypteia_train_kr_v1', '531_train_kr_v1'];
  const SLOTS = ['push', 'pull', 'core'];
  const SLOT_NAMES = { push: '밀기', pull: '당기기', core: '한 다리 · 복근' };
  const $ = (selector, root = document) => root.querySelector(selector);
  const all = (selector, root = document) => Array.from(root.querySelectorAll(selector));
  const esc = value => String(value ?? '').replace(/[&<>"']/g, character => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[character]));
  const fmt = L.nfmt;
  const badge = (text, style = '') => `<span class="badge ${style}">${esc(text)}</span>`;
  const finite = value => value !== '' && value !== null && value !== undefined && Number.isFinite(Number(value));
  const repsValid = (value, empty = true) => (empty && value === '') || (finite(value) && Number.isSafeInteger(Number(value)) && Number(value) >= 0 && Number(value) <= 9999);
  const kgValid = (value, empty = true) => (empty && value === '') || (finite(value) && Number(value) >= 0 && Number(value) <= 9999);
  function secText(seconds) {
    const n = Math.max(0, Math.ceil(seconds || 0));
    return String(Math.floor(n / 60)).padStart(2, '0') + ':' + String(n % 60).padStart(2, '0');
  }
  function durationText(ms) {
    const n = Math.floor(Math.max(0, ms || 0) / 1000), h = Math.floor(n / 3600), m = Math.floor(n % 3600 / 60);
    return h ? `${h}시간 ${m}분 ${n % 60}초` : `${m}분 ${n % 60}초`;
  }
  function dateStamp() {
    try { return new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Seoul' }); }
    catch (_) { return new Date().toISOString().slice(0, 10); }
  }
  let state, rawStored = null, storageError = '', writeError = '', originalUnreadable = false;
  let currentTab = 'today', selectedRowId = null, installPrompt = null, toastTimeout, wakeLock = null;
  let alertAudio = null, audioPrimed = false, lastPhase = -1;

  try {
    rawStored = localStorage.getItem(STORAGE);
    if (rawStored !== null) {
      const parsed = JSON.parse(rawStored);
      if (!M.validState(parsed)) throw Error('invalid current backup');
      state = M.migrateState(parsed);
    } else {
      state = M.migrateState(null);
      let adoptedTM = false;
      const failures = [];
      for (const key of LEGACY_KEYS) {
        const text = localStorage.getItem(key);
        if (!text) continue;
        try {
          const old = JSON.parse(text);
          if (!M.validLegacy(old)) throw Error('invalid legacy backup');
          if (!adoptedTM) { state = M.importLegacy(old); adoptedTM = true; }
          else M.addLegacyArchive(state, old);
        } catch (_) { failures.push(key.startsWith('krypteia') ? '크립테이아' : '이전 531'); }
      }
      if (adoptedTM) state.migrationNotice = '이전 앱의 TM과 기록을 가져왔습니다. TM을 확인하면 새 프로그램의 첫 훈련을 시작합니다. 이전 앱의 원본 저장값도 유지됩니다.';
      if (failures.length) state.migrationNotice = (state.migrationNotice || '') + ` ${failures.join(' · ')}의 일부 저장값은 읽지 못했습니다. 원본은 그대로 남아 있습니다.`;
    }
  } catch (_) {
    originalUnreadable = true;
    state = M.migrateState(null);
    storageError = '저장 데이터를 읽지 못했습니다. 기존 값을 덮어쓰지 않습니다. 설정에서 원본을 백업하거나 올바른 JSON 백업을 복원하세요.';
  }

  const get = (create = false) => M.getSession(state, create);
  const plan = (session = get()) => session?.plan || L.buildPlan(state.dayIndex, state.week, state.tm, state.settings);
  const dayLetter = index => ['A', 'B', 'C'][index] || 'A';
  function storageBanner() {
    const element = $('#storage-banner');
    if (!element) return;
    element.hidden = !(storageError || writeError);
    element.textContent = storageError || writeError;
  }
  function notify(message) {
    const element = $('#toast');
    if (!element) return;
    element.textContent = message;
    element.classList.add('show');
    clearTimeout(toastTimeout);
    toastTimeout = setTimeout(() => element.classList.remove('show'), 4400);
  }
  function save() {
    if (storageError) { storageBanner(); return false; }
    try {
      if (localStorage.getItem(STORAGE) !== rawStored) {
        storageError = '다른 창에서 기록이 변경되었습니다. 이 화면은 덮어쓰지 않습니다. 필요한 입력을 JSON 백업한 뒤 새로고침하세요.';
        storageBanner(); notify(storageError); return false;
      }
      const serialized = JSON.stringify(state);
      localStorage.setItem(STORAGE, serialized);
      rawStored = serialized;
      writeError = '';
      storageBanner();
      return true;
    } catch (_) {
      writeError = '저장 실패: 입력이 이 화면에만 남아 있습니다. 설정에서 JSON 백업을 내려받아 주세요.';
      storageBanner(); notify(writeError); return false;
    }
  }
  function hasWorkInProgress(session = get()) {
    if (!session || session.completedAt !== null && session.completedAt !== undefined) return false;
    if (session.startedAt !== null && session.startedAt !== undefined) return true;
    if (Object.values(session.barbell || {}).some(row => row?.done || row?.draft !== '' && row?.draft !== null && row?.draft !== undefined)) return true;
    return Object.values(session.assistance || {}).some(entry => entry && (entry.sets?.some(Boolean) || entry.drafts?.some(draft => draft && (draft.reps !== '' || draft.kg !== ''))));
  }
  function refreshEmptySnapshot() {
    const session = get();
    if (session && !hasWorkInProgress(session)) delete state.sessions[session.key];
  }
  function modeChangeAllowed() {
    return state.dayIndex === 0 && [1, 4, 8].includes(state.week) && !hasWorkInProgress();
  }
  function setTab(tab) {
    if (!['today', 'week', 'timers', 'history', 'settings'].includes(tab)) return;
    currentTab = tab;
    all('.view').forEach(element => element.classList.toggle('hidden', element.id !== 'view-' + tab));
    all('[data-tab]').forEach(element => element.classList.toggle('active', element.dataset.tab === tab));
    render();
    window.scrollTo({ top: 0, behavior: 'instant' });
  }
  function render() {
    ({ today: renderToday, week: renderWeek, timers: renderTimers, history: renderHistory, settings: renderSettings })[currentTab]();
    storageBanner(); tick();
  }
  function tmFields(prefix, disabled = false) {
    return Object.entries(L.LIFTS).map(([id, lift]) => `<label class="settings-tm" for="${prefix}-${id}"><span>${esc(lift.label)} (kg)</span><input id="${prefix}-${id}" class="input" type="number" min="20" max="500" step="2.5" inputmode="decimal" ${prefix === 'setup' ? 'data-setup-tm' : 'data-tm'}="${id}" value="${state.tm[id]}" ${disabled ? 'disabled' : ''} required></label>`).join('');
  }
  function setupCard() {
    const initial = state.reviewReason === 'initial' || !state.reviewReason;
    const afterTest = state.reviewReason === 'test';
    return `<section class="card setup-card">
      <div class="eyebrow">${initial ? '시작 전 한 번' : afterTest ? '새 블록 시작 전' : '다음 단계 시작 전'}</div>
      <h2>${initial ? 'Training Max 확인' : '다음 훈련의 TM 확인'}</h2>
      <p>이 프로그램의 기준은 현재 수행능력의 약 85% TM입니다. 기존 TM에 85%를 다시 곱하는 뜻은 아닙니다. 아래 값은 ${initial ? '입력하거나 가져온 TM을 유지한 값' : '지금까지 사용한 TM'}입니다.</p>
      ${afterTest ? '<p class="info-box">TM 확인 세트의 실제 횟수와 자세를 돌아보세요. TM 100%에서 강하고 안정적인 5회가 어려웠다면 TM을 낮춰 다시 확인하세요.</p>' : ''}
      <form id="tm-setup">${tmFields('setup')}
      ${initial ? `<div class="info-box amber"><b>OHP는 현재 능력으로 확인</b><p>과거 57.5kg × 3회·RIR 0 기록만 보면 TM 65kg은 높을 수 있습니다. 현재 기록이 달라졌다면 직접 조정하세요. 52.5kg은 과거 기록을 바탕으로 한 보수적 시작 제안이며 자동 적용되지 않습니다.</p><button class="btn outline" type="button" data-act="suggest-press">OHP 52.5kg 제안값 넣기</button></div>` : `<div class="review-actions btn-group"><button class="btn outline" type="button" data-act="hold-tm">현재 TM 그대로 확인</button>${afterTest ? '' : '<button class="btn outline" type="button" data-act="increase-tm">증량 후보 넣기</button>'}</div>${afterTest ? '' : '<p class="footnote">증량 후보: 스쿼트·데드 +5kg, 벤치·OHP +2.5kg. 여유 있게 수행했을 때만 선택하고 아래 버튼으로 확정하세요.</p>'}`}
      <button class="btn primary full" type="submit">TM 확인하고 시작</button></form>
      <p class="footnote">TM은 자동으로 오르지 않습니다. 단계 전환 때마다 직접 확인합니다.</p>
    </section>`;
  }
  function roleName(role, phase) {
    return role === 'main' ? '5’s PRO' : role === 'supplemental' ? (phase.kind === 'anchor' ? 'FSL 5 × 5' : '보충 5 × 5') : role === 'test' ? 'TM 확인' : '디로드';
  }
  function focusRow(session, p) {
    return p.rows.find(row => row.id === selectedRowId) || p.rows.find(row => !session?.barbell?.[row.id]?.done) || p.rows[p.rows.length - 1];
  }
  function liftOverview(p, session) {
    return p.sections.map((section, index) => {
      const last = section.work[section.work.length - 1];
      const completed = [...section.warm, ...section.work].filter(row => session?.barbell?.[row.id]?.done).length;
      return `<div class="lift-overview"><div class="row spread"><b>${index + 1}. ${esc(L.LIFTS[section.lift].label)}</b>${badge(roleName(section.role, p.phase), 'gray')}</div><p><strong>${section.role === 'supplemental' ? `${fmt(last.kg)}kg × 5회 × 5세트` : section.work.map(row => `${fmt(row.kg)}kg × ${row.reps}`).join(' → ')}</strong></p><small class="small">TM ${fmt(section.tm)}kg · ${completed}/${section.warm.length + section.work.length}세트 기록</small><div class="warmup-summary">${section.warm.map(row => `<span>준비 ${fmt(row.pct * 100)}% <b>${fmt(row.kg)}kg × ${row.reps}</b></span>`).join('')}</div></div>`;
    }).join('<div class="line"></div>');
  }
  function barbellForm(session, row, p) {
    const entry = session?.barbell?.[row.id] || {};
    const value = entry.draft ?? (entry.done ? entry.reps : '');
    const rest = row.stage === 'warm' ? session?.settings?.restWarm ?? state.settings.restWarm : session?.settings?.restWork ?? state.settings.restWork;
    return `<form data-barbell-form="${esc(row.id)}" class="barbell-form">
      <div class="row spread"><div><span class="current-phase">${row.stage === 'warm' ? '워밍업' : roleName(row.stage, p.phase)}</span><h3>${esc(row.label)}</h3></div>${entry.done ? badge('기록됨') : badge(`${secText(rest)} 휴식`, 'gray')}</div>
      <div class="metric">${fmt(row.kg)}<small> kg × ${row.reps}회</small></div>
      <p class="footnote">바벨 포함 · 해당 종목 TM의 ${fmt(row.pct * 100)}% · 2.5kg 단위 반올림</p>
      <div class="record-entry"><label><span class="field-label">실제 횟수</span><input class="input" type="number" min="0" max="9999" step="1" inputmode="numeric" data-barbell-draft="${esc(row.id)}" aria-label="${esc(row.label)} 실제 횟수" value="${esc(value)}" placeholder="${row.reps}"></label><button class="btn ${entry.done ? 'outline' : 'primary'}" type="submit">${entry.done ? '기록 수정' : `${row.reps}회 / 입력값 기록`}</button></div>
      <p class="footnote">빈칸에서 누르면 목표 ${row.reps}회를 저장합니다. 수행하지 못한 횟수는 실제 숫자로 바꾸세요.${entry.done ? ' 수정은 휴식을 다시 시작하지 않습니다.' : ''}</p>
    </form>`;
  }
  function wholePlan(p, session, focused) {
    return `<details class="card plan-details"><summary>오늘 중량표 · 세트 직접 선택</summary>${p.sections.map((section, index) => `<div class="lift-section"><h3>${index + 1}. ${esc(L.LIFTS[section.lift].label)} · ${roleName(section.role, p.phase)}</h3><div class="table-scroll"><table><thead><tr><th>세트</th><th>kg × 횟수</th><th>휴식</th><th>기록</th></tr></thead><tbody>${[...section.warm, ...section.work].map(row => `<tr class="${row.id === focused.id ? 'current-row' : ''}"><td><button class="text-button" type="button" data-focus="${esc(row.id)}">${esc(row.label.split(' · ').slice(1).join(' · '))}</button></td><td>${fmt(row.kg)} × ${row.reps}</td><td>${secText(row.stage === 'warm' ? session?.settings?.restWarm ?? state.settings.restWarm : session?.settings?.restWork ?? state.settings.restWork)}</td><td>${session?.barbell?.[row.id]?.done ? `${session.barbell[row.id].reps}회 ✓` : '—'}</td></tr>`).join('')}</tbody></table></div></div>`).join('')}</details>`;
  }
  function previousText(record, exercise) {
    if (!record) return '지난 기록 없음';
    const load = exercise.bodyweight ? record.kg > 0 ? '맨몸 + ' + fmt(record.kg) + 'kg' : '맨몸' : record.kg === null ? '맨몸' : fmt(record.kg) + 'kg';
    return `${load} × ${record.reps}회${exercise.unilateral ? ' / 한쪽' : ''}`;
  }
  function assistanceCard(session, p, slot) {
    const choices = session?.choices || state.assistanceSelections[state.dayIndex] || L.defaultExercises(state.dayIndex);
    const exerciseId = choices[slot], exercise = L.exerciseById(exerciseId);
    const entry = session?.assistance?.[slot];
    const locked = !!entry?.sets?.some(Boolean);
    const previous = exercise ? session ? M.assistReference(state, session, slot) : M.lastAssistanceSets(state, exercise.id) : [];
    const sets = entry?.sets || [];
    const repetitions = sets.reduce((total, record) => total + (record ? record.reps * (exercise?.repMultiplier || 1) : 0), 0);
    const completed = sets.filter(Boolean).length;
    const minimum = p.assistMin, maximum = p.assistMax;
    return `<section class="card assist-card" data-category="${slot}"><div class="section-head compact"><div><div class="eyebrow">보조운동 · ${SLOT_NAMES[slot]}</div><h3>${minimum}–${maximum}회 목표</h3></div>${badge(exercise ? `${completed}/5세트` : '생략', 'gray')}</div>
      <label><span class="field-label">종목 선택</span><select class="input" data-assist-choice="${slot}" ${locked ? 'disabled' : ''}><option value="" ${!exercise ? 'selected' : ''}>이번 훈련 생략</option>${L.optionsFor(slot).map(item => `<option value="${esc(item.id)}" ${item.id === exerciseId ? 'selected' : ''}>${esc(item.label)}</option>`).join('')}</select></label>
      ${exercise ? `<p class="footnote">${esc(exercise.tip)} ${exercise.unilateral ? '각 세트에는 한쪽 횟수를 적고, 목표 합계에는 양쪽을 더합니다.' : ''}</p><div class="row spread category-progress"><b>${repetitions}회 기록</b><span class="small">${repetitions >= minimum ? '목표 하한 충족' : `하한까지 ${minimum - repetitions}회`} · 휴식 ${secText(session?.settings?.restAssist ?? state.settings.restAssist)}</span></div><div class="progress"><div class="progress-fill" style="width:${Math.min(100, repetitions / minimum * 100)}%"></div></div>
        ${Array.from({ length: L.ASSISTANCE_SET_COUNT }, (_, index) => {
          const saved = sets[index], draft = entry?.drafts?.[index] || { reps: '', kg: '' }, last = previous[index];
          return `<form class="assist-record-form assist-set-row" data-assist-form="${slot}" data-set-index="${index}"><div class="line"></div><div class="row spread"><b>${index + 1}세트</b>${saved ? badge(`${saved.reps}회 기록`) : '<span class="small">미기록</span>'}</div><div class="assist-last"><span>${esc(previousText(last, exercise))}</span></div><div class="grid2">${exercise.bodyweight ? '<div class="bodyweight-label"><span class="field-label">중량</span><b>맨몸</b></div>' : `<label><span class="field-label">${esc(exercise.weightLabel)}</span><input class="input" type="number" min="0" max="9999" step="0.25" inputmode="decimal" data-assist-kg aria-label="${SLOT_NAMES[slot]} ${index + 1}세트 중량" value="${esc(draft.kg)}" placeholder="kg" required></label>`}<label><span class="field-label">이번 횟수${exercise.unilateral ? ' · 한쪽' : ''}</span><input class="input" type="number" min="0" max="9999" step="1" inputmode="numeric" data-assist-reps aria-label="${SLOT_NAMES[slot]} ${index + 1}세트 횟수" value="${esc(draft.reps)}" placeholder="횟수" required></label></div>${!exercise.bodyweight && last?.kg !== null && last?.kg !== undefined ? `<button class="text-button" type="button" data-use-last-weight="${slot}" data-set-index="${index}">지난 중량 ${fmt(last.kg)}kg 사용</button>` : ''}<button class="btn ${saved ? 'outline' : 'primary'} full" type="submit">${saved ? `${index + 1}세트 수정` : `${index + 1}세트 기록`}</button></form>`;
        }).join('')}<p class="footnote">지난 기록은 비교용입니다. 숫자를 입력하고 기록 버튼을 눌러야 수행으로 저장됩니다. 목표를 채웠거나 피곤하면 남은 세트는 비워두고 마쳐도 됩니다.</p>` : '<p>오늘은 이 범주의 기록을 생략합니다.</p>'}
    </section>`;
  }
  function preparationCard(p) {
    const normal = ['leader', 'anchor'].includes(p.phase.kind);
    return `<details class="card protocol-note"><summary>훈련 전 준비${normal ? ` · 점프 / 던지기 ${p.phase.prepReps}회` : ''}</summary><p>가볍게 몸을 데우고 관절을 움직인 뒤, 빈 봉 20kg으로 동작을 확인하세요. 종목별 준비세트 중량은 위에 표시됩니다.</p>${normal ? `<p>원문은 점프나 메디신볼 던지기 총 ${p.phase.prepReps}회를 제시합니다. 편안하게 수행 가능한 동작을 선택하세요. 체중이나 관절 상태 때문에 충격이 부담되면 강요하지 않고 낮은 강도의 준비 동작으로 바꿉니다.</p>` : '<p>이번 단계는 회복 또는 TM 적정성을 확인하는 훈련입니다. 모든 반복은 제어 가능한 자세로 수행하세요.</p>'}<p class="footnote">준비 동작은 선택 안내이며 세트 완료 조건에 포함하지 않습니다.</p></details>`;
  }
  function renderToday() {
    const session = get(), p = plan(session), row = focusRow(session, p);
    const doneCount = p.rows.filter(item => session?.barbell?.[item.id]?.done).length;
    const workout = (state.week - 1) * 3 + state.dayIndex + 1;
    const protocol = ['deload', 'test'].includes(p.phase.kind);
    $('#view-today').innerHTML = `<div class="row spread"><div><div class="eyebrow">1000% AWESOME · 주 3회</div><h1 class="page-title" id="today-title">${state.tmReviewed ? '훈련 ' + dayLetter(state.dayIndex) : '훈련 준비'}</h1></div>${badge(`${workout} / 33회`, 'gray')}</div><p class="subtitle">블록 ${state.block} · ${state.week}/11주차 · ${esc(p.phase.label)}</p>
      <div id="busy-day-entry"><button class="btn outline full" data-busy-open>바쁜 날 · K Boges</button></div>
      ${state.migrationNotice ? `<div class="info-box">${esc(state.migrationNotice)}<button class="text-button" data-act="dismiss-migration">확인</button></div>` : ''}
      ${!state.tmReviewed ? setupCard() : `<section class="card special"><div class="row spread"><div class="eyebrow">오늘의 순서</div>${badge(protocol ? p.phase.kind === 'test' ? 'TM 확인' : '디로드' : state.settings.mode + ' · 모두 5회')}</div>${liftOverview(p, session)}<p class="footnote">${p.phase.kind === 'test' ? 'TM 100%에서 강하고 안정적인 5회가 목표입니다. 자세를 유지할 수 없으면 실제 횟수에서 마칩니다.' : p.phase.kind === 'deload' ? '디로드 본세트는 5 / 3 / 1 / 1회로 낮춰 수행합니다.' : '메인과 보충 세트는 모두 5회. 마지막 세트도 정해진 5회로 마칩니다.'}</p></section>
      <div class="session-clock"><div><small>총 운동 시간</small><strong data-elapsed>${durationText(M.sessionDuration(session))}</strong></div><button class="btn outline" data-act="session-toggle">${session?.runningSince !== null && session?.runningSince !== undefined ? '시간 일시정지' : session?.startedAt !== null && session?.startedAt !== undefined ? '시간 계속' : '훈련 시작'}</button></div>
      ${preparationCard(p)}<div class="section-head"><h3>바벨 세트 기록</h3>${badge(`${doneCount} / ${p.rows.length}세트`, 'gray')}</div><div class="progress" aria-label="바벨 진행"><div class="progress-fill" style="width:${doneCount / p.rows.length * 100}%"></div></div>
      <div class="step-track" aria-label="바벨 세트 선택">${p.rows.map((item, index) => `<button class="step-chip ${item.id === row.id ? 'active' : ''} ${session?.barbell?.[item.id]?.done ? 'complete' : ''}" data-focus="${esc(item.id)}" aria-label="${esc(item.label)}" aria-pressed="${item.id === row.id}">${index + 1}</button>`).join('')}</div>
      <section class="card block-card"><div class="block-title"><b>${p.rows.indexOf(row) + 1} / ${p.rows.length}세트</b><span>세트 기록 → 휴식</span></div>${barbellForm(session, row, p)}</section>${wholePlan(p, session, row)}
      <div class="section-head"><h3>마무리 보조운동</h3>${badge('범주마다 5칸', 'gray')}</div><p class="footnote">${p.assistMin}–${p.assistMax}회는 각 범주의 총 목표입니다. 한 세트마다 최대 횟수까지 할 필요는 없습니다.${protocol ? ' 회복 상태에 따라 줄이거나 생략해도 됩니다.' : ''}</p>${SLOTS.map(slot => assistanceCard(session, p, slot)).join('')}
      <details class="card session-notes"><summary>컨디션 · 메모</summary><label><span class="field-label">컨디션</span><select class="input" data-condition>${['미입력', '좋음', '보통', '나쁨'].map(value => `<option ${value === (session?.condition || '미입력') ? 'selected' : ''}>${value}</option>`).join('')}</select></label><label><span class="field-label">메모</span><textarea class="input" rows="3" data-notes>${esc(session?.notes || '')}</textarea></label></details>
      <button class="btn primary full complete-button" data-act="complete">훈련 완료 · 다음 순서</button><p class="footnote center">${state.dayIndex === 2 ? 'A·B·C를 마치면 다음 주차로 이동합니다.' : '완료하면 훈련 ' + dayLetter(state.dayIndex + 1) + '로 이동합니다.'} 날짜가 바뀌어도 자동으로 건너뛰지 않습니다.</p>`}`;
  }
  function renderWeek() {
    const records = Object.values(state.sessions || {});
    $('#view-week').innerHTML = `<div class="eyebrow">3회씩 · 완료한 만큼 전진</div><h1 class="page-title">훈련 흐름</h1><p class="subtitle">블록 ${state.block} · 리더 2사이클 → 디로드 → 앵커 → TM 확인</p>${Array.from({ length: 11 }, (_, index) => index + 1).map(week => {
      const recorded = records.find(item => item.block === state.block && item.week === week);
      const phase = L.phaseInfo(week), wave = L.scheme(recorded?.settings?.mode || state.settings.mode, week);
      return `<section class="card"><div class="row spread"><h3>${week}주차</h3>${badge(phase.label, phase.kind === 'anchor' ? 'blue' : phase.kind === 'leader' ? 'gray' : 'amber')}</div><p>${wave.pcts.map(value => fmt(value * 100)).join(' / ')}% TM · ${wave.reps.join(' / ')}회</p>${[0, 1, 2].map(day => {
        const session = records.find(item => item.block === state.block && item.week === week && item.dayIndex === day);
        const current = week === state.week && day === state.dayIndex;
        const p = session?.plan || L.buildPlan(day, week, state.tm, state.settings);
        return `<div class="week-card ${current ? 'current-week' : ''}"><div class="week-number">${dayLetter(day)}</div><div class="week-main"><b>${p.sections.map(section => esc(L.LIFTS[section.lift].label)).join(' → ')}</b><p>${session?.completedAt !== null && session?.completedAt !== undefined ? '저장 완료' : current ? '지금 할 훈련' : '대기'}</p></div>${current ? '<button class="btn tiny" data-tab="today">열기</button>' : session?.completedAt !== null && session?.completedAt !== undefined ? badge('완료') : ''}</div>`;
      }).join('')}${[3, 6, 10, 11].includes(week) ? '<p class="footnote">이 주차가 끝나면 다음 훈련 전 TM을 확인합니다.</p>' : ''}</section>`;
    }).join('')}<div class="info-box">한 주차는 훈련 A·B·C, 총 3회입니다. 쉬는 날이 늘어나도 기록을 완료한 순서로 진행합니다. 11주차까지 마치면 다음 블록을 시작합니다.</div>${programHelp()}`;
  }
  function buildTabata(settings) {
    const phases = [{ name: '준비', seconds: 5 }];
    for (let set = 1; set <= settings.tabSets; set++) {
      for (let round = 1; round <= settings.tabRounds; round++) {
        phases.push({ name: `${set}세트 ${round}/${settings.tabRounds} · 운동`, seconds: settings.tabWork });
        if (round < settings.tabRounds && settings.tabRest) phases.push({ name: `${set}세트 ${round}/${settings.tabRounds} · 휴식`, seconds: settings.tabRest });
      }
      if (set < settings.tabSets && settings.tabBetween) phases.push({ name: '세트 사이 회복', seconds: settings.tabBetween });
    }
    return phases;
  }
  function phaseAt(phases, elapsed) {
    let remaining = Math.max(0, elapsed);
    for (let index = 0; index < phases.length; index++) {
      if (remaining < phases[index].seconds) return { ...phases[index], index, remaining: phases[index].seconds - remaining };
      remaining -= phases[index].seconds;
    }
    return { name: '완료', index: phases.length, remaining: 0 };
  }
  const timerRemaining = timer => !timer ? 0 : timer.running ? Math.max(0, timer.endAt - Date.now()) : Math.max(0, timer.remainingMs || 0);
  function renderTimers() {
    const timer = state.timer;
    $('#view-timers').innerHTML = `<div class="eyebrow">REST & INTERVAL</div><h1 class="page-title">타이머</h1><div class="timer-card"><div class="timer-description">${esc(timer?.label || '필요한 휴식을 선택하세요')}</div><div class="timer-digits" id="timer-digits">${secText(timerRemaining(timer) / 1000)}</div><div class="timer-description" id="timer-phase"></div>${timer ? `<div class="timer-controls"><button class="btn" data-timer-action="toggle">${timer.running ? '일시정지' : timer.finished ? '다시 시작' : '계속'}</button><button class="btn outline" data-timer-action="plus">+30초</button><button class="btn outline" data-timer-action="stop">종료</button></div>` : ''}</div><div class="grid2"><button class="timer-mode-card" data-rest="60"><b>1분 휴식</b><small>준비 · 보조운동</small></button><button class="timer-mode-card" data-rest="180"><b>3분 휴식</b><small>메인 · 보충 세트</small></button></div>
      <section class="card tabata-card"><h3>타바타 타이머</h3><div class="grid2">${[['tabWork', '운동 (초)', 5, 180], ['tabRest', '휴식 (초)', 0, 120], ['tabRounds', '라운드', 1, 30], ['tabSets', '세트', 1, 10], ['tabBetween', '세트 간 휴식 (초)', 0, 300]].map(([key, title, min, max]) => `<label><span class="field-label">${title}</span><input class="input" type="number" min="${min}" max="${max}" inputmode="numeric" data-setting="${key}" value="${state.settings[key]}"></label>`).join('')}</div><p class="footnote">준비 5초 포함 · 마지막 라운드 뒤 휴식 제외 · +30초는 현재 구간을 늘립니다.</p><button class="btn primary full" data-act="tabata">타바타 시작</button></section><div class="info-box">앱에 돌아오면 저장된 시각으로 남은 시간을 맞춥니다. 화면 잠금이나 백그라운드 중 정확한 시점의 소리·진동은 기기와 브라우저에 따라 제한됩니다.</div>`;
  }
  function archiveData(archive) { return archive?.data || archive?.raw || archive?.state || archive?.backup || archive; }
  function archiveName(archive) {
    const raw = archiveData(archive);
    return raw?.program === 'krypteia-2day' || raw?.program?.includes?.('krypteia') || archive?.source?.includes?.('krypteia') ? '크립테이아' : '이전 531';
  }
  function historyCard(record, legacy = false) {
    const session = record.key ? state.sessions[record.key] : null;
    const p = record.plan || session?.plan;
    const title = legacy ? L.LIFTS[record.lift || record.day]?.label || record.day || '이전 훈련' : `훈련 ${dayLetter(record.dayIndex ?? session?.dayIndex)} · ${p?.sections?.map(section => L.LIFTS[section.lift].label).join(' + ') || record.label || '1000% Awesome'}`;
    const summary = record.summary || (session ? M.summaryFor(session) : null);
    const phase = record.week ? L.phaseInfo(record.week).label : '';
    return `<details class="card history-card"><summary><span><b>${esc(title)}</b><small>${esc(record.date || '')} · ${legacy ? esc(record.mode || '이전 기록') : `블록 ${record.block || session?.block || '—'} / ${record.week || session?.week || '—'}주차 · ${esc(phase)}`}</small></span><span class="history-time">${durationText(record.durationMs || record.elapsedMs || 0)}</span></summary><div class="history-body">${summary?.last ? `<p>${esc(summary.last)}</p>` : ''}${summary?.details ? `<pre>${esc(summary.details)}</pre>` : ''}${legacy && record.pullupSets?.length ? `<p>풀업 ${record.pullupSets.map(value => value === null || value === '' ? '—' : esc(value)).join(' / ')}회</p>` : ''}${record.notes ? `<p>메모: ${esc(record.notes)}</p>` : ''}</div></details>`;
  }
  function renderHistory() {
    const records = state.history.slice().sort((a, b) => (b.timestamp || b.completedAt || 0) - (a.timestamp || a.completedAt || 0));
    $('#view-history').innerHTML = `<div class="eyebrow">TRAINING ARCHIVE</div><div class="row spread"><h1 class="page-title">훈련 기록</h1>${badge(records.length + '회', 'gray')}</div><div class="btn-group export-actions"><button class="btn outline" data-act="export-json">JSON 백업</button><button class="btn outline" data-act="export-csv">CSV 저장</button></div><button class="btn outline full" data-busy-open>K Boges 기록 보기</button>${records.length ? records.map(record => historyCard(record)).join('') : '<div class="card empty-state"><h3>첫 훈련을 기다리고 있어요</h3><p>훈련을 완료하면 실제 횟수와 총 운동 시간이 여기에 남습니다.</p></div>'}${(state.legacyArchives || []).map((archive, index) => {
      const raw = archiveData(archive), history = raw?.history || [];
      return `<details class="legacy-archive"><summary>${archiveName(archive)} 기록 보관함 · ${history.length}회</summary><p class="footnote">이전 프로그램 기록은 원본으로 보관합니다.</p>${history.slice().reverse().map(record => historyCard(record, true)).join('')}<button class="btn outline full" data-export-archive="${index}">이전 앱 원본 JSON</button></details>`;
    }).join('')}`;
  }
  function programHelp() {
    return `<details class="card"><summary>프로그램 기준과 앱 설정</summary><p><b>원문 기준</b> — Jim Wendler, 5/3/1 Forever의 1000% Awesome(인쇄 74–77쪽). 주 3회 분할, 5’s PRO, 리더 80–85% 보충 5×5와 25–50회 보조운동, 5’s PRO 앵커의 FSL 5×5와 50–100회 보조운동을 반영합니다.</p><p><b>이 앱의 운영</b> — 리더 2사이클 후 디로드, 앵커 1사이클 후 TM 확인으로 11주를 구성했습니다. 디로드·TM 확인은 A 스쿼트 / B 벤치 / C 데드·OHP로 나눕니다. 준비 40/50/60%, 휴식 기본값, 보조운동 범주마다 5개 기록칸, 2.5kg 반올림은 앱 설정입니다.</p><p>531/351은 중량 퍼센트의 진행 순서입니다. 두 방식 모두 메인세트는 5회이며, 원문의 앵커 선택지 중 5’s PRO + FSL을 사용합니다. TM은 현재 실제 수행능력의 약 85%로 잡고 반복의 질로 확인하세요.</p><p class="footnote">원문 점프·던지기 안내는 리더 10회, 앵커 20회입니다. 실제 수행 가능 여부에 맞춰 준비 동작을 선택합니다. 보조운동의 좌우 합산은 이 앱의 기록 기준입니다.</p></details>`;
  }
  function renderSettings() {
    const locked = hasWorkInProgress(), allowMode = modeChangeAllowed();
    $('#view-settings').innerHTML = `<div class="eyebrow">1000% AWESOME TRAIN · V1</div><h1 class="page-title">설정</h1><section class="card"><h3>Training Max</h3>${tmFields('tm', locked)}<p>${locked ? '진행 중인 훈련을 마치면 TM을 변경할 수 있습니다.' : '새 훈련에 적용할 TM입니다. 완료한 기록은 당시 TM과 중량을 유지합니다.'}</p>${!state.tmReviewed ? '<button class="btn primary full" data-tab="today">TM 확인 화면 열기</button>' : ''}</section>
      <section class="card"><h3>531 / 351 진행 순서</h3><label><span class="field-label">3주 동안의 중량 순서</span><select class="input" data-mode ${allowMode ? '' : 'disabled'}><option value="351" ${state.settings.mode === '351' ? 'selected' : ''}>351 · 3의 주 → 5의 주 → 1의 주</option><option value="531" ${state.settings.mode === '531' ? 'selected' : ''}>531 · 5의 주 → 3의 주 → 1의 주</option></select></label><p><b>두 방식 모두 실제 메인세트는 5회입니다.</b> 351의 2주차도 5 / 5 / 5회입니다.</p><p class="footnote">순서는 1·4·8주차 훈련 A를 시작하기 전에 변경합니다. 입력하거나 시작한 훈련이 있으면 다음 사이클까지 유지됩니다.</p></section>
      <section class="card"><h3>리더 보충 5 × 5</h3>${['squat', 'bench', 'press'].map(lift => `<label class="settings-tm"><span>${L.LIFTS[lift].label}</span><select class="input" data-supplemental="${lift}" ${locked ? 'disabled' : ''}><option value="0.8" ${state.settings.supplementalPct[lift] === .8 ? 'selected' : ''}>80% TM</option><option value="0.85" ${state.settings.supplementalPct[lift] === .85 ? 'selected' : ''}>85% TM</option></select></label>`).join('')}<p>각 보충 종목 자신의 TM을 사용합니다. 기본은 80%이며, 앵커에서는 해당 주 첫 메인세트 중량(FSL)으로 5×5를 수행합니다.</p></section>
      <section class="card"><h3>세트 후 휴식</h3><div class="grid2">${[['restWarm', '워밍업 (초)'], ['restWork', '메인 · 보충 (초)'], ['restAssist', '보조운동 (초)']].map(([key, title]) => `<label><span class="field-label">${title}</span><input class="input" type="number" min="0" max="600" step="15" inputmode="numeric" data-setting="${key}" value="${state.settings[key]}"></label>`).join('')}</div><p>기본은 60 / 180 / 60초입니다. 새로 기록한 세트 뒤에 시작하며 기록 수정 때는 다시 시작하지 않습니다. 변경값은 다음 새 훈련부터 적용됩니다.</p></section>
      <section class="card"><h3>알림 · 설치</h3><label class="toggle-row"><span>타이머 소리</span><input class="toggle" type="checkbox" data-toggle="sound" ${state.settings.sound ? 'checked' : ''}></label><label class="toggle-row"><span>타이머 진동</span><input class="toggle" type="checkbox" data-toggle="vibrate" ${state.settings.vibrate ? 'checked' : ''}></label><button class="btn outline full" data-act="install">홈 화면에 설치</button><p>복귀하면 경과 시간을 복원합니다. 화면 잠금 중 정시 알림은 기기와 브라우저에 따라 제한됩니다.</p></section>
      <section class="card"><h3>백업 · 복원</h3><p>기록은 이 기기의 브라우저에 저장됩니다. 같은 GitHub Pages 주소와 브라우저를 사용하고, 업데이트 전 JSON 백업을 보관하세요.</p><div class="btn-group"><button class="btn primary" data-act="export-json">${window.BusyApp ? '통합 JSON 백업' : 'JSON 백업'}</button><button class="btn outline" data-act="export-csv">CSV 기록</button></div>${window.BusyApp ? '<p class="footnote">통합 JSON에는 Awesome과 K Boges 기록이 함께 들어갑니다. CSV는 Awesome 훈련 기록입니다.</p>' : ''}${originalUnreadable && rawStored !== null ? '<button class="btn outline full" data-act="export-original">읽지 못한 원본 저장값 백업</button>' : ''}<label class="field-label" for="import-json">Awesome · 크립테이아 · 이전 531 JSON</label><input class="input" type="file" id="import-json" accept=".json,application/json"><p class="footnote">Awesome 백업은 현재 기록을 복원합니다. K Boges 항목이 있는 통합 백업은 바쁜 날 기록도 복원합니다. 다른 프로그램 백업은 보관함에 추가합니다. 처음 시작하는 경우에만 이전 TM을 가져옵니다. 기기 사이 자동 동기화는 없습니다.</p></section>${programHelp()}`;
  }

  async function requestWake() {
    try {
      if (!wakeLock && navigator.wakeLock && document.visibilityState === 'visible') {
        wakeLock = await navigator.wakeLock.request('screen');
        wakeLock.addEventListener?.('release', () => { wakeLock = null; });
      }
    } catch (_) { /* Optional browser capability. */ }
  }
  async function releaseWake() {
    try { if (wakeLock) { await wakeLock.release(); wakeLock = null; } } catch (_) { wakeLock = null; }
  }
  function audioElement() {
    if (!alertAudio && typeof window.Audio === 'function') {
      alertAudio = new window.Audio('./timer-alert.mp3');
      alertAudio.preload = 'auto';
    }
    return alertAudio;
  }
  function primeAudio() {
    if (!state.settings.sound || audioPrimed) return;
    try {
      const audio = audioElement();
      if (!audio) return;
      audio.muted = true;
      const played = audio.play();
      if (played?.then) played.then(() => { audio.pause(); audio.currentTime = 0; audio.muted = false; audioPrimed = true; }).catch(() => { audio.muted = false; });
      else { audio.pause(); audio.currentTime = 0; audio.muted = false; audioPrimed = true; }
    } catch (_) { /* Sound can be unavailable without affecting records. */ }
  }
  function playAlert() {
    if (!state.settings.sound) return;
    try { const audio = audioElement(); if (audio) { audio.muted = false; audio.currentTime = 0; audio.play()?.catch?.(() => {}); } } catch (_) { /* No synthesized fallback. */ }
  }
  function startTimer(kind, seconds, label, persist = true) {
    let phases = null, duration = Number(seconds);
    if (kind === 'tabata') { phases = buildTabata(state.settings); duration = phases.reduce((total, phase) => total + phase.seconds, 0); label = '타바타'; }
    if (!(duration > 0)) { stopTimer(persist); return; }
    state.timer = { kind, label: label || '휴식', durationMs: duration * 1000, remainingMs: duration * 1000, endAt: Date.now() + duration * 1000, running: true, finished: false, alerted: false, phases };
    lastPhase = -1;
    primeAudio(); requestWake();
    if (persist) save();
    if (currentTab === 'timers') renderTimers();
    tick();
  }
  function stopTimer(persist = true) {
    state.timer = null; lastPhase = -1;
    if (!get()?.runningSince) releaseWake();
    if (persist) save();
    tick();
  }
  function timerControl(command) {
    const timer = state.timer;
    if (!timer) return;
    if (command === 'stop') { stopTimer(); if (currentTab === 'timers') renderTimers(); return; }
    if (command === 'toggle') {
      if (timer.running) { timer.remainingMs = timerRemaining(timer); timer.running = false; if (!get()?.runningSince) releaseWake(); }
      else { timer.remainingMs = timer.finished ? timer.durationMs : timer.remainingMs; timer.endAt = Date.now() + timer.remainingMs; timer.running = true; timer.finished = false; timer.alerted = false; lastPhase = -1; primeAudio(); requestWake(); }
    }
    if (command === 'plus') {
      const before = timerRemaining(timer);
      if (timer.kind === 'tabata' && Array.isArray(timer.phases) && timer.phases.length) {
        const phase = phaseAt(timer.phases, (timer.durationMs - before) / 1000);
        timer.phases[Math.min(phase.index, timer.phases.length - 1)].seconds += 30;
      }
      timer.remainingMs = before + 30000;
      timer.durationMs += 30000;
      timer.endAt = Date.now() + timer.remainingMs;
      timer.finished = false; timer.alerted = false;
    }
    save(); if (currentTab === 'timers') renderTimers(); tick();
  }
  function tick() {
    all('[data-elapsed]').forEach(element => { element.textContent = durationText(M.sessionDuration(get())); });
    const timer = state.timer, dock = $('#floating-timer');
    document.body.classList.toggle('timer-visible', !!timer);
    if (!timer) { if (dock) dock.hidden = true; return; }
    const left = timerRemaining(timer);
    if (timer.running && left <= 0) {
      timer.running = false; timer.remainingMs = 0; timer.finished = true;
      if (!get()?.runningSince) releaseWake();
      if (!timer.alerted) {
        timer.alerted = true; playAlert();
        try { if (state.settings.vibrate && navigator.vibrate) navigator.vibrate([120, 90, 120]); } catch (_) {}
        notify(timer.label + ' 완료');
      }
      save();
    }
    let detail = timer.finished ? '완료' : timer.running ? '진행 중' : '일시정지';
    if (timer.kind === 'tabata' && Array.isArray(timer.phases)) {
      const phase = phaseAt(timer.phases, (timer.durationMs - left) / 1000);
      detail = phase.name + ' · ' + secText(phase.remaining);
      if (timer.running && lastPhase !== -1 && lastPhase !== phase.index) playAlert();
      lastPhase = phase.index;
    }
    if (dock) dock.hidden = false;
    if ($('#ft-label')) $('#ft-label').textContent = timer.label;
    if ($('#ft-time')) $('#ft-time').textContent = secText(left / 1000);
    if ($('#ft-phase')) $('#ft-phase').textContent = detail;
    all('[data-timer-action="toggle"]').forEach(element => { element.textContent = timer.running ? '일시정지' : timer.finished ? '다시 시작' : '계속'; });
    if ($('#timer-digits')) $('#timer-digits').textContent = secText(left / 1000);
    if ($('#timer-phase')) $('#timer-phase').textContent = detail;
  }
  function allPlannedRecorded(session) {
    const progress = M.sessionProgress(session);
    return progress.barbellDone === progress.barbellTotal && progress.assistanceDone === progress.assistanceTotal;
  }
  function restAfter(session, seconds, label) {
    if (allPlannedRecorded(session)) stopTimer(false);
    else startTimer('rest', seconds, label, false);
  }
  function recordBarbell(form) {
    if (!state.tmReviewed) return;
    const session = get(true), p = plan(session), row = p.rows.find(item => item.id === form.dataset.barbellForm);
    if (!row) return;
    const input = $('[data-barbell-draft]', form), value = input.value === '' ? row.reps : input.value;
    if (!repsValid(value, false)) { notify('횟수는 0 이상의 정수로 입력하세요.'); return; }
    const first = !session.barbell[row.id]?.done;
    if (!M.recordBarbellSet(state, session, row.id, value)) { notify('세트와 횟수를 확인하세요.'); return; }
    if (first) { window.BusyApp?.pauseForAwesome?.(); M.startSession(state, session); }
    if (first) {
      selectedRowId = p.rows.find(item => !session.barbell[item.id]?.done)?.id || row.id;
      restAfter(session, row.stage === 'warm' ? session.settings.restWarm : session.settings.restWork, L.LIFTS[row.lift].short + ' 세트 후 휴식');
    }
    const saved = save(); renderToday(); tick();
    if (saved) notify(`${L.LIFTS[row.lift].label} ${value}회 저장`);
  }
  function recordAssist(form) {
    if (!state.tmReviewed) return;
    const session = get(true), slot = form.dataset.assistForm, index = Number(form.dataset.setIndex);
    const entry = session.assistance[slot];
    if (!entry) return;
    const value = { reps: $('[data-assist-reps]', form)?.value ?? '', kg: $('[data-assist-kg]', form)?.value ?? '' };
    const first = !entry.sets[index];
    if (!M.recordAssistanceSet(state, session, slot, index, value)) { notify('실제 횟수와 중량을 확인하세요. 빈칸은 수행 기록으로 저장하지 않습니다.'); return; }
    if (first) { window.BusyApp?.pauseForAwesome?.(); M.startSession(state, session); }
    if (first) restAfter(session, session.settings.restAssist, SLOT_NAMES[slot] + ' 세트 후 휴식');
    const saved = save(); renderToday(); tick();
    if (saved) notify(`${SLOT_NAMES[slot]} ${index + 1}세트 저장`);
  }
  function finish() {
    if (!state.tmReviewed) return;
    const session = get();
    if (session?.startedAt === null || session?.startedAt === undefined) { notify('먼저 훈련 시작 또는 세트 기록을 눌러주세요.'); return; }
    const progress = M.sessionProgress(session);
    const missing = progress.total - progress.totalDone;
    if (missing && !confirm(`바벨 ${progress.barbellTotal - progress.barbellDone}세트, 보조운동 ${progress.assistanceTotal - progress.assistanceDone}칸이 비어 있습니다. 수행한 기록만 저장하고 다음 훈련으로 이동할까요?`)) return;
    const result = M.finishSession(state, Date.now(), session.key);
    if (!result.advanced) return;
    state.timer = null; selectedRowId = null; releaseWake();
    const saved = save(); renderToday(); tick();
    window.scrollTo({ top: 0, behavior: 'instant' });
    if (saved) notify(result.reviewReason ? '훈련 저장 완료 · 다음 단계의 TM을 확인하세요.' : result.newWeek ? '주차 완료 · 다음 주차로 이동했습니다.' : '훈련 저장 완료 · 다음 순서로 이동했습니다.');
  }
  function confirmTMs(values) {
    const result = M.confirmTM(state, values);
    if (!result.ok) { notify(result.reason === 'session-started' ? '진행 중인 훈련을 마친 뒤 TM을 변경하세요.' : 'TM은 20~500kg의 올바른 숫자로 입력하세요.'); return false; }
    selectedRowId = null;
    return save();
  }
  function saveTMs(prefix) {
    const values = {};
    for (const id of L.ORDER) {
      const value = $('#' + prefix + '-' + id)?.value;
      if (!finite(value) || Number(value) < 20 || Number(value) > 500) { notify('TM을 20~500kg 범위로 입력하세요.'); return false; }
      values[id] = L.roundLoad(Number(value));
    }
    return confirmTMs(values);
  }
  function download(name, type, data) {
    const url = URL.createObjectURL(new Blob([data], { type })), anchor = document.createElement('a');
    anchor.href = url; anchor.download = name;
    document.body.appendChild(anchor); anchor.click(); anchor.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  function exportJSON() {
    const payload = { ...state };
    if (window.BusyApp?.snapshot) payload.busyRoutine = window.BusyApp.snapshot();
    download('awesome_train_backup_' + dateStamp() + '.json', 'application/json', JSON.stringify(payload, null, 2));
  }
  function exportCSV() {
    const quote = value => '"' + String(value ?? '').replace(/"/g, '""') + '"';
    const rows = [['날짜', '블록', '주차', '훈련', '시간(분)', '마지막 본세트', '전체 기록', '메모']];
    state.history.forEach(record => rows.push([record.date, record.block, record.week, dayLetter(record.dayIndex), ((record.durationMs || 0) / 60000).toFixed(1), record.summary?.last, record.summary?.details, record.notes]));
    download('awesome_train_history.csv', 'text/csv;charset=utf-8', '\uFEFF' + rows.map(row => row.map(quote).join(',')).join('\r\n'));
  }
  function handleAction(action) {
    if (action === 'session-toggle') {
      if (!state.tmReviewed) return;
      const session = get(true);
      if (session.runningSince !== null && session.runningSince !== undefined) { M.pauseSession(session); if (!state.timer?.running) releaseWake(); }
      else { window.BusyApp?.pauseForAwesome?.(); M.startSession(state, session); primeAudio(); requestWake(); }
      save(); renderToday(); return;
    }
    if (action === 'complete') return finish();
    if (action === 'suggest-press') { const input = $('#setup-press'); if (input) input.value = '52.5'; return; }
    if (action === 'hold-tm') { if (confirmTMs({ ...state.tm })) { renderToday(); notify('현재 TM을 유지합니다. 다음 훈련을 시작하세요.'); } return; }
    if (action === 'increase-tm') { for (const id of L.ORDER) { const input = $('#setup-' + id); if (input) input.value = String(state.tm[id] + (L.LIFTS[id].region === 'lower' ? 5 : 2.5)); } return; }
    if (action === 'export-json') return exportJSON();
    if (action === 'export-csv') return exportCSV();
    if (action === 'export-original' && rawStored !== null) return download('awesome_train_unreadable_original.json', 'application/json', rawStored);
    if (action === 'tabata') return startTimer('tabata');
    if (action === 'dismiss-migration') { delete state.migrationNotice; save(); render(); return; }
    if (action === 'install') {
      if (installPrompt) { installPrompt.prompt(); installPrompt.userChoice.then(() => { installPrompt = null; }); }
      else notify('Chrome 메뉴의 앱 설치 또는 Safari 공유 메뉴의 홈 화면에 추가를 선택하세요.');
    }
  }
  document.addEventListener('click', event => {
    const button = event.target.closest('button');
    if (!button || button.disabled) return;
    if (button.dataset.tab) return setTab(button.dataset.tab);
    if (button.dataset.focus !== undefined) { if (!state.tmReviewed) return; selectedRowId = button.dataset.focus; renderToday(); return; }
    if (button.dataset.timerAction) return timerControl(button.dataset.timerAction);
    if (button.dataset.rest) return startTimer('rest', Number(button.dataset.rest), '휴식');
    if (button.dataset.useLastWeight) {
      const session = get(true), slot = button.dataset.useLastWeight, index = Number(button.dataset.setIndex);
      const last = M.assistReference(state, session, slot)[index], form = button.closest('form');
      if (last && last.kg !== null) {
        const input = $('[data-assist-kg]', form);
        if (input) { input.value = String(last.kg); if (M.setAssistanceDraft(state, session, slot, index, { reps: $('[data-assist-reps]', form).value, kg: input.value })) save(); }
      }
      return;
    }
    if (button.dataset.exportArchive !== undefined) {
      const archive = state.legacyArchives[Number(button.dataset.exportArchive)];
      if (archive) download('awesome_legacy_' + button.dataset.exportArchive + '.json', 'application/json', JSON.stringify(archiveData(archive), null, 2));
      return;
    }
    if (button.dataset.act) handleAction(button.dataset.act);
  });
  document.addEventListener('submit', event => {
    const form = event.target;
    if (form.id === 'tm-setup') { event.preventDefault(); if (saveTMs('setup')) { renderToday(); notify('TM 저장 · 훈련을 시작하세요.'); } return; }
    if (form.matches('[data-barbell-form]')) { event.preventDefault(); recordBarbell(form); }
    else if (form.matches('[data-assist-form]')) { event.preventDefault(); recordAssist(form); }
  });
  document.addEventListener('input', event => {
    const input = event.target;
    if (input.matches('[data-barbell-draft]')) {
      if (!state.tmReviewed) return;
      if (!repsValid(input.value)) { input.setCustomValidity('0 이상의 정수를 입력하세요.'); return; }
      input.setCustomValidity('');
      if (M.setBarbellDraft(state, get(true), input.dataset.barbellDraft, input.value)) save();
      return;
    }
    if (input.matches('[data-assist-reps],[data-assist-kg]')) {
      if (!state.tmReviewed) return;
      const form = input.closest('[data-assist-form]'), session = get(true);
      const value = { reps: $('[data-assist-reps]', form).value, kg: $('[data-assist-kg]', form)?.value ?? '' };
      if (!repsValid(value.reps) || !kgValid(value.kg)) { input.setCustomValidity('0 이상의 올바른 숫자를 입력하세요.'); return; }
      input.setCustomValidity('');
      if (M.setAssistanceDraft(state, session, form.dataset.assistForm, Number(form.dataset.setIndex), value)) save();
      return;
    }
    if (input.matches('[data-notes]') && state.tmReviewed) { get(true).notes = input.value; save(); }
  });
  document.addEventListener('change', async event => {
    const input = event.target;
    if (input.matches('[data-assist-choice]')) {
      if (!state.tmReviewed) return;
      const session = get(true);
      if (!M.setAssistanceChoice(state, session, input.dataset.assistChoice, input.value || null)) notify('이미 기록한 종목은 이번 훈련에서 바꿀 수 없습니다.');
      save(); renderToday(); return;
    }
    if (input.matches('[data-condition]') && state.tmReviewed) { get(true).condition = input.value; save(); return; }
    if (input.matches('[data-tm]')) {
      if (hasWorkInProgress()) { notify('진행 중인 훈련을 마친 뒤 TM을 변경하세요.'); renderSettings(); return; }
      const value = Number(input.value);
      if (finite(input.value) && value >= 20 && value <= 500 && L.LIFTS[input.dataset.tm]) {
        state.tm[input.dataset.tm] = L.roundLoad(value); refreshEmptySnapshot();
        if (save()) notify('TM 저장 · 다음 새 훈련부터 적용');
      } else notify('TM은 20~500kg 범위로 입력하세요.');
      renderSettings(); return;
    }
    if (input.matches('[data-mode]')) {
      if (!modeChangeAllowed() || !['351', '531'].includes(input.value)) { notify('진행 순서는 1·4·8주차 훈련 A를 시작하기 전에 변경하세요.'); renderSettings(); return; }
      state.settings.mode = input.value; refreshEmptySnapshot(); save(); renderSettings(); return;
    }
    if (input.matches('[data-supplemental]')) {
      const value = Number(input.value), lift = input.dataset.supplemental;
      if (hasWorkInProgress()) { notify('진행 중인 훈련을 마친 뒤 보충 중량을 변경하세요.'); renderSettings(); return; }
      if (['squat', 'bench', 'press'].includes(lift) && [.8, .85].includes(value)) { state.settings.supplementalPct[lift] = value; refreshEmptySnapshot(); save(); }
      renderSettings(); return;
    }
    if (input.matches('[data-toggle]')) {
      if (['sound', 'vibrate'].includes(input.dataset.toggle)) { state.settings[input.dataset.toggle] = input.checked; if (input.dataset.toggle === 'sound' && input.checked) primeAudio(); save(); }
      return;
    }
    if (input.matches('[data-setting]')) {
      const ranges = { restWarm: [0, 600], restWork: [0, 600], restAssist: [0, 600], tabWork: [5, 180], tabRest: [0, 120], tabRounds: [1, 30], tabSets: [1, 10], tabBetween: [0, 300] };
      const range = ranges[input.dataset.setting], value = Number(input.value);
      if (range && finite(input.value) && Number.isInteger(value) && value >= range[0] && value <= range[1]) { state.settings[input.dataset.setting] = value; refreshEmptySnapshot(); save(); }
      else notify('입력 범위를 확인하세요.');
      render(); return;
    }
    if (input.id === 'import-json' && input.files?.[0]) {
      try {
        const raw = JSON.parse(await input.files[0].text());
        const hasBusy = Object.prototype.hasOwnProperty.call(raw, 'busyRoutine');
        if (hasBusy && (!window.BusyApp?.validateBackup || !window.BusyApp.validateBackup(raw.busyRoutine))) throw Error('invalid busy backup');
        const core = { ...raw };
        delete core.busyRoutine;
        let restored;
        if (M.validState(core)) {
          restored = M.migrateState(core);
          if (!confirm('현재 Awesome 기록을 이 백업으로 복원할까요? 필요하면 먼저 JSON 백업을 내려받으세요.')) return;
        } else if (M.validLegacy(core)) {
          if (localStorage.getItem(STORAGE) !== rawStored) {
            storageError = '다른 창에서 기록이 변경되었습니다. 이전 기록을 추가하기 전에 필요한 입력을 백업하고 새로고침하세요.';
            storageBanner(); notify(storageError); return;
          }
          if (state.history.length === 0 && !hasWorkInProgress() && !state.tmReviewed) {
            restored = M.importLegacy(core);
            for (const archive of state.legacyArchives || []) M.addLegacyArchive(restored, archiveData(archive));
          } else { restored = M.clone(state); M.addLegacyArchive(restored, core); }
        } else throw Error('unsupported backup');
        state = restored; selectedRowId = null;
        storageError = ''; originalUnreadable = false;
        rawStored = localStorage.getItem(STORAGE);
        const saved = save();
        const busyRestored = saved && hasBusy ? window.BusyApp.restoreBackup(raw.busyRoutine) : true;
        setTab('today');
        if (saved && !busyRestored) notify('Awesome은 복원했지만 바쁜 날 기록은 저장하지 못했습니다. 바쁜 날 화면의 저장 안내를 확인하세요.');
        else if (saved) notify(M.validState(core) ? hasBusy ? 'Awesome과 바쁜 날 기록을 복원했습니다.' : 'Awesome 백업을 복원했습니다.' : '이전 프로그램 기록을 보관했습니다.');
      } catch (_) { notify('지원하는 JSON 백업인지 확인해 주세요. 기존 기록은 변경하지 않았습니다.'); }
      finally { input.value = ''; }
    }
  });
  $('#quick-settings')?.addEventListener('click', () => setTab('settings'));
  // The optional busy-day module owns its records and cannot advance this plan.
  window.AwesomeApp = Object.freeze({
    hasActiveSession: () => hasWorkInProgress(),
    pauseForBusy: () => {
      const session = get();
      if (session?.runningSince !== null && session?.runningSince !== undefined) M.pauseSession(session);
      if (state.timer?.running) {
        state.timer.remainingMs = timerRemaining(state.timer);
        state.timer.running = false;
      }
      releaseWake();
      const saved = save();
      tick();
      return saved;
    }
  });
  window.addEventListener('beforeinstallprompt', event => { event.preventDefault(); installPrompt = event; });
  window.addEventListener('storage', event => {
    if (event.key === STORAGE && event.newValue !== rawStored) {
      storageError = '다른 창에서 기록이 변경되었습니다. 이 화면은 덮어쓰지 않습니다. 필요한 입력을 JSON 백업한 뒤 새로고침하세요.';
      storageBanner();
    }
  });
  document.addEventListener('visibilitychange', () => { tick(); if (document.visibilityState === 'visible' && (state.timer?.running || get()?.runningSince)) requestWake(); });
  window.addEventListener('pageshow', tick);
  window.addEventListener('beforeunload', () => { if (!storageError) save(); });
  setInterval(tick, 500);
  if ('serviceWorker' in navigator && ['https:', 'http:'].includes(location.protocol)) navigator.serviceWorker.register('./sw.js').catch(() => {});
  render();
})();
