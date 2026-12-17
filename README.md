# 🚦 인공지능 신호등 (교사용 웹앱 + 학생용 크롬북 확장 앱)

교사는 **웹사이트(`web/`)**에서 클래스룸 수업별 AI 활용 단계(빨강·노랑·초록)와 타이머를 실시간으로 제어하고,  
학생은 **크롬북 앱(`chromebook-extension/`)**을 통해 로그인 없이 자동으로 **화면 우측 상단 항상 위 고정 신호등**과 **타이머 종료 시 전체화면 잠금**을 연동받는 교육용 시스템입니다.

---

## 📁 프로젝트 구조

```text
인공지능 신호등/
├── web/                        # 교사·학생 겸용 웹사이트 (PWA)
│   ├── index.html              # 메인 앱 (역할 선택, 교사/학생 인증, 대시보드, 모달, 잠금 화면)
│   ├── manifest.json           # PWA 설치 지원
│   ├── sw.js                   # 오프라인 캐시 서비스 워커
│   ├── css/styles.css          # Googlely 색감 + Gemini 실버 웨이브 배경 + Google Sans + 라이트/다크모드
│   ├── js/config.js            # Firebase Realtime Database URL 설정
│   ├── js/sync-engine.js       # Firebase 실시간(REST+SSE) & 로컬 데모 모드 자동 전환 엔진
│   ├── js/audio.js             # Tone.js '띵동' 효과음 & 타이머 종료 차임벨
│   └── icons/                  # 앱 아이콘 (SVG, PNG)
│
└── chromebook-extension/       # 학생 크롬북용 Chrome 확장 앱 (Manifest V3)
    ├── manifest.json           # MV3 매니페스트
    ├── config.js               # Firebase Realtime Database URL 설정 (웹과 동일 URL)
    ├── background.js           # 백그라운드 자동 실행 & 실시간 수업 감시 워커
    ├── content.js              # 모든 웹페이지 우측 상단 항상 위 3D 신호등 + 전체화면 강제 잠금 (Shadow DOM)
    ├── popup.html / .css / .js # 학생 최초 등록(학번 4자리, 이름) 및 수업코드 추가 팝업
    └── icons/                  # 16/48/128px PNG 아이콘
```

---

## ⚡ 1단계: 설정 없이 바로 체험하기 (로컬 데모 모드)

Firebase를 연결하기 전에도 **지금 즉시** 같은 브라우저에서 모든 기능을 테스트할 수 있습니다.

1. `web/index.html` 파일을 크롬 브라우저로 엽니다.
2. **교사** 선택 → `과목명`, `이름`, `핀넘버(4자리 숫자)` 등록 → 로그인 완료.
3. 좌측 **`＋ 수업코드`** 버튼 클릭 → 수업코드(예: `ABC123`), 학반(예: `201`), 과목명 입력 후 등록.
4. 좌측 하단 **`🧑‍💻 새 탭에서 학생 화면 테스트`** 버튼 클릭 → 새 탭에서 **학생** 정보(`학번 4자리`, `이름`) 등록 후 동일한 수업코드(`ABC123`) 추가.
5. 교사 탭에서 등록한 수업 카드를 클릭하는 순간, 학생 탭 우측 상단에 **3D 인공지능 신호등**이 즉시 나타납니다!
6. 신호등 변경, 타이머 설정(예: 10초 직접 입력 후 시작) → 타이머가 `00:00`이 되면 학생 화면에 **`"시간이 종료되었습니다"`** 전체화면 잠금 모달이 고정되며, 교사가 **`잠금 해제`** 또는 **`초기화`**를 누르면 즉시 해제됩니다.

---

## 🔥 2단계: 실제 학교/학급 실시간 연동 (Firebase 3분 설정)

교사 PC와 학생 크롬북이 서로 다른 기기에서 실시간 통신하려면 무료 Firebase Realtime Database를 연결합니다.

1. [Firebase Console](https://console.firebase.google.com) 접속 → **프로젝트 추가** (Google 계정 무료 Spark 요금제).
2. 좌측 메뉴 **빌드 → Realtime Database → 데이터베이스 만들기** 클릭 (위치: 싱가포르 또는 미국).
3. **테스트 모드에서 시작** 선택 (또는 규칙 탭에서 아래와 같이 설정 후 게시):
   ```json
   {
     "rules": {
       "teachers": { ".read": true, ".write": true },
       "classes": { ".read": true, ".write": true }
     }
   }
   ```
4. 데이터베이스 상단에 표시되는 URL 복사  
   (예: `https://my-school-light-default-rtdb.asia-southeast1.firebasedatabase.app`)
5. 복사한 URL을 아래 두 파일의 `firebaseDatabaseURL`에 붙여넣습니다(또는 웹/확장 앱 우측 상단 ⚙️ 설정 버튼에서 직접 입력):
   - `web/js/config.js`
   - `chromebook-extension/config.js`

---

## 💻 3단계: GitHub Pages 자동 배포 (GitHub Actions)

이 저장소에는 `.github/workflows/deploy-pages.yml` 자동 배포 워크플로우가 포함되어 있습니다.

1. GitHub Desktop(또는 `git push origin main`)으로 변경 사항을 `main` 브랜치에 Push 합니다.
2. GitHub 저장소 → **Settings → Pages → Build and deployment → Source**를 **`GitHub Actions`**로 변경합니다.
3. 이후 `main` 브랜치에 코드를 Push할 때마다 자동으로 아래 두 가지가 함께 배포됩니다:
   - 교사용/학생용 웹사이트: **`https://mjh9235.github.io/AiLights/`**
   - 최신 학생 크롬북 확장 앱 ZIP: **`https://mjh9235.github.io/AiLights/downloads/ai-traffic-light-chromebook.zip`**

---

## 🎓 4단계: 학생 크롬북에 확장 앱 설치 및 배포

### 개별 크롬북 설치 (테스트/소규모 학급)
1. 크롬북 브라우저 주소창에 `chrome://extensions` 입력.
2. 우측 상단 **개발자 모드** 켜기.
3. **압축해제된 확장 프로그램을 로드합니다** 클릭 → `chromebook-extension` 폴더 선택.
4. 툴바에 **인공지능 신호등** 아이콘을 고정하고 클릭 → **학생** 선택 → `학번(4자리 숫자)`, `이름` 등록 → `＋ 수업코드`로 클래스룸 수업코드 입력.
5. **이후 로그인 불필요!** 크롬북을 재부팅해도 교사가 수업을 선택하면 모든 탭 우측 상단에 자동으로 신호등이 고정됩니다.

### 학교 전체 크롬북 일괄 강제 설치 (Google Workspace 관리 콘솔)
1. `chromebook-extension/` 폴더를 ZIP으로 압축해 Chrome 웹 스토어에 **비공개(도메인 내 공개)** 로 게시하거나 자체 호스팅합니다.
2. Google Admin Console → **기기 → Chrome → 앱 및 확장 프로그램 → 사용자 및 브라우저**에서 해당 확장 앱을 **강제 설치 및 고정(Force install + pin)** 으로 설정하면 학생들이 임의로 삭제할 수 없게 됩니다.
