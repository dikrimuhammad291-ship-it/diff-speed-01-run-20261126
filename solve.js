// diff-speed: a faster drop-in for makefun-diff 1.0.0.
//
// It returns exactly makefun-diff's patch for every { old, new }, but does
// far less work to get there:
//  - Lines are cut once with split('\n') and interned to small integers in
//    a single shared table, so every later comparison is one integer test
//    instead of a string test. A final line with no newline gets an id no
//    other line carries, which is exactly the "same code units, newline
//    presence included" rule.
//  - The common prefix and suffix are skipped on those integers.
//  - Myers's greedy search keeps, per diagonal, only the furthest x in
//    typed arrays, one snapshot per edit depth, with the deletion winning
//    ties and no edge diagonal pruned -- the same recurrence makefun-diff
//    runs. Nothing is allocated per search step, and the script is rebuilt
//    afterwards from the snapshots by arithmetic alone (no re-scanning
//    snakes, which would misread a deleted line that happens to equal the
//    line next to it).
//  - The patch is then built from the runs exactly as makefun-diff builds
//    it: 3 kept lines of context, runs at most 6 kept lines apart in one
//    hunk, deletions before insertions, "%" after a line with no newline.

const KEEP = 0;
const DEL = 1;
const INS = 2;

/** No path reaches this diagonal at this depth. */
const NO_PATH = -2;

