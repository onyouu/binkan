# Phase 0 확인 결과 (probe)

- 확인일: 2026-12-20 (KST 23:5x), API v2.11.2, 계산법 7.2
- 근거: 공개 문서(https://www.genrank.com/api/v2/docs.md, openapi.json; 키 없이 받음) + 키로 호출한 9건. 원본은 `data/raw/20261220/`(gitignore), 요약은 `data/probe_summary.json`
- 쓴 호출: **9건** (`/models`, `/methodology`, `/regions`, `/categories?limit=1000`, `/categories/places-cafes/questions`, `/questions/cafes-best-general/results`, `/questions/places-cafes--busan/results`, `/categories/products-food-coffee/questions`, `/questions/food-coffee-best-capsule-coffee/results`). `/api/v2`와 `openapi.json`은 키 없이 공개라 쿼터를 쓰지 않았다.

## 가장 중요한 발견: 받은 키는 대회 키가 아니라 일반 키다

모든 응답 헤더가 `X-RateLimit-Limit: 10`, `X-Quota-Limit: 100`, `X-Quota-Month-Limit: 1000`이다. 문서의 "사이트에서 발급한 키: 분당 10, 일 100, 월 1,000"과 같고, 공모전 안내의 대회 키(분당 20, 일 1,000, 월 10,000)가 아니다. 이 키로는 12월 남은 쿼터가 991건이라 전국 질문 전체(약 2,940건)도 받을 수 없다. 수집기는 헤더를 읽어 분당 8건으로 스스로 낮췄고, `.env`의 일·월 상한도 95/950으로 낮춰 두었다.

## 질문별 답

### 1. 지역 수와 공개된 (카테고리, 지역) 쌍
- `/regions` → `regions` **84개** (`level`: 시·도 17, 시·군·구 67). 이 중 75개에 측정된 잎 카테고리(`leaves`)가 있다.
- (잎, 지역) 쌍 **3,591개**, 그중 `leaves[].published=true` **3,326개** (미공개 265개는 모두 `weeks_measured=3`, 공개 쌍은 모두 4). 쌍에 쓰인 잎 카테고리는 91개.
- 지역 질문 slug는 `{leaf}--{region.slug}` (예: `places-cafes--busan`, 질문문 "부산 카페 추천해 줘"). `/regions`만으로 지역 질문 전체 slug를 만들 수 있다(추가 호출 없음).

### 2. `web_search=true`인 AI와 표면별 수집 방식
- `/models` → 현재 표면 **6개, 전부 `web_search=true`**. 웹 검색을 안 쓰는 AI가 없다.

| model_id | 이름 | 전국 weight | 지역 weight | collection(`/models`) |
| --- | --- | --- | --- | --- |
| openai/gpt-6-luna | GPT-6 Luna | 0.25 | 0.18 | api |
| serpapi/naver-ai-overview | Naver AI Briefing | 0.23 | 0.33 | serp |
| anthropic/claude-haiku-5.5 | Claude Haiku 5.5 | 0.19 | 0.13 | api |
| google/gemini-3.5-flash-lite | Gemini 3.5 Flash-Lite | 0.16 | 0.12 | api |
| serpapi/google-ai-overview | Google AI Overviews | 0.09 | 0.13 | serp |
| serpapi/naver-ai-mode | Naver AI Tab | 0.08 | 0.11 | serp |

- 은퇴: Google AI Mode, Microsoft Copilot(2026-12-05), Gemini 3.6 Flash, Meta AI 등.
- 지역 weight는 `/questions/{지역 slug}/results`의 `models[].weight`에서 확인했다.

### 3. `cells_4w` 구조와 주당 샘플 수
- `cells_4w = {from_week, to_week, cells[]}`, `cells[] = {entity_id, model_id, trials, mentions, mean_rank, cited}`.
- 창: 2026-11-29 ~ 2026-12-20 (4주). 셀은 **(대상 × 표면) 전체를 빠짐없이** 담는다(언급 0인 셀 포함). 예: 대상 21개 × 표면 8개 = 168셀.
- 현재 6개 표면은 모두 **trials=4 → 주당 1회 측정**. 은퇴한 `bing-copilot`, `google-ai-mode`도 trials=1로 남아 있으니 **현재 `models`에 있는 표면만 걸러서** 써야 한다.
- `cited`는 3건 모두 전부 null(문서: 인용-대상 연결 전까지 NULL).
- 한 질문에 등장한 대상 수(후보 풀)는 21, 110, 121개로 크게 다르다. D' 보정이 꼭 필요하다는 근거다.

### 4. 인용 출처 필드
- `responses[].citations[] = {url, domain, title, type}`.
- `type`은 이미 분류되어 나온다. 표본 3건(105개 인용)에서 본 값 **9가지**: `other` 38, `portal` 25, `directory` 22, `shopping` 9, `social` 5, `public` 2, `media` 2, `reference` 1, `community` 1. 이것이 출처 유형 9분류로 보인다(전체 목록은 `/sources`나 `/categories/{key}/citations`로 재확인 필요).
- 인용 수가 0인 답변도 있다(캡슐 커피의 Google AI Overviews). 출처 빈약 S에 그대로 쓸 수 있다.

### 5. 검색 수요 신호
- 질문 목록(`/categories/{key}/questions`)의 `questions[].signals = {naver_pc, naver_mobile, google, fetched_at}`와 `rank.basis`(`none|search_only|estimate_only|combined`), `rank.search_component`.
- 표본: 카페 8개 질문은 0/8(모두 `estimate_only`), 커피 12개는 7/12에 `signals`가 있었다(`naver_pc`만 채워지고 `naver_mobile`, `google`은 null). 표본이 작아 전체 비율은 질문 목록을 다 받은 뒤 계산한다. 결과 응답(`/results`)에는 수요 필드가 없다.

### 6. 계산법 버전과 publish_gate
- 현재 **7.2**(2026-12-20부터), 다음 7.3(2026-12-27). 기획 단계에서 가정한 "3.x→4.x"는 이미 지난 이야기다.
- 4.0(2026-10-25): 한국 지수 주간 측정(일요일 03:00 KST)과 4주 창 시작, **3.x와 비교 불가**. 7.0(2026-12-06): 한국 4.x를 번호만 바꿔 이어 가며 **6개 표면 체제** 시작. 7.1(12-13) 대상 정리, 7.2(12-20) 독자 제안 질문, 7.3(12-27) 카테고리당 집계 질문 최대 8개.
- 현재 4주 창(11-29~12-20)은 모두 7.x이다. 4주 전 창(재측정 신뢰도 검증)은 11/1~11/22로 4.2~4.3이라 표면 구성이 다르다(8개).
- **`publish_gate`와 `question_rank_formula`는 문서에 있지만 응답에서는 null.** 질문 목록의 `gate`도 전국 질문에서 null. 공개 여부는 `/regions`의 `published`만 실제로 쓸 수 있다. 지역 질문 목록(`region_id` 지정)의 `gate`는 아직 확인 안 함.

### 7. 질문 전체 열거와 예상 호출 수
- `/categories` 결과: 카테고리 622개(1단계 12, 2단계 141, 3단계 469), 잎 558개. 잎당 질문 최대 8개.
- 활성 전국 질문 합계 **2,938개**(최상위 12개 `questions` 합), 지역 질문 합계 **3,611개**(`regional_questions`) → 합 약 6,550개. 기획 단계의 "약 6,500개"는 전국+지역 합이다.
- `/categories/{key}/questions`는 **하위 카테고리 질문까지 포함**하고 `limit≤200`, `offset`, `total`을 지원한다. 최상위 12개를 페이지로 돌면 **약 19건**으로 전국 질문 전체를 열거할 수 있다(잎 단위로 돌 때 예상한 ~560건보다 훨씬 적다). 지역 질문 slug는 `/regions`로 만든다(0건).

### 8. 답변 전문 속 브랜드별 구체적 사실
- 답변 길이 430~3,160자. 브랜드 이름과 짧은 특징 설명이 중심이다.
- 가격(`N원`)은 18개 답변 중 2개에서만 보였다. 영업시간은 거의 없고 "영업시간은 바뀔 수 있으니 방문 전에 확인하세요" 같은 안내만 있다. 지역 질문(부산 카페)은 동네 이름(광안리, 영도 등)과 한 줄 특징이 많다.
- Naver AI Tab은 쇼핑 링크(`product.shopping.naver.com`)를 상품명과 함께 나열한다.
- 결론: "구체적 사실이 빠진 곳"은 답변 원문으로 보여줄 수 있지만, 사실 정확도 검증은 이 데이터로는 어렵다.

### 9. "일요일 제외"의 뜻
- 응답 헤더와 공개 문서 어디에도 쿼터에서 일요일을 제외한다는 내용은 없다. 한도는 KST 일·월 기준이고(`X-Quota-*`), 429 `QUOTA_EXCEEDED`의 `Retry-After`는 KST 자정까지다.
- 문서의 일요일은 **주의 시작이 일요일 00:00 KST**라는 뜻으로만 나온다. 측정은 일요일 03:00 KST(4.0 changelog), 실제 이번 주 측정 시각은 12-20 00:30~05:00 KST였다.
- 대회 키 안내문의 "일요일 제외"는 이 키로는 확인할 수 없다. 대회 키를 받으면 헤더로 다시 본다.

### 10. 문서와 실제 응답이 다른 점
1. `/methodology`의 `publish_gate`, `question_rank_formula`가 null이다(문서는 string).
2. `/questions/{slug}/results`의 `models[].collection`이 6개 모두 `api`다. `/models`는 serpapi 3개를 `serp`로 준다. 수집 방식은 `/models`를 믿는다.
3. `cells_4w`에 은퇴한 표면(bing-copilot, google-ai-mode)이 trials=1로 남아 있다(문서에 언급 없음).
4. `/categories`의 `geo_mode`가 622개 모두 null이다.
5. 전국 질문 목록의 `gate`가 null이다.
6. ETag가 약한 ETag(`W/"..."`)다(문서는 strong ETag).
7. 기획 단계 가정과 다른 점: 계산법은 7.x, 표면은 8개가 아니라 6개이고 모두 웹 검색을 쓴다. `citations[].type`은 이미 채워져 있다.

## 지표 설계에 주는 영향 (Phase 2 메모)

- 자연 실험 "웹 검색 미사용 AI가 더 엇갈리는가"(검증 3)는 **할 수 없다.** 현재 6개 표면이 모두 웹 검색을 쓴다. 대신 API 수집 3개 대 SERP 수집 3개(Naver·Google 검색 화면)를 비교하는 실험으로 바꾸는 것을 제안한다.
- 출처 빈약 S는 6개 표면 모두에 적용된다.
- 4주 창 안 trials=4라 한 표면의 언급률은 0, 1/4, 2/4, 3/4, 1 다섯 값뿐이다. 상위 5 집합은 `mentions` 내림차순, 같으면 `mean_rank` 오름차순으로 정한다.

## 수집기 동작 (합성 응답 테스트 19개 통과)

- 분당 한도: 설정값(기본 18) 이하로 고르게 보낸다. 응답의 `X-RateLimit-Limit`이 더 낮으면 (한도-2)로 자동으로 낮춘다(이 키에서 실제로 10 → 8).
- 일·월 상한: KST 날짜 기준, SQLite에 영속 기록. 상한에 닿으면 보내지 않고 멈춘다.
- ETag/`If-None-Match` → 304면 저장 원본 재사용.
- 429 `RATE_LIMITED`: `Retry-After`만큼 쉬고 최대 3번. 429 `QUOTA_EXCEEDED`: 즉시 정지. 503: `Retry-After`만큼 쉬고 최대 3번.
- 원본은 `data/raw/YYYYMMDD/`에 저장, 키와 Authorization은 어디에도 남기지 않는다.

## Phase 1 전국 수집 계획

**대회 키(분당 20, 일 1,000, 월 10,000)를 받는다는 전제.**

| 단계 | 내용 | 호출 수 |
| --- | --- | --- |
| 1-a | 최상위 12개 카테고리 질문 목록(limit 200, offset 페이지) | 약 19 |
| 1-b | 전국 활성 질문 결과 `/questions/{slug}/results` | 약 2,940 |
| 1-c | 지역 질문 결과 `/questions/{leaf}--{region}/results` | 약 3,590 (공개 쌍만이면 3,326) |
| 1-d | 지역 질문 목록(`region_id`별 gate 확인, 선택) | 최대 75 |
| | 합계 | 약 6,550~6,620 |

- 일정: 하루 950건 이하 → 전국은 **약 3일**(12/21~12/23), 지역 포함 **약 7일**(~12/27). 12/24 판정에 쓸 전국 데이터는 12/23에 다 모인다.
- 순서: 1-a를 먼저 돌리고 총 건수를 보고·승인받은 뒤 1-b, 다음 1-c.
- 매주 일요일 새 회차가 나오므로, 전국 수집은 한 주 안(12/21~12/26)에 끝내 같은 `week_start`(2026-12-20)로 맞춘다. 결과에 `week_start`를 함께 저장하고 섞이면 표시한다.
- 중단 후 재개: SQLite `jobs(slug, region_id, kind, status, attempts, week_start, raw_path)` 표. 시작할 때 `done`이 아닌 것만 처리하고, 일 상한이나 `QUOTA_EXCEEDED`로 멈추면 다음 날 같은 명령으로 이어서 돈다. 실패는 3번까지만 재시도하고 `failed`로 남긴다.
- `/questions/results?slugs=`(최대 50개)는 질문마다 쿼터 1을 쓰지만 **분당 한도는 요청 1건**으로 센다. 대량 수집 시간을 줄일 수 있어 1-b에 쓸 만하다. 응답 필드(`cells_4w` 포함)는 단건과 같다고 문서에 나와 있으나, 첫 실행에서 한 번 비교 확인한다.

**지금 키(일 100, 월 1,000)로 계속한다면**: 12월 남은 991건으로는 전국의 1/3도 못 받는다. 카테고리를 좁혀(예: 지역 질문이 있는 `services`와 `places`) 표본을 만드는 수밖에 없다.
