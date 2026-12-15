/**
 * 인공지능 신호등 교사용 대시보드 v2
 * - 최초 접속 시 교사/학생 역할 선택 모달 (학생은 크롬북 앱 전용 안내)
 * - 교사 최초 로그인(이름 + 과목명 + 4자리 PIN) / 추후 로그인(이름 + 4자리 PIN)
 * - 수업 등록(학반, 과목, 수업코드) 및 클릭 실행
 * - 교사 전용 잠금 해제 2가지("크롬북 활용 가능" / "수업 종료")
 * - Googlely + Siri 실버틱 라이트/다크 모드 전환
 */

const STORAGE_DB_URL_KEY = "ai_tl_firebase_url";
const STORAGE_LOCAL_DB_KEY = "ai_tl_local_demo_db_v2";
const STORAGE_SELECTED_CLASS_KEY = "ai_tl_selected_class";
const STORAGE_TEACHER_SESSION_KEY = "ai_tl_teacher_session";
const STORAGE_THEME_KEY = "ai_tl_theme";

const demoChannel = typeof BroadcastChannel !== "undefined" ? new BroadcastChannel("ai_traffic_light_sync_v2") : null;

let dbUrl = "";
let isDemoMode = true;
let currentTeacher = null; // { name, subject, pin }
let classesMap = {};
let selectedClassCode = localStorage.getItem(STORAGE_SELECTED_CLASS_KEY) || "";

let audioInitialized = false;
let uiTickInterval = null;
let sseSource = null;
let pollFallbackInterval = null;
let lastAutoLockTriggeredEndAt = 0;

let currentState = createDefaultState();

function createDefaultState() {
    return {
        sessionActive: false,
        light: "",
        timerDurationSec: 0,
        timerRemainingSec: 0,
        timerRunning: false,
        timerEndAt: 0,
        autoLockOnTimeUp: true,
        locked: false,
        lockMessage: "설정된 시간이 종료되었습니다. 선생님의 안내를 기다려 주세요.",
        lockTriggeredAt: 0,
        updatedAt: Date.now()
    };
}

function normalizeCode(raw) {
    return String(raw || "").trim().toLowerCase().replace(/[^a-z0-9_-]/g, "");
}

function normalizeKey(raw) {
    return String(raw || "").trim().replace(/[.#$\[\]\/]/g, "_");
}

function cleanDbUrl(url) {
    return String(url || "").trim().replace(/\/+$/, "");
}

// ============================================================
// 라이트모드 / 다크모드 테마 제어
// ============================================================
function applyTheme(theme) {
    const resolved = theme === "dark" ? "dark" : "light";
    document.documentElement.setAttribute("data-theme", resolved);
    localStorage.setItem(STORAGE_THEME_KEY, resolved);
    const btn = document.getElementById("themeToggleBtn");
    if (btn) {
        btn.innerText = resolved === "dark" ? "☀️ 라이트모드" : "🌙 다크모드";
    }
}

function toggleTheme() {
    const current = document.documentElement.getAttribute("data-theme") || "light";
    applyTheme(current === "dark" ? "light" : "dark");
}

// ============================================================
// 오디오 (원본 Tone.js 사운드 완벽 보존)
// ============================================================
async function initAudio() {
    if (!audioInitialized && typeof Tone !== "undefined") {
        try {
            await Tone.start();
            audioInitialized = true;
        } catch (_) {}
    }
}

async function playClickChime() {
    await initAudio();
    if (typeof Tone === "undefined") return;
    const synth = new Tone.Synth({
        oscillator: { type: "sine" },
        envelope: { attack: 0.01, decay: 0.4, sustain: 0, release: 0.1 }
    }).toDestination();
    synth.volume.value = -10;
    const now = Tone.now();
    synth.triggerAttackRelease("E5", "8n", now);
    synth.triggerAttackRelease("C5", "8n", now + 0.15);
}

async function playTimeUpChime() {
    await initAudio();
    if (typeof Tone === "undefined") return;
    const bell = new Tone.PolySynth(Tone.Synth, {
        oscillator: { type: "sine" },
        envelope: { attack: 0.02, decay: 1.5, sustain: 0.2, release: 4 }
    }).toDestination();
    bell.volume.value = -8;
    const now = Tone.now();
    bell.triggerAttackRelease("C5", "8n", now);
    bell.triggerAttackRelease("E5", "8n", now + 0.3);
    bell.triggerAttackRelease("G5", "8n", now + 0.6);
    bell.triggerAttackRelease("C6", "2n", now + 0.9);
}

// ============================================================
// 데이터 저장소 추상화 (Firebase RTDB REST+SSE / 로컬 데모)
// ============================================================
function getLocalDb() {
    try {
        const raw = localStorage.getItem(STORAGE_LOCAL_DB_KEY);
        if (raw) return JSON.parse(raw);
    } catch (_) {}
    return {
        teachers: {},
        studentAccounts: {},
        classes: {}
    };
}

function saveLocalDb(data) {
    localStorage.setItem(STORAGE_LOCAL_DB_KEY, JSON.stringify(data));
    if (demoChannel) {
        demoChannel.postMessage({ type: "DB_UPDATED", timestamp: Date.now() });
    }
}

async function dbGetTeacher(teacherName) {
    const key = normalizeKey(teacherName);
    if (isDemoMode) {
        return getLocalDb().teachers?.[key] || null;
    }
    const res = await fetch(`${dbUrl}/teachers/${encodeURIComponent(key)}.json`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
}

async function dbSaveTeacher(teacherObj) {
    const key = normalizeKey(teacherObj.name);
    if (isDemoMode) {
        const db = getLocalDb();
        db.teachers = db.teachers || {};
        db.teachers[key] = teacherObj;
        saveLocalDb(db);
        return;
    }
    await fetch(`${dbUrl}/teachers/${encodeURIComponent(key)}.json`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(teacherObj)
    });
}

async function dbGetAllClasses() {
    if (isDemoMode) {
        return getLocalDb().classes || {};
    }
    const res = await fetch(`${dbUrl}/classes.json`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return (await res.json()) || {};
}

async function dbPutClass(code, classObj) {
    if (isDemoMode) {
        const db = getLocalDb();
        db.classes = db.classes || {};
        db.classes[code] = classObj;
        saveLocalDb(db);
        classesMap = db.classes;
        renderAll();
        return;
    }
    await fetch(`${dbUrl}/classes/${encodeURIComponent(code)}.json`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(classObj)
    });
}

async function dbDeleteClass(code) {
    if (isDemoMode) {
        const db = getLocalDb();
        if (db.classes) delete db.classes[code];
        saveLocalDb(db);
        classesMap = db.classes || {};
        renderAll();
        return;
    }
    await fetch(`${dbUrl}/classes/${encodeURIComponent(code)}.json`, {
        method: "DELETE"
    });
}

async function dbPatchState(code, partialState) {
    const merged = { ...currentState, ...partialState, updatedAt: Date.now() };
    currentState = merged;
    if (classesMap[code]) {
        classesMap[code].state = merged;
    }

    if (isDemoMode) {
        const db = getLocalDb();
        if (db.classes && db.classes[code]) {
            db.classes[code].state = merged;
            saveLocalDb(db);
        }
        renderSelectedClassPanel();
        return;
    }

    await fetch(`${dbUrl}/classes/${encodeURIComponent(code)}/state.json`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...partialState, updatedAt: Date.now() })
    });
}

