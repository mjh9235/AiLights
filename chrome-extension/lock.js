async function loadLockInfo() {
  const data = await chrome.storage.local.get(["latestClassState", "boundStudent"]);
  if (data.latestClassState?.lockMessage) {
    document.getElementById("lockMsg").textContent = data.latestClassState.lockMessage;
  }
  if (data.boundStudent) {
    document.getElementById("studentPill").textContent =
      `${data.boundStudent.studentId} ${data.boundStudent.name} · 선생님이 [크롬북 활용 가능] 또는 [수업 종료]를 누르면 자동 해제됩니다.`;
  }
}

// 우클릭 및 주요 단축키 차단 (학생 임의 해제 불가)
window.addEventListener("contextmenu", (e) => e.preventDefault());
window.addEventListener("keydown", (e) => {
  if (e.ctrlKey || e.altKey || e.metaKey || e.key === "Escape" || e.key === "F11" || e.key === "F5") {
    e.preventDefault();
    e.stopPropagation();
  }
});

loadLockInfo();
setInterval(loadLockInfo, 1500);
