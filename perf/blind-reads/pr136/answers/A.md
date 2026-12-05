# pr136 — reader A

## 1. 이 변경이 하는 일

큰 파일을 소스 뷰로 열 때 모든 줄을 한 번에 DOM 으로 만드는 대신, 캐럿 주변 한 창만 먼저 그리고 나머지는 뒤이어 채운다. 목적은 정의를 따라간 뒤 리뷰어가 기다리는 시간이다(주석이 실측을 인용한다: 30k 줄 목적지 782ms 중 언어 서버는 62ms, 나머지가 DOM 만들기).

기계는 `src/viewer/11-render-http.js` 의 `renderSourceTable` 안에서 세 조각으로 갈린다.

- 줄 → 「시각 행」 변환을 `rowStarts` 배열 하나로 먼저 뽑는다. 접힌 fold 는 한 행을 차지하고, 이후 모든 창 인덱스와 spacer 높이가 이 단위로 센다. 예전에 `rows[]` 에 밀어 넣던 HTML 생성은 `rowHtml(index)` 로, 범위 생성은 `build(fromRow, toRow)` 로 옮겼다 — 생성 코드 자체는 그대로 옮겨졌고 `continue`/`index = fold.end` 로 하던 전진만 `rowStarts` 가 대신한다.
- 검색어가 있거나 시각 행이 2000 미만이면 예전처럼 한 방에 전부 그리고 끝낸다(`sourceFill = undefined`). 그보다 크면 캐럿이 있는 행을 이진 탐색으로 찾아 그 주변 400 행만 그리고, 앞뒤 빈 구간에는 `<tr class="source-spacer">` 를 `행수 × (sourceRowHeight() || 18)` px 높이로 넣는다. 그리고 모듈 전역 `sourceFill = { path, rowStarts, build }` 를 세우고 `scheduleSourceFill()` 을 부른다.
- `scheduleSourceFill` 은 16ms `setTimeout`(rAF 가 아니다 — 주석이 로드 중 렌더에서 rAF 가 jsdom 에서 발화하지 않았다고 적어 둔다)으로 한 틱에 spacer 하나를 2000 행씩 `expandSourceSpacer` 로 실제 행으로 바꾸고, spacer 가 남아 있으면 다시 자기를 예약한다. 다 끝나면 `sourceRowsCompleted(path)` 가 `renderSourceComments` / `refreshSourceBlamePaint` / `refreshSourceDiagnostics` 를 다시 돌린다 — 처음에는 창만 있었으니 장식을 다시 입히는 것이다. `expandSourceSpacer` 는 앞쪽 spacer 는 끝에서, 뒤쪽 spacer 는 시작에서 채워 화면에 이미 있는 행 옆에서만 자라게 해 뷰포트를 안 움직인다.
- 아직 안 만들어진 행이 필요한 쪽을 위해 `flushSourceRows()` 가 남은 전부를 동기로 끝낸다. 이 변경에서 그걸 실제로 부르는 곳은 `src/viewer/17-file-find.js` 의 `sourceFindRow` 한 군데뿐이다(+1 줄).

또 두 가지를 번들 슬라이스 위험으로 다룬다: 한계값은 모듈 상수가 아니라 호이스팅되는 함수 `sourceProgressiveLimits()` 로, `sourceFill`/`sourceFillTimer` 는 초기화식 없이 `var` 로 선언한다. 둘 다 주석이 이유를 적어 뒀다(로드 중 렌더가 선언보다 먼저 돈다).

머지하는 사람에게 한 줄로: 렌더 함수가 「문자열을 만들어 돌려주는 순수 함수」에서 「전역 상태를 세우고 타이머를 깨우는 함수」로 바뀌었다. 성능 이득은 분명하고, 위험은 전부 「DOM 에 아직 없는 행」을 모르는 다른 읽는 쪽에 있다.

## 2. 깨질 수 있는 곳

