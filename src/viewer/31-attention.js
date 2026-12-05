// What the reader actually looked at.
//
// Nothing in this window can say which of a change's lines a reader has had on screen, so nothing can
// answer "what have I not seen yet" — not as a feature, and not as a measurement either. This slice is the
// measurement. It is off until something calls `attentionStart()`; there is no setting, no badge and no
// cost while it is off, because whether a reader should be shown any of this is a question the numbers it
// produces are supposed to decide.
//
// Three things about this window decide the shape:
//
// - The diff lays out ONE file at a time. `showOnlyFile` marks the rest `df-inactive`, and their rows have
//   no rectangles at all. So the DOM can only ever answer "what is in the viewport right now", and the
//   record of what has been seen has to outlive the file being swapped out from under it.
// - The denominator is therefore not the DOM either. `changeSetData()` — the island the reading order reads
//   — holds every changed line of every file in the review, including files nobody has opened, which is
//   exactly the set "what have I not seen" is asked about.
// - A hunk is a run of consecutive changed lines in that set, so hunks exist for unopened files too. The
//   DOM's own `data-review-hunk-index` cannot name them, which is why this counts runs instead.

var attention = null;

function attentionScroller() {
  return document.getElementById('diff2html-container');
}

function attentionShownWrapper() {
  var scroller = attentionScroller();
  if (!scroller) return null;
  var wrappers = Array.prototype.slice.call(scroller.querySelectorAll('.d2h-file-wrapper'));
  for (var i = 0; i < wrappers.length; i++) {
    if (!wrappers[i].classList.contains('df-inactive') && wrappers[i].getClientRects().length) return wrappers[i];
  }
  return null;
}

// Every changed line of the review, per file, from the one island that already holds them.
function attentionChangedLines() {
  var changeSet = changeSetData();
  var out = {};
  ['added', 'deleted'].forEach(function (side) {
    Object.keys(changeSet[side] || {}).forEach(function (path) {
      if (!out[path]) out[path] = {};
      (changeSet[side][path] || []).forEach(function (line) { out[path][line] = true; });
    });
  });
  Object.keys(out).forEach(function (path) {
    out[path] = Object.keys(out[path]).map(Number).sort(function (a, b) { return a - b; });
  });
  return out;
}

// A hunk is a run of consecutive changed lines. A gap of a single line is still the same run, because a
// modified line pair leaves one unchanged line between two changed ones more often than it means the
// reader has moved on to another part of the file.
function attentionRuns(lines) {
  var runs = [];
  var open = null;
  for (var i = 0; i < lines.length; i++) {
    if (open && lines[i] - open.lastLine <= 2) { open.lastLine = lines[i]; open.lines.push(lines[i]); continue; }
    open = { firstLine: lines[i], lastLine: lines[i], lines: [lines[i]] };
    runs.push(open);
  }
  return runs;
}

function attentionCodeCell(row) {
  return row ? row.querySelector('td:not(.d2h-code-side-linenumber):not(.d2h-code-linenumber)') : null;
}

// A row's kind, read the way the overview stripe reads it: both sides by index, because the new side alone
// cannot tell a modification from an addition. `19-diff-stripe.js` owns that reasoning; this asks the same
// question of the same markup and keeps the same answer.
function attentionRowChanged(newRow, oldRow) {
  var newCell = attentionCodeCell(newRow);
  var oldCell = attentionCodeCell(oldRow);
  if ((newCell && newCell.classList.contains('d2h-change')) || (oldCell && oldCell.classList.contains('d2h-change'))) return true;
  if (newCell && newCell.classList.contains('d2h-ins')) return true;
  if (oldCell && oldCell.classList.contains('d2h-del')) return true;
  return false;
}

// Where the changed rows of the file now on screen sit, in the scroller's own coordinates. One layout pass,
// cached until the layout generation changes.
function attentionIndex() {
  var scroller = attentionScroller();
  var wrapper = attentionShownWrapper();
  if (!scroller || !wrapper) return { path: '', rows: [] };
  var path = diffWrapperPathKey(wrapper);
  var pairs = diffSideRowPairs(wrapper);
  if (!pairs) return { path: path, rows: [] };
  var origin = scroller.getBoundingClientRect().top - scroller.scrollTop;
  var rows = [];
  var count = Math.max(pairs.oldRows.length, pairs.newRows.length);
  for (var i = 0; i < count; i++) {
    var newRow = pairs.newRows[i] || null;
    var oldRow = pairs.oldRows[i] || null;
    if (!attentionRowChanged(newRow, oldRow)) continue;
    var anchor = newRow || oldRow;
    var line = diffLineNumber(newRow);
    if (line === null) line = diffLineNumber(oldRow);
    if (line === null) continue;
    var rect = anchor.getBoundingClientRect();
    rows.push({ key: path + ':' + line, line: line, top: rect.top - origin, bottom: rect.bottom - origin });
  }
  rows.sort(function (a, b) { return a.top - b.top; });
  return { path: path, rows: rows };
}

// The two functions that decide anything take their numbers as arguments, so that they can be checked
// where nothing lays out: jsdom gives every rectangle a height of zero, which makes every geometric
// assertion about this slice pass for the wrong reason.
function attentionMark(rows, viewTop, viewBottom, dtMs, atMs, seen) {
  var lo = 0;
  var hi = rows.length;
  while (lo < hi) {
    var mid = (lo + hi) >> 1;
    if (rows[mid].bottom < viewTop) lo = mid + 1; else hi = mid;
  }
  var touched = 0;
  for (var i = lo; i < rows.length && rows[i].top <= viewBottom; i++) {
    var row = rows[i];
    var record = seen[row.key];
    if (!record) { record = seen[row.key] = { dwellMs: 0, firstSeenMs: atMs }; }
    record.dwellMs += dtMs;
    touched += 1;
  }
  return touched;
}

