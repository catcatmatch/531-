/* Optional K Boges-inspired busy-day UI. It owns a separate local store. */
(function () {
  'use strict';
  const B = window.BusyModel;
  if (!B) return;
  const KEY = 'kboges_busy_kr_v1';
  const $ = (selector, root = document) => root.querySelector(selector);
  const all = selector => Array.from(document.querySelectorAll(selector));
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const labels = { push: '밀기', pull: '당기기', legs: '하체' };
  const sec = seconds => { const n = Math.max(0, Math.ceil(seconds || 0)); return String(Math.floor(n / 60)).padStart(2, '0') + ':' + String(n % 60).padStart(2, '0'); };
  const duration = ms => { const n = Math.floor(Math.max(0, ms || 0) / 1000); return `${Math.floor(n / 60)}분 ${n % 60}초`; };
  const validCount = value => value !== '' && value !== null && value !== undefined && Number.isInteger(Number(value)) && Number(value) >= 0 && Number(value) <= 9999;
  let state, rawStored = null, storageError = '', writeError = '', unreadable = false, visible = false, selectedRow = null;
  let toastTimeout, alertAudio = null, audioPrimed = false, wakeLock = null;
  try { rawStored = localStorage.getItem(KEY); state = B.migrateState(rawStored === null ? null : JSON.parse(rawStored)); }
  catch (_) { state = B.defaultState(); unreadable = true; storageError = '바쁜 날 저장값을 읽지 못했습니다. 원본을 덮어쓰지 않습니다. 아래 원본 백업 또는 JSON 복원을 사용하세요.'; }

  function notify(text) {
    const element = $('#toast'); if (!element) return;
    element.textContent = text; element.classList.add('show'); clearTimeout(toastTimeout);
    toastTimeout = setTimeout(() => element.classList.remove('show'), 4300);
  }
  function banner() {
    const element = $('#busy-storage-banner');
    if (element) { element.hidden = !(storageError || writeError); element.textContent = storageError || writeError; }
  }
  function save() {
    if (storageError) { banner(); return false; }
    try {
      if (localStorage.getItem(KEY) !== rawStored) {
        storageError = '다른 창에서 바쁜 날 기록이 변경되었습니다. 덮어쓰지 않습니다. 필요한 내용을 백업한 뒤 새로고침하세요.';
        banner(); notify(storageError); return false;
      }
      const text = JSON.stringify(state); localStorage.setItem(KEY, text); rawStored = text; writeError = ''; banner(); return true;
    } catch (_) {
      writeError = '바쁜 날 기록 저장 실패: 입력이 이 화면에만 남아 있습니다. JSON 백업을 내려받으세요.';
      banner(); notify(writeError); return false;
    }
  }
  function remaining() { return !state.timer ? 0 : state.timer.running ? Math.max(0, state.timer.endAt - Date.now()) : state.timer.remainingMs; }
  async function requestWake() {
    try {
      if (!wakeLock && navigator.wakeLock && document.visibilityState === 'visible') {
        wakeLock = await navigator.wakeLock.request('screen');
        wakeLock.addEventListener?.('release', () => { wakeLock = null; });
      }
    } catch (_) {}
  }
  async function releaseWake() { try { if (wakeLock) { await wakeLock.release(); wakeLock = null; } } catch (_) { wakeLock = null; } }
  function audioElement() {
    if (!alertAudio && typeof window.Audio === 'function') { alertAudio = new window.Audio('./timer-alert.mp3'); alertAudio.preload = 'auto'; }
    return alertAudio;
  }
  function primeAudio() {
    if (!state.options.sound || audioPrimed) return;
    try {
      const audio = audioElement(); if (!audio) return;
      audio.muted = true;
      const played = audio.play();
      if (played?.then) played.then(() => { audio.pause(); audio.currentTime = 0; audio.muted = false; audioPrimed = true; }).catch(() => { audio.muted = false; });
      else { audio.pause(); audio.currentTime = 0; audio.muted = false; audioPrimed = true; }
    } catch (_) {}
  }
  function alert() {
    if (state.options.sound) try { const audio = audioElement(); if (audio) { audio.muted = false; audio.currentTime = 0; audio.play()?.catch?.(() => {}); } } catch (_) {}
    if (state.options.vibrate) try { navigator.vibrate?.([100, 80, 100]); } catch (_) {}
  }
  function startRest(seconds) {
    if (!(seconds > 0)) { state.timer = null; return; }
    const ms = Math.min(300, seconds) * 1000;
    state.timer = { endAt: Date.now() + ms, remainingMs: ms, running: true, finished: false, alerted: false };
    primeAudio(); requestWake();
  }
  function pauseTimers() {
    B.pause(state);
    if (state.timer?.running) { state.timer.remainingMs = remaining(); state.timer.running = false; }
    releaseWake();
  }
  function timerControl(action) {
    const timer = state.timer; if (!timer) return;
    if (action === 'stop') state.timer = null;
    if (action === 'toggle') {
      if (timer.running) { timer.remainingMs = remaining(); timer.running = false; }
      else if (timer.finished || timer.remainingMs <= 0) startRest(state.current?.rest ?? state.options.rest);
      else { timer.endAt = Date.now() + timer.remainingMs; timer.running = true; timer.finished = false; timer.alerted = false; primeAudio(); requestWake(); }
    }
    if (action === 'plus') {
      const before = remaining(), next = Math.min(300000, before + 30000);
      timer.remainingMs = next; timer.endAt = Date.now() + next; timer.finished = false; timer.alerted = false;
      if (before >= 300000) notify('한 번의 휴식은 최대 5분까지 늘릴 수 있습니다.');
    }
    save(); render(); tick();
  }
  function tick() {
    const clock = $('#busy-elapsed'); if (clock) clock.textContent = duration(B.duration(state.current));
    const timer = state.timer;
    if (!timer) return;
    const left = remaining();
    if (timer.running && left <= 0) {
      timer.running = false; timer.remainingMs = 0; timer.finished = true;
      if (!timer.alerted) { timer.alerted = true; alert(); notify('바쁜 날 · 휴식 완료'); }
      save();
    }
    const digits = $('#busy-rest-time'), status = $('#busy-rest-status');
    if (digits) digits.textContent = sec(left / 1000);
    if (status) status.textContent = timer.finished ? '휴식 완료' : timer.running ? '휴식 중' : '휴식 일시정지';
    all('[data-busy-timer="toggle"]').forEach(element => { element.textContent = timer.running ? '일시정지' : timer.finished ? '다시 시작' : '계속'; });
  }
  function chosenRow() {
    const rows = B.plan(state.current || state);
    return rows.find(row => row.id === selectedRow) || rows.find(row => !state.current?.sets[row.id]) || rows[rows.length - 1];
  }
  function timerCard() {
    const timer = state.timer;
    if (!timer) return '';
    return `<section class="busy-timer card"><div class="row spread"><div><small id="busy-rest-status">${timer.finished ? '휴식 완료' : timer.running ? '휴식 중' : '휴식 일시정지'}</small><strong id="busy-rest-time">${sec(remaining() / 1000)}</strong></div><div class="btn-group"><button class="btn tiny" data-busy-timer="toggle">${timer.running ? '일시정지' : timer.finished ? '다시 시작' : '계속'}</button><button class="btn tiny outline" data-busy-timer="plus">+30초</button><button class="btn tiny outline" data-busy-timer="stop">종료</button></div></div></section>`;
  }
  function renderHistory() {
    const records = state.history.slice().reverse();
    return `<details class="card busy-history"><summary>바쁜 날 기록 · ${records.length}회</summary>${records.length ? records.map(session => `<details class="history-card card"><summary><span><b>${session.rounds}라운드 · ${Object.keys(session.sets).length}세트</b><small>${esc(session.date || '')}</small></span><span class="history-time">${duration(session.durationMs ?? session.elapsedMs)}</span></summary><div class="history-body">${B.plan(session).map(row => `<p>${row.round}라운드 · ${esc(B.exerciseById(row.exerciseId).label)}: <b>${session.sets[row.id] ? session.sets[row.id].reps + '회' : '미기록'}</b>${B.exerciseById(row.exerciseId).unilateral ? ' / 한쪽' : ''}</p>`).join('')}${session.notes ? `<p>메모: ${esc(session.notes)}</p>` : ''}</div></details>`).join('') : '<p>훈련을 완료하면 여기에 실제 횟수와 시간이 남습니다.</p>'}</details>`;
  }
  function render() {
    const host = $('#view-busy'); if (!host) return;
    const current = state.current, rows = B.plan(current || state), row = chosenRow(), exercise = B.exerciseById(row.exerciseId);
    const count = Object.keys(current?.sets || {}).length, done = !!current?.sets[row.id];
    const previous = B.lastSets(state, row.exerciseId, current?.id)[row.round - 1];
    const options = current ? { rounds: current.rounds, rest: current.rest } : state.options;
    host.innerHTML = `<div class="row spread"><div><div class="eyebrow">BUSY DAY</div><h1 class="page-title">K Boges</h1></div><button class="btn outline tiny" data-busy-action="back">Awesome로</button></div><p class="subtitle">바쁜 날의 짧은 맨몸 훈련</p><div id="busy-storage-banner" class="info-box amber" role="alert" ${storageError || writeError ? '' : 'hidden'}>${esc(storageError || writeError)}</div>
      <section class="card special busy-hero"><div class="row spread"><b>밀기 → 당기기 → 하체</b><span class="badge">${options.rounds}라운드</span></div><h2>오늘은 짧게, 동작은 깔끔하게.</h2><p>기본 2라운드, 세트 뒤 60초 휴식으로 약 10–15분을 예상합니다. 준비 시간과 수행 속도에 따라 달라집니다.</p><div class="info-box busy-notice">횟수는 정해두지 않습니다. 자세를 유지하면서 <b>2–3회 정도 더 할 수 있는 여유(RIR 2–3)</b>를 남기고, 실제 횟수만 기록하세요.</div></section>
      <details class="card" ${current ? '' : 'open'}><summary>오늘 종목과 분량</summary><div class="grid2"><label><span class="field-label">라운드</span><select class="input" data-busy-option="rounds" ${current ? 'disabled' : ''}>${[1, 2, 3].map(value => `<option value="${value}" ${options.rounds === value ? 'selected' : ''}>${value}라운드 · ${value * 3}세트</option>`).join('')}</select></label><label><span class="field-label">세트 뒤 휴식</span><select class="input" data-busy-option="rest" ${current ? 'disabled' : ''}>${[60, 90, 120].includes(options.rest) ? '' : `<option value="${options.rest}" selected>${options.rest}초 · 기존 설정</option>`}${[60, 90, 120].map(value => `<option value="${value}" ${options.rest === value ? 'selected' : ''}>${value}초</option>`).join('')}</select></label></div>${B.SLOTS.map(slot => `<label><span class="field-label">${labels[slot]}</span><select class="input" data-busy-choice="${slot}" ${current ? 'disabled' : ''}>${B.optionsFor(slot).map(item => `<option value="${item.id}" ${item.id === (current?.choices || state.choices)[slot] ? 'selected' : ''}>${esc(item.label)}</option>`).join('')}</select></label>`).join('')}<p class="footnote">시작 후에는 이번 기록의 종목과 분량을 유지합니다. 스쿼트나 지지대 동작으로 가볍게 몸을 데운 뒤 시작하세요.</p></details>
      <div class="session-clock busy-clock"><div><small>오늘 운동 시간</small><strong id="busy-elapsed">${duration(B.duration(current))}</strong></div><button class="btn ${current ? 'outline' : 'primary'}" data-busy-action="start">${current ? current.runningSince !== null ? '시간 일시정지' : '시간 계속' : '바쁜 날 훈련 시작'}</button></div>
      ${timerCard()}<div class="section-head"><h3>${row.round}라운드 · ${labels[row.slot]}</h3><span class="badge gray">${count}/${rows.length}세트</span></div><div class="progress busy-progress"><div class="progress-fill" style="width:${count / rows.length * 100}%"></div></div><div class="step-track busy-rounds">${rows.map((item, index) => `<button class="step-chip ${item.id === row.id ? 'active' : ''} ${current?.sets[item.id] ? 'complete' : ''}" data-busy-focus="${item.id}" aria-label="${item.round}라운드 ${labels[item.slot]}" aria-pressed="${item.id === row.id}">${index + 1} · ${labels[item.slot]}</button>`).join('')}</div>
      <section class="card block-card"><form data-busy-record="${row.id}"><div class="row spread"><h3>${esc(exercise.label)}</h3><span class="badge ${done ? '' : 'gray'}">${done ? '기록됨' : '맨몸'}</span></div><p>${esc(exercise.countNote)}${exercise.unilateral ? ' 좌우를 모두 수행한 뒤 한쪽 횟수를 적으세요.' : ''}</p><div class="assist-last"><b>같은 종목 · ${row.round}라운드 마지막 기록</b><span>${previous ? `${previous.reps}회${exercise.unilateral ? ' / 한쪽' : ''}` : '지난 기록 없음'}</span></div><div class="record-entry"><label><span class="field-label">이번 실제 횟수${exercise.unilateral ? ' · 한쪽' : ''}</span><input class="input" type="number" min="0" max="9999" step="1" inputmode="numeric" data-busy-draft="${row.id}" aria-label="${row.round}라운드 ${esc(exercise.label)} 실제 횟수" placeholder="횟수" value="${esc(current?.drafts[row.id] ?? '')}" ${current ? '' : 'disabled'} required></label><button class="btn ${done ? 'outline' : 'primary'}" type="submit" ${current ? '' : 'disabled'}>${done ? '기록 수정' : '세트 기록'}</button></div><p class="footnote">${current ? done ? '수정은 휴식과 운동 시간을 다시 시작하지 않습니다.' : '입력한 숫자는 기록 버튼을 눌러야 수행으로 저장됩니다.' : '먼저 훈련 시작을 눌러주세요.'}</p></form></section>
      <details class="card plan-details"><summary>오늘 순서와 기록</summary><div class="table-scroll"><table><thead><tr><th>라운드</th><th>종목</th><th>실제 횟수</th></tr></thead><tbody>${rows.map(item => `<tr><td>${item.round}</td><td><button class="text-button" data-busy-focus="${item.id}">${esc(B.exerciseById(item.exerciseId).label)}</button></td><td>${current?.sets[item.id] ? current.sets[item.id].reps + '회' : '—'}</td></tr>`).join('')}</tbody></table></div></details>
      ${current ? `<details class="card"><summary>메모</summary><textarea class="input" rows="2" maxlength="20000" data-busy-notes aria-label="바쁜 날 메모">${esc(current.notes)}</textarea></details><button class="btn primary full complete-button" data-busy-action="finish">바쁜 날 훈련 완료</button>` : ''}${renderHistory()}
      <details class="card"><summary>알림 · 백업</summary><label class="toggle-row"><span>타이머 소리</span><input class="toggle" type="checkbox" data-busy-toggle="sound" ${state.options.sound ? 'checked' : ''}></label><label class="toggle-row"><span>타이머 진동</span><input class="toggle" type="checkbox" data-busy-toggle="vibrate" ${state.options.vibrate ? 'checked' : ''}></label><p>앱에 돌아오면 경과 시간을 복원합니다. 화면 잠금 중 정시 소리·진동은 기기와 브라우저에 따라 제한됩니다.</p><button class="btn outline full" data-busy-action="export">바쁜 날 JSON 백업</button>${unreadable && rawStored !== null ? '<button class="btn outline full" data-busy-action="export-original">읽지 못한 원본 백업</button>' : ''}<label class="field-label">바쁜 날 또는 통합 JSON 복원<input class="input" type="file" data-busy-import accept=".json,application/json"></label></details>
      <details class="card"><summary>이 루틴의 기준</summary><p>K Boges의 밀기·당기기·하체를 꾸준히 수행하는 접근을 참고한 바쁜 날용 앱 구성입니다. <b>2라운드·휴식 60초·RIR 2–3은 이 앱의 시작 설정</b>이며, 모든 사람에게 정해진 공식 처방은 아닙니다.</p><p>이번 기록은 1000% Awesome의 주차·TM과 별도로 저장합니다. 무리한 반복보다 가능한 난이도와 일정한 자세를 우선하세요.</p></details>`;
    banner(); tick();
  }
  function open() {
    window.AwesomeApp?.pauseForBusy?.();
    visible = true;
    all('.view').forEach(element => element.classList.toggle('hidden', element.id !== 'view-busy'));
    all('.bottom-nav [data-tab]').forEach(element => element.classList.remove('active'));
    document.body.classList.add('busy-visible');
    render(); window.scrollTo({ top: 0, behavior: 'instant' });
  }
  function leave() { visible = false; document.body.classList.remove('busy-visible'); }
  function startToggle() {
    if (state.current?.runningSince !== null && state.current?.runningSince !== undefined) B.pause(state);
    else { window.AwesomeApp?.pauseForBusy?.(); B.start(state); primeAudio(); requestWake(); }
    save(); render();
  }
  function record(form) {
    if (!state.current) { notify('먼저 바쁜 날 훈련을 시작하세요.'); return; }
    const rowId = form.dataset.busyRecord, input = $('[data-busy-draft]', form), value = input?.value;
    if (!validCount(value)) { notify('실제 횟수를 0 이상의 정수로 입력하세요.'); return; }
    const first = !state.current.sets[rowId];
    if (!B.record(state, rowId, value)) return;
    if (first) {
      window.AwesomeApp?.pauseForBusy?.(); B.start(state);
      const rows = B.plan(state.current), next = rows.find(item => !state.current.sets[item.id]);
      selectedRow = next?.id || rowId;
      if (next) startRest(state.current.rest); else state.timer = null;
    }
    const saved = save(); render();
    if (saved) notify('바쁜 날 · ' + value + '회 저장');
  }
  function finish() {
    const current = state.current;
    if (!current || Object.keys(current.sets).length === 0) { notify('수행한 세트를 한 개 이상 기록하세요.'); return; }
    const missing = B.plan(current).length - Object.keys(current.sets).length;
    if (missing > 0 && !confirm(`${missing}세트가 미기록입니다. 수행한 기록만 저장하고 마칠까요?`)) return;
    const result = B.finish(state, Date.now(), current.id);
    if (!result.ok) return;
    selectedRow = null; releaseWake();
    const saved = save(); render(); window.scrollTo({ top: 0, behavior: 'instant' });
    if (saved) notify('바쁜 날 훈련 기록을 저장했습니다.');
  }
  function download(name, content) {
    const url = URL.createObjectURL(new Blob([content], { type: 'application/json' })), anchor = document.createElement('a');
    anchor.href = url; anchor.download = name; document.body.appendChild(anchor); anchor.click(); anchor.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  function restoreBackup(raw) {
    if (!B.validState(raw)) return false;
    try {
      const restored = B.migrateState(raw);
      rawStored = localStorage.getItem(KEY);
      state = restored; selectedRow = null; storageError = ''; unreadable = false;
      const saved = save(); if (visible) render(); return saved;
    } catch (_) { return false; }
  }
  window.BusyApp = Object.freeze({
    pauseForAwesome: () => {
      pauseTimers();
      const saved = save();
      if (visible) { leave(); }
      return saved;
    },
    snapshot: () => B.clone(state),
    validateBackup: raw => B.validState(raw),
    restoreBackup
  });
  document.addEventListener('click', event => {
    const button = event.target.closest('button'); if (!button || button.disabled) return;
    if (button.dataset.busyOpen !== undefined) { open(); return; }
    if (button.dataset.tab || button.id === 'quick-settings') { leave(); return; }
    if (button.dataset.busyFocus) { selectedRow = button.dataset.busyFocus; render(); return; }
    if (button.dataset.busyTimer) { timerControl(button.dataset.busyTimer); return; }
    const action = button.dataset.busyAction;
    if (action === 'back') { leave(); $('.bottom-nav [data-tab="today"]')?.click(); }
    if (action === 'start') startToggle();
    if (action === 'finish') finish();
    if (action === 'export') download('kboges_busy_backup.json', JSON.stringify(state, null, 2));
    if (action === 'export-original' && rawStored !== null) download('kboges_busy_unreadable_original.json', rawStored);
  });
  document.addEventListener('submit', event => {
    if (event.target.matches('[data-busy-record]')) { event.preventDefault(); record(event.target); }
  });
  document.addEventListener('input', event => {
    const input = event.target;
    if (input.matches('[data-busy-draft]')) {
      if (!state.current) return;
      if (input.value !== '' && !validCount(input.value)) { input.setCustomValidity('0 이상의 정수를 입력하세요.'); return; }
      input.setCustomValidity(''); if (B.setDraft(state, input.dataset.busyDraft, input.value)) save();
    }
    if (input.matches('[data-busy-notes]') && state.current) { state.current.notes = input.value.slice(0, 20000); save(); }
  });
  document.addEventListener('change', async event => {
    const input = event.target;
    if (input.matches('[data-busy-choice]')) {
      if (state.current) { notify('이번 훈련을 마친 뒤 종목을 바꾸세요.'); render(); return; }
      B.setChoices(state, { ...state.choices, [input.dataset.busyChoice]: input.value }); save(); render(); return;
    }
    if (input.matches('[data-busy-option]')) {
      if (state.current) { notify('이번 훈련을 마친 뒤 분량을 바꾸세요.'); render(); return; }
      const key = input.dataset.busyOption, value = Number(input.value);
      if (key === 'rounds' && [1, 2, 3].includes(value) || key === 'rest' && [60, 90, 120].includes(value)) { state.options[key] = value; save(); }
      render(); return;
    }
    if (input.matches('[data-busy-toggle]')) {
      if (['sound', 'vibrate'].includes(input.dataset.busyToggle)) { state.options[input.dataset.busyToggle] = input.checked; if (input.checked) primeAudio(); save(); }
      return;
    }
    if (input.matches('[data-busy-import]') && input.files?.[0]) {
      try {
        const parsed = JSON.parse(await input.files[0].text());
        const raw = parsed?.program === B.PROGRAM ? parsed : parsed?.busyRoutine;
        if (!B.validState(raw)) throw Error('invalid busy backup');
        if (!confirm('바쁜 날 기록을 이 백업으로 복원할까요? Awesome 기록과 진행은 변경하지 않습니다.')) return;
        if (restoreBackup(raw)) { render(); notify('바쁜 날 백업을 복원했습니다.'); }
        else notify('바쁜 날 백업을 저장하지 못했습니다. 저장 안내를 확인하세요.');
      } catch (_) { notify('지원하는 바쁜 날 JSON 백업인지 확인하세요. 기존 기록은 변경하지 않았습니다.'); }
      finally { input.value = ''; }
    }
  });
  window.addEventListener('storage', event => {
    if (event.key === KEY && event.newValue !== rawStored) { storageError = '다른 창에서 바쁜 날 기록이 변경되었습니다. 덮어쓰지 않습니다. 필요한 입력을 백업한 뒤 새로고침하세요.'; banner(); }
  });
  window.addEventListener('beforeunload', () => { if (!storageError && rawStored !== null) save(); });
  document.addEventListener('visibilitychange', () => { tick(); if (document.visibilityState === 'visible' && visible && (state.current?.runningSince !== null && state.current?.runningSince !== undefined || state.timer?.running)) requestWake(); });
  window.addEventListener('pageshow', tick);
  setInterval(tick, 500);
  render();
})();
