# Reader A — pr129

**1. What this change does.**

`src/server.ts` holds the one function the desktop app calls to perform an HTTP request for the sandboxed
`.http` file runner: the renderer cannot reach the network, so main does the call and hands the whole
response back over IPC. This change turns that function from "fetch a URL with a string body" into something
closer to a real `.http` client, roughly what IntelliJ's own runner does.

Five things are added. (a) A second parameter, `context: HttpSendContext = {}` (`{ root?, userData? }`),
which is what makes the file-reading and cookie-jar features possible; absent, the function degrades to
roughly its old behaviour. (b) Request-body assembly moves out into `requestBody`, which now handles three
shapes instead of one: an inline string, a `< ./file` body, and multipart `bodyParts` whose per-part content
may itself be a file. File bytes are read through `readHttpAttachmentBytes(root, path)` and failures come
back as `{ error }`, which the caller turns into `ok: false`. (c) Authentication: `basicHeader` for
`auth.type === "basic"`, and a full RFC 2617 Digest implementation (`digestChallenge`, `digestHeader`, MD5,
`qop="auth"`, `MD5-SESS`) wired as a deliberate 401-then-retry round trip. (d) A cookie jar: when both
`root` and `userData` are present, `cookieHeaderFor` fills in a `Cookie` header the file did not write (a
file-written one wins), and `saveCookies` persists the response's `Set-Cookie`; `noCookieJar` opts out. (e)
Response handling: `readBodyCapped` now returns `{ bytes, truncated }` instead of a string, so the result
can carry a byte count, a truncation note, and — via `isTextualContentType` — either a decoded `body` or, up
to `MAX_BINARY_BYTES` (5 MB), a `bodyBase64`. Alongside that: a 60 s default timeout via
`AbortSignal.timeout` with a friendlier timeout message, a `noRedirect` switch, and a `redirects[]` chain
reported on both success and failure.

The per-hop `httpUrl` scheme check and `redirect: "manual"` are kept; the shape of the redirect loop changes
(the request now happens once before the loop and once per hop at the bottom of it, instead of at the top),
which is why the `if (!response)` guard could go. The hop budget is unchanged at six requests / five
redirects. New imports: `node:crypto` and three helpers from `./http-files.js`.

**2. What might break.**

1. **Cookies set on a redirect hop are lost.** In `performHttpRequest`, the `for (let hop = 0; hop <=
   MAX_REDIRECTS; ...)` loop does `response = await send(next)` and overwrites the previous response without
   ever reading its `Set-Cookie`; `saveCookies(...)` is called once, after the loop, with only the final
   response. The same hole swallows the pre-retry 401's cookies in the digest branch. The commonest auth
   flow there is — `POST /login` → `302` with `Set-Cookie: session=…` → `GET /home` — therefore (i) sends
   the second hop with no session cookie, because the next hop's `Cookie` comes from `cookieHeaderFor`
   reading a jar that was never written, and (ii) stores nothing. What you would see: run the login request,
   it reports `ok: true` and a logged-out page, the `cookies` field is empty, and every later request in the
   file is unauthenticated — with no error anywhere to explain it.
2. **A response body that dies mid-transfer is reported as a complete success.** `readBodyCapped`'s
   `catch {}` swallows the reader error and leaves `truncated` at `false` (it is set only on the
   `MAX_RESPONSE_BYTES` path). Since the per-`send` `AbortSignal.timeout` is still armed while the body is
   being read after the loop, a slow or large download aborts into that catch, and `performHttpRequest`
   returns `ok: true`, status 200, a body cut off mid-JSON, no `… response truncated` note, and a `bytes`
   count that silently disagrees with `Content-Length`. What you would see: a reviewer debugging a truncated
   payload with nothing to tell them it was the client.
3. **Basic/Digest credentials are replayed to the redirect target.** `headersFor(target, extra)` rebuilds
   `Authorization` from `request.auth` on every call, and the hop loop calls `send(next)` for any host the
   `Location` names. The `httpUrl` doc comment says the per-hop check exists so that a 302 cannot send main
   somewhere the reviewer never saw; the header it carries got no such treatment — only the jar is
   target-scoped (`cookieHeaderFor(..., target)`). What you would see: a `.http` file pointed at a public API
   with a Basic line, the API 302s (or is compromised into 302ing) to another origin, and the user's
   credentials are in that server's log. The visible symptom, if benign, is a confusing 401 from a host the
   file never named.
4. **Multipart bodies are assembled with no boundary agreement and no escaping.** `requestBody` takes
   `request.boundary || "kakapo-boundary"` and writes delimiters from it, but nothing in this file sets or
   checks a `Content-Type: multipart/form-data; boundary=…` — `headersFor` only forwards `request.headers`
   and adds auth/cookies. If the file's own `Content-Type` carries a different boundary, or none, the server
   sees an unparseable body. Separately, `part.headers` values and `part.text` are concatenated raw, so a
   part containing the boundary string, or a header value containing CRLF, forges part boundaries and
   headers. What you would see: a multipart upload that returns 400 "no multipart boundary" or
   "unexpected end of form", or a server receiving parts nobody wrote.
5. **Textual responses rendered as binary by `isTextualContentType`.** The `application/*` whitelist is a
   closed alternation, so `application/x-yaml`, `application/csv`, `application/x-javascript` and most
   vendor subtypes that are not `+json`/`+xml` fall through to `false`, and a non-textual body over 5 MB
   spreads `{}` — neither `body` nor `bodyBase64`. What you would see: a response panel showing a status, a
   byte count and no content at all for something you can read in a browser.

**3. What you could not determine.**

- Whether `HttpSendResult` in `./types.js` actually declares `bytes`, `cookies`, `redirects` and
  `bodyBase64`. `done()` casts with `as HttpSendResult`, so a field the type does not have would not be
  caught here, and I have no diagnostics and no go-to-declaration.
- Whether anything reads those new fields — specifically what the response panel shows when both `body` and
  `bodyBase64` are absent (risk 5), and whether some existing reader of `body` now gets `undefined` for a
  binary response it used to get mojibake for.
- Whether every caller of `performHttpRequest` was updated to pass `context`. The `= {}` default makes
  omission compile silently, and the cost of omitting it is not an error but a quiet loss of the jar plus
  "needs the desktop app" failures for file bodies. No caller counts, no usages.
- What `readHttpAttachmentBytes`, `cookieHeaderFor` and `saveCookies` actually enforce: whether the
  comment's claim that "request bodies are capped at 10 MB" is true (inline `request.body` is certainly not
  capped here), what "outside the review" means for path containment, and whether the jar honours domain,
  path, `Secure` and expiry or just stores by host. `./http-files.js` is not in this material.
- Where `request.boundary`, `bodyParts`, `bodyFile`, `auth`, `timeoutMs`, `noRedirect` and `noCookieJar`
  come from, and in particular whether the `.http` parser emits the matching `Content-Type` boundary (risk
  4) or expects this file to add it.
- The Node/Electron version, which decides whether `Headers.getSetCookie` exists. The
  `typeof … === "function"` guard turns its absence into a jar that silently never records anything.
- Whether the timeout is meant to be per hop or per request. As written each `send` gets a fresh
  `AbortSignal.timeout(timeoutMs)`, so a five-hop chain can take six times the stated limit, and the error
  text echoes the unvalidated `request.timeoutMs` rather than the clamped value (a `timeoutMs` of `-5`
  reports "timed out after -5 ms" after 60 s).
- Whether any test exercises digest, multipart, the jar or the truncation path. No test results, no run of
  anything, and no history to tell me whether these lines are a first attempt or a second.
