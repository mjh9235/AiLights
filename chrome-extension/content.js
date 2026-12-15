/**
 * 크롬 모든 웹페이지 우측 최상단에 고정(이동/닫기 불가)되는
 * Googlely + Siri 실버틱 3D 인공지능 신호등 & 타이머 Shadow DOM 위젯.
 */
(() => {
  if (window.__AI_TRAFFIC_LIGHT_INJECTED__) return;
  window.__AI_TRAFFIC_LIGHT_INJECTED__ = true;

  let hostEl = null;
  let shadowRoot = null;
  let currentState = null;
  let currentSubject = "AI 신호등";
  let currentTheme = "light";
  let lastLight = "";
  let lastLocked = false;

  function playBeep(isTimeUp) {
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const notes = isTimeUp
        ? [
            { f: 523.25, t: 0, d: 0.35 },
            { f: 659.25, t: 0.25, d: 0.35 },
            { f: 783.99, t: 0.5, d: 0.35 },
            { f: 1046.5, t: 0.75, d: 0.8 }
          ]
        : [
            { f: 659.25, t: 0, d: 0.25 },
            { f: 523.25, t: 0.14, d: 0.3 }
          ];

      notes.forEach((n) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = "sine";
        osc.frequency.setValueAtTime(n.f, ctx.currentTime + n.t);
        gain.gain.setValueAtTime(0.001, ctx.currentTime + n.t);
        gain.gain.exponentialRampToValueAtTime(0.18, ctx.currentTime + n.t + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + n.t + n.d);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(ctx.currentTime + n.t);
        osc.stop(ctx.currentTime + n.t + n.d + 0.05);
      });
    } catch (_) {}
  }

  function ensureWidget() {
    if (hostEl) return;
    hostEl = document.createElement("div");
    hostEl.id = "ai-traffic-light-overlay-host";
    // 우측 최상단 고정 (이동 및 포인터 방해 불가)
    hostEl.style.cssText =
      "position:fixed !important; top:10px !important; right:10px !important; z-index:2147483647 !important; pointer-events:none !important;";
    shadowRoot = hostEl.attachShadow({ mode: "open" });

    shadowRoot.innerHTML = `
      <style>
        * { box-sizing: border-box; font-family: 'Google Sans', 'Noto Sans KR', system-ui, sans-serif; user-select: none; }
        .card {
          width: 112px;
          background: linear-gradient(145deg, rgba(255,255,255,0.92), rgba(232,240,254,0.88));
          backdrop-filter: blur(14px);
          border: 1.5px solid rgba(203,213,225,0.9);
          border-radius: 20px;
          box-shadow: 0 12px 28px rgba(15, 23, 42, 0.20), inset 0 1px 0 rgba(255,255,255,0.95);
          padding: 9px 8px;
          display: flex;
          flex-direction: column;
          align-items: center;
        }
        .card.dark {
          background: linear-gradient(145deg, rgba(22,27,38,0.92), rgba(15,23,42,0.90));
          border: 1.5px solid rgba(148,163,184,0.32);
          box-shadow: 0 14px 32px rgba(0, 0, 0, 0.45), inset 0 1px 0 rgba(255,255,255,0.1);
        }
        .title {
          font-size: 10px;
          font-weight: 800;
          color: #4285F4;
          margin-bottom: 5px;
          max-width: 96px;
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
          text-align: center;
        }
        .card.dark .title { color: #8AB4F8; }
        .traffic-body {
          background: linear-gradient(145deg, #2d3748, #1a202c);
          box-shadow: 0 6px 12px rgba(0,0,0,0.28), inset 0 2px 3px rgba(255,255,255,0.15), inset 0 -3px 5px rgba(0,0,0,0.6);
          border: 2px solid #64748b;
          border-radius: 9999px;
          padding: 6px;
          display: flex;
          flex-direction: column;
          gap: 5px;
          margin-bottom: 6px;
        }
        .light {
          width: 27px;
          height: 27px;
          border-radius: 9999px;
          position: relative;
          border: 2px solid #111827;
          transition: all 0.25s ease;
          box-shadow: inset 0 5px 8px rgba(0,0,0,0.85), inset 0 -2px 4px rgba(255,255,255,0.1);
        }
        .light::after {
          content: '';
          position: absolute;
          top: 10%;
          left: 18%;
          width: 35%;
          height: 22%;
          border-radius: 9999px;
          background: linear-gradient(180deg, rgba(255,255,255,0.38) 0%, rgba(255,255,255,0) 100%);
          transform: rotate(-12deg);
        }
        .light.red { background: radial-gradient(circle at 50% 60%, #63171b, #2a080a); }
        .light.yellow { background: radial-gradient(circle at 50% 60%, #744210, #2d1604); }
        .light.green { background: radial-gradient(circle at 50% 60%, #14532d, #052010); }
        .light.red.active {
          background: radial-gradient(circle at 50% 50%, #ffffff 0%, #ff8080 35%, #ef4444 75%, #fca5a5 100%);
          box-shadow: 0 0 18px #ef4444, 0 0 8px #fca5a5, inset 0 0 8px #ffffff;
          border-color: #fee2e2;
          transform: scale(1.06);
        }
        .light.yellow.active {
          background: radial-gradient(circle at 50% 50%, #ffffff 0%, #fef08a 35%, #eab308 75%, #fde047 100%);
          box-shadow: 0 0 18px #eab308, 0 0 8px #fde047, inset 0 0 8px #ffffff;
          border-color: #fef9c3;
          transform: scale(1.06);
        }
        .light.green.active {
          background: radial-gradient(circle at 50% 50%, #ffffff 0%, #86efac 35%, #22c55e 75%, #86efac 100%);
          box-shadow: 0 0 18px #22c55e, 0 0 8px #86efac, inset 0 0 8px #ffffff;
          border-color: #dcfce7;
          transform: scale(1.06);
        }
        .timer {
          font-size: 18px;
          font-weight: 800;
          color: #1f2937;
          font-variant-numeric: tabular-nums;
          letter-spacing: 0.04em;
          line-height: 1.1;
        }
        .card.dark .timer { color: #f1f5f9; }
        .hint {
          margin-top: 3px;
          font-size: 10px;
          font-weight: 700;
          color: #5f6368;
          text-align: center;
        }
        .card.dark .hint { color: #cbd5e1; }
      </style>
      <div class="card" id="widgetCard">
        <div id="subjectText" class="title">🚦 AI 신호등</div>
        <div class="traffic-body">
          <div id="lRed" class="light red"></div>
          <div id="lYellow" class="light yellow"></div>
          <div id="lGreen" class="light green"></div>
        </div>
        <div id="timerText" class="timer">00:00</div>
        <div id="hintText" class="hint">수업 진행중</div>
      </div>
    `;

    document.documentElement.appendChild(hostEl);
  }

  function removeWidget() {
    if (hostEl) {
      hostEl.remove();
      hostEl = null;
      shadowRoot = null;
    }
  }

  function renderState() {
    if (!currentState || !currentState.sessionActive) {
      removeWidget();
      return;
    }
    ensureWidget();

    const card = shadowRoot.getElementById("widgetCard");
    card.classList.toggle("dark", currentTheme === "dark");
    shadowRoot.getElementById("subjectText").textContent = `🚦 ${currentSubject || "AI 신호등"}`;

    const color = currentState.light || "";
    if (color && color !== lastLight) {
      lastLight = color;
      playBeep(false);
    }

    shadowRoot.getElementById("lRed").classList.toggle("active", color === "red");
    shadowRoot.getElementById("lYellow").classList.toggle("active", color === "yellow");
    shadowRoot.getElementById("lGreen").classList.toggle("active", color === "green");

    let rem = currentState.timerRemainingSec || 0;
    if (currentState.timerRunning && currentState.timerEndAt > 0) {
      rem = Math.max(0, Math.ceil((currentState.timerEndAt - Date.now()) / 1000));
    }
    const m = Math.floor(rem / 60);
    const s = rem % 60;
    shadowRoot.getElementById("timerText").textContent = `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;

    const hints = { red: "AI 사용 금지", yellow: "제한적 사용", green: "AI 활용 가능" };
    shadowRoot.getElementById("hintText").textContent = hints[color] || "수업 진행중";

    const lockedNow =
      Boolean(currentState.locked) ||
      (currentState.autoLockOnTimeUp && currentState.timerRunning && currentState.timerEndAt > 0 && Date.now() >= currentState.timerEndAt);

    if (lockedNow && !lastLocked) {
      lastLocked = true;
      playBeep(true);
    } else if (!lockedNow) {
      lastLocked = false;
    }
  }

  chrome.runtime.onMessage.addListener((msg) => {
    if (msg.type === "STATE_UPDATE") {
      currentState = msg.state;
      if (msg.subjectLabel) currentSubject = msg.subjectLabel;
      if (msg.themeMode) currentTheme = msg.themeMode;
      renderState();
    }
  });

  chrome.runtime.sendMessage({ type: "GET_CURRENT_STATE" }, (res) => {
    if (chrome.runtime.lastError || !res) return;
    currentState = res.state;
    if (res.subjectLabel) currentSubject = res.subjectLabel;
    if (res.themeMode) currentTheme = res.themeMode;
    renderState();
  });

  setInterval(() => {
    if (currentState && currentState.sessionActive) renderState();
  }, 300);
})();