function attentionVerdict(path, runs, seen, reach, tops, dwellFloorMs) {
  var floor = typeof dwellFloorMs === 'number' ? dwellFloorMs : 0;
  return runs.map(function (run) {
    var seenLines = 0;
    var dwell = 0;
    var firstSeen = null;
    var bottom = -Infinity;
    run.lines.forEach(function (line) {
      var key = path + ':' + line;
      var record = seen[key];
      if (record) {
        seenLines += 1;
        dwell = Math.max(dwell, record.dwellMs);
        if (firstSeen === null || record.firstSeenMs < firstSeen) firstSeen = record.firstSeenMs;
      }
      if (typeof tops[key] === 'number') bottom = Math.max(bottom, tops[key]);
    });
    var read = seenLines > 0 && dwell > floor;
    var placed = bottom > -Infinity;
    return {
      path: path,
      firstLine: run.firstLine,
      lastLine: run.lastLine,
      lines: run.lines.length,
      seenLines: seenLines,
      dwellMs: Math.round(dwell),
      firstSeenMs: firstSeen === null ? null : Math.round(firstSeen),
      seen: read,
      // Scrolled past: this file was on screen, the reader's furthest reach in it went below this run, and
      // the run still never held their viewport long enough to count. A run below the furthest reach was
      // never reached at all, and a run in a file never opened was never even laid out — three different
      // facts, and collapsing them would make the number say nothing.
      passed: !read && placed && bottom <= reach,
      reached: placed && bottom <= reach,
      laidOut: placed,
    };
  });
}

function attentionResample() {
  if (!attention) return;
  var scroller = attentionScroller();
  if (!scroller) return;
  var wrapper = attentionShownWrapper();
  var generation = wrapper
    ? diffWrapperPathKey(wrapper) + '|' + scroller.scrollHeight + '|' + wrapper.clientHeight
    : 'none';
  if (generation !== attention.generation) {
    attention.index = attentionIndex();
    attention.generation = generation;
    attention.generations += 1;
    if (attention.index.path) attention.shown[attention.index.path] = true;
  }
  var now = performance.now();
  var dt = Math.min(2000, now - attention.lastAt);
  attention.lastAt = now;
  if (!attention.index.path) return;
  var viewTop = scroller.scrollTop;
  var viewBottom = viewTop + scroller.clientHeight;
  attention.reach[attention.index.path] = Math.max(attention.reach[attention.index.path] || 0, viewBottom);
  attention.index.rows.forEach(function (row) { attention.tops[row.key] = row.bottom; });
  attention.samples += 1;
  attentionMark(attention.index.rows, viewTop, viewBottom, dt, now - attention.startedAt, attention.seen);
}

function attentionSchedule() {
  if (!attention || attention.raf) return;
  attention.raf = requestAnimationFrame(function () {
    attention.raf = 0;
    attentionResample();
  });
}

function attentionStart(options) {
  attentionStop();
  var scroller = attentionScroller();
  if (!scroller) return false;
  attention = {
    startedAt: performance.now(),
    lastAt: performance.now(),
    generation: '',
    generations: 0,
    samples: 0,
    seen: {},
    tops: {},
    reach: {},
    shown: {},
    raf: 0,
    dwellFloorMs: options && typeof options.dwellFloorMs === 'number' ? options.dwellFloorMs : 150,
    index: { path: '', rows: [] },
    detach: null,
  };
  var onScroll = function () { attentionSchedule(); };
  scroller.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('resize', onScroll);
  var timer = setInterval(attentionResample, 200);
  attention.detach = function () {
    scroller.removeEventListener('scroll', onScroll);
    window.removeEventListener('resize', onScroll);
    clearInterval(timer);
  };
  attentionResample();
  return true;
}

function attentionStop() {
  if (!attention) return false;
  if (attention.raf) cancelAnimationFrame(attention.raf);
  if (attention.detach) attention.detach();
  attention = null;
  return true;
}

function attentionReport() {
  if (!attention) return null;
  attentionResample();
  var changed = attentionChangedLines();
  var files = [];
  var hunks = [];
  Object.keys(changed).sort().forEach(function (path) {
    var lines = changed[path];
    var runs = attentionRuns(lines);
    var verdict = attentionVerdict(path, runs, attention.seen, attention.reach[path] || 0, attention.tops, attention.dwellFloorMs);
    verdict.forEach(function (run) { hunks.push(run); });
    var seenLines = lines.filter(function (line) { return !!attention.seen[path + ':' + line]; });
    files.push({
      path: path,
      changedLines: lines.length,
      seenLines: seenLines.length,
      lines: seenLines,
      unseen: lines.filter(function (line) { return !attention.seen[path + ':' + line]; }),
      shown: !!attention.shown[path],
    });
  });
  return {
    ms: Math.round(performance.now() - attention.startedAt),
    samples: attention.samples,
    generations: attention.generations,
    dwellFloorMs: attention.dwellFloorMs,
    files: files,
    hunks: hunks,
    totals: {
      files: files.length,
      filesNeverShown: files.filter(function (file) { return !file.shown; }).length,
      changedLines: files.reduce(function (sum, file) { return sum + file.changedLines; }, 0),
      seenLines: files.reduce(function (sum, file) { return sum + file.seenLines; }, 0),
      hunks: hunks.length,
      seenHunks: hunks.filter(function (hunk) { return hunk.seen; }).length,
      passedHunks: hunks.filter(function (hunk) { return hunk.passed; }).length,
      neverLaidOutHunks: hunks.filter(function (hunk) { return !hunk.laidOut; }).length,
    },
  };
}
