# Reader B — pr161

## 1. 이 변경이 하는 일

새 파일 `src/review-bodies.ts` 를 만들어, 「이미 만들어진 리뷰를 읽는 쪽」을 「리뷰를 만드는 쪽」에서 떼어낸다. 파일 머리 주석(6~9줄)이 이유를 직접 밝힌다. 메인 프로세스가 `reviewBodyCount` 를 부르고 watch 서명을 해시하려고 `review-workspace.ts` 를 import 했고, 그것이 `buildDiffReview` 를 거쳐 diff2html 과 highlight.js 까지 끌고 와서, 빌드 워커만 쓸모가 있는 100ms 짜리 파싱을 앱이 콜드 스타트마다 물었다. 새 파일에는 메인이 필요한 것만 둔다. 의도는 "Main imports this file; the worker imports both".

새 파일이 담는 기계는 두 덩어리다.

첫째, 리뷰 본문의 저장 형식이다. 모든 diff 본문을 `dirname(target)/bodies.diff` 한 파일에 빌드 순서로 이어 붙이고, diff 하나마다 `[start, length]` 쌍을 평평한 `offsets` 배열에 쌓는다(`writeReviewBodies`). 읽기는 `openSync` + `readSync` 로 그 구간만 떠 오고 아무것도 들고 있지 않는다(`readReviewBody`). 컨텍스트 펼치기처럼 전부가 필요한 한 호출자를 위해 파일을 통째로 읽고 문자열을 바로 버리는 길(`allReviewBodies`)과, 개수만 필요한 쪽을 위한 `offsets.length / 2`(`reviewBodyCount`)가 따로 있다.

둘째, watch tick 용 값싼 변경 탐지기 `reviewDiffSignature` 다. 통합 diff 를 만들지 않는 것이 핵심이다. 주석(90~97줄)이 1,352 파일 비교에서 `git diff` 가 메인 스레드를 15초 막고 106MB 디코딩에 1.6초, 해싱에 4초를 더 썼다고 적는다. 대신 `git diff --no-ext-diff --find-renames --relative --raw --abbrev=40` 로 경로당 한 줄의 blob 해시와 상태만 받는다. `--raw` 는 아직 해시되지 않은 unstaged 수정에 all-zeros 를 찍어 내용이 바뀌어도 줄이 안 움직이므로, raw 가 이름 댄 경로를 `statSync` 해서 `path\0size\0mtime` 을 따로 붙인다(105~117줄). untracked 는 blob 이 없으니 `ls-files --others` 로 같은 모양을 만들어 붙이되 A→B 비교일 때는 뺀다. 마지막에 base, upstream revision, staged/worktree, raw, touched, untracked 를 차례로 sha1 에 먹인다.

반대로 `src/diff.ts` 는 5줄을 잃는다. `sourceContentCache` 의 진단용 export 인 `sourceContentCacheStats()` 와 "the budget is observable rather than a claim in a comment" 라던 그 주석이다. 이것이 왜 같은 변경에 들어 있는지는 이 재료가 설명하지 않는다.

머지하는 사람에게 할 말 하나. 이 변경은 파일이 둘뿐이다. `review-workspace.ts` 도, app-main 도, 어떤 import 하는 쪽도 이 변경에 없다. 즉 새 모듈을 **쓰는** 코드가 이 변경 안에 한 줄도 없다.

## 2. 깨질 수 있는 것

1. **배선이 이 변경에 없다.** `screen/files.md` 가 세는 파일은 둘이고, 새 모듈을 import 하는 수정도 `review-workspace.ts` 에서 같은 심볼을 지우는 수정도 들어 있지 않다. 그런데 머리 주석은 `reviewBodyCount` 와 watch 서명이 이미 `review-workspace.ts` 쪽에 있어서 메인이 비싸게 물고 있었다고 말한다. 그러면 이 변경 뒤 상태는 같은 `bodies.diff` 형식과 같은 서명 알고리즘이 두 곳에 있고 아무도 새 쪽을 안 보는 것이다. 보이는 증상은, 노린 콜드 스타트 100ms 가 전혀 줄지 않고(메인이 여전히 옛 경로를 import 하니까), 나중에 한쪽 서명만 고쳐서 watch 가 빌드와 다른 답을 하는 것이다. 완전히 죽은 모듈이면 증상이 아예 없어서 더 나쁘다. 이득이 0인데 0인 줄 아무도 모른다.

2. **`readReviewBody` 가 조용히 쓰레기를 돌려준다.** `src/review-bodies.ts` 의 `readReviewBody`, 53~55줄. `Buffer.allocUnsafe(length)` 로 초기화 안 된 버퍼를 잡고 `readSync(fd, buffer, 0, length, start)` 의 **반환값을 안 본다**. 그리고 `reviewBodiesFile` 이 주는 이름은 디렉터리당 고정된 `bodies.diff` 다. 다음 빌드가 같은 자리에 더 짧은 파일을 쓰면, 옛 `offsets` 를 쥔 쪽의 읽기는 예외를 던지지 않고 짧게 읽히며, 모자란 뒤쪽은 힙에 남아 있던 바이트가 그대로 UTF-8 로 해석된다. 57줄 주석은 "the build that wrote it has been replaced" 를 catch 가 받는다고 보지만, catch 는 파일이 **없어진** 경우만 받는다. 덮여 쓰인 경우는 통과한다. 보이는 증상은 재빌드나 워크스페이스 전환 직후 어떤 파일의 hunk 에 다른 파일의 diff 조각이나 깨진 글자가 섞여 나오는 것이고, 간헐적이라 재현이 안 된다.