/** makefun-diff 1.0.0's answer for one case's input: its patch, one string. */
export function run(input) {
  if (input === null || typeof input !== 'object' || typeof input.old !== 'string' || typeof input.new !== 'string') {
    throw new TypeError('diff-speed: the input is { old, new }, two strings');
  }
  const oldText = input.old;
  const newText = input.new;

  if (oldText === newText) {
    // Identical texts are the header alone; count the lines without
    // splitting anything.
    let n = 0;
    if (oldText.length !== 0) {
      let at = -1;
      for (;;) {
        at = oldText.indexOf('\n', at + 1);
        if (at === -1) break;
        n++;
      }
      if (oldText.charCodeAt(oldText.length - 1) !== 10) n++;
    }
    return `makefun-diff/1 old=${n} new=${n} hunks=0 deleted=0 inserted=0\n`;
  }

  // Cut each text after every '\n'. The last part is a line only when it
  // is not empty; a line has a newline exactly when it is not the last part.
  const oldParts = oldText.split('\n');
  const newParts = newText.split('\n');
  const oldLast = oldParts.length - 1;
  const newLast = newParts.length - 1;
  const n = oldParts[oldLast] === '' ? oldLast : oldParts.length;
  const m = newParts[newLast] === '' ? newLast : newParts.length;

  // Intern every line once. Two lines share an id exactly when they are
  // the same code units; the no-newline fix below is the only extra rule.
  const table = new Map();
  let nextId = 0;
  const a = new Int32Array(n);
  const b = new Int32Array(m);
  for (let i = 0; i < n; i++) {
    const s = oldParts[i];
    let id = table.get(s);
    if (id === undefined) {
      id = nextId++;
      table.set(s, id);
    }
    a[i] = id;
  }
  for (let j = 0; j < m; j++) {
    const s = newParts[j];
    let id = table.get(s);
    if (id === undefined) {
      id = nextId++;
      table.set(s, id);
    }
    b[j] = id;
  }
  // A last line with no newline is a different line from the same text
  // with one, so give it a fresh id nothing else carries. When both texts
  // end bare on the same text, they share the fresh id and stay equal.
  const oldBare = n > 0 && oldLast === n - 1;
  const newBare = m > 0 && newLast === m - 1;
  if (oldBare && newBare && oldParts[n - 1] === newParts[m - 1]) {
    const fresh = nextId++;
    a[n - 1] = fresh;
    b[m - 1] = fresh;
  } else {
    if (oldBare) a[n - 1] = nextId++;
    if (newBare) b[m - 1] = nextId++;
  }

  // The common prefix, then the common suffix of what is left.
  let prefix = 0;
  while (prefix < n && prefix < m && a[prefix] === b[prefix]) prefix++;
  let suffix = 0;
  while (suffix < n - prefix && suffix < m - prefix && a[n - 1 - suffix] === b[m - 1 - suffix]) suffix++;

  // The runs of the edit script, [kind, count] in order, merging any
  // neighbours of one kind at the joins.
  const runs = [];
  const pushRun = (kind, count) => {
    if (count <= 0) return;
    const last = runs[runs.length - 1];
    if (last !== undefined && last[0] === kind) last[1] += count;
    else runs.push([kind, count]);
  };
  if (prefix > 0) runs.push([KEEP, prefix]);
  for (const r of middleRuns(a.subarray(prefix, n - suffix), b.subarray(prefix, m - suffix), n - prefix - suffix, m - prefix - suffix)) {
    pushRun(r[0], r[1]);
  }
  if (suffix > 0) pushRun(KEEP, suffix);

  // The change runs: each a stretch of deletions and insertions between
  // two kept lines, at old line o and new line p.
  const changes = [];
  let o = 0;
  let p = 0;
  let deleted = 0;
  let inserted = 0;
  for (const r of runs) {
    const kind = r[0];
    const count = r[1];
    if (kind === KEEP) {
      o += count;
      p += count;
      continue;
    }
    let c = changes[changes.length - 1];
    if (c === undefined || c.o + c.dels !== o || c.p + c.ins !== p) {
      c = { o, p, dels: 0, ins: 0 };
      changes.push(c);
    }
    if (kind === DEL) {
      c.dels += count;
      o += count;
      deleted += count;
    } else {
      c.ins += count;
      p += count;
      inserted += count;
    }
  }

  // The hunks: change runs at most 6 kept lines apart share one.
  const hunks = [];
  for (const c of changes) {
    const h = hunks[hunks.length - 1];
    const prev = h !== undefined ? h[h.length - 1] : undefined;
    if (prev !== undefined && c.o - (prev.o + prev.dels) <= 6) h.push(c);
    else hunks.push([c]);
  }

  const out = [`makefun-diff/1 old=${n} new=${m} hunks=${hunks.length} deleted=${deleted} inserted=${inserted}\n`];
  for (const h of hunks) {
    const first = h[0];
    const last = h[h.length - 1];
    const oldStart = Math.max(0, first.o - 3);
    const newStart = first.p - (first.o - oldStart);
    const after = Math.min(3, n - (last.o + last.dels));
    const oldEnd = last.o + last.dels + after;
    const newEnd = last.p + last.ins + after;
    out.push(`@ ${oldStart + 1} ${oldEnd - oldStart} ${newStart + 1} ${newEnd - newStart}\n`);
    let at = oldStart;
    for (const c of h) {
      for (; at < c.o; at++) pushLine(out, '=', oldParts[at], at < oldLast);
      for (let i = 0; i < c.dels; i++) pushLine(out, '-', oldParts[c.o + i], c.o + i < oldLast);
      for (let i = 0; i < c.ins; i++) pushLine(out, '+', newParts[c.p + i], c.p + i < newLast);
      at = c.o + c.dels;
    }
    for (; at < oldEnd; at++) pushLine(out, '=', oldParts[at], at < oldLast);
  }
  return out.join('');
}

/** One patch line: its op, the line, a newline, and "%" on a line of its own when the line had none. */
function pushLine(out, op, part, hasNewline) {
  if (hasNewline) out.push(op + part + '\n');
  else out.push(op + part + '\n%\n');
}

