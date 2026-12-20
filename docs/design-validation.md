# 디자인 검증

`npm run test:e2e:all`은 Node 단위 테스트, `npm run check:design`, 전체 Playwright 매트릭스를 순서대로 실행한다. 커밋 hook은 실행 전후 작업 파일과 index tree를 확인한다. CI는 `scripts/playwright-matrix.ts`의 같은 목록을 suite별로 병렬 실행하며, `Frontend required checks`는 모든 선행 작업의 성공을 요구한다. 저장소 main 보호 규칙에서 이 최종 check를 필수로 선택해야 서버 측 병합 차단이 적용된다.

## 고정된 검사 도구

디자인 CLI는 `vendor/lawcast-frontend-mcp-0.7.5.tgz`로 고정한 개발 의존성이다. frontend만 checkout한 CI에서도 같은 검사기와 검토 자료를 사용한다. 소유 소스는 별도 `frontend-mcp` 저장소이며, tarball은 그 배포 산출물이지 별도 구현이 아니다. 프로덕션 앱에서 정적 검사기를 import하지 않는다.

MCP 구현을 변경하면 소유 저장소에서 검사·패키징한 뒤 프론트엔드 의존성과 lockfile을 함께 갱신한다.

```sh
cd ../frontend-mcp
npm run build
npm test
npm pack --pack-destination ../frontend/vendor
cd ../frontend
npm install --save-dev ./vendor/lawcast-frontend-mcp-0.7.5.tgz
npm run check:design
```

새 배포 버전을 쓰면 tarball 경로도 바꾼다. MCP 구현이 변경된 기존 클라이언트 연결은 재시작한다. 현재 프론트엔드 조회에는 `LAWCAST_FRONTEND_ROOT`를 지정하며, 프론트엔드 소스나 버전 편집을 허용하기 위해 참고 스냅샷을 재생성하지 않는다. `snapshot` 명령은 별도로 검토하는 참고 자료 유지보수에만 사용한다.

## 기존 소스와 독립 검토

프로젝트 검사는 현재 `src` 아래의 모든 Svelte·CSS와 CSS 정의를 읽는다. 프로젝트 전체 해시나 버전의 동일성은 통과 조건이 아니다. `mechanicalPassed`, `legacyDebt`, `reviewTasks`, `reviewComplete`를 구분한다. 기존 기술부채가 있다는 사실과 새 오류가 없다는 사실은 화면·접근성 승인을 뜻하지 않는다.

`design-review-baseline.json`의 기존 Svelte 진단은 패키지에 고정된 원본 SHA·진단 digest와 인증되어야 한다. 재사용할 소스는 정규화된 구문 지문도 별도로 검토되어야 하며, 기존 진단별 발생 수 예산을 넘을 수 없다. 공유 CSS 부채도 선택자·조건·선언·중요도별 원본 예산에 한정한다. 새 오류와 section-divider 오류를 허용하기 위해 baseline이나 부채 목록을 재생성하지 않는다.

줄 이동·주석·서식과 달리 실제 스타일·표현식 변경은 검토 과제를 다시 연다. 변경을 독립 검토한 뒤에는 담당 검토 기록으로 정확한 소스 SHA·구문 지문·실행 근거와 한계를 남기고, 검사기 소유 저장소에서 해당 지문만 명시적으로 등록한다. 기존 승인 지문을 유지해야 하는 파일은 비어 있지 않은 중복 없는 SHA256 목록으로 관리한다. 다른 소스, 추가 진단, 임의의 프로젝트 로컬 예외는 승인되지 않는다. 이 작업의 기록은 vendored 패키지의 `docs/reviews/frontend-cursor-2026-12-12.md`에 포함된다.

법률안 메타데이터·포커스 보정의 독립 검토와 정확한 세 지문 등록은 [리치 결과 검토 기록](rich-results-review.md) 및 패키지의 `docs/reviews/frontend-rich-results-2026-12-16.md`에 기록했다. 기존 승인 지문과 진단 예산은 유지한다.

검사기의 증거 첨부는 파일 존재·형식·해시를 확인할 뿐이다. 에이전트의 `accepted` 결론이나 보고서의 `passed: true`는 검토 과제를 자동 승인하지 않는다. 검토된 정확한 대상의 별도 등록, 독립 산출물 확인, 전체 필수 게이트와 보호된 PR 검토를 유지한다.

## 필수 테스트

각 suite는 원래 Playwright 설정을 그대로 사용한다. 필수 reporter는 발견된 모든 case가 한 번씩 실제 성공했는지 검사한다. skip/fixme, 기대된 실패, retry 성공, 빈 실행은 성공으로 처리하지 않는다. 별도 fixture가 필요한 suite는 기본 설정에서 제외하고 담당 설정에서 실행한다. assertion을 삭제하거나 skip을 추가하여 통과시키지 않는다.

CI는 운영 서버·VPN·서비스 키 없이 로컬 HTTP fixture로 서버 통신을 검증한다. `backend-contract` suite는 인프로세스 UI mock을 끄고 별도 loopback backend를 실행하여 실제 SSR·API proxy 경로, 버전·상태·페이지네이션·상세 조회와 데스크톱·터치 화면을 검사한다. 운영 서버와 같은 assertion을 재사용하되 응답 fixture 표시를 확인하므로 이 결과를 실제 backend 연동 성공으로 보고하지 않는다.

로컬 커밋 hook의 전체 매트릭스는 이 fixture suite와 별도로 실제 `integration` suite도 실행한다. `PLAYWRIGHT_BACKEND_URL`은 `/api`를 포함한 실제 backend 주소이며 기본값은 `http://localhost:3001/api`이다. backend가 없거나 아카이브가 비어 있으면 로컬 커밋 게이트는 실패한다. CI는 같은 목록에서 운영 연동 suite 하나만 명시적으로 제외한다. skip이나 retry로 실패를 숨기지 않으며, 최종 필수 check는 모든 CI suite의 성공을 요구한다. suite별 결과는 `test-results/gate/`에 남는다.

## 클래스·커서와 수집 범위

소스 수집은 컴포넌트 위치와 관계없이 `src` 아래의 모든 Svelte·CSS를 포함하고 심볼릭 링크를 거부한다. `observedClasses`는 관찰 목록일 뿐 허용 목록이 아니다. 실제 CSS 정의, 컴포넌트 로컬 CSS 또는 근거를 가진 정책 hook만 클래스 이름을 허용한다. CSS 정의가 있다는 사실도 그 선언이나 실제 캐스케이드의 승인을 뜻하지 않는다.

마크업과 CSS `@apply`는 같은 Tailwind 검사기를 사용하며 v4 토큰 축약 문법도 확인한다. 활성 버튼의 pointer 기본값은 공통 CSS가 소유하고, 개별 컴포넌트에 같은 클래스를 반복하도록 요구하지 않는다. `get_cursor_audit`의 실제 브라우저 검사에서는 텍스트·아이콘 자식의 계산된 커서까지 확인하고, 비활성·로딩·inert 상태를 구분한다. 열린 메뉴·모달과 별도 오프라인 HTML은 해당 상태를 실제로 구성하여 검사한다.

정적 검사, 커서 검사나 일부 스크린샷만으로 전체 반응형·접근성·클릭 동작을 승인하지 않는다. 레이아웃 변경에는 고정 반응형 매트릭스와 전체 화면의 시각 검토를 실행하고, 실패하면 수정 후 전체 필수 게이트를 다시 실행한다.
