# pr129 — reader B

## 1. What this change does

`src/server.ts` holds one exported function, `performHttpRequest`, which the main process runs on behalf of
a sandboxed renderer that cannot reach the network itself (the `.http` file runner). Before this change it
did roughly what `curl` does with no flags: parse the URL, refuse anything that is not http(s), send a
string body if there is one, walk redirects manually up to five hops, read the body capped at 50 MB, and
hand back status, headers and body as one string.

This change turns that into something much closer to IntelliJ's HTTP client. Six things are added, and they
are independent of each other:

- **A context parameter.** `performHttpRequest(request, context: HttpSendContext = {})`, where the context is
  `{ root?, userData? }` — the reviewed repository and the app's user-data directory. It is optional, and
  everything that needs the filesystem is gated on it.
- **Bodies that are not strings.** A new `requestBody()` assembles three shapes: an inline string (as
  before), a `< ./file` body read through `readHttpAttachmentBytes(root, path)`, and `multipart` parts, each
  of which may itself be a file. It returns `Buffer | string | undefined`, or `{ error }` which the caller
  turns into a failed result. Both file paths refuse to work without `context.root`.
- **Auth.** Basic (`basicHeader`) is injected into every send. Digest is a real two-step implementation:
  `digestChallenge()` parses `WWW-Authenticate`, `digestHeader()` does RFC 2617 with the `qop="auth"`
  extension and `MD5-SESS`, and on a 401 the request is replayed once with the computed header.
- **A cookie jar.** When both `root` and `userData` are present (`jarred`), `cookieHeaderFor()` fills in a
  `Cookie` header the file did not write — a `Cookie:` line in the file wins outright — and `saveCookies()`
  persists the response's `Set-Cookie`. `request.noCookieJar` opts out.
- **Timeouts.** `request.timeoutMs` or a 60 s default, as a fresh `AbortSignal.timeout` per hop, with the
  catch block re-labelling timeout/abort errors.
- **A richer result.** `readBodyCapped` now returns bytes plus a `truncated` flag instead of a string.
  `isTextualContentType()` decides, devtools-style, whether the body is text; text comes back as `body`,
  binary as `bodyBase64` capped at 5 MB, and the result also carries `bytes`, `cookies` and the list of
  `redirects` actually followed. `request.noRedirect` stops the hop loop.

The redirect loop was restructured on the way through: the first `send` now happens before the loop (because
the Digest retry has to sit between them), and each iteration reads `location` off the response it already
has and sends the next hop at the bottom. I walked the arithmetic by hand — both the old and the new shape
allow the initial request plus five hops and fail the sixth — so the restructure is not a count change.

To merge it: this is a feature-for-feature port of an HTTP client into a function that used to be a thin
`fetch` wrapper, and its correctness mostly depends on three imports from `./http-files.js` that are not in
this change and on a caller that is not in this change.

## 2. What might break

1. **The context parameter is optional, so a caller that was not updated turns this entire change off
   silently.** `performHttpRequest(request, context: HttpSendContext = {})` (line 160) with `jarred =
   Boolean(context.root && context.userData)` (line 174) and the `if (!root)` branches in `requestBody`
   (lines 89 and 104). The default `= {}` means no compiler error anywhere. What you would see: in the
   desktop app, a request with a `< ./payload.json` body fails with the error *"an external request body
   needs the desktop app"*, multipart file parts fail the same way, and cookies are never kept between
   requests — while the tests, which never had a context, pass exactly as designed. Every feature in this
   diff that touches the filesystem hangs on an edit I cannot see.

2. **Basic credentials are synthesised fresh for every hop, including a redirect to another host.**
   `headersFor(target, extra)` (lines 179–189) sets `headers.Authorization = basicHeader(...)` with no
   reference to `target`, and it is called from `send(next)` at line 223. The cookie jar in the same function
   *is* scoped per target (`cookieHeaderFor(..., target)`), so the asymmetry looks unintended rather than
   chosen. What you would see: a `.http` file with Basic auth against an endpoint that 302s to a CDN or an
   SSO host delivers the base64 `user:password` to that host — visible in its access log, and now visible in
   the `redirects` array this change returns to the panel. The method and body are re-sent to the new host
   too (no 303→GET), which was already true of the old loop but now carries credentials with it.

