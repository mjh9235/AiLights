/**
 * Firebase Realtime Database 공통 설정 파일
 * 
 * [설정 방법]
 * 1. https://console.firebase.google.com 에서 새 프로젝트 생성
 * 2. 빌드 > Realtime Database > 데이터베이스 만들기 (아시아-동남아 또는 미국, 테스트 모드로 시작)
 * 3. 프로젝트 설정 > 일반 > 웹 앱 추가 후 아래 databaseURL, apiKey 등을 입력
 * 4. 이 파일을 복사하여 아래 2곳에 적용하거나, 웹 대시보드/확장프로그램 설정 화면에서 직접 입력할 수 있습니다:
 *    - teacher-web/firebase-config.js
 *    - chrome-extension/firebase-config.js
 *    - android-app/app/google-services.json (Android 앱 등록 후 다운로드)
 */
window.AI_TRAFFIC_LIGHT_CONFIG = {
  // 예: "https://my-classroom-app-default-rtdb.asia-southeast1.firebasedatabase.app"
  databaseURL: "",
  apiKey: "",
  authDomain: "",
  projectId: "",
  // 교사 관리 모드 기본 PIN (학생의 임의 잠금 해제 방지 및 교사 모드 진입용)
  defaultTeacherPin: "1234"
};
