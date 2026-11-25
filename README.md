# Pocket Tactician

내 스쿼드를 만들고 실존 구단과 맞붙여 보는 한국어 축구 전술 시뮬레이터입니다. 데스크톱과 모바일 화면에 맞춰 배치가 바뀝니다.

## 실행

바로 체험하려면 함께 제공된 `Pocket Tactician.html`을 다운로드한 뒤 Chrome이나 Edge에서 직접 여세요. 앱 안의 파일 미리보기에서 메뉴가 작동하지 않으면 브라우저 창에 HTML 파일을 끌어다 놓으세요. 한 파일에 화면, 데이터와 계산 엔진이 들어 있습니다.

서버에 경기 기록을 저장하거나 공용 팀과 관리자 화면을 쓰려면 Node.js 22.13 이상이 필요합니다. 소스 ZIP을 풀고 Windows에서 `start.cmd`를 열면 서버가 시작된 뒤 기본 브라우저가 열립니다. 터미널에서 프로젝트 폴더를 열고 아래 명령으로 서버를 실행해도 됩니다.

```sh
node --env-file-if-exists=.env server.mjs
```

브라우저에서 [Pocket Tactician 열기](http://127.0.0.1:4173)를 선택하세요. 실행 창에서 `Ctrl+C`를 누르면 서버가 종료됩니다.

단일 HTML은 로그인 없는 체험용입니다. 새로고침하거나 탭을 닫으면 게스트 스쿼드와 경기 기록이 초기화됩니다. 단일 HTML을 다시 만들려면 프로젝트 폴더에서 `node build-standalone.mjs`를 실행하세요.

## Google 로그인과 계정 저장

1. Google Cloud의 **Google Auth Platform**에서 앱 정보와 대상 사용자를 설정하고 **웹 애플리케이션** OAuth 클라이언트를 만듭니다. 테스트 상태에서 외부 계정으로 로그인하려면 해당 계정을 테스트 사용자에 추가하세요.
2. 승인된 리디렉션 URI에 `http://127.0.0.1:4173/api/auth/google/callback`을 추가합니다. 서버를 다른 주소나 포트에서 실행하면 그 주소에 맞춰 경로를 등록하세요.
3. `server.mjs` 옆에 `.env` 파일을 만들고 `GOOGLE_CLIENT_ID`와 `GOOGLE_CLIENT_SECRET`을 넣은 뒤 `start.cmd`를 다시 실행합니다. 브라우저에서 정확히 `http://127.0.0.1:4173`으로 열어 **Google로 로그인**을 누르세요. [Google 웹 서버 OAuth 가이드](https://developers.google.com/identity/protocols/oauth2/web-server)

로그인 후에는 완료한 경기, 전술 리포트와 다시 보기, 개인 스쿼드와 교체 계획이 같은 서버의 계정으로 저장됩니다. 전술 리포트의 **경기 기록**에서 이전 경기를 고를 수 있습니다. 다른 기기에서도 같은 서비스 주소와 Google 계정으로 열 수 있습니다. 계정에는 Google의 고유 식별 ID와 표시 이름을 연결하며, Google 토큰은 로그인 과정에만 사용합니다.

게스트는 경기를 플레이하고 같은 탭에서 리포트를 볼 수 있습니다. 게스트 경기와 스쿼드는 페이지를 닫거나 새로고침하면 초기화됩니다. 이전 버전이 단일 HTML의 브라우저 저장소에 저장한 데이터와 이전 익명 서버 기록은 계정에 자동으로 연결되지 않습니다.

## 공개 HTTPS 주소에 무료 배포

Git 저장소와 Render·Neon 계정이 필요합니다. 공개 주소는 Render에서 첫 배포가 성공하면 서비스 화면에서 확인할 수 있습니다.

1. Neon에서 **Free** 프로젝트를 만들고 **Connect**에서 연결 문자열을 복사합니다. 풀링 옵션을 켜 두고 Neon이 발급한 연결 문자열 전체를 사용하세요. 이 값에는 DB 비밀번호가 들어 있으므로 Render의 환경 변수에 입력합니다. [Neon 연결 설정](https://neon.com/docs/connect/connect-from-any-app)
2. 소스 ZIP을 푼 `pocket-tactician` 폴더를 Git 저장소의 루트로 연결합니다. 소스와 `render.yaml`, `package-lock.json`을 같은 저장소에 올립니다. `.env`, `.data`, SQLite 파일은 Git에서 제외합니다.
3. Render의 **New → Blueprint**에서 저장소를 연결합니다. 초기 화면에서 **`DATABASE_URL`**에 Neon 연결 문자열을 입력합니다. `render.yaml`은 **Free** Node.js 웹 서비스와 `/healthz` 상태 확인 경로를 지정합니다. 배포가 끝나면 서비스 화면에 나온 `https://…onrender.com` 주소에서 게스트로 경기를 실행해 봅니다. [Render 첫 배포 안내](https://render.com/docs/your-first-deploy) · [Blueprint 환경 변수 설정](https://render.com/docs/blueprint-spec#prompting-for-secret-values)
4. Google OAuth 클라이언트에 `https://<발급받은 도메인>/api/auth/google/callback`을 승인된 리디렉션 URI로 등록합니다. Render 서비스의 **Environment**에 `GOOGLE_CLIENT_ID`와 `GOOGLE_CLIENT_SECRET`을 저장하고 다시 배포합니다. 공개 주소에서 **Google로 로그인**을 누르고 경기를 완료한 뒤 새로고침해서 전술 리포트가 남는지 확인합니다. 앱을 테스트 상태로 두었다면 사용할 계정을 테스트 사용자로 지정합니다. [Google 웹 서버 OAuth 가이드](https://developers.google.com/identity/protocols/oauth2/web-server)

Render에서는 `RENDER_EXTERNAL_URL`을 기본 접속 주소로 사용합니다. 자체 도메인을 연결했다면 `POCKET_APP_ORIGIN`에도 같은 HTTPS 주소를 설정하고 Google에 해당 콜백 URI를 등록합니다. `POCKET_ADMIN_TOKEN`은 Blueprint가 자동으로 생성하며 Render 서비스의 **Environment**에서 확인할 수 있습니다. [Render 기본 환경 변수](https://render.com/docs/environment-variables#render_external_url)

Render 무료 서버는 15분간 접속이 없으면 절전 상태가 되고 다음 접속에 약 1분이 걸릴 수 있습니다. 경기와 계정 기록은 Neon PostgreSQL에 저장하므로 웹 서버를 재시작한 뒤에도 남습니다. 호스팅과 DB는 두 서비스의 무료 사용량 한도 안에서 무료입니다. [Render 무료 플랜 제한](https://render.com/docs/free) · [Neon 무료 플랜](https://neon.com/pricing)

로컬에서 `DATABASE_URL`을 비워 두면 기존 SQLite 파일을 사용합니다. 새 Neon 프로젝트는 별도의 저장소이므로 로컬 SQLite 기록은 기존 파일에 남습니다. 로컬에서 Neon을 테스트하려면 프로젝트 폴더에서 `npm ci`를 실행하고 `.env`에 `DATABASE_URL`을 넣어 서버를 실행합니다.

## 첫 시뮬레이션

1. **스쿼드**에서 **새 팀 만들기**를 누르거나 **클럽 명단 불러오기**를 선택하세요. 불러온 팀도 바로 포메이션과 전술을 바꾸고, 직접 만든 선수를 추가해 선발을 배치할 수 있어요. **저장된 팀**에서 다른 팀으로 전환하세요.
2. 선수 상세에서 강점과 약점을 확인하세요. 직접 만든 선수의 능력치는 **선수 수정**에서 바꿀 수 있습니다.
3. **시뮬레이션**에서 상대 구단과 교체 조건을 고르고 경기를 실행하세요. **세부 전술 메모**를 적으면 인식된 대상과 움직임을 미리 볼 수 있어요. 예를 들어 ‘66번(오른쪽 풀백)을 인버티드 풀백으로 쓰고, 투볼란치로 중원을 지킨다’라고 지시할 수 있어요. 인버티드 풀백, 라볼피아나, 원볼란치와 투볼란치가 경기 움직임과 계산에 적용됩니다.
4. **경기 진행**에서는 빨간색 내 팀과 파란색 상대 팀이 스쿼드에서 배치한 포지션과 등번호로 움직여요. 등번호는 선수 상세에서 지정할 수 있고, 비어 있는 경우 자동으로 배정해요. 경기장 아래에는 현재 시간과 장면이 표시돼요. **문자 중계** 버튼을 누르면 같은 시점의 중계 화면으로 전환돼요. 장면 간 기본 간격은 3.2초이고 **빠르게 보기**는 0.95초예요. 경기가 끝나면 경기장 아래에 전체 문자 중계가 시간순으로 펼쳐집니다.
5. 경기 종료 화면의 **경기 다시 보기**나 전술 리포트의 **경기 진행 다시 보기**에서 같은 중계를 처음부터 볼 수 있어요. 중계가 저장되기 전에 만든 리포트는 저장된 점수로 요약 중계를 재구성해 보여줘요.

커스텀 선수를 만들 때 주발과 강점·약점을 지정할 수 있습니다. 비슷한 플레이 스타일의 선수는 클럽 명단에서 한글이나 영문 이름으로 검색하고, 원하는 선수를 직접 선택하세요. 참고 선수는 강점·약점 추천에 사용됩니다. 경기 반영 항목을 지정한 특징은 새 시뮬레이션에 영향을 줍니다.

모든 내 스쿼드에서 **벤치 편집**을 사용할 수 있어요. 벤치 정원은 0~9명이고, 대기 명단에서 실제 벤치에 앉을 선수를 선택합니다. 경기 교체 후보에 선택한 벤치 선수들이 표시돼요. 직접 만든 팀의 이름은 **팀 수정**에서 바꿀 수 있어요.

**저장된 팀**에서 팀을 고른 뒤 **저장 목록에서 삭제**를 누르면 내 스쿼드 목록에서 삭제돼요. 기본 클럽과 관리자가 등록한 팀은 **클럽 명단 불러오기**에서 다시 가져올 수 있어요. 기존 전술 리포트도 계속 볼 수 있어요.

직접 만든 선수를 선택하면 **선수 수정**과 **선수 삭제**가 표시돼요. 수정 화면에서 등번호, 주발, 스타일 참고, 강점·약점 같은 선택 항목을 비울 수 있어요. 클럽과 관리자 등록 선수는 개인 정보와 능력치가 잠겨 있으며, 내 스쿼드에서 포지션이나 벤치에 배치할 수 있어요.

## 관리자와 공용 팀

1. Windows에서 같은 프로젝트 폴더의 `start-admin.cmd`를 열면 이 PC의 브라우저에 관리자 화면이 열려요. 같은 주소에서 서버가 실행 중이면 기존 실행 창을 종료한 뒤 여세요.
2. **스쿼드에서 팀 만들기**로 평소처럼 팀을 만들고, **이 팀 공용으로 등록**을 누르세요. 관리자 화면의 **내 스쿼드에서 가져오기**로 미리 만든 팀을 불러오거나, 팀 정보와 선수 명단을 직접 입력할 수도 있어요.
3. 골키퍼 1명과 필드 선수 10명 이상을 확인하고 **공용 팀 등록**을 누르세요. 등록한 팀은 같은 서버를 사용하는 사람의 **상대 클럽**과 **클럽 명단 불러오기**에 함께 표시돼요.

`start.cmd`로 서버를 열었거나 공유 서버를 쓰고 있다면, **팀 데이터 → 관리자 · 공용 팀 관리**에서 서버의 관리자 코드로 로그인할 수 있어요.

Render 공개 앱은 관리자 Google 계정과 PIN을 연결할 수 있어요. **Google로 로그인 → 데이터 및 저장 → 관리자 · 공용 팀 관리**에서 Render의 기존 관리자 코드와 설정할 숫자 4자리 PIN을 입력하세요. 이후 같은 Google 계정은 PIN으로 관리자 화면을 열 수 있어요. **등록된 공용 팀 → 전술 수정**에서 포메이션, 전술, 메모를 저장하세요.

공용 명단은 설정된 서버 데이터베이스에 저장됩니다. 로컬 SQLite를 사용할 때 기존 `.data/catalog.json`이 있으면 첫 실행 시 자동으로 가져오고 원본 파일을 보관합니다. 일반 사용자는 공용 팀을 자기 스쿼드로 가져와 편집할 수 있습니다. 로그인한 사용자의 커스텀 선수와 편집 내용은 계정에 저장됩니다.

### 여러 팀을 한 번에 가져오기

1. `start-admin.cmd`로 관리자 화면을 열고 **명단 일괄 불러오기**에서 **공용 팀 명단 2026-27.csv** 또는 **K리그1 보충 명단 2026.csv**를 선택하세요.
2. 팀이나 리그 이름으로 검색한 뒤 등록할 팀을 체크하세요. **선수 명단 보기**에서 명단을 확인하고 필요하면 선수 포지션을 조정하세요.
3. **선택한 팀 등록**을 누르면 최대 40팀씩 이 서버에 저장돼요. 로컬에서 저장한 팀은 로컬 서버의 클럽 불러오기와 상대 선택에서 확인할 수 있어요.

명단 파일을 가져오는 데 API 키나 유료 서비스가 필요하지 않습니다. 원본에 세부 포지션이 없는 선수는 수비수를 CB, 미드필더를 CM, 공격수를 ST로 배치해 초안을 만들어요. 시뮬레이션 능력치 기본값은 70이며, 팀당 최대 40명을 등록할 수 있어요. 등록된 명단의 출처와 라이선스는 **데이터 및 저장**에서 확인할 수 있습니다. [OpenFootballBase 2026/27 명단이 포함된 배포본](https://github.com/florentfougeres/OpenFootballBase-Data/releases/tag/data-1.24.6) · [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/)

K리그1 보충 파일은 OpenFootballBase에 선수 명단이 비어 있는 9팀을 구단별 영문 위키백과의 2026년 명단에서 정리했어요. CSV에 포함한 문서 버전으로 팀별 출처를 확인할 수 있어요. [2026 K리그1 참가 구단](https://www.kleague.com/about/competition.do) · [위키미디어 콘텐츠 라이선스](https://foundation.wikimedia.org/wiki/Policy:Terms_of_Use#7._Licensing_of_Content)

공용 팀의 전술 분석은 최근 공개 경기에서 확인한 선발 배치와 점유율을 기본값에 반영해요. 시뮬레이션의 **상대 전술**에서 표본과 출처를 볼 수 있어요. 앱의 전방 압박 강도나 후방 전개는 별도 분석 자료가 필요해요. [Data by Cornerflick](https://cornerflick.com/data) · [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)

### 서버 환경 변수

| 환경 변수 | 용도 |
| --- | --- |
| `POCKET_ADMIN_TOKEN` | 공유 서버 관리자 코드. 공백 없이 24자 이상의 임의 값을 서버에 설정합니다. |
| `DATABASE_URL` | Neon PostgreSQL 연결 문자열. Render 배포에 필수이며, 로컬에서는 비워 두면 SQLite를 사용합니다. |
| `POCKET_DATABASE_PATH` | SQLite 파일 경로. 기본값은 `.data/pocket-tactician.sqlite`입니다. |
| `POCKET_CATALOG_PATH` | SQLite로 가져올 기존 공용 명단 JSON 경로. |
| `POCKET_HOST`, `PORT` | 기본값은 `127.0.0.1`, `4173`입니다. 공유 시 HTTPS 프록시 뒤에서 서버를 실행하고 `POCKET_APP_ORIGIN`에 사용자 접속 주소의 origin을 지정합니다. |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | 서버에서만 읽는 Google 웹 애플리케이션 OAuth 정보입니다. |
| `FOOTBALL_DATA_API_KEY` | 관리자 화면의 Football-Data.org 팀 ID 기반 명단 초안을 활성화합니다. |
| `POCKET_OLLAMA_MODEL` | 같은 컴퓨터의 Ollama 모델 이름입니다. 설정하면 경기 생성에 이 모델을 사용합니다. |
| `GEMINI_API_KEY`, `POCKET_AI_MODEL` | 관리자 화면의 AI 구성 점검과 시뮬레이션의 **AI 경기 생성**을 활성화합니다. |

외부 명단 초안과 AI 점검은 서버에 각 키를 설정하면 사용할 수 있습니다. [Football-Data.org 팀 API](https://docs.football-data.org/general/v4/team.html) · [Gemini 텍스트 생성 API](https://ai.google.dev/gemini-api/docs/generate-content/text-generation)

## 서버 경기와 AI 경기 생성

서버 주소에서 **경기 시작**을 누르면 서버에서 스쿼드와 전술을 바탕으로 경기 결과와 중계를 계산합니다. 로그인한 사용자가 경기를 종료하면 계정의 전술 리포트에서 다시 볼 수 있습니다. 게스트도 현재 탭에서 리포트와 다시 보기를 이용할 수 있습니다.

### Ollama로 로컬 AI 경기 생성

1. PC에서 Ollama를 실행하고 `ollama pull qwen2.5:1.5b`로 모델을 받습니다. Ollama를 로컬 전용으로 실행하려면 `OLLAMA_NO_CLOUD=1`을 Ollama 프로세스의 환경 변수로 지정한 뒤 시작합니다. [Windows 실행 방법](https://docs.ollama.com/windows) · [로컬 전용 설정](https://docs.ollama.com/faq#how-do-i-disable-ollamas-cloud-features)
2. `server.mjs` 옆 `.env`에 `POCKET_OLLAMA_MODEL=qwen2.5:1.5b`를 추가하고 `start.cmd`로 서버를 다시 엽니다.
3. [로컬 매치업 설정](http://127.0.0.1:4173/#simulation)에서 **AI 경기 생성**을 누릅니다. 앱 서버는 같은 컴퓨터의 `127.0.0.1:11434`에서 모델을 호출합니다. 공개 사이트에서 이 기능을 제공하려면 공개 앱 서버가 연결할 수 있는 모델 실행 환경이 필요합니다.

로컬 경기에서는 시뮬레이션 엔진이 점수와 장면 시간을 정하고, Ollama가 공격 선수와 패스 선수, 득점 이외 장면의 종류를 선택합니다. 서버는 장면을 검증한 뒤 문자 중계와 선수·공 애니메이션에 사용합니다. AI는 포지션과 능력치, 해석된 전술과 교체 시각을 사용합니다. [Ollama 구조화 출력](https://docs.ollama.com/capabilities/structured-outputs)

## 데이터와 저장

명단은 2024–25 시즌에 등록된 선수 중 일부로 구성했습니다. 포메이션과 능력치, 강점·약점은 선수의 경기 스타일을 표현하기 위한 시연용 가정이며, 결과는 스쿼드와 전술에 따라 변하는 통계 모델의 추정치입니다. [프리미어리그 명단](https://www.premierleague.com/en/news/4110099) · [FC 바르셀로나 명단](https://players.fcbarcelona.com/en/chronology/2024) · [맨체스터 시티의 홀란 경기 스타일 소개](https://www.mancity.com/news/mens/erling-haaland-training-impression-63794114)

같은 서버 주소에서 Google 계정으로 로그인하면 저장한 팀과 경기 기록을 이어서 사용할 수 있습니다. 브라우저가 설치를 지원하면 주소 표시줄 메뉴에서 앱으로 설치할 수 있습니다.

기대 득점(xG)과 승·무·패 확률은 경기 전 예측입니다. 새 경기를 시작할 때마다 선수 컨디션과 결정력, 경기 속도가 달라져 같은 매치업에서도 점수가 달라질 수 있습니다. 리포트에서는 양 팀의 시간대별 주도권과 컨디션, 주요 장면을 반영한 키플레이어 경기 평점을 확인할 수 있습니다. 포지션을 바꿔 배치하면 스쿼드에 기본 능력치와 해당 자리의 배치 능력치가 표시됩니다.

시뮬레이션에서 경기 벤치에 있는 인원까지 최대 5건의 교체를 계획할 수 있습니다. 나갈 선발 선수와 들어올 벤치 선수, 교체 시간(1–89분)을 선택하면 경기 진행과 전술 리포트에 반영됩니다. 여러 교체를 같은 분으로 지정할 수 있습니다.

대시보드의 `assets/stadium.jpg`는 기본 이미지 생성 도구로 제작했습니다. 프롬프트는 “오른쪽에 녹색 피치와 흰 조명이 보이고 왼쪽은 어둡게 비운, 스탠드 위 모서리 시점의 사실적인 야간 축구 경기장 사진”입니다.