async function dbDeleteStudent(code, studentKey) {
    if (isDemoMode) {
        const db = getLocalDb();
        if (db.classes?.[code]?.students) {
            delete db.classes[code].students[studentKey];
            saveLocalDb(db);
            classesMap = db.classes;
            renderStudents();
        }
        return;
    }
    await fetch(`${dbUrl}/classes/${encodeURIComponent(code)}/students/${encodeURIComponent(studentKey)}.json`, {
        method: "DELETE"
    });
}

async function dbResetStudentViolations(code) {
    const cls = classesMap[code];
    if (!cls || !cls.students) return;
    if (isDemoMode) {
        const db = getLocalDb();
        const students = db.classes?.[code]?.students || {};
        Object.keys(students).forEach((k) => {
            students[k].violationCount = 0;
            students[k].lastViolationAt = 0;
        });
        saveLocalDb(db);
        classesMap = db.classes;
        renderStudents();
        return;
    }
    const updates = {};
    Object.keys(cls.students).forEach((k) => {
        updates[`${k}/violationCount`] = 0;
        updates[`${k}/lastViolationAt`] = 0;
    });
    await fetch(`${dbUrl}/classes/${encodeURIComponent(code)}/students.json`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(updates)
    });
}

// ============================================================
// 역할 선택 모달 & 교사 인증 (최초: 이름+과목명+4자리PIN / 재로그인: 이름+PIN)
// ============================================================
function openRoleModal() {
    document.getElementById("studentWebBlockedNotice").classList.add("hidden");
    const rm = document.getElementById("roleModal");
    rm.classList.remove("hidden");
    rm.classList.add("flex");

    const tm = document.getElementById("teacherAuthModal");
    tm.classList.add("hidden");
    tm.classList.remove("flex");
}

function chooseRole(role) {
    if (role === "student") {
        // 요구사항 2: 학생은 크롬북 설치 앱을 통해서만 접근 가능
        document.getElementById("studentWebBlockedNotice").classList.remove("hidden");
        return;
    }
    const rm = document.getElementById("roleModal");
    rm.classList.add("hidden");
    rm.classList.remove("flex");

    const tm = document.getElementById("teacherAuthModal");
    tm.classList.remove("hidden");
    tm.classList.add("flex");
    document.getElementById("teacherAuthError").innerText = "";
}

function backToRoleModal() {
    openRoleModal();
}

