# Reader B — pr129-budget

## 1. What this change does

It turns the main process's single `.http`-runner function into something much closer to a full HTTP
client, entirely inside the one file that already owned that function (`src/server.ts`, +176/−23, and the
window lists no other changed file).

The machinery, in the order the diff presents it:

- **A context parameter.** `performHttpRequest(request, context: HttpSendContext = {})`, with the new
  exported `HttpSendContext = { root?: string; userData?: string }` documented as "absent in tests and the
  browser review". The `= {}` default means every existing caller still compiles and silently takes the
  degraded path.
- **Request bodies that are not strings.** A new `requestBody()` assembles three shapes: an inline string
  (what the old code did), a `< ./file` body read as bytes through `readHttpAttachmentBytes(root, file)`
  from a newly imported `./http-files.js`, and multipart, framed by hand with CRLF and
  `request.boundary || "kakapo-boundary"`. Both file-backed shapes return `{ error }` when `root` is
  missing, so the call fails with "needs the desktop app" rather than sending something different from
  what the file says. A Buffer body is copied into a fresh `ArrayBuffer` before `fetch`, with a comment
  explaining that a cast would be the dishonest alternative.
- **Authentication.** Basic via `basicHeader`, and Digest via `digestChallenge` (parses the
  `WWW-Authenticate` fields), `digestHeader` (RFC 2617 with `qop="auth"`, MD5 and MD5-SESS, over a new
  `md5` helper), and a send path that treats a 401 on a digest request as part of the protocol and retries
  once with the computed header.
- **A cookie jar.** When both `root` and `userData` are present (`jarred`), `headersFor` fills a `Cookie`
  line per request target from `cookieHeaderFor` — but never over a `Cookie` line the `.http` file wrote
  itself, which the comment defends as keeping the request readable. `saveCookies` is imported; its call
  is past my budget.
