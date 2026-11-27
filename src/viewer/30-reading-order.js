// Where to read first. Every other list in this window is ordered by something the change did not choose —
// the alphabet, the tree, the order git printed the files in. That was the right default while a person
// wrote the change, because the author had already decided what mattered. Nothing decided it here, so this
// panel ranks the changed production files by how far the change reaches out of itself: how many callers of
// a changed declaration this review leaves untouched, whether a changed test names the file, and how much
// was removed rather than added. Every row is a claim the tree can refute — press ⌘B or ⌥F7 on it.

var changeSetParsed = null;

function normalizeChangeSet(parsed) {
  var out = { added: {}, deleted: {} };
  ['added', 'deleted'].forEach(function (side) {
    var map = parsed && parsed[side] && typeof parsed[side] === 'object' ? parsed[side] : {};
    Object.keys(map).forEach(function (path) {
      if (!Array.isArray(map[path])) return;
      out[side][path] = map[path].filter(function (n) { return typeof n === 'number' && n > 0; });
    });
  });
  return out;
}

function changeSetData() {
  if (changeSetParsed) return changeSetParsed;
  var parsed = {};
  try {
    parsed = JSON.parse(document.getElementById('change-set-data')?.textContent || '{}') || {};
  } catch (e) {
    parsed = {};
  }
  changeSetParsed = normalizeChangeSet(parsed);
  return changeSetParsed;
}

function setChangeSet(data) {
  changeSetParsed = normalizeChangeSet(data);
  resetReadingOrder();
}

var READING_SYMBOLS_PER_FILE = 8;
var READING_CALLER_BUDGET = 120;
// A file with no changed declaration costs no caller query, so the caller budget alone does not bound a
// review of several hundred files: each one would still be asked for its symbols. A row past this cap keeps
// the dot that already means "not asked", which is why this needs no sentence of its own.
var READING_FILE_BUDGET = 250;

var readingRows = [];
var readingBusy = false;
var readingSeq = 0;
var readingAsked = false;
var readingScanned = 0;
var readingTotal = 0;

function resetReadingOrder() {
  readingRows = [];
  readingAsked = false;
  readingScanned = 0;
  readingTotal = 0;
  readingBusy = false;
  readingSeq += 1;
}

function readingChangedPaths() {
  var cs = changeSetData();
  var seen = {};
  Object.keys(cs.added).forEach(function (path) { seen[path] = true; });
  Object.keys(cs.deleted).forEach(function (path) { seen[path] = true; });
  return Object.keys(seen);
}

// Prose is left out rather than ranked. A README has no callers and no test, so every reason this panel can
// give about one would be a sentence that is true of all prose and says nothing — and the claim worth making
// about a changed document, that it cites a path or a default the tree does not have, is a different reader
// than this one. `npm test`'s own doc-citations gate is where that question lives today.
function readingProductionPaths() {
  return readingChangedPaths().filter(function (path) {
    return projectScopeOf(path) === 'production' && !documentPath(path);
  }).sort(function (a, b) { return a.localeCompare(b); });
}

function readingChangedTestPaths() {
  return readingChangedPaths().filter(function (path) { return projectScopeOf(path) === 'test'; });
}

// The same question ⌘⇧T answers, asked the other way round: does any test this review touched carry this
// file's name? A changed test elsewhere in the tree is not a guard for this file, and saying it is would
// make the whole ranking worthless on the reviews that need it most. Matched on the whole stem rather than
// on a substring, because `src/a.ts` has the stem "a" and almost every test file name contains one.
var READING_TEST_AFFIX = /(?:[._-](?:test|spec|tests|specs)|Test|Tests|Spec|Specs)$/;
var READING_TEST_PREFIX = /^(?:test|spec)[._-]/;

function readingStem(path) {
  var base = baseName(path).replace(/\.[^.]+$/, '');
  while (READING_TEST_AFFIX.test(base)) base = base.replace(READING_TEST_AFFIX, '');
  return base.replace(READING_TEST_PREFIX, '');
}

function readingGuardedBy(path, testPaths) {
  var stem = readingStem(path);
  if (!stem) return '';
  for (var i = 0; i < testPaths.length; i++) {
    if (readingStem(testPaths[i]) === stem) return testPaths[i];
  }
  return '';
}

function readingChangedSymbols(symbols, lines) {
  var picked = [];
  var seen = {};
  lines.forEach(function (line) {
    var index = line - 1;
    var innermost = null;
    symbols.forEach(function (symbol) {
      if (!symbol || typeof symbol.lineIndex !== 'number' || !symbol.name) return;
      var end = typeof symbol.endLineIndex === 'number' ? symbol.endLineIndex : symbol.lineIndex;
      if (symbol.lineIndex > index || end < index) return;
      if (!innermost || symbol.lineIndex > innermost.lineIndex) innermost = symbol;
    });
    if (!innermost) return;
    var key = innermost.name + '\u0000' + innermost.lineIndex;
    if (seen[key]) return;
    seen[key] = true;
    picked.push(innermost);
  });
  return picked;
}