function switchTeacherAuthTab(mode) {
    const firstBtn = document.getElementById("tabTeacherFirst");
    const retBtn = document.getElementById("tabTeacherReturning");
    const firstForm = document.getElementById("teacherFirstForm");
    const retForm = document.getElementById("teacherReturningForm");
    document.getElementById("teacherAuthError").innerText = "";

    if (mode === "first") {
        firstBtn.className = "py-2 rounded-lg text-xs font-extrabold btn-g-blue shadow-sm";
        retBtn.className = "py-2 rounded-lg text-xs font-extrabold text-sub";
        firstForm.classList.remove("hidden");
        retForm.classList.add("hidden");
    } else {
        retBtn.className = "py-2 rounded-lg text-xs font-extrabold btn-g-green shadow-sm";
        firstBtn.className = "py-2 rounded-lg text-xs font-extrabold text-sub";
        retForm.classList.remove("hidden");
        firstForm.classList.add("hidden");
    }
}

async function handleTeacherFirstLogin(event) {
    event.preventDefault();
    const errEl = document.getElementById("teacherAuthError");
    errEl.innerText = "";

    const name = document.getElementById("tFirstName").value.trim();
    const subject = document.getElementById("tFirstSubject").value.trim();
    const pin = document.getElementById("tFirstPin").value.trim();

    if (!name || !subject) {
        errEl.innerText = "이름과 과목명을 모두 입력해 주세요.";
        return;
    }
    if (!/^\d{4}$/.test(pin)) {
        errEl.innerText = "PIN 번호는 숫자 4자리로 입력해 주세요.";
        return;
    }

    try {
        const existing = await dbGetTeacher(name);
        if (existing && existing.pin && existing.pin !== pin) {
            errEl.innerText = "이미 등록된 교사 이름입니다. [기존 교사 로그인] 탭에서 이름과 PIN으로 로그인해 주세요.";
            return;
        }
        const teacherObj = {
            name,
            subject,
            pin,
            createdAt: existing?.createdAt || Date.now()
        };
        await dbSaveTeacher(teacherObj);
        completeTeacherLogin(teacherObj);
    } catch (e) {
        errEl.innerText = "서버 연결에 실패했습니다. Firebase 설정을 확인해 주세요.";
    }
}

async function handleTeacherReturningLogin(event) {
    event.preventDefault();
    const errEl = document.getElementById("teacherAuthError");
    errEl.innerText = "";

    const name = document.getElementById("tReturnName").value.trim();
    const pin = document.getElementById("tReturnPin").value.trim();

    if (!name || !/^\d{4}$/.test(pin)) {
        errEl.innerText = "이름과 4자리 숫자 PIN 번호를 정확히 입력해 주세요.";
        return;
    }

    try {
        const teacherObj = await dbGetTeacher(name);
        if (!teacherObj) {
            errEl.innerText = "등록되지 않은 교사입니다. [최초 로그인 (등록)] 탭에서 먼저 등록해 주세요.";
            return;
        }
        if (String(teacherObj.pin) !== pin) {
            errEl.innerText = "4자리 PIN 번호가 일치하지 않습니다.";
            return;
        }
        completeTeacherLogin(teacherObj);
    } catch (e) {
        errEl.innerText = "서버 연결에 실패했습니다. Firebase 설정을 확인해 주세요.";
    }
}

function completeTeacherLogin(teacherObj) {
    currentTeacher = teacherObj;
    localStorage.setItem(STORAGE_TEACHER_SESSION_KEY, JSON.stringify(teacherObj));

    document.getElementById("roleModal").classList.add("hidden");
    document.getElementById("roleModal").classList.remove("flex");
    document.getElementById("teacherAuthModal").classList.add("hidden");
    document.getElementById("teacherAuthModal").classList.remove("flex");

    document.getElementById("dashboardMain").classList.remove("hidden");
    document.getElementById("logoutBtn").classList.remove("hidden");
    document.getElementById("teacherProfileSub").innerText = `${teacherObj.name} 선생님 · ${teacherObj.subject}`;

    // 수업 등록 과목란에 교사 담당 과목 자동 채움
    const subjInput = document.getElementById("classSubjectInput");
    if (subjInput && !subjInput.value) {
        subjInput.value = teacherObj.subject || "";
    }

    startSync();
}

function logoutTeacher() {
    currentTeacher = null;
    localStorage.removeItem(STORAGE_TEACHER_SESSION_KEY);
    stopSyncStreams();
    document.getElementById("dashboardMain").classList.add("hidden");
    document.getElementById("logoutBtn").classList.add("hidden");
    document.getElementById("teacherProfileSub").innerText = "로그인하여 수업을 관리하세요";
    openRoleModal();
}

// ============================================================
// 실시간 구독 (Firebase SSE / Demo Channel)
// ============================================================
function stopSyncStreams() {
    if (sseSource) {
        sseSource.close();
        sseSource = null;
    }
    if (pollFallbackInterval) {
        clearInterval(pollFallbackInterval);
        pollFallbackInterval = null;
    }
}