/**
 * The runs of the edit script of the middle slices, [kind, count] in
 * order. a and b hold interned line ids; N and M are their lengths.
 * The search is Myers's greedy one: for d = 0, 1, 2, ... edits and each
 * diagonal k = x - y from -d to d in steps of 2, the furthest point a
 * path of d edits reaches on k is one old line past the (d-1)-point on
 * k - 1 (a deletion) or one new line past the (d-1)-point on k + 1 (an
 * insertion), whichever lies further into the old text, and the deletion
 * when both reach the same point; a move past the end of either text is
 * no candidate, and no edge diagonal is pruned. From that point the path
 * keeps every line equal in both as far as it can. The first path to
 * reach both ends is the script.
 */
function middleRuns(a, b, N, M) {
  if (N === 0 && M === 0) return [];

  // snaps[d] is the furthest old position (oldPos, -1 for none) on each
  // diagonal k after d edits and its snake, at index k + d.
  const snaps = [];

  // d = 0: the opening snake from before both first lines.
  let x = -1;
  let y = -1;
  while (x + 1 < N && y + 1 < M && a[x + 1] === b[y + 1]) {
    x++;
    y++;
  }
  const v0 = new Int32Array(1);
  v0[0] = x;
  snaps.push(v0);
  let D = 0;
  let termK = 0;
  let done = x + 1 >= N && y + 1 >= M;
  for (let d = 1; !done && d <= N + M; d++) {
    const prev = snaps[d - 1];
    const cur = new Int32Array(2 * d + 1);
    cur.fill(NO_PATH);
    for (let k = -d; k <= d; k += 2) {
      const xDel = k > -d ? prev[k + d - 2] : NO_PATH;
      const xIns = k < d ? prev[k + d] : NO_PATH;
      const canDel = xDel !== NO_PATH && xDel + 1 < N;
      const canIns = xIns !== NO_PATH && xIns - k < M;
      if (!canDel && !canIns) continue;
      const byDel = canDel ? xDel + 1 : NO_PATH;
      const byIns = canIns ? xIns : NO_PATH;
      let xx = byDel >= byIns ? byDel : byIns;
      let yy = xx - k;
      while (xx + 1 < N && yy + 1 < M && a[xx + 1] === b[yy + 1]) {
        xx++;
        yy++;
      }
      cur[k + d] = xx;
      if (xx + 1 >= N && yy + 1 >= M) {
        D = d;
        termK = k;
        done = true;
        break;
      }
    }
    snaps.push(cur);
  }
  if (!done) throw new Error('diff-speed: the search ended without reaching both ends');

  // Walk back from the terminating point. At each depth the step that led
  // here is the same choice the forward pass made, read off the snapshot
  // below, and the snake that followed it is the gap between the point
  // before it and the point after it -- counted, never re-scanned.
  const revRuns = [];
  const pushRev = (kind, count) => {
    if (count <= 0) return;
    const last = revRuns[revRuns.length - 1];
    if (last !== undefined && last[0] === kind) last[1] += count;
    else revRuns.push([kind, count]);
  };
  let d = D;
  let k = termK;
  x = snaps[D][termK + D];
  y = x - k;
  while (d > 0) {
    const prev = snaps[d - 1];
    const xDel = k > -d ? prev[k + d - 2] : NO_PATH;
    const xIns = k < d ? prev[k + d] : NO_PATH;
    const canDel = xDel !== NO_PATH && xDel + 1 < N;
    const canIns = xIns !== NO_PATH && xIns - k < M;
    const byDel = canDel ? xDel + 1 : NO_PATH;
    const byIns = canIns ? xIns : NO_PATH;
    const del = byDel >= byIns;
    const xp = del ? byDel : byIns;
    const yp = xp - k;
    pushRev(KEEP, x - xp);
    if (del) {
      pushRev(DEL, 1);
      x = xp - 1;
      y = yp;
      k--;
    } else {
      pushRev(INS, 1);
      x = xp;
      y = yp - 1;
      k++;
    }
    d--;
  }
  pushRev(KEEP, x + 1);
  revRuns.reverse();
  return revRuns;
}
