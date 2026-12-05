# What kakapo shows for this change

Comparing: HEAD→Working tree

## Changed files, as the window lists them

- server.ts+176−23

## Where the window says to start reading (⌘5)

 1. src/server.ts — MAX_BINARY_BYTES
    MAX_BINARY_BYTES: nothing in this project calls it · no changed test names this file · 1 line removed with nothing put back

## The diff, as the window paints it — first 150 changed lines in the order above

A reader's half hour covers about 150 changed lines, and this change has 186.
What follows is the first 150 of them, taken in the order the ⌘5 section lists the files.


### src/server.ts

The window has more of this file below; your budget ran out here.

```
        │ 
+     1 │ import { createHash, randomBytes } from "node:crypto";
      2 │ import type { HttpSendRequest, HttpSendResult } from "./types.js";
      3 │ import { errorMessage } from "./util.js";
+     4 │ import { cookieHeaderFor, readHttpAttachmentBytes, saveCookies } from "./http-files.js";
      5 │ 
      6 │ // Performs an HTTP request on behalf of the sandboxed renderer (the .http file runner). The renderer cannot
      7 │ // reach the network itself, so the main process makes the call and hands back the whole response.
      8 │ //
      9 │ // This file used to also host `kakapo serve` — a local HTTP server that streamed the review to a browser,
     10 │ // with its own build/watch loop and JSON endpoints. Nothing has called it since the app became the only
     11 │ // front end; what is left is the one function the desktop app actually invokes.
     12 │ 
     13 │ const MAX_REDIRECTS = 5;
     14 │ // A response is handed to the renderer as one string. Fifty megabytes is already far past anything an .http
     15 │ // file is written to inspect, and past it the request is more likely to be pointed at a file server than an
     16 │ // API, so stop reading rather than buffering whatever arrives in main.
     17 │ const MAX_RESPONSE_BYTES = 50 * 1024 * 1024;
+    18 │ // A binary response crosses the IPC boundary base64-encoded (a third larger), and nothing in the response
+    19 │ // panel does more with it than report its size — so only a previewable amount is carried over.
+    20 │ const MAX_BINARY_BYTES = 5 * 1024 * 1024;
+    21 │ const DEFAULT_TIMEOUT_MS = 60_000; // IntelliJ's own default for both read and connection timeouts
+    22 │ 
+    23 │ /** Where the cookie jar lives and which repository it belongs to; absent in tests and the browser review. */
+    24 │ export type HttpSendContext = { root?: string; userData?: string };
     25 │ 
     26 │ /**
     27 │  * Only plain http(s) is a request the .http runner is for; anything else is a way to ask main to read
     28 │  * something that is not a web resource.
     29 │  *
     30 │  * NOTE this is checked per HOP, not once. The URL comes from a file in the reviewed repository, and
     31 │  * `redirect: "follow"` let a URL that looked like an ordinary public API hand main a 302 to somewhere it
     32 │  * would never have been asked to go — a different scheme, or an internal address the reviewer never saw.
     33 │  * Loopback and private addresses stay reachable on purpose (a .http file run against `localhost:3000` is
     34 │  * the feature), but the reviewer should be able to read the destination in the file they are running.
     35 │  */
     36 │ function httpUrl(value: string): URL | undefined {
     37 │   let url: URL;
     38 │   try { url = new URL(value); } catch { return undefined; }
     39 │   return url.protocol === "http:" || url.protocol === "https:" ? url : undefined;
     40 │ }
     41 │ 
~    42 │ async function readBodyCapped(response: Response): Promise<{ bytes: Buffer; truncated: boolean }> {
     43 │   const reader = response.body?.getReader();
~    44 │   if (!reader) return { bytes: Buffer.from(await response.arrayBuffer()), truncated: false };
     45 │   const chunks: Uint8Array[] = [];
     46 │   let total = 0;
+    47 │   let truncated = false;
     48 │   try {
     49 │     for (;;) {
     50 │       const { done, value } = await reader.read();
     51 │       if (done) break;
     52 │       if (!value) continue;
     53 │       total += value.byteLength;
     54 │       if (total > MAX_RESPONSE_BYTES) {
     55 │         chunks.push(value.subarray(0, value.byteLength - (total - MAX_RESPONSE_BYTES)));
+    56 │         truncated = true;
     57 │         await reader.cancel();
     58 │         break;
     59 │       }
     60 │       chunks.push(value);
     61 │     }
     62 │   } catch {
     63 │     // A truncated transfer still has whatever arrived; the status line above is the real answer.
     64 │   }
~    65 │   return { bytes: Buffer.concat(chunks.map((chunk) => Buffer.from(chunk))), truncated };
+    66 │ }
+    67 │ 
+    68 │ /** Whether a response body is text the panel can show, decided the way a browser's devtools does. */
+    69 │ function isTextualContentType(contentType: string): boolean {
+    70 │   if (!contentType) return true; // no type at all: an API that forgot the header, not a binary download
+    71 │   const mime = contentType.split(";")[0].trim().toLowerCase();
+    72 │   if (mime.startsWith("text/")) return true;
+    73 │   if (/^application\/(json|.*\+json|xml|.*\+xml|javascript|ecmascript|x-www-form-urlencoded|graphql|yaml|x-ndjson)$/.test(mime)) return true;
+    74 │   return false;
+    75 │ }
+    76 │ 
+    77 │ /**
+    78 │  * Assembles the request body. Three shapes arrive, and only the first is a plain string:
+    79 │  * an inline body, a `< ./file` body (bytes, read here), and multipart parts (bytes per part, read here).
+    80 │  */
+    81 │ function requestBody(request: HttpSendRequest, root: string | undefined): Buffer | string | undefined | { error: string } {
+    82 │   if (request.bodyParts?.length) {
+    83 │     const boundary = request.boundary || "kakapo-boundary";
+    84 │     const pieces: Buffer[] = [];
+    85 │     for (const part of request.bodyParts) {
+    86 │       const headerLines = Object.entries(part.headers || {}).map(([name, value]) => `${name}: ${value}`);
+    87 │       let content: Buffer;
+    88 │       if (typeof part.file === "string" && part.file) {
+    89 │         if (!root) return { error: "a multipart file part needs the desktop app" };
+    90 │         const bytes = readHttpAttachmentBytes(root, part.file);
+    91 │         if (!bytes) return { error: `cannot read ${part.file} — it is missing, too large, or outside the review` };
+    92 │         content = bytes;
+    93 │       } else {
+    94 │         content = Buffer.from(part.text ?? "", "utf8");
+    95 │       }
+    96 │       pieces.push(Buffer.from(`--${boundary}\r\n${headerLines.join("\r\n")}${headerLines.length ? "\r\n" : ""}\r\n`, "utf8"));
+    97 │       pieces.push(content);
+    98 │       pieces.push(Buffer.from("\r\n", "utf8"));
+    99 │     }
+   100 │     pieces.push(Buffer.from(`--${boundary}--\r\n`, "utf8"));
+   101 │     return Buffer.concat(pieces);
+   102 │   }
+   103 │   if (typeof request.bodyFile === "string" && request.bodyFile) {
+   104 │     if (!root) return { error: "an external request body needs the desktop app" };
+   105 │     const bytes = readHttpAttachmentBytes(root, request.bodyFile);
+   106 │     if (!bytes) return { error: `cannot read ${request.bodyFile} — it is missing, too large, or outside the review` };
+   107 │     return bytes;
+   108 │   }
+   109 │   return typeof request.body === "string" && request.body.length ? request.body : undefined;
+   110 │ }
+   111 │ 
+   112 │ function basicHeader(user: string, password: string): string {
+   113 │   return `Basic ${Buffer.from(`${user}:${password}`, "utf8").toString("base64")}`;
+   114 │ }
+   115 │ 
+   116 │ /** Parses `Digest realm="x", nonce="y", qop="auth"` into its fields. */
+   117 │ function digestChallenge(header: string): Record<string, string> | undefined {
+   118 │   const match = /^\s*Digest\s+(.*)$/is.exec(header || "");
+   119 │   if (!match) return undefined;
+   120 │   const fields: Record<string, string> = {};
+   121 │   for (const pair of match[1].match(/[a-zA-Z0-9_-]+\s*=\s*(?:"[^"]*"|[^,]*)/g) ?? []) {
+   122 │     const index = pair.indexOf("=");
+   123 │     fields[pair.slice(0, index).trim().toLowerCase()] = pair.slice(index + 1).trim().replace(/^"|"$/g, "");
+   124 │   }
+   125 │   return fields;
    126 │ }
    127 │ 
+   128 │ const md5 = (value: string): string => createHash("md5").update(value, "utf8").digest("hex");
+   129 │ 
+   130 │ /**
+   131 │  * RFC 2617 Digest, with the qop="auth" extension every server that still offers Digest actually uses.
+   132 │  * MD5 is not a choice here — it is what the scheme specifies, and the alternative is not supporting the
+   133 │  * `Authorization: Digest user pass` line IntelliJ's own .http files are written with.
+   134 │  */
+   135 │ function digestHeader(
+   136 │   challenge: Record<string, string>, method: string, url: URL, user: string, password: string,
+   137 │ ): string {
+   138 │   const uri = `${url.pathname}${url.search}`;
+   139 │   const realm = challenge.realm ?? "";
+   140 │   const nonce = challenge.nonce ?? "";
+   141 │   const algorithm = (challenge.algorithm ?? "MD5").toUpperCase();
+   142 │   const cnonce = randomBytes(8).toString("hex");
+   143 │   const nc = "00000001";
+   144 │   const qop = (challenge.qop ?? "").split(",").map((value) => value.trim()).includes("auth") ? "auth" : "";
+   145 │   let ha1 = md5(`${user}:${realm}:${password}`);
+   146 │   if (algorithm === "MD5-SESS") ha1 = md5(`${ha1}:${nonce}:${cnonce}`);
+   147 │   const ha2 = md5(`${method}:${uri}`);
+   148 │   const response = qop
+   149 │     ? md5(`${ha1}:${nonce}:${nc}:${cnonce}:${qop}:${ha2}`)
+   150 │     : md5(`${ha1}:${nonce}:${ha2}`);
+   151 │   const fields = [
+   152 │     `username="${user}"`, `realm="${realm}"`, `nonce="${nonce}"`, `uri="${uri}"`,
+   153 │     `algorithm=${algorithm}`, `response="${response}"`,
+   154 │   ];
+   155 │   if (challenge.opaque) fields.push(`opaque="${challenge.opaque}"`);
+   156 │   if (qop) fields.push(`qop=${qop}`, `nc=${nc}`, `cnonce="${cnonce}"`);
+   157 │   return `Digest ${fields.join(", ")}`;
+   158 │ }
+   159 │ 
+   160 │ export async function performHttpRequest(
~   161 │   request: HttpSendRequest, context: HttpSendContext = {},
+   162 │ ): Promise<HttpSendResult> {
    163 │   const startedAt = Date.now();
    164 │   const method = (request.method || "GET").toUpperCase();
    165 │   const done = (result: Omit<HttpSendResult, "durationMs">): HttpSendResult =>
    166 │     ({ ...result, durationMs: Date.now() - startedAt } as HttpSendResult);
    167 │ 
    168 │   let url = httpUrl(request.url);
    169 │   if (!url) return done({ ok: false, error: `unsupported URL scheme: ${request.url?.split(":")[0] || "(unparseable)"}` });
    170 │ 
+   171 │   const body = requestBody(request, context.root);
+   172 │   if (body && typeof body === "object" && !Buffer.isBuffer(body)) return done({ ok: false, error: body.error });
+   173 │ 
+   174 │   const jarred = Boolean(context.root && context.userData);
+   175 │   const redirects: string[] = [];
    176 │   try {
-    67 │     const hasBody = typeof request.body === "string" && request.body.length > 0
~   177 │     const hasBody = body !== undefined && method !== "GET" && method !== "HEAD";
+   178 │     const timeoutMs = Number(request.timeoutMs) > 0 ? Number(request.timeoutMs) : DEFAULT_TIMEOUT_MS;
+   179 │     const headersFor = (target: URL, extra?: Record<string, string>): Record<string, string> => {
+   180 │       const headers: Record<string, string> = { ...(request.headers ?? {}), ...(extra ?? {}) };
+   181 │       if (request.auth?.type === "basic") headers.Authorization = basicHeader(request.auth.user, request.auth.password);
+   182 │       // The jar fills in what the file did not say. A Cookie: line written in the .http file wins outright —
+   183 │       // it is the request the reviewer can read, and silently appending to it would change what they ran.
+   184 │       if (jarred && !Object.keys(headers).some((name) => name.toLowerCase() === "cookie")) {
+   185 │         const cookie = cookieHeaderFor(context.root as string, context.userData as string, target);
+   186 │         if (cookie) headers.Cookie = cookie;
+   187 │       }
+   188 │       return headers;
+   189 │     };
+   190 │     // A Buffer is a Uint8Array at runtime, but not a BodyInit to the type checker (its buffer is typed
+   191 │     // ArrayBufferLike, which may be a SharedArrayBuffer). Copying into a fresh ArrayBuffer is the honest
+   192 │     // conversion; request bodies are capped at 10 MB, so the copy is not worth a cast to work around.
+   193 │     const sendable = typeof body === "string" || body === undefined ? body : new Uint8Array(body).buffer;
+   194 │     const send = (target: URL, extra?: Record<string, string>): Promise<Response> => fetch(target.href, {
+   195 │       method,
+   196 │       headers: headersFor(target, extra),
+   197 │       body: hasBody ? sendable : undefined,
+   198 │       redirect: "manual", // every hop is re-checked below instead of being followed blind
+   199 │       signal: AbortSignal.timeout(timeoutMs),
+   200 │     });
+   201 │ 
~   202 │     let response = await send(url);
+   203 │     // Digest is a two-step scheme by design: the server has to hand out a nonce before a request can carry
+   204 │     // a valid Authorization header, so the 401 is part of the protocol rather than a failure.
+   205 │     if (response.status === 401 && request.auth?.type === "digest") {
+   206 │       const challenge = digestChallenge(response.headers.get("www-authenticate") ?? "");
+   207 │       if (challenge?.nonce) {
+   208 │         response = await send(url, {
+   209 │           Authorization: digestHeader(challenge, method, url, request.auth.user, request.auth.password),
+   210 │         });
+   211 │       }
```