function getTeacherClasses() {
    if (!currentTeacher) return {};
    const filtered = {};
    Object.entries(classesMap).forEach(([code, cls]) => {
        if (!cls?.info?.teacherName || cls.info.teacherName === currentTeacher.name) {
            filtered[code] = cls;
        }
    });
    return filtered;
}

async function startSync() {
    stopSyncStreams();
    updateConnectionBadge();

    try {
        classesMap = await dbGetAllClasses();
        ensureSelectedClass();
        renderAll();
    } catch (err) {
        setConnectionError(err.message);
    }

    if (isDemoMode) return;

    try {
        sseSource = new EventSource(`${dbUrl}/classes.json`);
        const onUpdate = async () => {
            classesMap = await dbGetAllClasses();
            ensureSelectedClass();
            renderAll();
        };
        sseSource.addEventListener("put", onUpdate);
        sseSource.addEventListener("patch", onUpdate);
    } catch (_) {}

    pollFallbackInterval = setInterval(async () => {
        try {
            classesMap = await dbGetAllClasses();
            ensureSelectedClass();
            renderClassList();
            renderStudents();
            if (selectedClassCode && classesMap[selectedClassCode]?.state) {
                currentState = { ...createDefaultState(), ...classesMap[selectedClassCode].state };
                renderSelectedClassPanel();
            }
        } catch (_) {}
    }, 4000);
}

if (demoChannel) {
    demoChannel.onmessage = (ev) => {
        if (isDemoMode && ev.data?.type === "DB_UPDATED") {
            classesMap = getLocalDb().classes || {};
            ensureSelectedClass();
            renderAll();
        }
    };
}

window.addEventListener("storage", (ev) => {
    if (isDemoMode && ev.key === STORAGE_LOCAL_DB_KEY) {
        classesMap = getLocalDb().classes || {};
        ensureSelectedClass();
        renderAll();
    }
});

// ============================================================
// 수업 등록 및 선택 (학반, 과목, 수업코드)
// ============================================================
function ensureSelectedClass() {
    const mine = getTeacherClasses();
    const codes = Object.keys(mine);
    if (!selectedClassCode || !mine[selectedClassCode]) {
        selectedClassCode = codes[0] || "";
        localStorage.setItem(STORAGE_SELECTED_CLASS_KEY, selectedClassCode);
    }
    if (selectedClassCode && mine[selectedClassCode]?.state) {
        currentState = { ...createDefaultState(), ...mine[selectedClassCode].state };
    } else {
        currentState = createDefaultState();
    }
}

async function handleAddClass(event) {
    event.preventDefault();
    if (!currentTeacher) return;

    const classGroup = document.getElementById("classGroupInput").value.trim();
    const subject = document.getElementById("classSubjectInput").value.trim();
    const code = normalizeCode(document.getElementById("classCodeInput").value);

    if (!classGroup || !subject || !code) {
        alert("학반, 과목, 수업코드를 모두 정확히 입력해 주세요.");
        return;
    }

    const existing = classesMap[code];
    const classObj = {
        info: {
            code,
            classGroup,
            subject,
            name: `${classGroup} ${subject}`,
            teacherName: currentTeacher.name,
            createdAt: existing?.info?.createdAt || Date.now()
        },
        state: existing?.state || createDefaultState(),
        students: existing?.students || {}
    };

    await dbPutClass(code, classObj);
    selectedClassCode = code;
    localStorage.setItem(STORAGE_SELECTED_CLASS_KEY, code);

    document.getElementById("classGroupInput").value = "";
    document.getElementById("classCodeInput").value = "";
    document.getElementById("classSubjectInput").value = currentTeacher.subject || "";

    ensureSelectedClass();
    renderAll();
}

function selectClass(code) {
    selectedClassCode = code;
    localStorage.setItem(STORAGE_SELECTED_CLASS_KEY, code);
    ensureSelectedClass();
    renderAll();
}

async function removeClass(event, code) {
    event.stopPropagation();
    const cls = classesMap[code];
    const label = cls?.info?.classGroup ? `${cls.info.classGroup} ${cls.info.subject}` : code;
    if (!confirm(`"${label}" 수업을 삭제할까요?`)) return;
    await dbDeleteClass(code);
    if (selectedClassCode === code) selectedClassCode = "";
    ensureSelectedClass();
    renderAll();
}

// ============================================================
// 수업 실행 / 신호등 / 타이머 / 교사 전용 잠금 통제 (크롬북 활용 가능 / 수업 종료)
// ============================================================
async function toggleSession() {
    if (!selectedClassCode) return;
    await initAudio();
    if (currentState.sessionActive) {
        await endClassSession();
    } else {
        await dbPatchState(selectedClassCode, {
            sessionActive: true,
            locked: false
        });
        renderClassList();
        renderSelectedClassPanel();
    }
}

/**
 * [크롬북 활용 가능]
 * - 해당 수업을 계속 진행(sessionActive: true 유지)하면서 잠금만 해제합니다.
 * - 학생 크롬북 우측 최상단 신호등과 타이머를 다시 이용할 수 있는 상태가 됩니다.
 */
