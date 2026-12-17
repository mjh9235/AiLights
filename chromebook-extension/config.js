/**
 * 크롬북 학생용 확장 앱 공통 설정
 * -------------------------------------------------------------------
 * Google Admin Console 강제 설치 시 모든 학생 크롬북이 자동으로 연결될
 * Firebase Realtime Database URL을 지정합니다.
 */
const EXT_DEFAULT_CONFIG = {
  firebaseDatabaseURL: "https://ailights-92079-default-rtdb.firebaseio.com/",

  defaultLightLabels: {
    red: "AI 사용 금지 · 스스로 생각해요",
    yellow: "제한적 AI 활용 · 아이디어/피드백만",
    green: "자유로운 AI 활용 · 창의적으로 탐구해요"
  }
};
