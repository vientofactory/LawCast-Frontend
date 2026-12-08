# 디자인 검증

`npm run test:e2e:all`은 Node 단위 테스트, `npm run check:design`, 전체 Playwright 매트릭스를 순서대로 실행한다. 커밋 hook은 실행 전후 작업 파일과 index tree를 확인한다. CI는 `scripts/playwright-matrix.ts`의 같은 목록을 suite별로 병렬 실행하며, `Frontend required checks`는 모든 선행 작업의 성공을 요구한다. 저장소 main 보호 규칙에서 이 최종 check를 필수로 선택해야 서버 측 병합 차단이 적용된다.

## 고정된 검사 도구

디자인 CLI는 `vendor/lawcast-frontend-mcp-0.3.12.tgz`로 고정한 개발 의존성이다. frontend만 checkout한 CI에서도 같은 코드와 스냅샷을 사용한다. 소유 소스는 별도 `frontend-mcp` 저장소이며, 이 파일은 생성된 배포 산출물이지 별도 구현이 아니다. 런타임 의존성이 아니며 프로덕션 앱에서 import하지 않는다.

MCP 소스나 frontend 참조 소스를 바꾸면 MCP에서 다음을 실행하고 패키지 및 lockfile 변경을 함께 검토한다.

```sh
npm run build
npm run snapshot -- ../frontend
npm test
npm pack --pack-destination ../frontend/vendor
cd ../frontend
npm install
npm run check:design
```

패키지 버전이 바뀌면 `package.json`의 로컬 tarball 경로도 바꾼다. 설치 후에도 소스가 이전 내용으로 남지 않도록 새 버전의 tarball을 사용한다. MCP 클라이언트 연결은 새 빌드 후 재시작한다.

## 기존 소스와 수동 검토

`design-review-baseline.json`은 도입 당시 기존 소스의 정적 finding 목록이다. 기존 컴포넌트에는 공통 모달 구현 등의 의도적 예외와 미해결 정적 finding이 있어서, 이 목록은 화면이나 접근성의 승인을 뜻하지 않는다. 소스 SHA-256, 전체 finding 목록, 이유, 근거가 모두 일치하는 **변경 없는 기존 파일**만 허용한다. 파일·finding 변경, 근거 누락, 사용하지 않는 예외, 오래된 스냅샷은 게이트를 실패시킨다. 새 정적 오류를 승인하기 위해 baseline을 일괄 재생성하지 않는다.

변경 파일의 오류는 수정한다. `review` 항목은 브라우저/접근성/상태별 확인을 수행하고 그 소스 해시 및 finding과 연결된 구체적인 근거를 baseline에 기록하여 코드 리뷰를 받는다. 기존 오류 예외가 있는 파일을 변경한다면 해당 오류를 해결하거나, 공통 컴포넌트 구현처럼 필요한 예외의 소유 범위와 이유를 별도로 검토한다. 스냅샷 해시는 파일 추가·삭제·내용 변경을 검사하고, frontend 버전도 별도로 비교한다.

## 필수 테스트

각 suite는 원래 Playwright 설정을 그대로 사용한다. 필수 reporter는 발견된 모든 case가 한 번씩 실제 성공했는지 검사한다. skip/fixme, 기대된 실패, retry 성공, 빈 실행은 성공으로 처리하지 않는다. 별도 fixture가 필요한 suite는 기본 설정에서 제외하고 담당 설정에서 실행한다. assertion을 삭제하거나 skip을 추가하여 통과시키지 않는다.

CI는 운영 서버·VPN·서비스 키 없이 로컬 HTTP fixture로 서버 통신을 검증한다. `backend-contract` suite는 인프로세스 UI mock을 끄고 별도 loopback backend를 실행하여 실제 SSR·API proxy 경로, 버전·상태·페이지네이션·상세 조회와 데스크톱·터치 화면을 검사한다. 운영 서버와 같은 assertion을 재사용하되 응답 fixture 표시를 확인하므로 이 결과를 실제 backend 연동 성공으로 보고하지 않는다.

로컬 커밋 hook의 전체 매트릭스는 이 fixture suite와 별도로 실제 `integration` suite도 실행한다. `PLAYWRIGHT_BACKEND_URL`은 `/api`를 포함한 실제 backend 주소이며 기본값은 `http://localhost:3001/api`이다. backend가 없거나 아카이브가 비어 있으면 로컬 커밋 게이트는 실패한다. CI는 같은 목록에서 운영 연동 suite 하나만 명시적으로 제외한다. skip이나 retry로 실패를 숨기지 않으며, 최종 필수 check는 모든 CI suite의 성공을 요구한다. suite별 결과는 `test-results/gate/`에 남는다.

## 클래스 승인과 수집 범위