async function allowChromebookUsage() {
    if (!selectedClassCode) return;
    await initAudio();
    await dbPatchState(selectedClassCode, {
        sessionActive: true,
        locked: false,
        lockTriggeredAt: 0
    });
    renderClassList();
    renderSelectedClassPanel();
}

/**
 * [수업 종료]
 * - 교사가 실행한 수업을 완전히 종료합니다. (잠금 해제 + 타이머 종료 + 학생 위젯 닫힘)
 */
async function endClassSession() {
    if (!selectedClassCode) return;
    await initAudio();
    await dbPatchState(selectedClassCode, {
        sessionActive: false,
        timerRunning: false,
        timerEndAt: 0,
        locked: false,
        lockTriggeredAt: 0
    });
    renderClassList();
    renderSelectedClassPanel();
}

async function lockStudentsNow() {
    if (!selectedClassCode) return;
    await initAudio();
    await dbPatchState(selectedClassCode, {
        sessionActive: true,
        locked: true,
        lockTriggeredAt: Date.now()
    });
    renderClassList();
    renderSelectedClassPanel();
}

async function changeLight(color) {
    if (!selectedClassCode) {
        alert("먼저 좌측에서 등록된 수업을 선택해 주세요.");
        return;
    }
    playClickChime();
    setLightUI("");
    setTimeout(() => setLightUI(color), 50);

    await dbPatchState(selectedClassCode, {
        light: color,
        sessionActive: true
    });
    renderClassList();
    renderSelectedClassPanel();
}

function computeRemainingSec(state) {
    if (state.timerRunning && state.timerEndAt > 0) {
        return Math.max(0, Math.ceil((state.timerEndAt - Date.now()) / 1000));
    }
    return Math.max(0, Number(state.timerRemainingSec || 0));
}

async function setTimer(minutes) {
    if (!selectedClassCode) {
        alert("먼저 수업을 선택해 주세요.");
        return;
    }
    await initAudio();
    const sec = minutes * 60;
    await dbPatchState(selectedClassCode, {
        timerDurationSec: sec,
        timerRemainingSec: sec,
        timerRunning: false,
        timerEndAt: 0
    });
    renderSelectedClassPanel();
}

async function setCustomTimer() {
    if (!selectedClassCode) return;
    const m = Math.max(0, parseInt(document.getElementById("customMinInput").value || "0", 10));
    const s = Math.max(0, Math.min(59, parseInt(document.getElementById("customSecInput").value || "0", 10)));
    const total = m * 60 + s;
    if (total <= 0) {
        alert("1초 이상의 시간을 입력해 주세요.");
        return;
    }
    await initAudio();
    await dbPatchState(selectedClassCode, {
        timerDurationSec: total,
        timerRemainingSec: total,
        timerRunning: false,
        timerEndAt: 0
    });
    renderSelectedClassPanel();
}

async function toggleTimer() {
    if (!selectedClassCode) return;
    await initAudio();
    const rem = computeRemainingSec(currentState);
    if (!currentState.timerRunning && rem <= 0) return;

    if (currentState.timerRunning) {
        await dbPatchState(selectedClassCode, {
            timerRunning: false,
            timerRemainingSec: rem,
            timerEndAt: 0
        });
    } else {
        const endAt = Date.now() + rem * 1000;
        lastAutoLockTriggeredEndAt = 0;
        await dbPatchState(selectedClassCode, {
            sessionActive: true,
            timerRunning: true,
            timerRemainingSec: rem,
            timerEndAt: endAt,
            locked: false
        });
    }
    renderClassList();
    renderSelectedClassPanel();
}

async function resetTimer() {
    if (!selectedClassCode) return;
    await initAudio();
    const base = currentState.timerDurationSec || 0;
    await dbPatchState(selectedClassCode, {
        timerRunning: false,
        timerRemainingSec: base,
        timerEndAt: 0
    });
    renderSelectedClassPanel();
}

async function toggleAutoLock() {
    if (!selectedClassCode) return;
    const checked = document.getElementById("autoLockToggle").checked;
    await dbPatchState(selectedClassCode, { autoLockOnTimeUp: checked });
}

async function saveLockMessage() {
    if (!selectedClassCode) return;
    const msg = document.getElementById("lockMessageInput").value.trim() || "설정된 시간이 종료되었습니다. 선생님의 안내를 기다려 주세요.";
    await dbPatchState(selectedClassCode, { lockMessage: msg });
}

async function resetViolations() {
    if (!selectedClassCode) return;
    await dbResetStudentViolations(selectedClassCode);
}

