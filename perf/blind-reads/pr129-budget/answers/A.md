# Reader A — pr129-budget

## 1. What this change does

One file, `src/server.ts`, +176/−23. It turns `performHttpRequest` from a thin wrapper around `fetch` into
a small HTTP client for the `.http` file runner that the sandboxed renderer cannot run itself. Five pieces
of machinery arrive together.

Request bodies become three shapes instead of one. The new `requestBody()` returns a string for an inline
body, a `Buffer` for a `< ./file` body, and a hand-assembled `Buffer` for multipart parts, reading the bytes
through `readHttpAttachmentBytes()` in the new `./http-files.js` import. It returns `{ error }` instead of
throwing when there is no `root` (tests, browser review) or the file cannot be read, and the caller turns
that into `ok: false`.

Authentication arrives. `basicHeader()` for Basic, and for Digest a three-function set: `digestChallenge()`
parses `WWW-Authenticate`, `md5()` wraps `createHash("md5")`, and `digestHeader()` computes RFC 2617 with
the `qop="auth"` extension and `MD5-SESS`. The 401 is treated as part of the protocol, so a digest request
is sent twice from `performHttpRequest` once the nonce is in hand.

Redirects stop being `fetch`'s problem. `redirect: "manual"` plus `MAX_REDIRECTS = 5`, a `redirects: string[]`
trail, and the existing per-hop `httpUrl()` scheme check, so a 302 cannot walk the main process to a scheme
or host the reviewer never read in the file. The loop itself is below my budget.

Cookies and timeouts. A new exported type `HttpSendContext = { root?, userData? }` becomes an optional second
parameter of `performHttpRequest`, and when both fields are present (`jarred`) `headersFor()` fills in a
`Cookie` header from `cookieHeaderFor()` unless the file wrote one itself; `saveCookies` is imported and must
be called in the part I did not see. `DEFAULT_TIMEOUT_MS = 60_000` with `request.timeoutMs` overriding it,
fed to `AbortSignal.timeout()` inside the per-hop `send()`.

Alongside that, `readBodyCapped()` now reports `truncated` as well as bytes, and two response-side pieces are
declared: `MAX_BINARY_BYTES = 5 * 1024 * 1024` and `isTextualContentType()`, which decides text from binary
the way devtools does and treats a missing `Content-Type` as text.

For whoever merges it: the signature grew a second parameter with a default, so existing callers still
compile, and any caller that does not pass `context` silently gets no cookie jar and no file or multipart
bodies.

## 2. What might break

1. **The binary cap is declared and nothing reads it.** `src/server.ts`, `MAX_BINARY_BYTES` (line 20) and
   `isTextualContentType()` (line 69). The window's reading order says of `MAX_BINARY_BYTES` that nothing in
   this project calls it, and that is a project-wide answer, so the response-side half of this change looks
   unwired. What you would see: run a `.http` request against an image, a PDF or a zip endpoint and nothing
   stops at 5 MB. The only remaining cap is `MAX_RESPONSE_BYTES = 50 MB`, which becomes roughly 67 MB of
   base64 over IPC, and the comment on line 18 says exactly why that is not survivable. The response panel
   freezes or the renderer dies on a response the comment promises was capped.

2. **Every redirect hop re-sends the file's credentials and cookies to the new host.** `src/server.ts`,
   `headersFor()` (line 179) as called from `send()` (line 194) by the manual redirect loop. `headersFor`
   spreads `request.headers` and re-adds `Authorization` from `request.auth` for each target it is given, and
   the jar lookup is the only part that is per-target. `fetch`'s own redirect following strips `Authorization`
   across origins; this loop puts it back. What you would see: a `.http` file pointed at a URL that 302s
   elsewhere hands the reviewer's Basic password, or a `Cookie:` line they wrote for their own API, to the
   redirect target. The comment on lines 30 to 35 says loopback and private addresses stay reachable on
   purpose, so `http://127.0.0.1` and link-local addresses are valid hops for that leak.