스냅샷은 `src` 아래의 모든 Svelte·CSS 파일을 수집한다. 컴포넌트를 `src/lib/components` 밖에 두거나 그 파일을 route에서 import해도 검사와 최신성 확인에서 빠지지 않는다. 심볼릭 링크는 거부하며, 같은 CSS 파일을 중복 수집하지 않는다.

`observedClasses`는 관찰 목록일 뿐 승인 목록이 아니다. `lc-*` 이름은 CSS 정의, 해당 컴포넌트의 로컬 CSS 또는 패키지 `design/policy.json`의 명시적인 `classHooks`에 있어야 한다. 기존의 스타일 없는 marker와 다른 컴포넌트가 정의한 전역 styling hook은 이유와 근거를 적어 별도로 관리한다. hook의 이유나 근거가 비어 있으면 승인으로 취급하지 않는다. 후보 소스에서 발견했다는 이유만으로 hook을 등록하지 않으며, 스냅샷을 갱신해도 미정의 클래스는 계속 실패해야 한다.

## 구분선과 전체 화면 검토

열린 섹션은 위쪽 구분선 하나만 소유한다. 아래쪽 선과 다음 섹션의 위쪽 선을 함께 두는 정적 오류는 baseline으로 승인되지 않는다. 네 면이 닫힌 패널·입력·표의 외곽선은 구분선과 구별한다. 반응형·조건부 CSS나 해석이 불확실한 경계는 브라우저 검토 대상으로 남긴다.

MCP의 `get_layout_audit`는 브라우저에서 실행할 검사 함수를 반환한다. 실제 브라우저를 조작하거나 스크린샷을 승인하는 도구는 아니다. Playwright는 같은 함수를 `lawcast-frontend-mcp/layout-audit`에서 가져오므로 MCP와 CI가 서로 다른 중복 검사 로직을 쓰지 않는다. 개발용 테스트에서만 import하며 프로덕션 앱에는 포함하지 않는다.

폰트·비동기 콘텐츠와 지연 렌더링이 안정된 뒤 검사하고, 라이트·다크와 휴대전화·태블릿·컴퓨터 전체 스크린샷을 확인한다. 빈 간격이64px보다 넓다는 이유로 중복 선을 허용하지 않는다. 선의 두께·색상·정렬과 여백의 균형, 선택적 영역의 표시 상태도 검토하고 수정 후 다시 촬영한다. DOM 검사 통과는 시각적 자연스러움이나 가상 요소·대비의 최종 승인이 아니다.

## 반응형 검사와 승인 예외

`get_responsive_audit`가 안내하는 `auditResponsiveLayout`을 Playwright에서 실행한다. 검사기는 화면 너비320~1920px, 640·768·1024·1280px 경계 전후, 가로 방향, 두 테마, 320·768·1440px의 루트 글자 크기200%를 포함한40개 조합을 전부 실행한다. 일부 조합만 통과해도 반응형 검증 완료로 취급하지 않는다. 실제 모바일 장치나 브라우저 확대·OS 글자 크기·터치 입력을 대신하는 검사는 아니다.

검사기는 지정한 URL을 매번 다시 열고 전체 페이지 PNG와 해시, `report.json`을 테스트 출력 폴더에 저장한다. 지연 렌더링 영역은 스크롤 후 `content-visibility:auto` 최적화만 해제하여 전체 내용을 검사한다. 숨겨진 상태를 표시하거나 레이아웃 오류를 감추지 않는다. 모달·메뉴 등 일시적 상태는 reload로 초기화되므로 별도 상태 fixture에서 검증한다. 실제 태블릿·휴대전화·컴퓨터 스크린샷을 검토하고, 오류를 고친 뒤 다시 실행한다.

정적 검사의 `pass`는 제출한 텍스트에만 적용된다. 응답은 소스SHA256과 `validationStatus:static-only`, `completeSourceVerified:false`를 반환한다. 빈 입력과 주석만 있는 입력은 실패한다. 전체 파일 누락 여부는 프로젝트CLI에서 검사한다.

프로젝트 baseline은 이제 MCP의 `design/review-allowances.json`에 별도로 고정된 파일·소스 해시·finding과도 일치해야 한다. 후보 소스에 맞춰 로컬 baseline과 snapshot만 다시 생성해 새 오류나 검토 항목을 승인하는 방식은 실패한다. 고정 예외 목록의 변경은 담당자의 별도 명시적 검토와 근거가 필요하며, 검사 통과를 위해 자동 생성하지 않는다. 저장소와 검사기 자체를 수정할 권한까지 가진 실행자의 정직성을 도구 하나로 보증하지는 않는다. 보호된CI와 독립적인 산출물 검토를 유지한다.