// ============================================================
// 타이머 틱 (00:00 도달 시 자동 화면 제어 차단)
// ============================================================
function startUiTicker() {
    if (uiTickInterval) clearInterval(uiTickInterval);
    uiTickInterval = setInterval(async () => {
        if (!currentTeacher) return;
        const rem = computeRemainingSec(currentState);
        updateTimerText(rem);

        if (
            selectedClassCode &&
            currentState.timerRunning &&
            currentState.timerEndAt > 0 &&
            Date.now() >= currentState.timerEndAt &&
            lastAutoLockTriggeredEndAt !== currentState.timerEndAt
        ) {
            lastAutoLockTriggeredEndAt = currentState.timerEndAt;
            const shouldLock = Boolean(currentState.autoLockOnTimeUp);

            await dbPatchState(selectedClassCode, {
                timerRunning: false,
                timerRemainingSec: 0,
                timerEndAt: 0,
                locked: shouldLock ? true : currentState.locked,
                lockTriggeredAt: shouldLock ? Date.now() : currentState.lockTriggeredAt
            });

            playTimeUpChime();
            document.getElementById("timeUpModalDesc").innerHTML = shouldLock
                ? "학생 크롬북 화면 제어가 차단되었습니다.<br><b>[크롬북 활용 가능]</b> 또는 <b>[수업 종료]</b>를 눌러 잠금을 해제할 수 있습니다."
                : "설정한 타이머가 종료되었습니다.";
            showModal();
            renderSelectedClassPanel();
        }
    }, 250);
}

// ============================================================
// UI 렌더링
// ============================================================
function setLightUI(color) {
    document.getElementById("redLight").classList.remove("active");
    document.getElementById("yellowLight").classList.remove("active");
    document.getElementById("greenLight").classList.remove("active");
    if (color) {
        const el = document.getElementById(color + "Light");
        if (el) el.classList.add("active");
    }
    const label = document.getElementById("lightMeaningLabel");
    if (color === "red") {
        label.className = "mb-5 px-3.5 py-1.5 rounded-full text-xs font-extrabold bg-[#EA4335]/15 text-[#EA4335] border border-[#EA4335]/30";
        label.innerText = "🔴 빨간불: 인공지능 사용 금지";
    } else if (color === "yellow") {
        label.className = "mb-5 px-3.5 py-1.5 rounded-full text-xs font-extrabold bg-[#FBBC04]/20 text-[#B45309] dark:text-[#FDE047] border border-[#FBBC04]/40";
        label.innerText = "🟡 노란불: 안내된 범위에서 인공지능 활용";
    } else if (color === "green") {
        label.className = "mb-5 px-3.5 py-1.5 rounded-full text-xs font-extrabold bg-[#34A853]/15 text-[#34A853] border border-[#34A853]/30";
        label.innerText = "🟢 초록불: 인공지능 자유롭게 활용 가능";
    } else {
        label.className = "mb-5 px-3.5 py-1.5 rounded-full text-xs font-bold glass-inner text-sub";
        label.innerText = "불빛을 눌러 학생 화면에 신호를 보내세요";
    }
}

function updateTimerText(sec) {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    document.getElementById("timerDisplay").innerText =
        String(m).padStart(2, "0") + ":" + String(s).padStart(2, "0");
}

function renderAll() {
    renderClassList();
    renderSelectedClassPanel();
    renderStudents();
}

function renderClassList() {
    const listEl = document.getElementById("classList");
    const mine = getTeacherClasses();
    const codes = Object.keys(mine);
    document.getElementById("classCountBadge").innerText = `${codes.length}개`;

    if (codes.length === 0) {
        listEl.innerHTML = `<div class="text-center py-8 text-xs text-muted-custom">등록된 수업이 없습니다.<br>위에서 학반·과목·수업코드를 등록하세요.</div>`;
        return;
    }

    listEl.innerHTML = codes
        .map((code) => {
            const cls = mine[code];
            const isSelected = code === selectedClassCode;
            const active = Boolean(cls.state?.sessionActive);
            const locked = Boolean(cls.state?.locked);
            const studentCount = Object.keys(cls.students || {}).length;
            const classGroup = cls.info?.classGroup || "";
            const subject = cls.info?.subject || cls.info?.name || code;

            return `
            <div onclick="selectClass('${code}')" class="p-3.5 rounded-2xl border-2 cursor-pointer transition-all ${
                isSelected
                    ? "border-[#4285F4] bg-[#4285F4]/10 shadow-sm"
                    : "border-transparent glass-inner hover:border-[#4285F4]/40"
            }">
                <div class="flex items-start justify-between gap-2">
                    <div class="min-w-0">
                        <div class="flex items-center gap-1.5 flex-wrap">
                            ${classGroup ? `<span class="px-2 py-0.5 text-[10px] font-extrabold rounded-md bg-[#4285F4]/15 text-[#4285F4]">${escapeHtml(classGroup)}</span>` : ""}
                            <span class="font-extrabold text-sm text-main truncate">${escapeHtml(subject)}</span>
                            ${active ? `<span class="px-2 py-0.5 text-[10px] font-extrabold rounded-full bg-[#34A853] text-white">수업중</span>` : ""}
                            ${locked ? `<span class="px-2 py-0.5 text-[10px] font-extrabold rounded-full bg-[#EA4335] text-white">잠금</span>` : ""}
                        </div>
                        <p class="text-xs font-mono text-sub mt-1">코드: <strong class="text-[#4285F4]">${escapeHtml(code)}</strong> · 학생 ${studentCount}명</p>
                    </div>
                    <button onclick="removeClass(event, '${code}')" class="text-muted-custom hover:text-[#EA4335] text-xs font-bold px-1.5 py-0.5" title="삭제">✕</button>
                </div>
            </div>`;
        })
        .join("");
}

