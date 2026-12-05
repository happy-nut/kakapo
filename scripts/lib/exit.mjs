// Exiting a script without losing the end of what it said.
//
// `process.exit()` does not flush. A write larger than the pipe's own buffer cannot be handed to the kernel
// in one go, so the remainder waits in node's queue, and exiting throws that queue away. The cut lands at
// exactly one pipe buffer — 65,536 bytes — and it is deterministic, not a race. To a terminal or a file the
// same write is synchronous and nothing is lost, so this only ever bites something reading the output:
// a shell capture, a CI log, a parent process.
//
// The case this exists for is real and was paid for: `reading-protocol.mjs measure-one` hands a case's
// measurements to its lane runner as one JSON string, and the parent read it back as "unterminated string
// at position 65513", which looked like the review page failing.
//
// It is narrower than it sounds, and the limit is worth knowing before blaming it for something.
// A `console.log` loop loses nothing: each line is small enough for the kernel to take whole while the
// reader drains, and 632 KB of them arrives intact every time. A truncated table at the end of a report is
// much more likely to be a `head -n` upstream closing the pipe than this.
//
// `test/script-exit.test.mjs` holds it: the drain is measured against a bare exit on the same payload, the
// bare one is asserted to cut at the buffer exactly, and every other `process.exit` under `scripts/` is
// either routed through here or named there with the reason it need not be.
export async function exitAfterFlush(code = 0) {
  for (const stream of [process.stdout, process.stderr]) {
    // An empty write's callback runs after everything queued before it, so this waits for the real output
    // rather than for itself.
    await new Promise((done) => { stream.write("", done); });
  }
  process.exit(code);
}