- **A timeout.** `DEFAULT_TIMEOUT_MS = 60_000` (annotated as IntelliJ's own default), overridable per
  request, applied with `AbortSignal.timeout`.
- **Redirects by hand.** `redirect: "manual"` plus a `redirects: string[]` trail, and the existing
  `httpUrl` scheme check is re-documented as per-hop with an explicit threat model (a 302 from a
  file-supplied URL to another scheme or an internal address). The hop loop itself is below my budget.
- **Two new size notions for the response.** `readBodyCapped` now returns `truncated` alongside the bytes,
  and there is a new `MAX_BINARY_BYTES = 5 * 1024 * 1024` plus `isTextualContentType()` to decide whether
  a body goes over IPC as text or base64.

For whoever merges it: it is one file and almost purely additive, the only removed line I was shown is the
old `hasBody` test, and the window's own reading order opens with the sentence worth reading twice —
`MAX_BINARY_BYTES` has no caller in the project.

## 2. What might break

1. **The binary cap is declared and never applied.** `src/server.ts`, `const MAX_BINARY_BYTES = 5 * 1024 *
   1024` (new line 20): the ⌘5 reason says "nothing in this project calls it", and no use of it appears in
   the 150 lines I was given, while its own comment claims "only a previewable amount is carried over".
   What someone would see: run an `.http` request that returns a large binary (an image, a zip, a PDF
   export) and the renderer gets the whole thing base64-encoded instead of 5 MB — up to the
   `MAX_RESPONSE_BYTES` 50 MB cap, so roughly 67 MB of string across the IPC boundary. The symptom is the
   response panel hanging or the window dying on a request that reports nothing worse than a 200, for a
   panel that by its own comment only shows the size.
2. **Digest advertises the server's algorithm but always hashes MD5.** `src/server.ts`, `digestHeader`:
   `algorithm` is taken from the challenge (`(challenge.algorithm ?? "MD5").toUpperCase()`) and echoed into
   the header as `algorithm=${algorithm}`, but the only branch is `MD5-SESS` and `ha1`/`ha2`/`response`
   all come from the hardcoded `md5` helper. Against an RFC 7616 server offering `SHA-256`, the request
   claims SHA-256 and carries an MD5 digest. What someone would see: a digest `.http` file that works in
   IntelliJ or curl comes back 401 here, twice, with no explanation — and because the retry happens only
   once, the panel shows a bare 401 as if the credentials were wrong. The surrounding comment asserting
   "MD5 is not a choice here" is exactly the claim the code's own `algorithm` echo contradicts.
3. **Multipart content is concatenated into the framing without being checked against it.**
   `src/server.ts`, `requestBody`, the `request.bodyParts?.length` branch: the boundary is
   `request.boundary || "kakapo-boundary"`, part header names and values are interpolated straight into
   `${name}: ${value}` joined by CRLF, and part text and file bytes are pushed between delimiters with
   nothing verifying that they do not themselves contain `--<boundary>` or a CRLF. Both the boundary and
   the part contents come from a file in the reviewed repository. What someone would see: either a part
   whose content ends the body early, so the server receives fewer or extra parts than the file declares
   and reports a parse error or saves a truncated upload; or, in the ordinary case, a `Content-Type:
   multipart/form-data` header written in the file whose `boundary=` does not match the default
   `kakapo-boundary` the code fell back to, which the server answers with a 400 "no multipart boundary"
   for a file that uploads fine from IntelliJ.
4. **Redirect hops re-send headers the file wrote, to whatever host the Location names.**
   `src/server.ts`, `headersFor(target, extra)`: it rebuilds from `{ ...request.headers, ...extra }` for
   every target and re-applies `basicHeader` whenever `request.auth.type === "basic"`, and it is called
   per target by `send(target, extra)` — which exists only because redirects are now followed manually
   (`redirects: string[]`, `redirect: "manual"`). Only the scheme is documented as re-checked per hop, not
   the host. What someone would see: a request to an API that 302s elsewhere delivers the Basic
   `Authorization` header, and any `Cookie` line in the file, to the redirect target; nothing in the panel
   says so except the redirect trail. I could not see the hop loop, so it may strip them there.
5. **A body is now dropped for GET and HEAD, and a dropped transfer still reads as complete.**
   `src/server.ts`, inside `performHttpRequest`: the removed line computed `hasBody` from the body alone,
   the new one is `body !== undefined && method !== "GET" && method !== "HEAD"`. Separately,
   `readBodyCapped`'s `catch {}` returns the chunks that arrived with `truncated` still `false`, since
   `truncated` is set only on the size-cap path. What someone would see: a GET-with-body `.http` request
   (the Elasticsearch `_search` pattern) silently sends no body and comes back with an unfiltered or 400
   answer, with nothing indicating the body was discarded; and a connection that dies mid-body is
   presented as a successful 200 with a short body and no truncation marker.

## 3. What you could not determine

- **Whether the three new response-side pieces are wired up at all.** `MAX_BINARY_BYTES`,
  `isTextualContentType` and the new `truncated` flag are all declared in what I was shown and used in
  none of it. The response-assembly code is in the 36 changed lines past my budget. The ⌘5 reason told me
  `MAX_BINARY_BYTES` has no caller, which is the single most load-bearing fact in my answer, and I could
  not confirm it myself or see what the assembly does instead.
- **Essentially all of the deletions.** The file is −23 and I was shown exactly one removed line. For a
  change this additive, the deletions are where a regression would live, and I saw 1 of 23.
- **The redirect loop.** Whether it bounds hops by the existing `MAX_REDIRECTS = 5` and what it reports on
  overflow, whether it re-checks the host and not only the scheme, whether it strips `Authorization` and
  `Cookie` across origins, whether it downgrades a POST to GET on 303, and where `saveCookies` is called —
  in particular whether `Set-Cookie` from an intermediate hop is persisted to the jar.
- **The contract of `readHttpAttachmentBytes`.** The comments assert a 10 MB request-body cap and that
  paths outside the review are refused; both live in `http-files.js`, which is not in this change and not
  shown. I also cannot tell whether an empty file returns `undefined` (an error the reviewer sees) or a
  zero-length Buffer (a silently empty body).
- **Who calls `performHttpRequest`, and whether they were updated.** `context` defaults to `{}`, so every
  existing call site still type-checks while getting no jar, no file bodies and no multipart. Since
  `src/server.ts` is the only changed file, either the IPC handler already passed something compatible or
  the feature is reachable from nowhere — and I have no caller list, no go-to-usages, and no caller count
  for anything but the symbol the reading order named.
- **Whether `HttpSendRequest` already has the fields this code reads.** `bodyParts`, `boundary`,
  `bodyFile`, `timeoutMs` and `auth` are all read off `request`, and `types.js` is not in the change list.
  So the `.http` parser that fills them must predate this — which means I cannot check the one thing risk
  3 turns on: whether the parser keeps `request.boundary` in sync with the `Content-Type` header it saw.
- **Any machine's opinion.** No compiler or language-server output, so I cannot tell whether
  `request.auth?.type === "basic"` narrows well enough to read `.user` and `.password`, nor whether the
  `requestBody` union (`Buffer | string | undefined | { error: string }`) is discriminated correctly
  everywhere it is consumed rather than only at the one site I was shown.
- **Tests, and intent.** The reading order says "no changed test names this file": 176 added lines of
  multipart framing, Digest arithmetic and cookie merging arrive with no test change anywhere in this
  change. And with no commit message or PR text I cannot tell whether the GET/HEAD body exclusion in risk
  5 is a deliberate accommodation of `fetch`, which rejects a body on GET, or an accident — the code says
  nothing either way, while every other decision in the diff is commented.
