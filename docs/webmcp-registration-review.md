# WebMCP 등록 수명주기 호환성 수정

## 원인과 변경

PR #255의 첫 구현은 `document.modelContext.unregisterTool`이 없으면 등록을 중단했다. 현재 Chromium의 [ModelContext IDL](https://github.com/chromium/chromium/blob/main/third_party/blink/renderer/core/script_tools/model_context.idl)은 이 메서드 대신 `registerTool(tool, { signal })`을 제공한다.

등록 전용 `AbortController`를 native 등록 옵션으로 전달하고 페이지 해제 또는 등록 실패 시 abort한다. 실행 중인 도구의 signal은 별도로 유지한다. 이전 이름 기반 소유자 목록과 비동기 등록 대기열은 제거했다. native 등록 signal이 정확한 등록의 수명주기를 소유하므로, 이전 Promise의 늦은 완료가 교체 페이지의 동명 도구를 삭제하지 않는다. flat native descriptor와 nested draft descriptor 구분은 유지한다.

Svelte 페이지, 백엔드 API와 SSR 구현은 변경하지 않았다. frontend-mcp의 기존 독립 페이지 검토 대상 지문도 그대로다.

## 회귀 검증

`node --test scripts/webmcp.test.ts`에서 제거된 메서드가 없는 계약 대역으로 문제를 재현했다. 수정 전 29개 중 6개 실패, 수정 후 29개 전부 통과했다. 다음 불변식을 검사한다.

- 등록 signal의 abort가 소유 도구만 제거하고 외부 중복 도구를 보존한다.
- 동기·비동기 부분 실패는 등록 전체를 해제하고 한 번만 오류를 보고한다.
- 등록 Promise가 대기 중이어도 이전 scope의 abort 후 교체 도구를 즉시 등록한다.
- 이전 Promise의 늦은 완료나 반복 cleanup은 교체 도구를 삭제하지 않는다.
- 페이지 해제 후 새 호출은 거절하지만 이미 실행 중인 호출 signal은 abort하지 않는다.

`node scripts/run-playwright.ts --suite webmcp-keyword` 10개와 `--suite webmcp-semantic` 17개가 통과했다. 브라우저 계약 대역에도 `unregisterTool`이 없으며, 등록 옵션의 signal을 필수로 검사한다. 페이지 도구 개수 5→6→5와 각 페이지 문맥 호출 및 다른 경로에서 빈 목록을 검사한다. 전체 커밋 게이트는 별도로 수행한다.

## 실제 native Chrome 확인

설치된 Google Chrome **159.0.8154.113**을 Playwright `channel: 'chrome'`, `headless: true`, `--enable-blink-features=WebMCP`로 격리 실행했다. 사용자 Chrome 프로필이나 설정은 변경하지 않았다. 격리된 SvelteKit dev 서버의 mock 앱 데이터를 사용했으며, `document.modelContext`나 등록·호출 메서드를 대역으로 교체하지 않았다.

관찰한 native API는 secure context에서 `registerTool`, `getTools`, `executeTool`이 함수이고 `unregisterTool`은 `undefined`였다. native `getTools()`가 반환한 실제 Tool 객체를 native `executeTool()`에 전달했다.

| 단계                         | native 도구 수 | 실제 호출 결과                         |
| ---------------------------- | -------------- | -------------------------------------- |
| `/notices`                   | 5              | 문맥·검색결과 조회 모두 `status: ok`   |
| `/notices/2210001`           | 6              | 문맥·상세 facts 조회 모두 `status: ok` |
| 브라우저 뒤로가기 `/notices` | 5              | 문맥·검색결과 조회 모두 `status: ok`   |
| `/`                          | 0              | 페이지 도구 모두 해제                  |

등록 오류 경고는 0건이었다. 앱·브라우저는 검사 후 종료했다. DevTools Application 패널을 직접 조작한 검사가 아니라 native API 자동화 검사이며, 외부 에이전트 연결·브라우저 권한 UX·Chrome 148 자체는 검증하지 않았다.

로컬 증거는 프론트 루트의 `test-results/webmcp-native-abort/`에 보관했다. `report.json` SHA256은 `ca0621a2a41776a22d1765b839b27e45d38c36ee4d4550cf5b78bc8c16c4bfbc`이고, `board.png`, `detail.png`, `back.png`를 포함한다. 이 실행의 `src/lib/webmcp/runtime.client.ts` SHA256은 `a26ba17a9f05fd65e63b3a2db27aa75ec3cc24a5a9766e58ae246689046b10ec`다.

## 2026-12-25 추가 검증: 검색, 인용, 브라우저 호환성

기준 커밋은 프론트엔드 `ea2228e`다. 아래 결과는 로컬 변경분에 대한 측정으로, 운영 배포나 외부 제품의 인증을 의미하지 않는다.