function renderSelectedClassPanel() {
    const cls = selectedClassCode ? classesMap[selectedClassCode] : null;
    const toggleBtn = document.getElementById("toggleSessionBtn");
    const allowBtn = document.getElementById("allowChromebookBtn");
    const lockBtn = document.getElementById("lockNowBtn");
    const endBtn = document.getElementById("endClassBtn");
    const startBtn = document.getElementById("timerStartBtn");

    if (!cls) {
        document.getElementById("selectedClassTitle").innerText = "수업을 선택하세요";
        document.getElementById("selectedClassCode").innerText = "수업코드: -";
        [toggleBtn, allowBtn, lockBtn, endBtn, startBtn].forEach((b) => (b.disabled = true));
        setLightUI("");
        updateTimerText(0);
        return;
    }

    const title = cls.info?.classGroup
        ? `${cls.info.classGroup} · ${cls.info.subject}`
        : (cls.info?.name || selectedClassCode);
    document.getElementById("selectedClassTitle").innerText = title;
    document.getElementById("selectedClassCode").innerText = `수업코드: ${selectedClassCode}`;

    [toggleBtn, allowBtn, lockBtn, endBtn, startBtn].forEach((b) => (b.disabled = false));

    const pill = document.getElementById("sessionStatusPill");
    if (currentState.sessionActive) {
        pill.className = "shrink-0 px-2.5 py-1 rounded-full text-xs font-extrabold bg-[#34A853]/15 text-[#34A853]";
        pill.innerText = "● 수업 진행중";
        toggleBtn.className = "w-full py-2.5 rounded-xl font-extrabold text-sm transition-all shadow-md bg-slate-800 hover:bg-slate-900 dark:bg-slate-700 text-white";
        toggleBtn.innerText = "⏹ 수업 종료";
    } else {
        pill.className = "shrink-0 px-2.5 py-1 rounded-full text-xs font-extrabold bg-slate-500/15 text-sub";
        pill.innerText = "대기 중";
        toggleBtn.className = "w-full py-2.5 rounded-xl font-extrabold text-sm transition-all shadow-md btn-g-blue";
        toggleBtn.innerText = "🚦 인공지능 신호등 실행 (수업 시작)";
    }

    setLightUI(currentState.light || "");
    updateTimerText(computeRemainingSec(currentState));

    if (currentState.timerRunning) {
        startBtn.innerText = "일시정지";
        startBtn.className = "flex-1 py-2.5 text-base btn-g-red rounded-xl font-extrabold transition-all shadow-sm";
    } else {
        startBtn.innerText = currentState.timerRemainingSec > 0 && currentState.timerRemainingSec < currentState.timerDurationSec ? "계속" : "시작";
        startBtn.className = "flex-1 py-2.5 text-base btn-g-blue rounded-xl font-extrabold transition-all shadow-sm";
    }

    document.getElementById("autoLockToggle").checked = Boolean(currentState.autoLockOnTimeUp);
    const msgInput = document.getElementById("lockMessageInput");
    if (document.activeElement !== msgInput && currentState.lockMessage) {
        msgInput.value = currentState.lockMessage;
    }

    const lockBadge = document.getElementById("lockStatusBadge");
    if (currentState.locked) {
        lockBadge.className = "px-2.5 py-1 rounded-full text-xs font-extrabold bg-[#EA4335]/15 text-[#EA4335]";
        lockBadge.innerText = "🔒 화면 제어 차단중";
    } else {
        lockBadge.className = "px-2.5 py-1 rounded-full text-xs font-extrabold bg-[#34A853]/15 text-[#34A853]";
        lockBadge.innerText = "✅ 크롬북 활용 가능";
    }
}

