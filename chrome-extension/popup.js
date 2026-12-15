function normalizeCode(raw) {
  return String(raw || "").trim().toLowerCase().replace(/[^a-z0-9_-]/g, "");
}

function cleanUrl(url) {
  return String(url || "").trim().replace(/\/+$/, "");
}

function studentKey(id, name) {
  return `${id}_${name}`.replace(/[.#$\[\]\/]/g, "_");
}

function applyTheme(mode) {
  const m = mode === "dark" ? "dark" : "light";
  document.documentElement.setAttribute("data-theme", m);
  document.getElementById("themeBtn").textContent = m === "dark" ? "☀️ 라이트" : "🌙 다크";
}

async function initPopup() {
  const local = await chrome.storage.local.get(["firebaseUrl", "boundStudent", "uiLoggedIn", "themeMode"]);
  let managedUrl = "";
  try {
    const managed = await chrome.storage.managed.get(["firebaseDatabaseUrl"]);
    managedUrl = managed?.firebaseDatabaseUrl || "";
  } catch (_) {}

  applyTheme(local.themeMode || "light");

  const effectiveUrl = cleanUrl(managedUrl || local.firebaseUrl || DEFAULT_EXTENSION_CONFIG.databaseURL || "");
  if (managedUrl) {
    document.getElementById("dbUrlGroup").classList.add("hidden");
  } else {
    document.getElementById("dbUrlInput").value = effectiveUrl;
  }

  document.getElementById("themeBtn").addEventListener("click", async () => {
    const next = document.documentElement.getAttribute("data-theme") === "dark" ? "light" : "dark";
    applyTheme(next);
    await chrome.storage.local.set({ themeMode: next });
    chrome.runtime.sendMessage({ type: "FORCE_SYNC_NOW" });
  });

  if (local.uiLoggedIn && local.boundStudent) {
    renderDashboard(local.boundStudent);
  }

  document.getElementById("loginBtn").addEventListener("click", async () => {
    const errEl = document.getElementById("errorMsg");
    errEl.textContent = "";

    const dbUrl = cleanUrl(managedUrl || document.getElementById("dbUrlInput").value || DEFAULT_EXTENSION_CONFIG.databaseURL);
    const studentId = document.getElementById("idInput").value.trim();
    const name = document.getElementById("nameInput").value.trim();
    const pin = document.getElementById("pinInput").value.trim();

    if (!dbUrl.startsWith("https://")) {
      errEl.textContent = "올바른 Firebase Realtime Database URL을 입력하세요.";
      return;
    }
    if (!studentId || !name || !/^\d{4}$/.test(pin)) {
      errEl.textContent = "학번, 이름, 숫자 4자리 PIN을 모두 입력하세요.";
      return;
    }

    try {
      const key = studentKey(studentId, name);
      const res = await fetch(`${dbUrl}/studentAccounts/${encodeURIComponent(key)}.json`);
      const existing = res.ok ? await res.json() : null;

      let account;
      if (existing) {
        if (String(existing.pin) !== pin) {
          errEl.textContent = "4자리 PIN 번호가 일치하지 않습니다.";
          return;
        }
        account = { ...existing, enrolledClassCodes: existing.enrolledClassCodes || [] };
      } else {
        account = { studentId, name, pin, enrolledClassCodes: [], createdAt: Date.now() };
        await fetch(`${dbUrl}/studentAccounts/${encodeURIComponent(key)}.json`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(account)
        });
      }

      await chrome.storage.local.set({
        firebaseUrl: dbUrl,
        boundStudent: account,
        uiLoggedIn: true
      });
      chrome.runtime.sendMessage({ type: "FORCE_SYNC_NOW" });
      renderDashboard(account);
    } catch (_) {
      errEl.textContent = "서버 연결에 실패했습니다.";
    }
  });

  document.getElementById("addCodeBtn").addEventListener("click", async () => {
    const code = normalizeCode(document.getElementById("addCodeInput").value);
    if (!code) return;
    const data = await chrome.storage.local.get(["firebaseUrl", "boundStudent"]);
    const dbUrl = cleanUrl(managedUrl || data.firebaseUrl || DEFAULT_EXTENSION_CONFIG.databaseURL);
    const student = data.boundStudent;
    if (!student || !dbUrl) return;

    const infoRes = await fetch(`${dbUrl}/classes/${encodeURIComponent(code)}/info.json`);
    const info = infoRes.ok ? await infoRes.json() : null;
    if (!info) {
      alert(`등록되지 않은 수업코드(${code})입니다.`);
      return;
    }

    student.enrolledClassCodes = Array.from(new Set([...(student.enrolledClassCodes || []), code]));
    const key = studentKey(student.studentId, student.name);
    await fetch(`${dbUrl}/studentAccounts/${encodeURIComponent(key)}.json`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(student)
    });
    await chrome.storage.local.set({ boundStudent: student });
    document.getElementById("addCodeInput").value = "";
    chrome.runtime.sendMessage({ type: "FORCE_SYNC_NOW" });
    renderDashboard(student);
  });

  document.getElementById("logoutBtn").addEventListener("click", async () => {
    // UI만 로그아웃 (boundStudent는 유지되어 교사 수업 시작 시 우측 최상단 자동 고정)
    await chrome.storage.local.set({ uiLoggedIn: false });
    location.reload();
  });
}

function renderDashboard(student) {
  document.getElementById("loginBox").classList.add("hidden");
  document.getElementById("statusBox").classList.remove("hidden");
  document.getElementById("studentLabel").textContent = `🧑‍🎓 ${student.studentId} ${student.name}`;
  const wrap = document.getElementById("codesWrap");
  const codes = student.enrolledClassCodes || [];
  wrap.innerHTML = codes.length
    ? codes.map((c) => `<span class="chip">📘 ${c}</span>`).join("")
    : `<span style="font-size:11px; color:var(--sub);">추가된 수업코드가 없습니다.</span>`;
}

initPopup();
