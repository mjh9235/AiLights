/**
 * 인공지능 신호등 - 크롬북 학생용 확장 앱 팝업 컨트롤러
 */
(() => {
  const STORAGE_KEYS = {
    STUDENT: 'ext_student_profile_v1',
    THEME: 'ext_theme_v1',
    FB_URL: 'ext_firebase_url_v1'
  };

  const $ = (id) => document.getElementById(id);

  let student = null;
  let theme = 'light';
  let firebaseUrl = '';
  let classStates = {};
  let activeClass = null;

  function encodeKey(str) {
    return btoa(unescape(encodeURIComponent(String(str).trim())))
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/, '');
  }

  function normalizeCode(code) {
    return String(code || '').trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
  }

  function normalizeUrl(url) {
    return String(url || '').trim().replace(/\/+$/, '');
  }

  function formatClassRoom(code3) {
    const s = String(code3 || '').trim();
    if (/^\d{3}$/.test(s)) {
      return `${parseInt(s[0], 10)}학년 ${parseInt(s.slice(1), 10)}반`;
    }
    return s;
  }

  function applyTheme(t) {
    theme = t === 'dark' ? 'dark' : 'light';
    document.documentElement.setAttribute('data-theme', theme);
    $('themeToggleBtn').textContent = theme === 'dark' ? '☀️' : '🌙';
    chrome.storage.local.set({ [STORAGE_KEYS.THEME]: theme });
  }

  function updateServerStatus() {
    const connected = Boolean(firebaseUrl);
    $('serverDot').classList.toggle('online', connected);
    $('serverStatusText').textContent = connected
      ? 'Firebase 실시간 서버 연결됨'
      : '서버 미설정 · 우측 ⚙️에서 Firebase URL 입력';
  }

  function showSection(id) {
    ['viewRole', 'viewTeacherGuide', 'viewStudentRegister', 'viewStudentHome'].forEach((s) => {
      $(s).classList.toggle('hidden', s !== id);
    });
  }

  function renderStudentHome() {
    if (!student) {
      showSection('viewRole');
      return;
    }
    showSection('viewStudentHome');
    $('studentProfileTitle').textContent = `${student.studentNumber} ${student.name}`;

    const banner = $('liveClassBanner');
    if (activeClass && activeClass.active) {
      banner.classList.remove('hidden');
      $('liveClassTitle').textContent = `🚦 ${formatClassRoom(activeClass.classRoom)} · ${activeClass.subject} 수업 진행 중`;
      $('liveClassSub').textContent = activeClass.timer?.isLocked
        ? '🔒 시간이 종료되어 전체화면 잠금 중입니다.'
        : '모든 크롬 탭 우측 상단에 인공지능 신호등이 고정되어 있습니다.';
    } else {
      banner.classList.add('hidden');
    }

    const listEl = $('codeList');
    const codes = student.classCodes || [];
    if (codes.length === 0) {
      listEl.innerHTML = `<div style="text-align:center; padding:16px 8px; font-size:12px; color:var(--text-sub);">등록된 수업코드가 없습니다.<br><strong>＋ 수업코드</strong> 버튼을 눌러 추가해주세요.</div>`;
      return;
    }

    listEl.innerHTML = '';
    codes.forEach((code) => {
      const cls = classStates[code];
      const isAct = Boolean(cls?.active);
      const item = document.createElement('div');
      item.className = `code-item${isAct ? ' active' : ''}`;
      item.innerHTML = `
        <div>
          <div class="code-title">${cls ? `${formatClassRoom(cls.classRoom)} · ${cls.subject}` : '수업코드 연동 대기'}</div>
          <div class="code-sub">코드: <strong>${code}</strong> ${isAct ? '· 🟢 구동 중' : '· 대기 중'}</div>
        </div>
        <button class="del-btn" type="button" title="삭제">✕</button>
      `;

      item.querySelector('.del-btn').addEventListener('click', async () => {
        student.classCodes = student.classCodes.filter((c) => c !== code);
        await chrome.storage.local.set({ [STORAGE_KEYS.STUDENT]: student });
        renderStudentHome();
      });

      listEl.appendChild(item);
    });
  }

  async function init() {
    const stored = await chrome.storage.local.get([
      STORAGE_KEYS.STUDENT,
      STORAGE_KEYS.THEME,
      STORAGE_KEYS.FB_URL
    ]);

    student = stored[STORAGE_KEYS.STUDENT] || null;
    theme = stored[STORAGE_KEYS.THEME] || 'light';
    firebaseUrl = normalizeUrl(
      stored[STORAGE_KEYS.FB_URL] !== undefined
        ? stored[STORAGE_KEYS.FB_URL]
        : EXT_DEFAULT_CONFIG.firebaseDatabaseURL
    );

    applyTheme(theme);
    updateServerStatus();

    chrome.runtime.sendMessage({ type: 'GET_CURRENT_STATE' }, (resp) => {
      if (!chrome.runtime.lastError && resp) {
        classStates = resp.classStates || {};
        activeClass = resp.activeClass || null;
      }
      if (student) {
        renderStudentHome();
      } else {
        showSection('viewRole');
      }
    });
  }

  // ---------- 이벤트 바인딩 ----------
  $('themeToggleBtn').addEventListener('click', () => {
    applyTheme(theme === 'dark' ? 'light' : 'dark');
  });

  $('serverToggleBtn').addEventListener('click', () => {
    const form = $('serverConfigForm');
    form.classList.toggle('hidden');
    if (!form.classList.contains('hidden')) {
      $('firebaseUrlInput').value = firebaseUrl;
      $('serverConfigMsg').textContent = '';
    }
  });

  $('cancelServerBtn').addEventListener('click', () => {
    $('serverConfigForm').classList.add('hidden');
  });

  $('serverConfigForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const url = normalizeUrl($('firebaseUrlInput').value);
    const msgEl = $('serverConfigMsg');
    msgEl.textContent = '연결 확인 중...';

    if (url) {
      try {
        const res = await fetch(`${url}/.json?shallow=true`);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
      } catch (err) {
        msgEl.textContent = `연결 실패: ${err.message}`;
        return;
      }
    }

    firebaseUrl = url;
    await chrome.storage.local.set({ [STORAGE_KEYS.FB_URL]: firebaseUrl });
    updateServerStatus();
    $('serverConfigForm').classList.add('hidden');
    chrome.runtime.sendMessage({ type: 'FORCE_REFRESH' });
  });

  $('chooseStudentBtn').addEventListener('click', () => {
    showSection('viewStudentRegister');
    $('studentNumberInput').focus();
  });

  $('chooseTeacherBtn').addEventListener('click', () => {
    showSection('viewTeacherGuide');
  });

  $('backFromTeacherGuide').addEventListener('click', () => showSection('viewRole'));
  $('backFromStudentReg').addEventListener('click', () => showSection('viewRole'));

  $('openTeacherWebBtn').addEventListener('click', () => {
    const target = EXT_DEFAULT_CONFIG.teacherWebAppURL || 'https://classroom.google.com';
    chrome.tabs.create({ url: target });
  });

  $('studentNumberInput').addEventListener('input', (e) => {
    e.target.value = e.target.value.replace(/\D/g, '');
  });

  $('studentRegisterForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const num = $('studentNumberInput').value.trim();
    const name = $('studentNameInput').value.trim();
    const errEl = $('studentRegError');
    errEl.textContent = '';

    if (!/^\d{4}$/.test(num)) {
      errEl.textContent = '학번은 4자리 숫자로 입력해주세요.';
      return;
    }
    if (!name) {
      errEl.textContent = '이름을 입력해주세요.';
      return;
    }

    student = {
      role: 'student',
      studentId: `${num}_${encodeKey(name)}`,
      studentNumber: num,
      name,
      classCodes: []
    };
    await chrome.storage.local.set({ [STORAGE_KEYS.STUDENT]: student });
    renderStudentHome();
  });

  $('resetStudentBtn').addEventListener('click', async () => {
    if (!confirm('학생 정보를 변경하시겠습니까?')) return;
    student = null;
    await chrome.storage.local.remove(STORAGE_KEYS.STUDENT);
    showSection('viewRole');
  });

  $('openAddCodeModalBtn').addEventListener('click', () => {
    $('addCodeError').textContent = '';
    $('newClassCodeInput').value = '';
    $('addCodeModal').classList.remove('hidden');
    $('newClassCodeInput').focus();
  });

  $('cancelAddCodeBtn').addEventListener('click', () => {
    $('addCodeModal').classList.add('hidden');
  });

  $('addCodeForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const code = normalizeCode($('newClassCodeInput').value);
    const errEl = $('addCodeError');
    errEl.textContent = '';

    if (!code || code.length < 3) {
      errEl.textContent = '올바른 클래스룸 수업코드를 입력해주세요.';
      return;
    }
    if (!student.classCodes) student.classCodes = [];
    if (student.classCodes.includes(code)) {
      errEl.textContent = '이미 등록된 수업코드입니다.';
      return;
    }

    student.classCodes.push(code);
    await chrome.storage.local.set({ [STORAGE_KEYS.STUDENT]: student });
    $('addCodeModal').classList.add('hidden');
    chrome.runtime.sendMessage({ type: 'FORCE_REFRESH' }, (resp) => {
      if (!chrome.runtime.lastError && resp) {
        classStates = resp.classStates || {};
        activeClass = resp.activeClass || null;
      }
      renderStudentHome();
    });
  });

  chrome.runtime.onMessage.addListener((msg) => {
    if (msg.type === 'AI_TRAFFIC_POPUP_SYNC') {
      classStates = msg.classStates || {};
      activeClass = msg.activeClass || null;
      if (student) renderStudentHome();
    }
  });

  document.addEventListener('DOMContentLoaded', init);
})();