- Chrome 159.0.8154.113의 격리 프로필에서는 기본 설정의 도구 수가 0이었다. WebMCP 플래그를 켜고 `document.modelContext`로 조회한 도구 수는 목록 5 → 상세 6 → 뒤로 가기 5 → 홈 0이었다. 두 번의 강제 메모리 정리 후에도 해제됐다. DevTools 명령 메뉴에서 Application → WebMCP를 직접 선택하여 목록 도구 5종을 확인했다.
- 브라우저 밖의 Playwright CDP 클라이언트가 `WebMCP.toolsAdded`에서 받은 식별자로 `WebMCP.invokeTool`을 호출하고 `toolResponded`를 확인했다. 모의 데이터에서 필터 초기화, 앞뒤 페이지 이동, 공고 열기, 원문, 비교 및 이전 이력 재조회까지 도구 9종 총 16회가 모두 성공했다. 페이지 스크립트나 등록 API를 대역으로 교체하지 않았다.
- 별도의 모의 데이터 비활성 서버에서 실제 로컬 API에 연결했다. 키워드 ‘인공지능’으로 검색해 결과 중 한 건을 열고 원문을 읽기까지 6회 호출했다. 당시 전체 24,003건 중 기록 2224410의 의안번호, 국회 링크, 원문 첫 200자가 상세 API와 일치했다. 국회 사이트의 현재 문구와 일치한다는 뜻은 아니다.
- Chrome for Testing 148.0.7778.178은 플래그를 켜도 `document.modelContext` 대신 `navigator.modelContext`만 노출했고 CDP의 `WebMCP.enable`도 지원하지 않았다. 실험적으로 해당 경로에 등록하면 상세 조회는 되지만 홈에서 도구 5개가 남았다. 실행은 `page_unmounted`로 차단됐다. 빈 테스트 도구 5개로 분리해 보니 강제 메모리 정리 전에는 abort 후 0개였으나 정리 후에는 5개가 남고 재등록 시 중복 이름 오류가 났다. 신호를 도구별로 나누어도 같았다. 따라서 이 경로는 사용하지 않는다. 최종 빌드에서 148의 목록 → 상세 → 뒤로 가기 → 홈을 HTML로 탐색했고 각 단계의 등록 수가 0임을 확인했다.
- 자동화 세션에서 자바스크립트 대화상자는 없었다. CDP와 브라우저 내 API는 상용 에이전트의 권한 요청·거절·철회 화면이나 자연어 도구 선택을 검증하지 않는다.

### Lighthouse

별도 설치한 Lighthouse 13.9에서 Chrome 159 WebMCP를 켜고 모의 데이터 빌드를 측정했다. 로컬 감사 스크립트 복사본의 Chrome 실행 옵션을 바꿨으며 저장소의 기본 실행 옵션과 의존성은 그대로다. 지원하지 않는 버전에서는 요약의 `agenticBrowsing`이 null이다.

| 경로             | 데스크톱 CLS 중앙값 | 모바일 CLS 중앙값 |
| ---------------- | ------------------: | ----------------: |
| /notices         |              0.0305 |            0.0499 |
| /notices/2210001 |              0.0320 |            0.0507 |

조합별 3회, 총 12회 모두 Agentic Browsing 점수는 1.0이었다. 접근성 트리, llms.txt와 도구 스키마 검증은 통과했다. ARD는 평가 비대상이고 등록 도구 목록은 정보성 항목이다. 과거 운영 페이지의 CLS 0.144가 해결됐다는 증거는 아니다.

## 실사용 후속: 목록 복귀와 비교 범위

`lawcast_return_to_results({ expectedViewId })`는 상세 화면의 기존 목록 링크와 읽기 위치 복구 경로를 재사용한다. 임의의 URL을 입력받지 않으며, 검색어·필터·digest 범위를 보존한 동일 출처의 목록으로 돌아온다. 작성 중인 입력이나 모달이 있으면 이동하지 않는다. 상세 문맥의 `resultsUrl`로 목적지를 확인할 수 있고, 완료 후 `lawcast_get_page_context`를 호출하면 목록 도구를 다시 발견할 수 있다. 등록 도구는 목록 5종, 상세 7종이며 전체 고유 도구는 10종이다.

비교 응답의 `fieldsTruncated`는 생략된 변경 필드가 있음을, `textTruncated`는 반환된 필드의 before/after 중 잘린 텍스트가 있음을 뜻한다. 상위 `truncated`는 두 값의 OR다. 잘린 비교 발췌만으로 실질적인 법률 내용 변경을 단정하지 말고, `fromRevision`·`toRevision`을 `lawcast_open_notice`로 각각 열어 `lawcast_read_notice(section: 'original')`의 `nextOffset`으로 원문을 확인한다.

실행 중인 개발 서버에서 Chrome 159의 외부 CDP 클라이언트로 `WebMCP.toolsAdded`의 식별자를 받아 `WebMCP.invokeTool`을 호출했다. 페이지 내부 실행 함수나 데이터 대역을 사용하지 않았으며, 총 14회 모두 Completed와 `status: ok`를 반환했다.

- 이전에 폴백됐던 “AI 에이전트가 개인정보를 대신 처리할 때 규제 특례를 주는 법안” 질문은 이제 폴백 없이 의미검색 20건을 반환했다. 1위는 기록 2223916이며, 의견수렴 중 필터를 추가하면 1건이었다.
- 상세·버전 비교에서 새 복귀 도구를 호출하자 검색 URL과 의미검색 모드를 보존한 목록으로 돌아왔고, 바로 다음 문맥·재검색 호출이 성공했다. 도구 수는 5→7→5였다.
- 비교 응답은 `fieldsTruncated: false`, `textTruncated: true`, `truncated: true`로 관찰됐다.
- “이용자 대신 여러 서비스에 접속하는 자동 비서의 정보 수집과 동의를 한시적으로 허용하는 법”이라는 다른 표현도 폴백 없이 의미검색 20건을 반환했으며 같은 법안은 3위였다. 유사도 순위가 정확한 법률 해석을 보장하지는 않는다.

이 실행의 로컬 증거는 `/private/tmp/lawcast-webmcp-improvements/native-usage.json`과 `semantic-results.png`다. 서버·검색엔진 설정은 변경하지 않았다. 상용 에이전트의 권한 요청·철회 UX 인증과는 별개다.