function renderStudents() {
    const container = document.getElementById("studentList");
    const cls = selectedClassCode ? classesMap[selectedClassCode] : null;
    const studentsObj = cls?.students || {};
    const entries = Object.entries(studentsObj);
    const now = Date.now();

    let onlineCount = 0;
    entries.forEach(([, st]) => {
        if (st.online && now - (st.lastSeen || 0) < 45000) onlineCount++;
    });

    document.getElementById("studentCountBadge").innerText = `${onlineCount} / ${entries.length}명 접속`;

    if (entries.length === 0) {
        container.innerHTML = `<div class="text-center py-10 text-muted-custom text-xs">아직 수업코드(<b>${escapeHtml(selectedClassCode || "-")}</b>)를 추가한 학생이 없습니다.</div>`;
        return;
    }

    entries.sort((a, b) => String(a[1].studentId || "").localeCompare(String(b[1].studentId || "")));

    container.innerHTML = entries
        .map(([key, st]) => {
            const isOnline = st.online && now - (st.lastSeen || 0) < 45000;
            const hasViolation = (st.violationCount || 0) > 0;
            const platformBadge = st.platform === "android-chromebook"
                ? "📱 앱"
                : st.platform === "chrome-extension"
                    ? "🌐 확장"
                    : "💻 시뮬레이터";

            return `
            <div class="p-3 rounded-2xl border flex items-center justify-between gap-2 ${
                hasViolation ? "border-[#EA4335] bg-[#EA4335]/10 violation-pulse" : "border-transparent glass-inner"
            }">
                <div class="min-w-0">
                    <div class="flex items-center gap-1.5">
                        <span class="w-2.5 h-2.5 rounded-full ${isOnline ? "bg-[#34A853]" : "bg-slate-400"}"></span>
                        <span class="text-sm font-extrabold text-main">${escapeHtml(st.studentId || "")} ${escapeHtml(st.name || "")}</span>
                        <span class="text-[10px] px-1.5 py-0.5 rounded bg-slate-500/15 text-sub font-bold">${platformBadge}</span>
                    </div>
                    <div class="flex items-center gap-2 mt-1 text-[11px]">
                        ${st.isLocked
                            ? `<span class="font-bold text-[#EA4335]">🔒 화면 차단 적용됨</span>`
                            : `<span class="text-sub">${isOnline ? "정상 연동중" : "오프라인"}</span>`
                        }
                        ${hasViolation
                            ? `<span class="font-extrabold text-white bg-[#EA4335] px-1.5 py-0.5 rounded">🚨 이탈 시도 ${st.violationCount}회</span>`
                            : ""
                        }
                    </div>
                </div>
                <button onclick="dbDeleteStudent('${selectedClassCode}', '${escapeHtml(key)}')" class="text-muted-custom hover:text-[#EA4335] text-xs px-2 py-1">삭제</button>
            </div>`;
        })
        .join("");
}

function updateConnectionBadge() {
    const badge = document.getElementById("connectionBadge");
    if (isDemoMode) {
        badge.className = "inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-bold bg-[#FBBC04]/20 text-[#B45309] dark:text-[#FDE047] border border-[#FBBC04]/40";
        badge.innerHTML = `<span class="w-2 h-2 rounded-full bg-[#FBBC04]"></span> 로컬 데모 모드`;
    } else {
        badge.className = "inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-bold bg-[#34A853]/15 text-[#34A853] border border-[#34A853]/30";
        badge.innerHTML = `<span class="w-2 h-2 rounded-full bg-[#34A853]"></span> Firebase 실시간 연동`;
    }
}

function setConnectionError(msg) {
    const badge = document.getElementById("connectionBadge");
    badge.className = "inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-bold bg-[#EA4335]/15 text-[#EA4335] border border-[#EA4335]/30";
    badge.innerHTML = `<span class="w-2 h-2 rounded-full bg-[#EA4335]"></span> 연결 오류 (${escapeHtml(msg)})`;
}

// ============================================================
// 모달 & 설정
// ============================================================
function showModal() {
    const m = document.getElementById("timeUpModal");
    m.classList.remove("hidden");
    m.classList.add("flex");
}
function closeModal() {
    const m = document.getElementById("timeUpModal");
    m.classList.add("hidden");
    m.classList.remove("flex");
}
function openConfigModal() {
    document.getElementById("firebaseUrlInput").value = dbUrl;
    const m = document.getElementById("configModal");
    m.classList.remove("hidden");
    m.classList.add("flex");
}
function closeConfigModal() {
    const m = document.getElementById("configModal");
    m.classList.add("hidden");
    m.classList.remove("flex");
}
function saveFirebaseConfig() {
    const url = cleanDbUrl(document.getElementById("firebaseUrlInput").value);
    localStorage.setItem(STORAGE_DB_URL_KEY, url);
    dbUrl = url;
    isDemoMode = !dbUrl;
    if (window.AndroidBridge && typeof window.AndroidBridge.saveFirebaseUrl === "function") {
        window.AndroidBridge.saveFirebaseUrl(url);
    }
    closeConfigModal();
    updateConnectionBadge();
    if (currentTeacher) startSync();
}

function escapeHtml(str) {
    return String(str)
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;");
}

// 초기화
window.addEventListener("DOMContentLoaded", () => {
    applyTheme(localStorage.getItem(STORAGE_THEME_KEY) || "light");

    const savedUrl = cleanDbUrl(localStorage.getItem(STORAGE_DB_URL_KEY));
    const fromFile = cleanDbUrl(window.AI_TRAFFIC_LIGHT_CONFIG?.databaseURL);
    dbUrl = savedUrl || fromFile || "";
    isDemoMode = !dbUrl;
    updateConnectionBadge();

    const savedTeacher = localStorage.getItem(STORAGE_TEACHER_SESSION_KEY);
    if (savedTeacher) {
        try {
            completeTeacherLogin(JSON.parse(savedTeacher));
        } catch (_) {
            openRoleModal();
        }
    } else {
        openRoleModal();
    }

    startUiTicker();
});
