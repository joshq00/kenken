/**
 * Hint engine. Order of preference: a wrong entry, then the simplest step the logic
 * solver can make (naked single, hidden single, cage math, then lines, pairs, triples
 * and X-Wing). Pattern hints return the cells to highlight (`pat`) and the candidates
 * to remove (`elims`). The techniques themselves live in solver.js.
 */
function findHint() {
  for (let i = 0; i < N * N; i++)
    if (wrong(i))
      return {
        i,
        fix: true,
        pat: [],
        tgt: [],
        name: 'Mistake',
        why: 'This number doesn’t belong here.',
      };
  const E = effAll(),
    X = { V: S.vals, C: E };
  for (let guard = 0; guard < 400; guard++) {
    let s = null;
    for (const [, f] of TECH) {
      s = f(X);
      if (s) break;
    }
    if (!s) break;
    if (!s.elims) return s;
    // Only show removals the player still has in their notes; quietly record the rest.
    const vis = [];
    let dm = 0;
    for (const [i, m] of s.elims) {
      const e = m & (S.notes[i] || FULL);
      if (e) {
        vis.push([i, e, m]);
        dm |= e;
      }
    }
    if (vis.length) return { ...s, elims: vis, dm, tgt: vis.map((e) => e[0]) };
    for (const [i, m] of s.elims) {
      S.elim[i] |= m;
      E[i] &= ~m;
    }
  }
  const e = [...Array(N * N).keys()].filter((i) => !S.vals[i]),
    i = e[(Math.random() * e.length) | 0];
  return {
    i,
    v: S.sol[i],
    pat: [],
    tgt: [],
    name: 'No simple step',
    why: 'Nothing logical turned up, so this one comes from the solution.',
  };
}

// If you make a hinted removal yourself, remember it so the same hint doesn't come back
let PEND = { s: null, l: [] };
function syncPend() {
  if (PEND.s !== S) return;
  for (const [i, m, f] of PEND.l) {
    const n = S.notes[i];
    if (!S.vals[i] && n) {
      const r = (f || m) & ~n;
      if (r) S.elim[i] |= r;
    }
  }
}

$('#hint').onclick = () => {
  if (!S.vals || S.done || paused) return;
  if (HX) {
    const h = HX;
    snap();
    HX = null; // (the hint was already counted when it was shown)
    if (h.elims) {
      const E = effAll();
      for (const [i, m, f] of h.elims) {
        S.elim[i] |= f || m;
        if (!S.notes[i]) S.notes[i] = E[i];
        S.notes[i] &= ~S.elim[i];
      }
      msg(
        `Removed ${dig(h.dm)} from ${h.elims.length} cell${h.elims.length > 1 ? 's' : ''} (notes updated). Hint again for the next step.`,
      );
    } else if (h.fix) {
      S.vals[h.i] = 0;
      msg('');
    } else {
      sel = h.i;
      S.vals[h.i] = h.v;
      S.notes[h.i] = 0;
      if ($('#oClean').checked) for (const p of P[h.i]) S.notes[p] &= ~(1 << h.v);
      msg('');
    }
    render();
    check();
    return;
  }
  syncPend();
  const h = findHint();
  HX = h;
  countHint(h);
  PEND = { s: S, l: h.elims ? h.elims.slice() : [] };
  if (h.i >= 0) sel = h.i;
  msg(
    `${h.name}: ${h.why} Press Hint again to ${h.elims ? 'apply it' : h.fix ? 'clear it' : 'reveal it'}.${h.elims ? ' (Yellow = pattern, red = remove.)' : ''}`,
  );
  render();
};

/**
 * A hint costs one, counted when it is shown. Applying that same hint (or doing the move
 * yourself) costs nothing more, and asking again for the same unchanged step is not
 * charged twice.
 */
function countHint(h) {
  const key = JSON.stringify([h.name, h.i, h.v, h.elims]) + S.vals.join('') + S.notes.join('');
  if (S.hintKey === key) return;
  S.hintKey = key;
  S.hints++;
}
