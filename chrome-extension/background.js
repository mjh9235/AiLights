importScripts("firebase-config.js");

const SYNC_ALARM_NAME = "ai_tl_fast_sync";
const LOCK_PAGE_PATH = "lock.html";

let activeClassCode = "";
let activeSubjectLabel = "AI 신호등";
let cachedState = null;
let lockTabId = null;
let lastHeartbeatAt = 0;

function cleanUrl(url) {
  return String(url || "").trim().replace(/\/+$/, "");
}

function getStudentKey(student) {
  return `${student.studentId}_${student.name}`.replace(/[.#$\[\]\/]/g, "_");
}

function shouldBeLocked(state) {
  if (!state) return false;
  if (state.locked) return true;
  if (
    state.sessionActive &&
    state.autoLockOnTimeUp &&
    state.timerRunning &&
    state.timerEndAt > 0 &&
    Date.now() >= state.timerEndAt
  ) {
    return true;
  }
  return false;
}

async function getConfig() {
  const local = await chrome.storage.local.get(["firebaseUrl", "boundStudent", "themeMode"]);
  let managedUrl = "";
  try {
    const managed = await chrome.storage.managed.get(["firebaseDatabaseUrl"]);
    managedUrl = managed?.firebaseDatabaseUrl || "";
  } catch (_) {}

  const firebaseUrl = cleanUrl(managedUrl || local.firebaseUrl || DEFAULT_EXTENSION_CONFIG.databaseURL || "");
  return {
    firebaseUrl,
    student: local.boundStudent || null,
    themeMode: local.themeMode || "light"
  };
}

async function syncOnce() {
  const { firebaseUrl, student, themeMode } = await getConfig();
  if (!firebaseUrl || !student) return;

  try {
    // Firebase에서 학생의 최신 다중 수업코드 목록도 주기적으로 동기화
    const stuKey = getStudentKey(student);
    const accRes = await fetch(`${firebaseUrl}/studentAccounts/${encodeURIComponent(stuKey)}.json`, { cache: "no-store" });
    if (accRes.ok) {
      const remoteAcc = await accRes.json();
      if (remoteAcc && Array.isArray(remoteAcc.enrolledClassCodes)) {
        student.enrolledClassCodes = remoteAcc.enrolledClassCodes;
        await chrome.storage.local.set({ boundStudent: student });
      }
    }

    const codes = student.enrolledClassCodes || [];
    if (codes.length === 0) return;

    let foundCode = "";
    let foundSnap = null;

    if (activeClassCode && codes.includes(activeClassCode)) {
      const res = await fetch(`${firebaseUrl}/classes/${encodeURIComponent(activeClassCode)}.json`, { cache: "no-store" });
      if (res.ok) {
        const snap = await res.json();
        if (snap?.state?.sessionActive) {
          foundCode = activeClassCode;
          foundSnap = snap;
        }
      }
    }

    if (!foundSnap) {
      for (const code of codes) {
        const res = await fetch(`${firebaseUrl}/classes/${encodeURIComponent(code)}.json`, { cache: "no-store" });
        if (!res.ok) continue;
        const snap = await res.json();
        if (snap?.state?.sessionActive) {
          foundCode = code;
          foundSnap = snap;
          break;
        }
      }
    }

    if (foundSnap?.state) {
      activeClassCode = foundCode;
      activeSubjectLabel = foundSnap.info?.subject || foundSnap.info?.name || foundCode;
      cachedState = foundSnap.state;
    } else {
      activeClassCode = "";
      cachedState = { sessionActive: false, locked: false };
    }

    await chrome.storage.local.set({
      latestClassState: cachedState,
      activeSubjectLabel
    });

    const lockedNow = shouldBeLocked(cachedState);

    // 모든 열린 탭에 상태 전파 (로그인 여부 무관하게 우측 최상단 고정 표시)
    const tabs = await chrome.tabs.query({});
    for (const tab of tabs) {
      if (tab.id && tab.url && !tab.url.startsWith("chrome://") && !tab.url.startsWith("chrome-extension://")) {
        chrome.tabs.sendMessage(tab.id, {
          type: "STATE_UPDATE",
          state: cachedState,
          subjectLabel: activeSubjectLabel,
          themeMode,
          lockedNow
        }).catch(() => {});
      }
    }

    // 오직 교사의 [크롬북 활용 가능] 또는 [수업 종료]로만 해제
    if (lockedNow) {
      await enforceBrowserLock();
    } else {
      await releaseBrowserLock();
    }

    if (Date.now() - lastHeartbeatAt > 12000) {
      lastHeartbeatAt = Date.now();
      const targetCodes = activeClassCode ? [activeClassCode] : codes;
      for (const code of targetCodes) {
        await sendPresence(firebaseUrl, student, code, true, lockedNow && code === activeClassCode);
      }
    }
  } catch (_) {}
}

async function sendPresence(firebaseUrl, student, classCode, online, isLocked) {
  const key = getStudentKey(student);
  await fetch(`${firebaseUrl}/classes/${encodeURIComponent(classCode)}/students/${encodeURIComponent(key)}.json`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      studentId: student.studentId,
      name: student.name,
      classCode,
      platform: "chrome-extension",
      online,
      isLocked,
      lastSeen: Date.now()
    })
  }).catch(() => {});
}