1. **`flushSourceRows()` 를 배우지 못한 나머지 읽는 쪽** — `11-render-http.js` 가 세운 계약(주석 780~782 줄: 「행이 필요한 쪽은 먼저 flushSourceRows() 를 부른다」)인데, 이 변경이 실제로 고친 호출자는 `17-file-find.js` 의 `sourceFindRow` 하나다. `#source-body` 에서 `.source-row[data-line-index]` 로 행을 찾는 다른 코드는 창 밖 400 행 바깥을 조용히 못 찾는다. 보이는 모습: 큰 파일에서 ⌘A·복사가 창에 그려진 400 행만 가져온다, 방향키로 창 경계를 넘으면 캐럿이 멈추거나 튄다, 특정 줄로 가는 점프(정의로 가기 목적지, 스택 트레이스 줄, 코멘트로 복귀)가 아무 일도 안 한다, `.changed-line` 을 DOM 에서 세는 변경 간 이동이 「변경 없음」이라고 답한다. 같은 함수 안 `scheduleSourceReveal` 도 주석이 같은 높이 가정을 공유한다고 적어 두었으니 스크롤 계산 쪽도 여기에 든다.

2. **반환된 HTML 이 16ms 안에 `#source-body` 에 들어가 있어야 하고, 그게 같은 파일이어야 한다 — 둘 다 검사하지 않는다.** `renderSourceTable` 은 `sourceFill` 을 세우고 `scheduleSourceFill()` 까지 부른 뒤에 문자열만 돌려준다. 타이머가 깨서 `#source-body` 에 spacer 가 없으면(호출자가 나중 틱에 넣거나, 다른 엘리먼트/떼어 놓은 노드에 넣거나, 미리보기·peek 같은 두 번째 표를 같은 함수로 그렸으면) `sourceFill = undefined` 로 채우기를 영구히 버린다. 그러면 `flushSourceRows` 도 `!sourceFill` 로 즉시 돌아가 그 파일은 영영 첫 창 상태로 남고, spacer 자리는 빈 띠로 남는다. 반대 방향도 `expandSourceSpacer` 가 `sourceFill.path` 를 화면의 `openPath` 와 대조하지 않아 막는 것이 없다: 보이는 모습은 파일 중간에 다른 파일의 줄과 줄 번호가 한 덩어리 박히는 것이다.

3. **`sourceRowsCompleted` 가 장식 셋을 두 번 돌린다** (`renderSourceComments()`, `refreshSourceBlamePaint(path)`, `refreshSourceDiagnostics(path)`). 창만 있을 때 한 번, 다 채워진 뒤 또 한 번이다. 세 함수 중 하나라도 덧붙이는 식(기존 것을 지우지 않는)이면 중복이 남는다. 보이는 모습: 같은 리뷰 코멘트 카드가 두 장, blame 거터 셀이 겹쳐 그려짐, 같은 진단 밑줄이 두 겹. 셋 다 `try{}catch(e){}` 로 삼켜서 터져도 조용하다 — 큰 파일에서만, 파일을 연 지 몇백 ms 뒤에만 나타난다.

4. **spacer 높이의 고정 행 높이 가정** — `renderSourceTable` 의 `const rowPx = sourceRowHeight() || 18` 과 `expandSourceSpacer` 의 같은 식. `sourceRowHeight()` 가 그려진 행을 재는 함수라면 첫 렌더 시점엔 아직 행이 없어 0 을 돌려주고 18 로 떨어진다. 실제 행 높이가 18 이 아니면(폰트·줌·테마, 또는 `1–30` 처럼 범위 라벨이 든 fold 행, 또는 긴 줄이 줄바꿈되는 경우) 문서 전체 높이가 틀린다. 보이는 모습: 큰 파일을 연 직후 스크롤바 길이가 눈에 띄게 변하고 스크롤 위치가 미끄러진다. 같은 가정으로 스크롤을 계산하는 `scheduleSourceReveal` 은 엉뚱한 줄로 데려간다.

