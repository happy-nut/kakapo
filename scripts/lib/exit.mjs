// Exiting a script without losing the end of what it said.
//
// `process.exit()` does not flush. When stdout is a pipe — which is what a shell capture, a CI log and an
// agent's tool call all are — node's writes are asynchronous, and whatever is still queued when the process
// goes away is simply gone. To a terminal or a file the same writes are synchronous, so a script that prints
// a report and exits looks fine every time a human runs it and truncates every time something reads it.
//
// That is not a hypothetical: `reading-protocol.mjs report --wide true` came back through a pipe ending
// mid-word in the middle of its drift listing, with exit code 0 and no table at all, and read like the
// measurement having stopped early. The table is the whole output of that script.
//
// `test/script-exit.test.mjs` holds this: the drain is measured against a bare exit on the same payload,
// and every other `process.exit` under `scripts/` is either routed through here or named there with the
// reason it does not need to be.
export async function exitAfterFlush(code = 0) {
  for (const stream of [process.stdout, process.stderr]) {
    // An empty write's callback runs after everything queued before it, so this waits for the real output
    // rather than for itself.
    await new Promise((done) => { stream.write("", done); });
  }
  process.exit(code);
}
