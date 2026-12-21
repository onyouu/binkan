# 빈칸 (Binkan): AI가 아직 못 채운 곳

주제, 지역, 브랜드 이름을 넣으면 6개 AI 답변 서비스(ChatGPT, Claude, Gemini, Google AI 개요, 네이버 AI 브리핑, 네이버 AI 탭)가 그 자리에서 얼마나 엇갈리는지, 근거 출처가 얼마나 빈약한지 바로 진단한다.

- 배포: https://binkan-self.vercel.app
- 출처: GenRank.com · GenRank 데이터 기반 자체 분석

## 문제

사람들은 "강남에서 괜찮은 치과 어디야?"처럼 AI에게 묻는다. 어떤 질문에서는 AI마다 추천이 완전히 다르고, 근거로 인용한 출처도 없거나 한두 사이트에 쏠려 있다. 이런 곳에서는 정확한 공식 정보가 AI 답변에 반영되지 못하고 있다.

## 사용자

기업과 지자체의 정보 담당자. 우리 주제·지역·브랜드에서 AI가 헷갈려하는 질문이 무엇인지, 정확한 공식 정보를 어느 유형의 출처에 갖춰야 하는지 알고 싶은 사람.

## 핵심 기능

| 검색 | 진단 | 예 |
| --- | --- | --- |
| 주제 | 그 주제의 질문마다 6개 AI가 꼽은 곳, 함께 꼽은 곳, 인용 출처 유형, 할 일 | 치과, 커피 |
| 지역 + 주제 | 그 지역 질문을 먼저, 전국 질문을 함께. 지역 질문이 없으면 측정 공백으로 표시 | 부산 카페 |
| 지역 | 측정 주제 수, 공개 기준 미달 수, 공공기관 출처 비율, 평균 빈칸 점수. 시·도는 시·군·구 목록으로 안내 | 강남구, 서울 |
| 브랜드 | 순위에 오른 주제, 함께 나오는 이름, AI마다 언급이 갈리는 질문(흔들리는 자리), 근거로 쓰인 사이트와 공식 사이트 인용 여부 | 스타벅스 |

홈에는 시·도 경계 지도(측정 주제 수로 색칠, 누르면 그 지역 진단), 예시 검색 결과 중 빈칸 점수가 높은 질문, 최상위 주제 목록, 계산 방법이 있다. 지역 진단에서는 작은 지도로 위치를 표시한다.

## 데이터 활용

GenRank API v2(`language=ko`)를 검색할 때마다 서버에서 호출한다. 검색 한 번에 보통 요청 3~5건이 나간다.

| 단계 | 경로 | 쓰는 필드 |
| --- | --- | --- |
| 지역 인식, 지역 현황 | `/regions` | `name_ko`, `aliases`, `children`, `leaves[].key/published` |
| 주제 찾기, 홈 주제 목록 | `/categories?q=`, `/categories?limit=` | `match.kind`, `level`, `question_count` |
| 브랜드 찾기 | `/entities/search?q=` | `name`, `aliases` |
| 브랜드 렌즈 | `/entities/{id}/overview` | `entity.website`, `categories[].rank/total`, `questions[]`, `co_mentions[]`, `sources[].domain/type/surfaces` |
| 질문 목록 | `/categories/{key}/questions` | `slug`, `status`, `signals`(검색 수요) |
| 결과 | `/questions/results?slugs=` | `models`, `responses[].citations[].domain/type`, `cells_4w.cells[].mentions/trials/mean_rank` |
| 기준 주차 | `/runs` | `week_start`, `status` |

- 응답은 서버 데이터 캐시에 12시간 보관한다. 측정이 주 1회라 같은 검색이 반복돼도 쿼터를 거의 쓰지 않는다.
- 예시 검색 5개는 `npm run snapshot`으로 파생 지표만 `web/data/examples.json`에 저장한다. 홈은 이 파일로 정적 생성되고, 쿼터 초과나 일요일 한도로 API가 막히면 검색 결과도 이 저장본으로 보여 준다.
- 화면과 저장본에는 계산한 지표, 추천 이름, 인용 수·도메인·유형만 있고 답변 전문은 없다.
- `cells_4w`에는 은퇴한 표면이 trials=1로 섞여 있어, `models`에 있는 현재 표면만 쓴다.

## 지표

- **엇갈림 D′** = (우연 보정 불일치 + 합의 부족) / 2.
  - 우연 보정 불일치: AI마다 4주 언급 상위 5개 집합 → 두 AI씩 자카드 유사도 평균 A. 같은 후보 수에서 무작위로 골랐을 때의 기대 자카드 E를 초기하분포로 정확히 계산해 κ = (A − E) / (1 − E), 불일치 = 1 − κ.
  - 합의 부족: AI 절반 이상(최소 2곳)이 함께 꼽은 곳의 수 c로 1 − min(1, c / 3).
  - 우연 보정만 쓰면 후보가 많은 질문에서 값이 1 근처에 몰려, 실제로 함께 꼽힌 곳이 있는지를 더했다. 예시 질문 35개에서 D′는 0.18~1.0으로 퍼진다.