3. **비ASCII 경로를 가진 수정에 watch 가 안 깬다.** `reviewDiffSignature` 의 `touched` 계산, 109~117줄. `--raw` 는 `core.quotePath` 기본값 때문에 ASCII 가 아닌 경로를 `"\355\225\234..."` 같은 C 이스케이프로 따옴표에 싸서 찍고, 이 코드에는 `-z` 도 `-c core.quotePath=false` 도 없다. 그러면 `statSync(join(root, path))` 가 실패해 그 경로는 항상 `path\0gone` 으로 떨어진다. 하필 unstaged 수정은 raw 줄의 blob 이 all-zeros 라 움직이지 않으니, 서명을 움직일 유일한 입력이 사라진다. 이것이 105~108줄 주석이 막겠다고 선언한 바로 그 결함이다. 보이는 증상은 한글 이름 파일(또는 경로에 탭·개행이 든 파일)을 고쳐도 창에 변경이 안 올라오고, 강제로 다시 열어야 보이는 것이다. 영문 이름 파일로만 시험하면 통과한다.

4. **`sourceContentCacheStats` 를 읽던 곳이 남아 있을 수 있다.** `src/diff.ts`, 30줄 자리에서 지워진 export. 이 변경에는 그 호출자를 고치는 수정이 없다. 보이는 증상은 이름을 그대로 가리키는 빌드/타입 에러이거나, 벤치·진단 패널·테스트가 `undefined` 를 읽는 것이다. 그리고 지워진 주석이 주장했듯 64MB 예산이 다시 관측 불가가 되니, 다음에 캐시가 샐 때 재 볼 방법이 없다.

5. **`root` 정규화가 한 줄에서만 빠졌다.** `reviewDiffSignature` 89줄은 `git(options.root, ["rev-parse", reviewUpstream])` 로 **생** `options.root` 를 쓰고, 98줄부터는 `canonicalWorkspaceRoot(options.root ?? process.cwd())` 를 쓴다. 같은 함수 안에서 두 경로가 다르다. 98줄에 `??` 를 쓴 것 자체가 root 가 비어 올 수 있다고 본다는 뜻인데, 89줄에는 그 보호가 없다. 보이는 증상은 upstream 추적이 설정된 심볼릭 링크·worktree·서브디렉터리 경로에서 서명이 엉뚱한 리비전을 먹거나 watch tick 이 던져 버리고, 그 창이 그 뒤로 변경을 알아채지 못하는 것이다.

## 3. 알 수 없었던 것

- `review-workspace.ts` 가 아직 같은 심볼(`ReviewWorkspaceOptions`, `reviewBodyCount`, `reviewDiffSignature` 등)을 선언하고 있는지. 이것이 옮긴 것인지 베낀 것인지가 1번 위험의 전부인데, 그 파일은 이 변경에 아예 없고 find usages 가 없다.
- `src/review-bodies.ts` 를 import 하는 쪽이 있는지. 이 변경 안에는 없고, 바깥은 찾을 수 없다.
- `sourceContentCacheStats` 를 부르던 곳이 있었는지, 있었다면 몇 군데인지. 호출자 수도 진단도 테스트 결과도 없다.
- `git()` 의 계약. 첫 인자를 cwd 로 쓰는지, 실패하면 던지는지 빈 문자열을 주는지, 내부에서 `-c core.quotePath=false` 를 붙이는지. 3번과 5번 위험이 전부 여기 걸려 있는데 `./git.js` 는 재료에 없다.
- `canonicalWorkspaceRoot` 가 무엇을 바꾸는지. 보통은 `options.root` 와 같은 값이어서 5번이 이론에 그치는지를 가를 수 있다.
- `target` 이 빌드마다 고유한 디렉터리인지, 아니면 워크스페이스당 한 자리인지. 이것이 2번의 stale 읽기가 실제로 닿을 수 있는지를 정한다. `reviewBodiesFile` 의 호출자를 볼 수 없다.
- `readReviewBody` 가 돌려주는 `""` 를 호출자가 「빈 diff」로 읽는지 「나중에 다시 물어라」로 읽는지. 57줄 주석은 후자를 전제하는데 확인할 수 없다.
- 주석에 적힌 숫자들(100ms 파싱, 15s diff, 1.6s 디코딩, 4s 해싱)의 근거. 벤치 출력도 실행 결과도 없어서 산문으로만 있다.
- `bodies.diff` 형식이나 서명 문자열을 고정하는 테스트가 있는지. 테스트 파일은 이 변경에 없고 스위트도 못 돌린다.
- 이 변경의 base 리비전, 브랜치, 커밋 메시지, PR 설명. 특히 `src/diff.ts` 의 export 삭제가 같은 변경에 들어온 이유를 설명할 수 있는 유일한 자료다.