// Deleted lines alone say nothing: editing one line deletes one and adds one, so every changed file would
// report a removal and the ranking would be flat. What is worth reading is a gap with nothing put back, so
// each deletion is paired against an added line at the same gap and only the unpaired ones are counted.
function readingRemovedWithoutReplacement(path) {
  var cs = changeSetData();
  var added = {};
  (cs.added[path] || []).forEach(function (line) { added[line] = true; });
  var count = 0;
  (cs.deleted[path] || []).forEach(function (anchor) {
    if (added[anchor] || added[anchor + 1]) return;
    count += 1;
  });
  return count;
}

function readingRowFor(path, testPaths) {
  var cs = changeSetData();
  var added = cs.added[path] || [];
  var gone = cs.deleted[path] || [];
  var first = added.length ? added[0] : (gone.length ? gone[0] : 1);
  return {
    path: path,
    lineIndex: Math.max(0, first - 1),
    column: 0,
    symbol: '',
    callers: 0,
    outside: 0,
    answered: false,
    heuristic: false,
    guard: readingGuardedBy(path, testPaths),
    removed: readingRemovedWithoutReplacement(path),
    scanned: false,
  };
}

function openReadingOrder() {
  openQuickOpen('reading');
  if (quickInput) quickInput.value = '';
  if (!readingAsked) loadReadingOrder();
  else renderReadingResults('');
  return true;
}

function loadReadingOrder() {
  readingAsked = true;
  var seq = ++readingSeq;
  var paths = readingProductionPaths();
  var testPaths = readingChangedTestPaths();
  readingRows = paths.map(function (path) { return readingRowFor(path, testPaths); });
  readingTotal = paths.length;
  readingScanned = 0;
  readingBusy = paths.length > 0;
  renderReadingResults(String(quickInput && quickInput.value || ''));
  if (!paths.length) return;
  ensureProjectIndex().then(function () { return scanReadingCallers(seq); }).catch(function () {
    if (seq !== readingSeq) return;
    readingBusy = false;
    if (quickMode === 'reading') renderReadingResults(String(quickInput && quickInput.value || ''));
  });
}

async function scanReadingCallers(seq) {
  var changed = {};
  readingChangedPaths().forEach(function (path) { changed[path] = true; });
  var budget = READING_CALLER_BUDGET;
  for (var i = 0; i < readingRows.length; i++) {
    if (seq !== readingSeq) return;
    var row = readingRows[i];
    if (row.scanned) { readingScanned = i + 1; continue; }
    if (budget <= 0 || i >= READING_FILE_BUDGET) break;
    budget -= await scanReadingRow(row, changed, budget);
    row.scanned = true;
    readingScanned = i + 1;
    if (seq !== readingSeq) return;
    if (quickMode === 'reading') renderReadingResults(String(quickInput && quickInput.value || ''));
  }
  readingBusy = false;
  if (quickMode === 'reading') renderReadingResults(String(quickInput && quickInput.value || ''));
}

async function scanReadingRow(row, changed, budget) {
  var structure = await fileStructureSymbols(row.path);
  var symbols = structure && Array.isArray(structure.symbols) ? structure.symbols : [];
  var lines = changeSetData().added[row.path] || [];
  var hot = readingChangedSymbols(symbols, lines)
    .slice(0, Math.min(READING_SYMBOLS_PER_FILE, Math.max(0, budget)));
  var spent = 0;
  for (var j = 0; j < hot.length; j++) {
    var symbol = hot[j];
    spent += 1;
    var answer = await queryProjectAnalysis('callers', symbol.name, {
      path: row.path, lineIndex: symbol.lineIndex, column: symbol.column || 0,
    }).catch(function () { return null; });
    // A question asked while the index is still being built comes back null — queryProjectAnalysis drops a
    // response whose generation has moved on. Counting that as "no callers" is this panel claiming an
    // absence nobody established, which is the one thing it exists not to do, so answered is tracked apart
    // from the count and an unanswered row is asked again when the analysis goes ready.
    var answered = !!(answer && Array.isArray(answer.locations));
    var locations = answered ? answer.locations : [];
    var outside = locations.filter(function (loc) {
      return loc && loc.path && !changed[loc.path] && loc.path !== row.path;
    });
    if (!row.symbol || (answered && !row.answered) || outside.length > row.outside) {
      row.symbol = symbol.name;
      row.lineIndex = symbol.lineIndex;
      row.column = symbol.column || 0;
      row.callers = locations.length;
      row.outside = outside.length;
      row.answered = answered;
      row.heuristic = !!(answer && answer.engine === 'index');
    }
  }
  return spent;
}