- **출처 빈약 S**: 최신 주 답변의 (인용 없는 답변 비율, 인용 도메인 HHI, 서로 다른 도메인이 20개에 못 미치는 정도) 평균.
- **빈칸 점수** = D′ × S. 0.2 이상 높음, 0.1 이상 보통.
- **흔들리는 자리**: 브랜드의 4주 언급률이 AI 사이에서 0.75 이상 벌어지는 질문.
- **왜**: 빈칸 점수를 끌어올린 항목(함께 꼽은 곳 없음, 인용 없는 답변 비율, 인용 쏠림, 인용 사이트 수)을 한 줄로 보여 준다.
- **할 일**: 그 질문에서 AI들이 실제로 인용한 출처 유형 가운데 인용의 20% 이상을 차지하는 유형(비율 함께 표시)에 정확한 공식 정보를 갖추라는 한 줄.
- **측정 공백**: GenRank가 그 지역·주제를 측정하지 않았거나 공개 기준에 못 미친 경우, 4주 측정이 다 차지 않은 AI. 답변 공백과 따로 표시한다.

## 실행

```
cd web
npm install
cp ../.env.example .env.local   # GENRANK_API_KEY 값 입력
npm run dev                      # http://localhost:3000
npm test                         # 지표·검색어 테스트
npm run snapshot                 # 예시 저장본 갱신(API 약 50건)
```

수집기 테스트: `pip install -r requirements.txt && python -m pytest`.

## 구조

```
web/
  app/page.tsx         홈(정적 생성, 12시간마다 갱신)
  app/search/page.tsx  검색 결과(서버 렌더링, 자바스크립트 없이 HTML로 내용이 보임)
  app/ui.tsx           공통 화면 조각(질문 카드, 출처 막대, 푸터)
  app/map.tsx          시·도 경계 지도(SVG, 자바스크립트 없이 링크로 동작)
  data/korea-sido.json 지도 경로(scripts/build_map.py로 생성)
  lib/metrics.ts       지표 순수 함수
  lib/view.ts          API 응답 → 화면용 파생 값
  lib/diagnose.ts      검색 종류 판별과 API 호출 순서
  lib/query.ts         검색어에서 지역 분리
  lib/genrank.ts       API 클라이언트(서버 전용, 키는 환경변수)
  data/examples.json   예시 검색 저장본(파생 지표만)
collector/  Python 호출 도구(토큰 버킷, KST 일·월 상한, ETag 캐시, 429·503 처리). API 응답 확인에 썼다
docs/probe.md  API 실제 응답 확인 기록
.github/workflows/ci.yml  타입 검사, 테스트, 빌드
```

## 검증

- 웹 테스트 31개(합성 데이터): 자카드, 기대 자카드(몬테카를로 시뮬레이션과 비교), κ, 합의, 출처 빈약, 검색어에서 지역 분리, 조사 고르기, 등급 반올림, 빈칸 이유와 할 일 문구.
- 수집기 테스트 19개: 분당 속도, KST 날짜 경계, 일·월 상한, ETag 304, 429·503 재시도 상한, 키가 파일·로그에 남지 않음.
- 실제 데이터 점검: 예시 질문 35개의 D′·S·빈칸 분포를 보고 등급 기준(0.2, 0.1)을 정했다.

## 지도 데이터

시·도 경계는 [southkorea/southkorea-maps](https://github.com/southkorea/southkorea-maps)의 KOSTAT 2013 시·도 경계 간략화본(통계청 센서스용 행정구역경계, 저장소 표기 "Free to share or remix")을 `scripts/build_map.py`로 SVG 경로로 바꿔 쓴다. 작은 섬은 빼고, 제주는 화면을 줄이려고 북쪽으로 당겨 그렸다. 2013년 경계라 이후 행정구역 변경은 반영되지 않았다.

## 한계

- AI별 표본이 주 1회, 4주 창이라 한 AI의 언급률은 0, 1/4, 2/4, 3/4, 1 다섯 값뿐이다.
- 지역 질문은 GenRank가 측정한 (주제, 지역) 쌍에만 있다.
- 출처 유형 분류와 대상 이름 정리는 GenRank의 처리 결과를 그대로 쓴다.
- 검색 수요 신호는 일부 전국 질문에만 있다.
- 일요일에는 API 한도가 낮아져, 캐시에 없는 검색은 실패할 수 있다. 예시 검색은 저장본으로 보인다.

## AI 도구 사용

- Claude Code(Claude Opus 5.5): 호출 도구, 지표 함수, 테스트, 웹 화면 코드와 문서 작성, API 응답 확인 보조.
