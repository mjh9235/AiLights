# 🚦 인공지능 신호등 (교사 전용 웹 + 학생 전용 크롬북 앱)

- **교사용 웹사이트 (`web/`)**: 교사만 접속하여 과목·이름·핀넘버로 로그인하고, 클래스룸 수업코드 관리·3D 신호등·타이머·학생 화면 잠금을 실시간 제어합니다.
- **학생용 크롬북 앱 (`chromebook-extension/`)**: Google 관리 콘솔에서 학생 크롬북에 강제 설치되는 학생 전용 Chrome 확장 앱입니다. 최초 1회 학번(4자리)·이름 등록 및 수업코드 추가 후에는 로그인 없이 교사의 수업 선택에 따라 우측 상단 신호등 고정 및 타이머 종료 전체화면 잠금이 자동 작동합니다.

---

## 🌐 GitHub Pages 자동 배포

`main` 브랜치에 Push하면 `.github/workflows/deploy-pages.yml`이 자동으로 다음 두 가지를 배포합니다:
- 교사용 웹사이트: `https://mjh9235.github.io/AiLights/`
- 크롬북 배포용 ZIP 패키지: `https://mjh9235.github.io/AiLights/downloads/ai-traffic-light-chromebook.zip`

---

## 🏫 Google 관리 콘솔(Admin Console) 크롬북 강제 설치 방법

### 1단계. Chrome 웹 스토어에 '학교 도메인 비공개' 게시 (가장 권장)
1. 최신 `ai-traffic-light-chromebook.zip` 파일을 준비합니다. (위 배포 링크에서 바로 다운로드하거나 `chromebook-extension/` 폴더 안의 파일들을 ZIP으로 압축)
2. [Chrome 웹 스토어 개발자 대시보드](https://chrome.google.com/webstore/devconsole) 접속 (최초 1회 개발자 등록비 \$5, 학교 관리자 Google Workspace 계정으로 가입 권장).
3. **새 항목 추가** → `ai-traffic-light-chromebook.zip` 업로드.
4. **스토어 등록정보** 작성:
   - 설명, 카테고리(교육), 아이콘(`128x128`은 `icons/icon128.png` 사용), 스크린샷 1장 이상 등록
   - **개인정보 보호(Privacy)** 탭: 단일 용도 설명("교사가 제어하는 수업용 AI 신호등 표시 및 타이머 잠금"), 권한 사유(`storage`: 학생 학번/수업코드 저장, `tabs`: 열려있는 모든 탭에 신호등 표시, `alarms`: 수업 상태 백그라운드 유지, `host_permissions`: Firebase Realtime Database 실시간 통신) 입력
5. **배포(Distribution)** 탭에서 **공개 범위(Visibility)**를 **`비공개(Private) → 학교 Google Workspace 도메인 내 사용자에게만 공개`**로 선택 → **검토를 위해 제출**.
6. 승인(보통 1~2영업일) 후 항목 상단에 생성된 **32자리 확장 프로그램 ID**(예: `abcdefghijklmnop...`)를 복사합니다.

### 2단계. Google Workspace 관리 콘솔에서 강제 설치 및 고정
1. [Google 관리 콘솔](https://admin.google.com)에 관리자 계정으로 로그인합니다.
2. 좌측 메뉴: **기기 → Chrome → 앱 및 확장 프로그램 → 사용자 및 브라우저**로 이동합니다.
3. 좌측 **조직 단위(OU)** 트리에서 **학생** 그룹(또는 전체 학년 OU)을 선택합니다.
4. 우측 하단 노란색 **`+`** 버튼 클릭 → **Chrome 웹 스토어에서 추가** 선택 → 복사한 32자리 **확장 프로그램 ID** 검색 후 **선택** 클릭.
5. 추가된 `인공지능 신호등 (학생용)` 항목의 설치 정책을 **`강제 설치 및 브라우저 툴바에 고정(Force install + pin to browser toolbar)`**으로 변경합니다.
6. 우측 상단 **`저장`** 버튼을 클릭합니다.

> ✅ 저장 후 학생들이 크롬북에 학교 계정으로 로그인하면 수 분 내에 앱이 자동 설치되며, **학생이 임의로 삭제하거나 비활성화할 수 없습니다.**  
> 추후 기능을 업데이트할 때는 `chromebook-extension/manifest.json`의 `version`만 올리고(예: `1.0.1`) ZIP을 Chrome 웹 스토어에 다시 업로드하면 모든 크롬북이 자동 업데이트됩니다.