async function reportViolation() {
  const { firebaseUrl, student } = await getConfig();
  if (!firebaseUrl || !student || !activeClassCode) return;
  const stored = await chrome.storage.local.get(["violationCount"]);
  const nextCount = (stored.violationCount || 0) + 1;
  await chrome.storage.local.set({ violationCount: nextCount });

  const key = getStudentKey(student);
  await fetch(`${firebaseUrl}/classes/${encodeURIComponent(activeClassCode)}/students/${encodeURIComponent(key)}.json`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      violationCount: nextCount,
      lastViolationAt: Date.now(),
      lastSeen: Date.now()
    })
  }).catch(() => {});
}

async function enforceBrowserLock() {
  const lockUrl = chrome.runtime.getURL(LOCK_PAGE_PATH);
  const existing = await chrome.tabs.query({ url: lockUrl });
  if (existing.length > 0) {
    lockTabId = existing[0].id;
    await chrome.tabs.update(lockTabId, { active: true }).catch(() => {});
    if (existing[0].windowId) {
      await chrome.windows.update(existing[0].windowId, { focused: true, state: "fullscreen" }).catch(() => {});
    }
  } else {
    const created = await chrome.tabs.create({ url: lockUrl, active: true });
    lockTabId = created.id;
    if (created.windowId) {
      await chrome.windows.update(created.windowId, { focused: true, state: "fullscreen" }).catch(() => {});
    }
  }
}

async function releaseBrowserLock() {
  const lockUrl = chrome.runtime.getURL(LOCK_PAGE_PATH);
  const existing = await chrome.tabs.query({ url: lockUrl });
  for (const tab of existing) {
    if (tab.windowId) {
      await chrome.windows.update(tab.windowId, { state: "maximized" }).catch(() => {});
    }
    if (tab.id) {
      await chrome.tabs.remove(tab.id).catch(() => {});
    }
  }
  lockTabId = null;
}

chrome.tabs.onActivated.addListener(async (activeInfo) => {
  if (shouldBeLocked(cachedState) && lockTabId && activeInfo.tabId !== lockTabId) {
    await reportViolation();
    await enforceBrowserLock();
  }
});

chrome.tabs.onCreated.addListener(async (tab) => {
  const lockUrl = chrome.runtime.getURL(LOCK_PAGE_PATH);
  if (shouldBeLocked(cachedState) && tab.pendingUrl !== lockUrl && tab.url !== lockUrl) {
    await reportViolation();
    if (tab.id) await chrome.tabs.remove(tab.id).catch(() => {});
    await enforceBrowserLock();
  }
});

chrome.tabs.onRemoved.addListener(async (tabId) => {
  if (shouldBeLocked(cachedState) && tabId === lockTabId) {
    lockTabId = null;
    await reportViolation();
    await enforceBrowserLock();
  }
});

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg.type === "GET_CURRENT_STATE") {
    getConfig().then(({ themeMode }) => {
      sendResponse({
        state: cachedState,
        subjectLabel: activeSubjectLabel,
        themeMode,
        lockedNow: shouldBeLocked(cachedState)
      });
    });
    return true;
  }

  if (msg.type === "FORCE_SYNC_NOW") {
    syncOnce().then(() => sendResponse({ ok: true }));
    return true;
  }
});

chrome.runtime.onInstalled.addListener(() => {
  chrome.alarms.create(SYNC_ALARM_NAME, { periodInMinutes: 0.5 });
  syncOnce();
});

chrome.runtime.onStartup.addListener(() => {
  chrome.alarms.create(SYNC_ALARM_NAME, { periodInMinutes: 0.5 });
  syncOnce();
});

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === SYNC_ALARM_NAME) syncOnce();
});

setInterval(() => syncOnce(), 1800);
