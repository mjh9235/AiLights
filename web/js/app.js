/**
 * 인공지능 신호등 - 교사/학생 웹앱(PWA) 핵심 로직
 */
(() => {
  const SESSION_KEY = 'ai_traffic_session_v1';
  const THEME_KEY = 'ai_traffic_theme_v1';
  const LIGHT_LABELS = window.AI_TRAFFIC_CONFIG?.defaultLightLabels || {
    red: 'AI 사용 금지 · 스스로 생각해요',
    yellow: '제한적 AI 활용 · 아이디어/피드백만',
    green: '자유로운 AI 활용 · 창의적으로 탐구해요'
  };

  // ---------- 앱 상태 ----------
  const state = {
    session: null,          // { role: 'teacher'|'student', ... }
    teacherData: null,      // DB의 현재 교사 데이터
    activeClassCode: null,  // 교사가 현재 선택/구동 중인 수업코드
    activeClassData: null,  // 구독 중인 교사 활성 수업 데이터
    teacherUnsub: null,
    teacherTimerTick: null,

    // 학생 상태
    studentClassMap: {},    // code -> classData
    studentUnsubs: {},      // code -> unsub fn
    studentHeartbeat: null,
    studentTimerTick: null,
    studentActiveClass: null,
    studentLastLightKey: null,
    studentWasLocked: false,
    pipWindow: null,
    lockObserver: null
  };

  // ---------- DOM 유틸 ----------
  const $ = (id) => document.getElementById(id);

  function showToast(msg) {
    const container = $('toastContainer');
    const el = document.createElement('div');
    el.className = 'toast';
    el.textContent = msg;
    container.appendChild(el);
    setTimeout(() => {
      el.style.opacity = '0';
      el.style.transition = 'opacity 0.25s ease';
      setTimeout(() => el.remove(), 260);
    }, 2600);
  }

  function formatClassRoom(code3) {
    const s = String(code3 || '').trim();
    if (/^\d{3}$/.test(s)) {
      const grade = parseInt(s[0], 10);
      const cls = parseInt(s.slice(1), 10);
      return `${grade}학년 ${cls}반 (${s})`;
    }
    return s;
  }

  function formatSeconds(sec) {
    const safe = Math.max(0, Math.floor(sec || 0));
    const m = Math.floor(safe / 60);
    const s = safe % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }

  function computeRemainingSec(timer) {
    if (!timer) return 0;
    if (timer.isRunning && timer.endTime) {
      return Math.max(0, Math.ceil((timer.endTime - Date.now()) / 1000));
    }
    return Math.max(0, Math.floor(timer.remainingSec || 0));
  }

  // ---------- 테마 (라이트/다크모드) ----------
  function applyTheme(theme) {
    const t = theme === 'dark' ? 'dark' : 'light';
    document.documentElement.setAttribute('data-theme', t);
    localStorage.setItem(THEME_KEY, t);
    $('themeIcon').textContent = t === 'dark' ? '☀️' : '🌙';
    $('themeLabel').textContent = t === 'dark' ? '라이트' : '다크';
  }

  function initTheme() {
    const saved = localStorage.getItem(THEME_KEY);
    if (saved) {
      applyTheme(saved);
    } else {
      const prefersDark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
      applyTheme(prefersDark ? 'dark' : 'light');
    }
  }

  // ---------- 연결 상태 배지 ----------
  function updateSyncBadge() {
    const isFb = SyncEngine.isFirebaseMode();
    $('syncDot').classList.toggle('online', isFb);
    $('syncModeLabel').textContent = isFb ? 'Firebase 실시간 연결' : '로컬 데모 모드';
  }

  const isStudentPreviewTab = new URLSearchParams(window.location.search).get('preview') === 'student';
  const sessionStore = isStudentPreviewTab ? sessionStorage : localStorage;

  // ---------- 세션 저장/불러오기 ----------
  function saveSession(session) {
    state.session = session;
    if (session) {
      sessionStore.setItem(SESSION_KEY, JSON.stringify(session));
    } else {
      sessionStore.removeItem(SESSION_KEY);
    }
  }

  function loadSession() {
    try {
      const raw = sessionStore.getItem(SESSION_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch (_) {
      return null;
    }
  }

  // ---------- 화면 전환 ----------
  function showView(viewId) {
    const views = [
      'view-role',
      'view-teacher-auth',
      'view-teacher-dashboard',
      'view-student-auth',
      'view-student-dashboard'
    ];
    views.forEach((v) => $(v).classList.toggle('hidden', v !== viewId));

    const accBtn = $('headerAccountBtn');
    if (viewId === 'view-teacher-dashboard' && state.session?.role === 'teacher') {
      accBtn.classList.remove('hidden');
      accBtn.textContent = `👩‍🏫 ${state.session.name} (${state.session.subject}) · 로그아웃`;
    } else if (viewId === 'view-student-dashboard' && state.session?.role === 'student') {
      accBtn.classList.remove('hidden');
      accBtn.textContent = `🧑‍💻 ${state.session.studentNumber} ${state.session.name} · 계정 변경`;
    } else {
      accBtn.classList.add('hidden');
    }
  }

  // =========================================================================
  // 교사 인증 (등록 / 로그인)
  // =========================================================================
  function switchTeacherAuthTab(mode) {
    const isReg = mode === 'register';
    $('tabTeacherRegister').classList.toggle('active', isReg);
    $('tabTeacherLogin').classList.toggle('active', !isReg);
    $('teacherRegisterForm').classList.toggle('hidden', !isReg);
    $('teacherLoginForm').classList.toggle('hidden', isReg);
    $('teacherRegError').textContent = '';
    $('teacherLoginError').textContent = '';
  }

  async function handleTeacherRegister(e) {
    e.preventDefault();
    const subject = $('regTeacherSubject').value.trim();
    const name = $('regTeacherName').value.trim();
    const pin = $('regTeacherPin').value.trim();
    const errEl = $('teacherRegError');
    errEl.textContent = '';

    if (!subject || !name) {
      errEl.textContent = '과목명과 이름을 모두 입력해주세요.';
      return;
    }
    if (!/^\d{4}$/.test(pin)) {
      errEl.textContent = '핀넘버는 4자리 숫자로 입력해주세요.';
      return;
    }

    const teacherId = SyncEngine.encodeKey(`${name}__${pin}`);
    try {
      const existing = await SyncEngine.get(`teachers/${teacherId}`);
      if (existing) {
        errEl.textContent = '이미 등록된 교사 계정입니다. [로그인] 탭에서 로그인해주세요.';
        return;
      }

      const teacherObj = {
        id: teacherId,
        name,
        subject,
        pin,
        createdAt: Date.now(),
        classCodes: {}
      };
      await SyncEngine.set(`teachers/${teacherId}`, teacherObj);

      saveSession({ role: 'teacher', teacherId, name, subject, pin });
      showToast(`${name} 선생님, 등록이 완료되었습니다!`);
      await enterTeacherDashboard();
    } catch (err) {
      errEl.textContent = `저장 오류: ${err.message}`;
    }
  }

  async function handleTeacherLogin(e) {
    e.preventDefault();
    const name = $('loginTeacherName').value.trim();
    const pin = $('loginTeacherPin').value.trim();
    const errEl = $('teacherLoginError');
    errEl.textContent = '';

    if (!name || !/^\d{4}$/.test(pin)) {
      errEl.textContent = '이름과 4자리 숫자 핀넘버를 입력해주세요.';
      return;
    }

    const teacherId = SyncEngine.encodeKey(`${name}__${pin}`);
    try {
      const teacher = await SyncEngine.get(`teachers/${teacherId}`);
      if (!teacher) {
        errEl.textContent = '일치하는 교사 정보가 없습니다. 이름과 핀넘버를 확인하거나 신규 등록해주세요.';
        return;
      }

      saveSession({
        role: 'teacher',
        teacherId,
        name: teacher.name,
        subject: teacher.subject,
        pin: teacher.pin
      });
      showToast(`${teacher.name} 선생님, 환영합니다!`);
      await enterTeacherDashboard();
    } catch (err) {
      errEl.textContent = `로그인 오류: ${err.message}`;
    }
  }

  // =========================================================================
  // 교사 대시보드 & 수업코드 관리
  // =========================================================================
  async function enterTeacherDashboard() {
    cleanupStudentMode();
    showView('view-teacher-dashboard');

    const teacher = await SyncEngine.get(`teachers/${state.session.teacherId}`);
    if (!teacher) {
      // 로컬 스토리지 초기화 등으로 데이터가 없으면 세션 재생성
      const recreated = {
        id: state.session.teacherId,
        name: state.session.name,
        subject: state.session.subject,
        pin: state.session.pin,
        createdAt: Date.now(),
        classCodes: {}
      };
      await SyncEngine.set(`teachers/${recreated.id}`, recreated);
      state.teacherData = recreated;
    } else {
      state.teacherData = teacher;
    }

    renderTeacherClassList();
    renderTeacherControlStage();
  }

  function renderTeacherClassList() {
    const listEl = $('teacherClassList');
    const codesObj = state.teacherData?.classCodes || {};
    const entries = Object.values(codesObj).sort((a, b) => (b.addedAt || 0) - (a.addedAt || 0));

    if (entries.length === 0) {
      listEl.innerHTML = `
        <div style="text-align:center; padding:28px 14px; border-radius:18px; background:var(--surface-subtle); border:1px dashed var(--border-strong); color:var(--text-secondary); font-size:0.86rem;">
          아직 등록된 수업코드가 없습니다.<br>우측 상단 <strong>＋ 수업코드</strong> 버튼을 눌러 추가해보세요.
        </div>`;
      return;
    }

    listEl.innerHTML = '';
    entries.forEach((item) => {
      const isActive = state.activeClassCode === item.code;
      const card = document.createElement('div');
      card.className = `class-card${isActive ? ' active' : ''}`;
      card.innerHTML = `
        <div class="class-card-top">
          <span class="class-badge">${formatClassRoom(item.classRoom)}</span>
          <div style="display:flex; align-items:center; gap:4px;">
            ${isActive ? '<span class="live-badge"><span class="live-pulse"></span>구동 중</span>' : ''}
            <button class="delete-class-btn" type="button" title="수업코드 삭제" data-del="${item.code}">🗑️</button>
          </div>
        </div>
        <div class="class-subject">${escapeHtml(item.subject)}</div>
        <div class="class-meta">
          <span>수업코드 <span class="code-chip">${escapeHtml(item.code)}</span></span>
          <span style="color:var(--google-blue); font-weight:700;">${isActive ? '선택됨' : '클릭해 구동 →'}</span>
        </div>
      `;

      card.addEventListener('click', (e) => {
        if (e.target.closest('[data-del]')) return;
        selectAndStartClass(item);
      });

      card.querySelector('[data-del]').addEventListener('click', async (e) => {
        e.stopPropagation();
        await deleteTeacherClassCode(item.code);
      });

      listEl.appendChild(card);
    });
  }

  function openTeacherAddClassModal() {
    $('teacherAddClassError').textContent = '';
    $('teacherClassCodeInput').value = '';
    $('teacherClassRoomInput').value = '';
    $('teacherClassSubjectInput').value = state.session?.subject || '';
    $('classRoomPreview').textContent = '예시: 2학년 1반 → 201';
    $('teacherAddClassModal').classList.remove('hidden');
    setTimeout(() => $('teacherClassCodeInput').focus(), 40);
  }

  function closeTeacherAddClassModal() {
    $('teacherAddClassModal').classList.add('hidden');
  }

  async function handleTeacherAddClass(e) {
    e.preventDefault();
    const rawCode = $('teacherClassCodeInput').value;
    const code = SyncEngine.normalizeClassCode(rawCode);
    const classRoom = $('teacherClassRoomInput').value.trim();
    const subject = $('teacherClassSubjectInput').value.trim();
    const errEl = $('teacherAddClassError');
    errEl.textContent = '';

    if (!code || code.length < 3) {
      errEl.textContent = '올바른 클래스룸 수업코드를 입력해주세요. (영문/숫자 3자 이상)';
      return;
    }
    if (!/^\d{3}$/.test(classRoom)) {
      errEl.textContent = '학반은 세자리 숫자로 입력해주세요. (예: 2학년 1반 → 201)';
      return;
    }
    if (!subject) {
      errEl.textContent = '과목명을 입력해주세요.';
      return;
    }

    const entry = {
      code,
      classRoom,
      subject,
      addedAt: Date.now()
    };

    try {
      await SyncEngine.set(`teachers/${state.session.teacherId}/classCodes/${code}`, entry);

      // 클래스 공용 노드 초기화 (기존 students 정보는 유지)
      const existingClass = await SyncEngine.get(`classes/${code}`);
      await SyncEngine.patch(`classes/${code}`, {
        code,
        classRoom,
        subject,
        teacherName: state.session.name,
        teacherId: state.session.teacherId,
        active: existingClass?.active || false,
        light: existingClass?.light || 'green',
        lightLabels: existingClass?.lightLabels || LIGHT_LABELS,
        timer: existingClass?.timer || {
          durationSec: 0,
          remainingSec: 0,
          isRunning: false,
          endTime: null,
          isLocked: false,
          updatedAt: Date.now()
        }
      });

      if (!state.teacherData.classCodes) state.teacherData.classCodes = {};
      state.teacherData.classCodes[code] = entry;
      renderTeacherClassList();
      closeTeacherAddClassModal();
      showToast(`${formatClassRoom(classRoom)} ${subject} 수업이 등록되었습니다.`);
    } catch (err) {
      errEl.textContent = `등록 오류: ${err.message}`;
    }
  }

  async function deleteTeacherClassCode(code) {
    if (!confirm(`수업코드 [${code}]를 목록에서 삭제할까요?`)) return;
    if (state.activeClassCode === code) {
      await stopActiveClassSession();
    }
    await SyncEngine.remove(`teachers/${state.session.teacherId}/classCodes/${code}`);
    if (state.teacherData?.classCodes) {
      delete state.teacherData.classCodes[code];
    }
    renderTeacherClassList();
    showToast(`수업코드 [${code}]가 삭제되었습니다.`);
  }

  /**
   * 요구사항 3: 교사가 등록한 수업을 선택하는 순간 학생 크롬북 우측 상단에 항상 위에 고정
   */
  async function selectAndStartClass(item) {
    await TrafficAudio.initAudio();

    // 기존에 구동하던 다른 수업이 있다면 비활성화
    if (state.activeClassCode && state.activeClassCode !== item.code) {
      const prevCode = state.activeClassCode;
      await SyncEngine.patch(`classes/${prevCode}`, { active: false }).catch(() => {});
      await SyncEngine.patch(`classes/${prevCode}/timer`, {
        isLocked: false,
        isRunning: false,
        endTime: null
      }).catch(() => {});
    }

    if (state.teacherUnsub) {
      state.teacherUnsub();
      state.teacherUnsub = null;
    }
    if (state.teacherTimerTick) {
      clearInterval(state.teacherTimerTick);
      state.teacherTimerTick = null;
    }

    state.activeClassCode = item.code;

    const existing = await SyncEngine.get(`classes/${item.code}`);
    const initialLight = existing?.light || 'green';
    const initialTimer = existing?.timer || {
      durationSec: 0,
      remainingSec: 0,
      isRunning: false,
      endTime: null,
      isLocked: false,
      updatedAt: Date.now()
    };

    await SyncEngine.patch(`classes/${item.code}`, {
      code: item.code,
      classRoom: item.classRoom,
      subject: item.subject,
      teacherName: state.session.name,
      teacherId: state.session.teacherId,
      active: true,
      selectedAt: Date.now(),
      light: initialLight,
      lightLabels: LIGHT_LABELS,
      timer: initialTimer
    });

    state.teacherUnsub = SyncEngine.subscribe(`classes/${item.code}`, (classData) => {
      if (!classData) return;
      state.activeClassData = classData;
      renderTeacherControlStage();
    });

    // 교사 측 0.25초 간격 타이머 틱 (정확한 종료 감지 및 학생 잠금 트리거)
    state.teacherTimerTick = setInterval(async () => {
      const cls = state.activeClassData;
      if (!cls || !cls.timer) return;
      const rem = computeRemainingSec(cls.timer);
      updateTeacherTimerUI(rem, cls.timer);

      if (cls.timer.isRunning && rem <= 0 && !cls.timer.isLocked) {
        // 타이머 종료! 학생 전체화면 잠금 트리거
        const updatedTimer = {
          ...cls.timer,
          remainingSec: 0,
          isRunning: false,
          endTime: null,
          isLocked: true,
          lockedAt: Date.now(),
          updatedAt: Date.now()
        };
        cls.timer = updatedTimer;
        await SyncEngine.set(`classes/${state.activeClassCode}/timer`, updatedTimer);
        TrafficAudio.playTimeUpChime();
        $('teacherTimeUpModal').classList.remove('hidden');
      }
    }, 250);

    renderTeacherClassList();
    showToast(`[${formatClassRoom(item.classRoom)} · ${item.subject}] 학생 크롬북에 신호등이 고정되었습니다!`);
  }

  async function stopActiveClassSession() {
    if (!state.activeClassCode) return;
    const code = state.activeClassCode;
    if (state.teacherUnsub) {
      state.teacherUnsub();
      state.teacherUnsub = null;
    }
    if (state.teacherTimerTick) {
      clearInterval(state.teacherTimerTick);
      state.teacherTimerTick = null;
    }

    const currTimer = state.activeClassData?.timer || {};
    await SyncEngine.patch(`classes/${code}`, {
      active: false,
      timer: {
        ...currTimer,
        isRunning: false,
        endTime: null,
        isLocked: false,
        updatedAt: Date.now()
      }
    });

    state.activeClassCode = null;
    state.activeClassData = null;
    renderTeacherClassList();
    renderTeacherControlStage();
    showToast('수업을 종료했습니다. 학생 크롬북의 신호등이 해제되었습니다.');
  }

  function renderTeacherControlStage() {
    const cls = state.activeClassData;
    const hasActive = Boolean(state.activeClassCode && cls);
    $('noClassSelectedState').classList.toggle('hidden', hasActive);
    $('activeClassControl').classList.toggle('hidden', !hasActive);
    if (!hasActive) return;

    $('activeClassRoomBadge').textContent = formatClassRoom(cls.classRoom);
    $('activeClassHeading').textContent = cls.subject;
    $('activeClassCodeText').textContent = cls.code;

    // 3D 신호등 UI 반영
    const light = cls.light || '';
    ['red', 'yellow', 'green'].forEach((c) => {
      const el = $(`teacher${c[0].toUpperCase() + c.slice(1)}Light`);
      el.classList.toggle('active', light === c);
    });

    const banner = $('teacherLightBanner');
    banner.className = `light-status-banner ${light}`;
    banner.textContent = light ? LIGHT_LABELS[light] : '신호등을 클릭해 단계를 선택하세요';

    // 타이머 UI
    const rem = computeRemainingSec(cls.timer);
    updateTeacherTimerUI(rem, cls.timer || {});

    // 학생 화면 잠금 상태 바
    const isLocked = Boolean(cls.timer?.isLocked);
    $('lockStatusBar').classList.toggle('locked', isLocked);
    $('lockStatusTitle').textContent = isLocked
      ? '🔒 학생 크롬북 전체화면 잠금 중 ("시간이 종료되었습니다")'
      : '🔓 학생 화면 정상 활동 중';
    $('lockStatusDesc').textContent = isLocked
      ? '학생들은 다른 활동을 할 수 없습니다. 아래 버튼 또는 초기화로 해제하세요.'
      : '타이머가 종료되면 학생 크롬북이 전체화면으로 잠깁니다.';

    const lockBtn = $('manualLockToggleBtn');
    if (isLocked) {
      lockBtn.textContent = '🔓 잠금 해제';
      lockBtn.className = 'btn btn-success';
    } else {
      lockBtn.textContent = '🔒 즉시 잠금';
      lockBtn.className = 'btn btn-danger';
    }

    // 접속 학생 명단 (최근 65초 이내 heartbeat)
    const studentsObj = cls.students || {};
    const now = Date.now();
    const activeStudents = Object.values(studentsObj)
      .filter((s) => s && s.lastSeen && now - s.lastSeen < 65000)
      .sort((a, b) => String(a.studentNumber).localeCompare(String(b.studentNumber)));

    $('connectedStudentCount').textContent = String(activeStudents.length);
    const rosterEl = $('studentRosterList');
    if (activeStudents.length === 0) {
      rosterEl.innerHTML = `<span style="font-size:0.82rem; color:var(--text-muted);">아직 접속한 학생이 없습니다. 학생에게 수업코드 <strong>${escapeHtml(cls.code)}</strong> 입력을 안내해주세요.</span>`;
    } else {
      rosterEl.innerHTML = activeStudents
        .map((s) => `<span class="student-chip"><span class="live-pulse"></span>${escapeHtml(s.studentNumber)} ${escapeHtml(s.name)}</span>`)
        .join('');
    }
  }

  function updateTeacherTimerUI(remSec, timer) {
    const disp = $('teacherTimerDisplay');
    disp.textContent = formatSeconds(remSec);
    disp.classList.toggle('urgent', timer.isRunning && remSec > 0 && remSec <= 10);

    const startBtn = $('timerStartBtn');
    const badge = $('timerStateBadge');

    if (timer.isLocked) {
      badge.textContent = '⏰ 시간 종료 (잠금됨)';
      badge.style.color = '#ea4335';
      startBtn.textContent = '시작';
      startBtn.className = 'btn btn-primary';
    } else if (timer.isRunning) {
      badge.textContent = '▶ 진행 중';
      badge.style.color = '#34a853';
      startBtn.textContent = '일시정지';
      startBtn.className = 'btn btn-danger';
    } else if (remSec > 0 && timer.durationSec > 0 && remSec < timer.durationSec) {
      badge.textContent = '⏸ 일시정지됨';
      badge.style.color = '#fbbc04';
      startBtn.textContent = '계속';
      startBtn.className = 'btn btn-primary';
    } else {
      badge.textContent = remSec > 0 ? '준비 완료' : '대기 중';
      badge.style.color = 'var(--text-muted)';
      startBtn.textContent = '시작';
      startBtn.className = 'btn btn-primary';
    }
  }

  // 교사 신호등 클릭
  async function handleTeacherChangeLight(color) {
    if (!state.activeClassCode) return;
    TrafficAudio.playClickChime();

    // 잠깐 꺼졌다 켜지는 참고 코드의 생생한 클릭감 재현
    ['red', 'yellow', 'green'].forEach((c) => {
      $(`teacher${c[0].toUpperCase() + c.slice(1)}Light`).classList.remove('active');
    });
    setTimeout(async () => {
      await SyncEngine.patch(`classes/${state.activeClassCode}`, {
        light: color,
        lightUpdatedAt: Date.now()
      });
    }, 45);
  }

  // 교사 타이머 설정 (초 단위)
  async function setTeacherTimerSeconds(totalSec) {
    if (!state.activeClassCode) return;
    await TrafficAudio.initAudio();
    const sec = Math.max(0, Math.floor(totalSec));
    const timer = {
      durationSec: sec,
      remainingSec: sec,
      isRunning: false,
      endTime: null,
      isLocked: false,
      updatedAt: Date.now()
    };
    await SyncEngine.set(`classes/${state.activeClassCode}/timer`, timer);
  }

  async function toggleTeacherTimer() {
    if (!state.activeClassCode || !state.activeClassData) return;
    await TrafficAudio.initAudio();
    const timer = state.activeClassData.timer || {};
    const rem = computeRemainingSec(timer);

    if (timer.isRunning) {
      // 일시정지
      await SyncEngine.set(`classes/${state.activeClassCode}/timer`, {
        ...timer,
        remainingSec: rem,
        isRunning: false,
        endTime: null,
        isLocked: false,
        updatedAt: Date.now()
      });
    } else {
      if (rem <= 0) {
        showToast('먼저 타이머 시간을 설정해주세요.');
        return;
      }
      // 시작 / 계속
      await SyncEngine.set(`classes/${state.activeClassCode}/timer`, {
        ...timer,
        durationSec: timer.durationSec || rem,
        remainingSec: rem,
        isRunning: true,
        endTime: Date.now() + rem * 1000,
        isLocked: false,
        updatedAt: Date.now()
      });
    }
  }

  async function resetTeacherTimer() {
    if (!state.activeClassCode || !state.activeClassData) return;
    await TrafficAudio.initAudio();
    const prevDur = state.activeClassData.timer?.durationSec || 0;
    await SyncEngine.set(`classes/${state.activeClassCode}/timer`, {
      durationSec: prevDur,
      remainingSec: prevDur,
      isRunning: false,
      endTime: null,
      isLocked: false,
      updatedAt: Date.now()
    });
    $('teacherTimeUpModal').classList.add('hidden');
    showToast('타이머를 초기화하고 학생 화면 잠금을 해제했습니다.');
  }

  async function setStudentLockState(shouldLock) {
    if (!state.activeClassCode || !state.activeClassData) return;
    const timer = state.activeClassData.timer || {};
    const rem = computeRemainingSec(timer);
    await SyncEngine.set(`classes/${state.activeClassCode}/timer`, {
      ...timer,
      remainingSec: shouldLock ? rem : (rem > 0 ? rem : timer.durationSec || 0),
      isRunning: false,
      endTime: null,
      isLocked: shouldLock,
      lockedAt: shouldLock ? Date.now() : null,
      updatedAt: Date.now()
    });
    if (!shouldLock) {
      $('teacherTimeUpModal').classList.add('hidden');
      showToast('모든 학생 크롬북의 화면 잠금을 해제했습니다.');
    } else {
      showToast('모든 학생 크롬북 화면을 잠갔습니다.');
    }
  }

  // =========================================================================
  // 학생 등록 및 자동 실행 대시보드
  // =========================================================================
  async function handleStudentRegister(e) {
    e.preventDefault();
    const studentNumber = $('studentNumberInput').value.trim();
    const name = $('studentNameInput').value.trim();
    const errEl = $('studentRegError');
    errEl.textContent = '';

    if (!/^\d{4}$/.test(studentNumber)) {
      errEl.textContent = '학번은 4자리 숫자로 입력해주세요. (예: 2105)';
      return;
    }
    if (!name) {
      errEl.textContent = '이름을 입력해주세요.';
      return;
    }

    const studentId = `${studentNumber}_${SyncEngine.encodeKey(name)}`;
    saveSession({
      role: 'student',
      studentId,
      studentNumber,
      name,
      classCodes: []
    });

    showToast(`${studentNumber} ${name} 학생 등록 완료! 이제 수업코드를 추가해보세요.`);
    enterStudentDashboard();
  }

  function enterStudentDashboard() {
    cleanupTeacherMode();
    showView('view-student-dashboard');
    $('studentWelcomeTitle').textContent = `${state.session.studentNumber} ${state.session.name} 학생`;

    renderStudentClassCodeList();
    syncStudentSubscriptions();

    // 학생 실시간 타이머 표시 및 잠금 유지 체크
    if (state.studentTimerTick) clearInterval(state.studentTimerTick);
    state.studentTimerTick = setInterval(() => {
      evaluateStudentActiveClass();
    }, 300);

    // 25초마다 접속 상태(Heartbeat) 전송
    if (state.studentHeartbeat) clearInterval(state.studentHeartbeat);
    sendStudentHeartbeat();
    state.studentHeartbeat = setInterval(sendStudentHeartbeat, 25000);
  }

  function sendStudentHeartbeat() {
    if (!state.session || state.session.role !== 'student') return;
    const codes = state.session.classCodes || [];
    codes.forEach((code) => {
      SyncEngine.patch(`classes/${code}/students/${state.session.studentId}`, {
        studentNumber: state.session.studentNumber,
        name: state.session.name,
        lastSeen: Date.now(),
        online: true
      }).catch(() => {});
    });
  }

  function syncStudentSubscriptions() {
    const codes = new Set(state.session?.classCodes || []);

    // 삭제된 코드 구독 해제
    Object.keys(state.studentUnsubs).forEach((code) => {
      if (!codes.has(code)) {
        state.studentUnsubs[code]();
        delete state.studentUnsubs[code];
        delete state.studentClassMap[code];
      }
    });

    // 새 코드 실시간 구독
    codes.forEach((code) => {
      if (!state.studentUnsubs[code]) {
        state.studentUnsubs[code] = SyncEngine.subscribe(`classes/${code}`, (data) => {
          state.studentClassMap[code] = data || null;
          renderStudentClassCodeList();
          evaluateStudentActiveClass();
        });
      }
    });

    evaluateStudentActiveClass();
  }

  function renderStudentClassCodeList() {
    const listEl = $('studentClassCodeList');
    const codes = state.session?.classCodes || [];

    if (codes.length === 0) {
      listEl.innerHTML = `
        <div style="text-align:center; padding:26px 14px; border-radius:18px; background:var(--surface-subtle); border:1px dashed var(--border-strong); color:var(--text-secondary); font-size:0.88rem;">
          등록된 클래스룸 수업코드가 없습니다.<br>우측 상단 <strong>＋ 수업코드 추가</strong> 버튼을 눌러 등록해주세요.
        </div>`;
      return;
    }

    listEl.innerHTML = '';
    codes.forEach((code) => {
      const cls = state.studentClassMap[code];
      const isActive = Boolean(cls?.active);
      const card = document.createElement('div');
      card.className = `class-card${isActive ? ' active' : ''}`;
      card.style.cursor = 'default';
      card.innerHTML = `
        <div class="class-card-top">
          <span class="class-badge">${cls ? formatClassRoom(cls.classRoom) : '연동 대기'}</span>
          <div style="display:flex; align-items:center; gap:6px;">
            ${isActive ? '<span class="live-badge"><span class="live-pulse"></span>수업 진행 중</span>' : '<span style="font-size:0.75rem; color:var(--text-muted);">대기 중</span>'}
            <button class="delete-class-btn" type="button" data-del-student="${code}" title="수업코드 제거">✕</button>
          </div>
        </div>
        <div class="class-subject">${cls ? escapeHtml(cls.subject) : '선생님 수업 개설 대기 중'}</div>
        <div class="class-meta">
          <span>수업코드 <span class="code-chip">${escapeHtml(code)}</span></span>
          <span>${cls?.teacherName ? `${escapeHtml(cls.teacherName)} 선생님` : ''}</span>
        </div>
      `;

      card.querySelector('[data-del-student]').addEventListener('click', () => {
        if (!confirm(`수업코드 [${code}]를 목록에서 삭제할까요?`)) return;
        state.session.classCodes = state.session.classCodes.filter((c) => c !== code);
        saveSession(state.session);
        syncStudentSubscriptions();
        renderStudentClassCodeList();
        showToast(`수업코드 [${code}]가 삭제되었습니다.`);
      });

      listEl.appendChild(card);
    });
  }

  /**
   * 학생이 등록한 수업 중 교사가 구동(active: true) 중인 수업을 감지해
   * 1) 우측 상단 항상 위에 고정 위젯 표시
   * 2) 타이머 종료 시 전체화면 잠금 오버레이 강제 고정
   */
  function evaluateStudentActiveClass() {
    if (!state.session || state.session.role !== 'student') return;

    const activeClasses = Object.values(state.studentClassMap)
      .filter((c) => c && c.active)
      .sort((a, b) => (b.selectedAt || 0) - (a.selectedAt || 0));

    const activeCls = activeClasses[0] || null;
    state.studentActiveClass = activeCls;

    const widget = $('studentFloatingWidget');
    const pipBtn = $('openPipWidgetBtn');

    if (!activeCls) {
      widget.classList.add('hidden');
      pipBtn.classList.add('hidden');
      $('studentStatusEmoji').textContent = '⏳';
      $('studentStatusHeadline').textContent = '선생님의 수업 시작을 기다리고 있어요';
      $('studentStatusSub').textContent = '선생님이 수업을 선택하면 우측 상단에 자동으로 신호등이 나타납니다.';
      setStudentFullscreenLock(false);
      updatePipWindow(null, 0);
      return;
    }

    // 수업 진행 중 -> 우측 상단 위젯 고정 표시!
    widget.classList.remove('hidden');
    if ('documentPictureInPicture' in window) {
      pipBtn.classList.remove('hidden');
    }

    $('studentStatusEmoji').textContent = '🚦';
    $('studentStatusHeadline').textContent = `[${formatClassRoom(activeCls.classRoom)} · ${activeCls.subject}] 수업 진행 중`;
    $('studentStatusSub').textContent = `${activeCls.teacherName || ''} 선생님의 실시간 신호등이 우측 상단에 고정되어 있습니다.`;

    $('widgetClassBadge').textContent = `${activeCls.classRoom} · ${activeCls.subject}`;

    // 신호등 빛 & 변경 효과음
    const light = activeCls.light || 'green';
    const lightKey = `${activeCls.code}_${light}_${activeCls.lightUpdatedAt || 0}`;
    if (state.studentLastLightKey && state.studentLastLightKey !== lightKey) {
      TrafficAudio.playClickChime();
    }
    state.studentLastLightKey = lightKey;

    ['red', 'yellow', 'green'].forEach((c) => {
      $(`student${c[0].toUpperCase() + c.slice(1)}Light`).classList.toggle('active', light === c);
    });
    $('widgetLightLabel').textContent = (activeCls.lightLabels && activeCls.lightLabels[light]) || LIGHT_LABELS[light] || '';

    // 타이머 계산 및 잠금 판정
    const timer = activeCls.timer || {};
    const rem = computeRemainingSec(timer);
    const timerEl = $('widgetTimerDisplay');
    timerEl.textContent = formatSeconds(rem);
    timerEl.style.color = (timer.isRunning && rem > 0 && rem <= 10) ? '#ea4335' : 'var(--text-primary)';

    const shouldLock = Boolean(timer.isLocked || (timer.isRunning && timer.endTime && Date.now() >= timer.endTime));
    if (shouldLock && !state.studentWasLocked) {
      TrafficAudio.playTimeUpChime();
    }
    state.studentWasLocked = shouldLock;

    setStudentFullscreenLock(shouldLock, activeCls);
    updatePipWindow(activeCls, rem, shouldLock);
  }

  // 학생 전체화면 잠금 (키보드/우클릭/스크롤 차단 + DOM 삭제 복구)
  function blockLockedInteraction(e) {
    if (!state.studentWasLocked) return;
    e.preventDefault();
    e.stopPropagation();
    return false;
  }

  function setStudentFullscreenLock(locked, activeCls) {
    const overlay = $('studentLockOverlay');
    if (locked) {
      if (activeCls) {
        $('studentLockMeta').innerHTML =
          `<strong>${formatClassRoom(activeCls.classRoom)} · ${escapeHtml(activeCls.subject)}</strong> 타이머가 종료되었습니다.<br>선생님이 잠금을 해제할 때까지 크롬북 활동을 멈추고 기다려 주세요.`;
      }
      overlay.classList.remove('hidden');
      document.body.style.overflow = 'hidden';

      // 전체화면 요청 (브라우저 정책 허용 시)
      if (!document.fullscreenElement && document.documentElement.requestFullscreen) {
        document.documentElement.requestFullscreen().catch(() => {});
      }

      window.addEventListener('keydown', blockLockedInteraction, true);
      window.addEventListener('keyup', blockLockedInteraction, true);
      window.addEventListener('contextmenu', blockLockedInteraction, true);
      window.addEventListener('wheel', blockLockedInteraction, { passive: false, capture: true });

      // 학생이 개발자도구로 오버레이를 숨기거나 지우는 것 방지
      if (!state.lockObserver) {
        state.lockObserver = new MutationObserver(() => {
          if (state.studentWasLocked) {
            const ov = $('studentLockOverlay');
            if (ov && ov.classList.contains('hidden')) {
              ov.classList.remove('hidden');
            }
          }
        });
        state.lockObserver.observe(overlay, { attributes: true });
      }
    } else {
      overlay.classList.add('hidden');
      document.body.style.overflow = '';
      window.removeEventListener('keydown', blockLockedInteraction, true);
      window.removeEventListener('keyup', blockLockedInteraction, true);
      window.removeEventListener('contextmenu', blockLockedInteraction, true);
      window.removeEventListener('wheel', blockLockedInteraction, true);
      if (document.fullscreenElement && document.exitFullscreen) {
        document.exitFullscreen().catch(() => {});
      }
    }
  }

  // 웹앱 단독 실행 시 Document Picture-in-Picture("항상 위 독립 창") 지원
  async function openStudentPipWindow() {
    if (!('documentPictureInPicture' in window)) {
      showToast('이 브라우저는 Picture-in-Picture 창을 지원하지 않습니다. 크롬북 확장 앱을 이용해주세요.');
      return;
    }
    try {
      const pipWin = await window.documentPictureInPicture.requestWindow({
        width: 210,
        height: 360
      });
      state.pipWindow = pipWin;
      const link = pipWin.document.createElement('link');
      link.rel = 'stylesheet';
      link.href = new URL('./css/styles.css', window.location.href).href;
      pipWin.document.head.appendChild(link);
      pipWin.document.documentElement.setAttribute('data-theme', document.documentElement.getAttribute('data-theme') || 'light');
      pipWin.document.body.style.cssText = 'margin:0; padding:12px; display:flex; align-items:center; justify-content:center; min-height:100vh; overflow:hidden;';
      pipWin.document.body.innerHTML = `<div id="pipRoot" style="display:flex; flex-direction:column; align-items:center; gap:10px; width:100%;"></div>`;
      pipWin.addEventListener('pagehide', () => {
        state.pipWindow = null;
      });
      evaluateStudentActiveClass();
    } catch (err) {
      showToast('항상 위 창을 열 수 없습니다.');
    }
  }

  function updatePipWindow(activeCls, remSec, isLocked) {
    if (!state.pipWindow || state.pipWindow.closed) return;
    const root = state.pipWindow.document.getElementById('pipRoot');
    if (!root) return;
    if (!activeCls) {
      root.innerHTML = `<div style="text-align:center; font-weight:700; color:var(--text-secondary);">수업 대기 중</div>`;
      return;
    }
    const light = activeCls.light || 'green';
    root.innerHTML = isLocked
      ? `<div style="text-align:center; padding:18px; border-radius:20px; background:#1e293b; color:#fff; width:100%;">
           <div style="font-size:2.4rem;">⏰</div>
           <div style="font-size:1.05rem; font-weight:800; margin-top:8px;">시간이 종료되었습니다</div>
         </div>`
      : `<div class="class-badge" style="font-size:0.74rem;">${escapeHtml(activeCls.classRoom)} · ${escapeHtml(activeCls.subject)}</div>
         <div class="traffic-body" style="padding:11px; gap:10px;">
           <div class="light red ${light === 'red' ? 'active' : ''}" style="width:2.9rem; height:2.9rem;"></div>
           <div class="light yellow ${light === 'yellow' ? 'active' : ''}" style="width:2.9rem; height:2.9rem;"></div>
           <div class="light green ${light === 'green' ? 'active' : ''}" style="width:2.9rem; height:2.9rem;"></div>
         </div>
         <div style="font-size:0.78rem; font-weight:700; text-align:center;">${escapeHtml(LIGHT_LABELS[light] || '')}</div>
         <div style="font-size:1.45rem; font-weight:800; font-variant-numeric:tabular-nums;">${formatSeconds(remSec)}</div>`;
  }

  // 학생 수업코드 추가 모달
  function openStudentAddCodeModal() {
    $('studentAddCodeError').textContent = '';
    $('studentClassCodeInput').value = '';
    $('studentAddCodeModal').classList.remove('hidden');
    setTimeout(() => $('studentClassCodeInput').focus(), 40);
  }

  function closeStudentAddCodeModal() {
    $('studentAddCodeModal').classList.add('hidden');
  }

  async function handleStudentAddCode(e) {
    e.preventDefault();
    const code = SyncEngine.normalizeClassCode($('studentClassCodeInput').value);
    const errEl = $('studentAddCodeError');
    errEl.textContent = '';

    if (!code || code.length < 3) {
      errEl.textContent = '올바른 클래스룸 수업코드를 입력해주세요.';
      return;
    }

    const codes = state.session.classCodes || [];
    if (codes.includes(code)) {
      errEl.textContent = '이미 등록된 수업코드입니다.';
      return;
    }

    codes.push(code);
    state.session.classCodes = codes;
    saveSession(state.session);

    closeStudentAddCodeModal();
    syncStudentSubscriptions();
    sendStudentHeartbeat();
    renderStudentClassCodeList();
    showToast(`수업코드 [${code}]가 추가되었습니다.`);
  }

  // ---------- 정리 & 로그아웃 ----------
  function cleanupTeacherMode() {
    if (state.teacherUnsub) { state.teacherUnsub(); state.teacherUnsub = null; }
    if (state.teacherTimerTick) { clearInterval(state.teacherTimerTick); state.teacherTimerTick = null; }
    state.activeClassCode = null;
    state.activeClassData = null;
  }

  function cleanupStudentMode() {
    Object.values(state.studentUnsubs).forEach((u) => u());
    state.studentUnsubs = {};
    state.studentClassMap = {};
    if (state.studentHeartbeat) { clearInterval(state.studentHeartbeat); state.studentHeartbeat = null; }
    if (state.studentTimerTick) { clearInterval(state.studentTimerTick); state.studentTimerTick = null; }
    $('studentFloatingWidget').classList.add('hidden');
    state.studentWasLocked = false;
    setStudentFullscreenLock(false);
  }

  function handleLogout() {
    const label = state.session?.role === 'teacher' ? '로그아웃하고 처음 화면으로 돌아갈까요?' : '학생 계정을 변경하고 처음 화면으로 돌아갈까요?';
    if (!confirm(label)) return;
    cleanupTeacherMode();
    cleanupStudentMode();
    saveSession(null);
    showView('view-role');
  }

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  // =========================================================================
  // 이벤트 바인딩 & 초기화
  // =========================================================================
  function bindEvents() {
    // 테마 토글
    $('themeToggleBtn').addEventListener('click', () => {
      const current = document.documentElement.getAttribute('data-theme');
      applyTheme(current === 'dark' ? 'light' : 'dark');
    });

    // 헤더 로그아웃/계정 변경
    $('headerAccountBtn').addEventListener('click', handleLogout);

    // 역할 선택
    $('selectTeacherBtn').addEventListener('click', () => {
      showView('view-teacher-auth');
      switchTeacherAuthTab('register');
    });

    $('selectStudentBtn').addEventListener('click', () => {
      showView('view-student-auth');
      setTimeout(() => $('studentNumberInput').focus(), 40);
    });

    $('backFromTeacherAuth').addEventListener('click', () => showView('view-role'));
    $('backFromStudentAuth').addEventListener('click', () => showView('view-role'));

    // 교사 인증 탭 & 폼
    $('tabTeacherRegister').addEventListener('click', () => switchTeacherAuthTab('register'));
    $('tabTeacherLogin').addEventListener('click', () => switchTeacherAuthTab('login'));
    $('teacherRegisterForm').addEventListener('submit', handleTeacherRegister);
    $('teacherLoginForm').addEventListener('submit', handleTeacherLogin);

    // 숫자 입력 필드 자동 숫자 필터링
    ['regTeacherPin', 'loginTeacherPin', 'studentNumberInput', 'teacherClassRoomInput'].forEach((id) => {
      $(id).addEventListener('input', (e) => {
        e.target.value = e.target.value.replace(/\D/g, '');
        if (id === 'teacherClassRoomInput') {
          const val = e.target.value;
          $('classRoomPreview').textContent = /^\d{3}$/.test(val)
            ? `✓ ${formatClassRoom(val)}으로 등록됩니다.`
            : '예시: 2학년 1반 → 201 (세자리 숫자)';
        }
      });
    });

    // 교사 수업코드 추가 모달
    $('openAddClassModalBtn').addEventListener('click', openTeacherAddClassModal);
    $('emptyAddClassBtn').addEventListener('click', openTeacherAddClassModal);
    $('closeTeacherAddClassModal').addEventListener('click', closeTeacherAddClassModal);
    $('cancelTeacherAddClassBtn').addEventListener('click', closeTeacherAddClassModal);
    $('teacherAddClassForm').addEventListener('submit', handleTeacherAddClass);

    // 교사 수업 종료
    $('stopClassSessionBtn').addEventListener('click', stopActiveClassSession);

    // 새 탭 학생 미리보기
    $('openStudentPreviewBtn').addEventListener('click', () => {
      const url = new URL(window.location.href);
      url.searchParams.set('preview', 'student');
      window.open(url.toString(), '_blank', 'noopener');
    });

    // 교사 3D 신호등 클릭 & 키보드
    ['red', 'yellow', 'green'].forEach((color) => {
      const el = $(`teacher${color[0].toUpperCase() + color.slice(1)}Light`);
      el.addEventListener('click', () => handleTeacherChangeLight(color));
      el.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          handleTeacherChangeLight(color);
        }
      });
    });

    // 교사 타이머 프리셋 (1, 3, 5, 10, 20분)
    document.querySelectorAll('.preset-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const mins = parseInt(btn.dataset.minutes, 10);
        setTeacherTimerSeconds(mins * 60);
      });
    });

    $('applyCustomTimeBtn').addEventListener('click', () => {
      const m = Math.max(0, parseInt($('customMinInput').value, 10) || 0);
      const s = Math.max(0, Math.min(59, parseInt($('customSecInput').value, 10) || 0));
      setTeacherTimerSeconds(m * 60 + s);
    });

    $('timerStartBtn').addEventListener('click', toggleTeacherTimer);
    $('timerResetBtn').addEventListener('click', resetTeacherTimer);

    $('manualLockToggleBtn').addEventListener('click', () => {
      const isLocked = Boolean(state.activeClassData?.timer?.isLocked);
      setStudentLockState(!isLocked);
    });

    $('modalUnlockStudentsBtn').addEventListener('click', () => setStudentLockState(false));
    $('modalKeepLockedBtn').addEventListener('click', () => $('teacherTimeUpModal').classList.add('hidden'));

    // 학생 등록 및 수업코드 모달
    $('studentRegisterForm').addEventListener('submit', handleStudentRegister);
    $('openStudentAddCodeBtn').addEventListener('click', openStudentAddCodeModal);
    $('closeStudentAddCodeModal').addEventListener('click', closeStudentAddCodeModal);
    $('cancelStudentAddCodeBtn').addEventListener('click', closeStudentAddCodeModal);
    $('studentAddCodeForm').addEventListener('submit', handleStudentAddCode);
    $('openPipWidgetBtn').addEventListener('click', openStudentPipWindow);

    // Firebase 연결 설정 모달
    $('syncSettingsBtn').addEventListener('click', () => {
      $('firebaseUrlInput').value = SyncEngine.getFirebaseUrl();
      $('syncSettingsError').textContent = '';
      $('syncSettingsModal').classList.remove('hidden');
    });
    $('closeSyncSettingsModal').addEventListener('click', () => $('syncSettingsModal').classList.add('hidden'));
    $('resetToLocalDemoBtn').addEventListener('click', () => {
      SyncEngine.setFirebaseUrl('');
      updateSyncBadge();
      $('syncSettingsModal').classList.add('hidden');
      showToast('로컬 데모 모드로 전환되었습니다.');
      window.location.reload();
    });
    $('syncSettingsForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const url = $('firebaseUrlInput').value.trim();
      const errEl = $('syncSettingsError');
      errEl.textContent = '연결 확인 중...';
      const result = await SyncEngine.testFirebaseConnection(url);
      if (!result.ok) {
        errEl.textContent = `연결 실패: ${result.error}`;
        return;
      }
      SyncEngine.setFirebaseUrl(url);
      updateSyncBadge();
      $('syncSettingsModal').classList.add('hidden');
      showToast(url ? 'Firebase 실시간 데이터베이스에 연결되었습니다!' : '로컬 데모 모드로 설정되었습니다.');
      window.location.reload();
    });
  }

  // ---------- 부트스트랩 ----------
  async function init() {
    initTheme();
    updateSyncBadge();
    bindEvents();

    // PWA 서비스 워커 등록
    if ('serviceWorker' in navigator && window.location.protocol !== 'file:') {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    }

    // URL 파라미터 ?preview=student 로 열었을 경우 학생 화면으로 바로 안내 (세션이 교사여도 독립 테스트 지원)
    const params = new URLSearchParams(window.location.search);
    const saved = loadSession();

    if (params.get('preview') === 'student' && (!saved || saved.role !== 'student')) {
      showView('view-student-auth');
      return;
    }

    if (saved && saved.role === 'teacher') {
      state.session = saved;
      await enterTeacherDashboard();
    } else if (saved && saved.role === 'student') {
      state.session = saved;
      enterStudentDashboard();
    } else {
      showView('view-role');
    }
  }

  window.addEventListener('DOMContentLoaded', init);
})();
