/**
 * 인공지능 신호등 공통 설정 파일
 * -------------------------------------------------------------------
 * [실제 학교/학급 배포 방법]
 * 1. Firebase 콘솔(https://console.firebase.google.com)에서 프로젝트 생성
 * 2. Realtime Database 생성 후 아래 databaseURL에 URL 붙여넣기
 *    예: "https://my-school-ai-light-default-rtdb.asia-southeast1.firebasedatabase.app"
 * 3. chromebook-extension/config.js 에도 동일한 databaseURL을 입력
 *
 * [비워둘 경우]
 * 자동으로 "로컬 데모 모드"로 동작합니다.
 * 같은 브라우저에서 교사 탭과 학생 탭을 동시에 열어 즉시 실시간 연동을 테스트할 수 있으며,
 * 웹 화면 우측 상단 [연결 설정] 버튼에서도 Firebase URL을 바로 입력할 수 있습니다.
 */
window.AI_TRAFFIC_CONFIG = {
  // 여기에 Firebase Realtime Database URL을 입력하세요 (끝의 슬래시 '/' 제외)
  firebaseDatabaseURL: "https://ailights-92079-default-rtdb.firebaseio.com/",

  // 기본 신호등 단계별 안내 문구
  defaultLightLabels: {
    red: "AI 사용 금지 · 스스로 생각해요",
    yellow: "제한적 AI 활용 · 아이디어/피드백만",
    green: "자유로운 AI 활용 · 창의적으로 탐구해요"
  }
};
