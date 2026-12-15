# Firebase Realtime Database 데이터 구조 (v2)

이 프로젝트의 **교사용 웹/앱 대시보드**, **안드로이드 크롬북 앱**, **Chrome 확장프로그램**은 아래 스키마를 실시간 공유합니다.

```json
{
  "teachers": {
    "김철수": {
      "name": "김철수",
      "subject": "인공지능 기초",
      "pin": "1234",
      "classCodes": ["abc1234", "def5678"],
      "createdAt": 1735000000000
    }
  },
  "studentAccounts": {
    "30201_홍길동": {
      "studentId": "30201",
      "name": "홍길동",
      "pin": "5678",
      "enrolledClassCodes": ["abc1234", "def5678"],
      "createdAt": 1735000000000
    }
  },
  "classes": {
    "abc1234": {
      "info": {
        "code": "abc1234",
        "classGroup": "3학년 2반",
        "subject": "인공지능 기초",
        "teacherName": "김철수",
        "createdAt": 1735000000000
      },
      "state": {
        "sessionActive": true,
        "light": "green",
        "timerDurationSec": 300,
        "timerRemainingSec": 300,
        "timerRunning": true,
        "timerEndAt": 1735000300000,
        "autoLockOnTimeUp": true,
        "locked": false,
        "lockMessage": "설정된 시간이 종료되었습니다. 선생님의 안내를 기다려 주세요.",
        "lockTriggeredAt": 0,
        "updatedAt": 1735000000000
      },
      "students": {
        "30201_홍길동": {
          "studentId": "30201",
          "name": "홍길동",
          "classCode": "abc1234",
          "platform": "android-chromebook",
          "online": true,
          "isLocked": false,
          "violationCount": 0,
          "lastViolationAt": 0,
          "lastSeen": 1735000010000
        }
      }
    }
  }
}
```

## 핵심 동작 규칙

1. **교사 계정 (`teachers/{이름}`)**:
   - 최초 로그인: `이름 + 과목명 + 4자리 PIN` 등록.
   - 재로그인: `이름 + 4자리 PIN`만으로 인증 후 등록한 모든 수업 목록 자동 로드.
   - 수업 등록 항목: `학반(classGroup)`, `과목(subject)`, `수업코드(code)`.
2. **학생 계정 (`studentAccounts/{학번}_{이름}`)**:
   - 최초 로그인: 크롬북 안드로이드 앱에서 `학번 + 이름 + 4자리 PIN` 등록.
   - 재로그인: `학번 + 이름 + 4자리 PIN`으로 인증.
   - 로그인 후 여러 개의 **수업코드**를 추가(`enrolledClassCodes`) 가능.
3. **로그인 무관 자동 고정 실행**:
   - 학생이 한 번이라도 수업코드를 추가해 두면 기기 백그라운드 서비스가 `enrolledClassCodes` 전체를 상시 감시합니다.
   - 교사가 그중 하나의 수업을 실행(`sessionActive: true`)하면 학생의 현재 로그인 여부와 무관하게 크롬북 우측 최상단에 인공지능 신호등 + 타이머가 고정 표시됩니다.
4. **교사 전용 잠금 해제 2가지 방식**:
   - **크롬북 활용 가능**: `locked: false`만 적용 (`sessionActive: true` 유지 -> 수업 중 다시 신호등·타이머 사용 가능).
   - **수업 종료**: `sessionActive: false`, `locked: false`, `timerRunning: false` 적용 -> 수업 완전 종료 및 학생 위젯 닫힘.