function readingReason(row) {
  var parts = [];
  if (row.symbol && !row.answered) {
    parts.push(t('reading.unanswered', { name: row.symbol }));
  } else if (row.symbol && row.outside) {
    parts.push(t('reading.outside', { name: row.symbol, m: row.outside, n: row.callers }));
  } else if (row.symbol && row.callers) {
    parts.push(t('reading.contained', { name: row.symbol, n: row.callers }));
  } else if (row.symbol) {
    parts.push(t('reading.noCallers', { name: row.symbol }));
  }
  if (!row.guard) parts.push(t('reading.unguarded'));
  else parts.push(t('reading.guarded', { name: baseName(row.guard) }));
  if (row.removed) parts.push(t('reading.removed', { n: row.removed }));
  return parts.join(' · ');
}

function readingRowWeight(row) {
  return row.outside * 100 + (row.guard ? 0 : 10) + Math.min(9, row.removed);
}

function visibleReadingRows(query) {
  var text = String(query || '').trim();
  var queries = queryVariants(text);
  return readingRows.filter(function (row) {
    if (!text) return true;
    return matchesQueryVariants([row.path, row.symbol], queries);
  }).sort(function (a, b) {
    return (readingRowWeight(b) - readingRowWeight(a)) || a.path.localeCompare(b.path);
  });
}

function renderReadingResults(query) {
  if (!quickResults) return;
  var held = quickItems[quickActive] && quickMode === 'reading' ? quickItems[quickActive].path : '';
  var rows = visibleReadingRows(query);
  if (held) {
    var moved = rows.findIndex(function (row) { return row.path === held; });
    if (moved >= 0) quickActive = moved;
  }
  quickItems = rows.map(function (row) {
    return {
      path: row.path,
      name: sourceTabLabel(row.path),
      detail: row.symbol || '',
      kind: 'symbol',
      recent: false,
      lineIndex: row.lineIndex,
      column: row.column,
      text: readingReason(row),
    };
  });
  clampQuickActive();
  var heuristic = readingRows.filter(function (row) { return row.heuristic; }).length;
  var summary = t('reading.summary', { n: readingRows.length });
  if (!readingBusy && heuristic) summary += ' · ' + t('reading.heuristicNote', { n: heuristic });
  setQuickFilterChip(readingBusy, summary, t('reading.scanning', { done: readingScanned, total: readingTotal }));
  if (!rows.length) {
    showQuickEmpty(readingBusy ? t('quickopen.searching')
      : readingRows.length ? t('quickopen.noMatches') : t('reading.none'));
    return;
  }
  quickResults.innerHTML = rows.map(function (row, index) {
    return '<button type="button" class="quick-open-item reading-result' + (index === quickActive ? ' active' : '')
      + '" data-index="' + index
      + '" data-reach="' + (row.outside ? 'wide' : (row.scanned && row.answered) ? 'contained' : 'unknown') + '"'
      + ' title="' + escapeHtml(row.path + ':' + (row.lineIndex + 1)) + '">'
      + '<span class="reading-reach">'
      + escapeHtml(row.outside ? String(row.outside) : (row.scanned && row.answered) ? '0' : '\u00b7') + '</span>'
      + '<span class="quick-open-main">'
      + '<span class="reading-why">' + escapeHtml(readingReason(row)) + '</span>'
      + '<span class="quick-open-path">' + escapeHtml(semanticFileLabel(row.path, row.lineIndex)) + '</span>'
      + projectRowTagsHtml(row.path) + '</span>'
      + '</button>';
  }).join('');
  renderQuickPreview(quickItems[quickActive]);
}

// Called when the analysis reports ready, beside the other guesses this window withdraws at that moment.
function refreshReadingOrder() {
  if (!readingAsked) return;
  // A row with no answered symbol is one the servers could not answer yet: either the callers question came
  // back null, or documentSymbol gave nothing because the server had not read the file. Both are worth
  // asking again now; a row that was answered is left alone so the budget goes where there is still no answer.
  var unanswered = function (row) { return !row.symbol || !row.answered; };
  if (!readingRows.some(unanswered)) return;
  var seq = ++readingSeq;
  readingBusy = true;
  readingRows.forEach(function (row) {
    if (!unanswered(row)) return;
    row.scanned = false;
    forgetFileStructure(row.path);
  });
  readingScanned = 0;
  if (quickMode === 'reading') renderReadingResults(String(quickInput && quickInput.value || ''));
  scanReadingCallers(seq).catch(function () { readingBusy = false; });
}

function handleReadingOrderKey(event) {
  if (quickMode !== 'reading') return false;
  if (isShortcut(event, 'readingOrder')) { event.preventDefault(); closeQuickOpen(); return true; }
  return false;
}