3. **`Set-Cookie` on a redirect response is thrown away, so the commonest login shape never fills the jar.**
   The hop loop (lines 213–224) reads only `location` off each intermediate response; `getSetCookie()` is
   called once, at line 228, on the final `response` only. What you would see: the first request in a `.http`
   file posts a login form, the server answers `302 + Set-Cookie: session=…`, and the panel shows an empty
   `cookies` list for it; the next request in the file is unauthenticated, and the reviewer concludes the
   jar is broken rather than that one hop is missing. Same hole swallows the Digest 401's cookies.

4. **A binary response over 5 MB comes back with neither `body` nor `bodyBase64`.** The spread at lines
   243–245: the non-textual arm is `bytes.byteLength <= MAX_BINARY_BYTES ? { bodyBase64: … } : {}`, and `{}`
   adds nothing. The textual path at least appends *"… response truncated at 50 MB"*; this path says nothing
   at all, and `bytes` is the only trace left. What you would see: request a 6 MB PDF or image and the
   response pane is empty with no explanation — or throws, if anything in the renderer reads `result.body`
   without checking, which I cannot see from here.

5. **Digest gives up without a word when the server offers more than one scheme.** `digestChallenge`
   (line 118) anchors on `/^\s*Digest\s+(.*)$/is`, but `response.headers.get("www-authenticate")` joins
   multiple challenge headers with `", "`, so a server answering `Basic realm="x"` and `Digest realm="y"` —
   or one header listing both — produces a string starting with `Basic`, the anchor fails, `challenge` is
   `undefined`, and the `if (challenge?.nonce)` guard at line 207 skips the retry. What you would see: the
   request returns a bare 401 and the panel gives no hint that the credentials in the file were never tried.

## 3. What I could not determine

- **Whether the caller was updated to pass `{ root, userData }`.** This is the single thing I most wanted
  and the material has no caller counts and no find-usages. It decides whether risk 1 is real or impossible,
  and the default `= {}` means the compiler cannot answer it either.
- **What the three new imports from `./http-files.js` actually do.** Specifically: whether
  `readHttpAttachmentBytes` really confines a path to the review root (the error string at lines 91 and 106
  *claims* "outside the review", but a claim in an error message is not a check), what its size cap is (the
  comment at lines 190–192 asserts request bodies are capped at 10 MB and no constant in this file says so),
  and whether `saveCookies` returns the same shape as the raw `getSetCookie()` strings it stands in for —
  the `cookies` field at line 229 is one of two different types depending on `jarred`, which would mean the
  panel renders cookies differently in the app than in a test.
- **Whether `HttpSendResult` declares `bytes`, `cookies`, `redirects`, `bodyBase64` and an optional `body`.**
  `done()` ends in `as HttpSendResult` (line 166), which would hide the mismatch, and `./types.js` is not
  shown. For the same reason I cannot tell whether `noRedirect`, `noCookieJar`, `timeoutMs`, `auth`,
  `bodyParts`, `boundary` and `bodyFile` exist on `HttpSendRequest` or are fields this change invented ahead
  of the `.http` parser that would have to produce them — no parser is in this change.
- **Whether anything reads `result.body` unconditionally.** That is the difference between risk 4 being a
  blank pane and a crash, and it also decides whether the appended `"… response truncated at 50 MB"` line
  ends up inside JSON a reviewer then tries to parse.
- **Who sets `request.boundary`, and whether the request's own `Content-Type` is guaranteed to name the same
  boundary.** Nothing here sets a Content-Type for the multipart body it assembles, so the
  `|| "kakapo-boundary"` fallback at line 83 is either dead code or a body no server can parse. I could not
  tell which, and the answer is in a file that is not here.
- **Whether any test exercises Digest.** There are no test results and no run of anything. `digestHeader`'s
  MD5 arithmetic is the kind of code that is either exactly right or always-401, and reading it is not the
  same as seeing it authenticate against a server.
- **What the base revision's behaviour was for `timeoutMs`.** The timeout used is
  `Number(request.timeoutMs) > 0 ? Number(…) : DEFAULT` (line 178) but the message reports
  `request.timeoutMs || DEFAULT` (line 252), so the two readers of the same fact disagree for `0`, a
  negative, or a non-numeric string. Whether any of those values can reach here is a question about the
  parser I cannot see, which is why it is in this field and not in the ranked list.
- **Whether leaving the 401 and each 302 body unconsumed matters in this runtime.** Only the final response
  is read; the others are neither drained nor cancelled. The old loop had the same shape, so it is not new,
  but I had no way to run anything and find out.
