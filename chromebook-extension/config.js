/**
 * 크롬북 학생용 확장 앱 공통 설정
 * -------------------------------------------------------------------
 * web/js/config.js 와 동일한 Firebase Realtime Database URL을 입력하세요.
 * (또는 확장 앱 팝업의 [서버 연결 설정]에서도 바로 입력/저장할 수 있습니다.)
 */
const EXT_DEFAULT_CONFIG = {
  // 예: "https://my-school-ai-light-default-rtdb.asia-southeast1.firebasedatabase.app"
  firebaseDatabaseURL: "https://ailights-92079-default-rtdb.firebaseio.com/",

  // 교사용 웹사이트 주소 (확장 앱에서 '교사'를 선택했을 때 바로가기 안내용)
  teacherWebAppURL: "https://mjh9235.github.io/AiLights/",

  defaultLightLabels: {
    red: "AI 사용 금지 · 스스로 생각해요",
    yellow: "제한적 AI 활용 · 아이디어/피드백만",
    green: "자유로운 AI 활용 · 창의적으로 탐구해요"
  }
};