3. **A Digest server that advertises anything before Digest is never retried.** `src/server.ts`,
   `digestChallenge()` (line 118), regex `/^\s*Digest\s+(.*)$/is`, reached from the `response.status === 401`
   branch at line 205. The challenge must begin with `Digest`. A server offering `Basic realm="x", Digest
   realm="x", nonce="y"` returns `undefined` and the retry never happens. Worse, two `WWW-Authenticate`
   headers come back from `headers.get()` joined with `", "`, so when Digest is first the field loop at
   line 121 parses both schemes into one record and `realm` can come from the wrong one, giving a wrong
   `ha1`. What you would see: a `.http` file with correct digest credentials showing a bare 401, with the
   response panel offering no reason, on exactly the servers that still offer Digest alongside Basic.

4. **The multipart boundary that frames the body is not the one the request declares.** `src/server.ts`,
   `requestBody()` line 83, `request.boundary || "kakapo-boundary"`. The framing boundary comes from the
   parsed request, while `Content-Type: multipart/form-data; boundary=...` rides through `headersFor()`
   untouched from `request.headers`. If the parser does not set `boundary` from the header it read, every
   multipart request goes out framed `--kakapo-boundary` and declared as something else. What you would see:
   multipart uploads that return 400, or 200 with every field empty, while the request looks right in the
   file. Nothing validates the boundary against the part contents either, so a part whose bytes contain the
   boundary line can forge parts nobody wrote.

5. **A GET with a body now sends no body, silently.** `src/server.ts` line 177, `const hasBody = body !==
   undefined && method !== "GET" && method !== "HEAD"`, replacing the removed line 67 which counted any
   non-empty string body. The gate is needed, `fetch` rejects a GET with a body, but it is silent. What you
   would see: a `GET /_search` style request with a query body returning the unfiltered result set and no
   warning that the body was dropped, where before the request failed loudly.

## 3. What I could not determine

- The last 36 changed lines, which are where most of my first risk lives. I never saw the redirect loop,
  where `MAX_REDIRECTS` and the `redirects` trail are spent, where `saveCookies()` is called, whether
  `isTextualContentType()` and `MAX_BINARY_BYTES` are read at all, or whether `readBodyCapped`'s new
  `truncated` flag reaches `HttpSendResult`. The window's usage claim is my only evidence for risk 1 and it
  is the claim I would most want to check by hand.
- `./http-files.js`. I do not know `readHttpAttachmentBytes`'s size cap (the comment on line 192 asserts
  request bodies are capped at 10 MB, and nothing in front of me establishes that, nor does it bound a
  multipart body of many parts), what "outside the review" means for path containment, whether
  `cookieHeaderFor` matches domain, path and `Secure` correctly, or whether `saveCookies` parses `Set-Cookie`
  from every hop or only the last.
- `./types.js`. Whether `HttpSendRequest.boundary` is actually populated by the `.http` parser, whether
  `auth` is parsed out of an `Authorization:` line in the file, and whether `timeoutMs` can arrive negative
  or as a string, which decides risk 4 and the real default timeout.
- Who calls `performHttpRequest`, and whether any caller passes `context.root` and `context.userData`.
  `jarred` needs both, so the cookie path and the file and multipart body paths may be dead for some
  callers, and I could not count callers for anything but the one symbol the reading order named.
- No test evidence at all. The window says there are no changed test names for this file, and I had no
  diagnostics, no type-check and no run, so I could not tell whether the `Uint8Array(body).buffer`
  conversion on line 193 compiles as the comment claims, nor exercise the digest arithmetic against a real
  server.
- A number I could not reconcile. The badge says `+176 −23`, which is 199 changed lines, while the README
  says 186 and the diff shows exactly one removed line. I do not know whether the other 22 removals are
  below my budget or counted differently, so I cannot tell what else this change deleted.