5. **채우는 쪽에 예외 방어가 없고 flush 는 조용히 포기한다** — `scheduleSourceFill` 의 타이머와 `flushSourceRows` 모두 `sourceFill.build(...)` 를 감싸지 않는다. 한 덩어리에서 `highlightLine` 이 던지면 타이머는 이미 `sourceFillTimer = undefined` 로 비운 뒤라 아무도 다시 예약하지 않고, 파일은 반쯤 그려진 채로 멈추며 장식 재실행도 안 온다. 예전 한 방 렌더라면 렌더 시점에 바로 터져 보였다. `flushSourceRows` 의 `guard++ < 500` 도 같은 성질이다: 한도에 걸리면 spacer 를 남긴 채 `sourceFill` 을 비워 버려, `sourceFindRow` 는 파일에 분명히 있는 문자열에 「없음」이라고 답한다.

## 3. 알 수 없었던 것

- **`.source-row` / `data-line-index` 를 DOM 에서 읽는 다른 곳이 어디인가.** 1번 위험의 전부가 이것인데, 자료에 호출자 수·사용처 찾기·심볼 인덱스가 없다(`absent.md`). 캐럿 이동, ⌘A·복사, fold 토글, 정의로 가기 목적지 강조, 선택 확장, 스택 트레이스 줄 해석 중 어느 것이 `flushSourceRows` 없이 창 밖 행을 찾는지 확인할 방법이 없었다.
- **`renderSourceTable` 의 호출자가 몇이고, 반환 문자열을 언제·어디에 넣는가.** 같은 파일 767 줄에서 다른 표(`renderHttpTable`)가 `body.innerHTML = ...` 로 동기 삽입되는 것만 봤다. 소스 표도 모든 경로에서 같은 틱에 `#source-body` 로 들어가는지, peek·미리보기처럼 두 번째로 이 함수를 쓰는 곳이 있는지 모른다.
- **`viewerCursor` 가 이 렌더보다 먼저 설정되는가.** 창이 캐럿 주변으로 가는 것이 변경의 핵심 이득인데, 정의를 따라가는 흐름에서 `viewerCursor.path` 가 새 파일로 바뀐 뒤에 렌더가 도는지 확인 못 했다. 늦으면 `cursorRow = 0` 이 되어 파일 머리를 그리고 목적지는 spacer 안에 있다.
- **`sourceRowHeight()` 가 무엇을 재고 0 을 돌려줄 수 있는가**, 그리고 소스 행이 줄바꿈되는지(`white-space` 설정). CSS 도 측정도 이 자료에 없다.
- **`renderSourceComments` / `refreshSourceBlamePaint` / `refreshSourceDiagnostics` 가 멱등한가.** 3번 위험이 이것 하나에 달려 있는데 세 함수의 본문이 없다.
- **`sourceFindRow` 가 읽는 `row.dataset.lineEnd` 를 누가 쓰는가.** 이 렌더러가 내놓는 것은 imports fold 의 `data-fold-end` 뿐이라, 그 분기가 소스 뷰에서 죽은 길인지 다른 렌더러가 채우는지 가릴 수 없었다.
- **임계값의 근거가 지금도 맞는가.** `minRows: 2000`, `windowRows: 400`, `chunkRows: 2000`, 16ms 는 주석이 인용한 실측(1k 줄 74ms, 30k 줄 782ms)에서 왔지만 base 측정이고, 이 새 경로를 실제로 돌린 수치는 자료에 없다. 테스트 결과도 진단도 없다.
- **`sourceFill` / `sourceFillTimer` 를 다른 슬라이스가 읽거나 쓰는가**, 그리고 한 렌더러에 소스 뷰가 둘 이상 있을 수 있는가. 전역 하나로 모든 것을 관리하는 설계라 이 답이 2번 위험의 크기를 정한다.
- **`markupBlockLanguages(lines)` 와 `sourceFoldRanges(file)` 는 창만 그려도 파일 전체를 훑는다.** 이 둘이 큰 파일 비용의 얼마인지 몰라, 창 렌더가 실제로 얼마나 빨라졌는지 이 자료만으로는 말할 수 없다.
