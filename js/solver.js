/** Shorthand for document.querySelector, shared by every script. */
const $ = (s) => document.querySelector(s);
/**
 * KenKen engine: grid geometry, cages, candidate maths, puzzle generation and the
 * human-style logic solver used to grade difficulty and to give hints.
 *
 * Cells are indexed 0..N*N-1 (row-major). Candidate sets are bit masks where bit v
 * (1..N) means "digit v is still possible". N (4-9) is the grid size, and the geometry
 * globals below (P, U, CAGES...) are rebuilt by geom(N) whenever the size changes.
 * No DOM access here, so it can be tested on its own.
 */
const pc = (m) => {
  let n = 0;
  while (m) {
    m &= m - 1;
    n++;
  }
  return n;
};

// ---- Seeds ----
// A seed like "M6-7K3F2Q" is a difficulty letter (E/M/H), the grid size (4-9) and six
// characters. The same seed always produces the same puzzle on every device: generation
// draws all randomness from `rng`, which generate() points at a PRNG seeded from the text,
// and it never looks at the clock. Outside generate(), `rng` is plain Math.random.
let rng = Math.random;
const SEED_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // no look-alikes (0/O, 1/I/L)
const SEED_LEVELS = { E: 'easy', M: 'medium', H: 'hard' };

/** A fresh random seed, e.g. makeSeed('medium', 6) -> "M6-7K3F2Q". */
function makeSeed(d, n) {
  let code = '';
  for (let i = 0; i < 6; i++) code += SEED_CHARS[(Math.random() * SEED_CHARS.length) | 0];
  return d[0].toUpperCase() + n + '-' + code;
}

/**
 * Reads a seed from user input: "m6-7k3f2q", " M 6 7K3F2Q ", or a link containing ?seed=...
 * Returns { difficulty, size, seed } with the seed normalised to "M6-7K3F2Q", or null if invalid.
 */
function parseSeed(text) {
  let t = String(text == null ? '' : text).trim();
  const fromLink = t.match(/[?&#]seed=([^&#\s]+)/i);
  if (fromLink) t = decodeURIComponent(fromLink[1]);
  const m = t
    .toUpperCase()
    .replace(/[\s-]/g, '')
    .match(/^([EMH])([4-9])([A-Z0-9]{6})$/);
  return m ? { difficulty: SEED_LEVELS[m[1]], size: +m[2], seed: m[1] + m[2] + '-' + m[3] } : null;
}

// String -> 32-bit number (xmur3), then a small fast PRNG (mulberry32).
function hashSeed(str) {
  let h = 1779033703 ^ str.length;
  for (let i = 0; i < str.length; i++) {
    h = Math.imul(h ^ str.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  h = Math.imul(h ^ (h >>> 16), 2246822507);
  h = Math.imul(h ^ (h >>> 13), 3266489909);
  return (h ^ (h >>> 16)) >>> 0;
}
function mulberry32(a) {
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const shuf = (a) => {
  for (let i = a.length - 1; i > 0; i--) {
    const j = (rng() * (i + 1)) | 0;
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
};
const combos = (a, k, s = 0, c = [], o = []) => {
  if (c.length === k) {
    o.push(c.slice());
    return o;
  }
  for (let i = s; i < a.length; i++) {
    c.push(a[i]);
    combos(a, k, i + 1, c, o);
    c.pop();
  }
  return o;
};

// ---- Geometry (rebuilt by geom) ----
let N = 6, // grid size
  FULL = 0, // mask with bits 1..N set
  RW = [], // RW[r] = cells of row r
  CL = [], // CL[c] = cells of column c
  U = [], // all rows then all columns
  P = [], // P[i] = the cells that share a row or column with cell i
  CAGES = [], // [{ cells, op, t, tu }]  tu = every digit tuple that satisfies the clue
  CO = []; // CO[i] = index of the cage that holds cell i
const rr = (i) => (i / N) | 0,
  cc = (i) => i % N;
const ln = (u) => (u < N ? 'row' : 'column');
function geom(n) {
  N = n;
  FULL = ((1 << (n + 1)) - 1) & ~1;
  RW = [];
  CL = [];
  for (let k = 0; k < n; k++) {
    const r = [],
      c = [];
    for (let j = 0; j < n; j++) {
      r.push(k * n + j);
      c.push(j * n + k);
    }
    RW.push(r);
    CL.push(c);
  }
  U = [...RW, ...CL];
  P = [];
  for (let i = 0; i < n * n; i++) P.push([...RW[rr(i)], ...CL[cc(i)]].filter((x) => x !== i));
}
const nbs = (i) => {
  const o = [],
    r = rr(i),
    c = cc(i);
  if (r) o.push(i - N);
  if (r < N - 1) o.push(i + N);
  if (c) o.push(i - 1);
  if (c < N - 1) o.push(i + 1);
  return o;
};
const digits = () => [...Array(N)].map((_, k) => k + 1);

// Random Latin square: MRV backtracking with a node cap, falling back to a shuffled cyclic square.
function latin() {
  const g = Array(N * N).fill(0);
  let nodes = 0;
  const lc = (i) => {
    let m = 0;
    for (const p of P[i]) if (g[p]) m |= 1 << g[p];
    return FULL & ~m;
  };
  const rec = () => {
    if (++nodes > 20000) return false;
    let b = -1,
      bm = 0,
      bn = 99;
    for (let i = 0; i < N * N; i++)
      if (!g[i]) {
        const m = lc(i),
          n = pc(m);
        if (n < bn) {
          bn = n;
          b = i;
          bm = m;
          if (n < 2) break;
        }
      }
    if (b < 0) return true;
    if (!bn) return false;
    for (const v of shuf(digits()))
      if ((bm >> v) & 1) {
        g[b] = v;
        if (rec()) return true;
        g[b] = 0;
      }
    return false;
  };
  if (rec()) return g;
  const rp = shuf([...Array(N).keys()]),
    cp = shuf([...Array(N).keys()]),
    sp = shuf(digits());
  return g.map((_, i) => sp[(rp[rr(i)] + cp[cc(i)]) % N]);
}

// ---- Cages ----
const OPS = {
  '+': (a) => a.reduce((s, x) => s + x, 0),
  '×': (a) => a.reduce((s, x) => s * x, 1),
  '−': (a) => Math.abs(a[0] - a[1]),
  '÷': (a) => Math.max(a[0], a[1]) / Math.min(a[0], a[1]),
  '': (a) => a[0],
};
const lab = (cg) => cg.t + cg.op;
// Every assignment of digits to a cage's cells that meets its clue and doesn't repeat in a row or column.
function tuples(cg) {
  const cs = cg.cells,
    k = cs.length,
    out = [],
    cur = [],
    t = cg.t,
    op = cg.op;
  const rec = (j, acc) => {
    if (j === k) {
      if (OPS[op](cur) === t) out.push(cur.slice());
      return;
    }
    for (let v = 1; v <= N; v++) {
      if (op === '+' && acc + v > t) break;
      if (op === '×' && t % (acc * v)) continue;
      let bad = false;
      for (let a = 0; a < j; a++)
        if (cur[a] === v && (rr(cs[a]) === rr(cs[j]) || cc(cs[a]) === cc(cs[j]))) {
          bad = true;
          break;
        }
      if (bad) continue;
      cur[j] = v;
      rec(j + 1, op === '+' ? acc + v : op === '×' ? acc * v : 0);
    }
  };
  rec(0, op === '×' ? 1 : 0);
  return out;
}
// Chance of a cage having 1, 2, 3 or 4 cells, per difficulty.
const DIST = {
  easy: [0.16, 0.54, 0.3, 0],
  medium: [0.05, 0.42, 0.37, 0.16],
  hard: [0.02, 0.3, 0.4, 0.28],
};
function setOp(cg, sol, d) {
  const v = cg.cells.map((i) => sol[i]),
    k = v.length;
  let w = null;
  cg.op = '';
  if (k === 1) cg.t = v[0];
  else {
    if (k === 2) {
      const a = Math.max(...v),
        b = Math.min(...v),
        dv = a % b ? 0 : 1;
      w =
        d === 'easy'
          ? { '+': 3, '−': 3, '×': 1, '÷': 2 * dv }
          : { '+': 1, '−': 2, '×': 1.5, '÷': 3.5 * dv };
    } else w = d === 'easy' ? { '+': 3, '×': 1 } : { '+': 1, '×': 1 };
    let tot = 0;
    for (const o in w) tot += w[o];
    let x = rng() * tot;
    for (const o in w) {
      if (!w[o]) continue;
      x -= w[o];
      if (x <= 0) {
        cg.op = o;
        break;
      }
    }
    if (!cg.op) cg.op = '+';
    cg.t = OPS[cg.op](v);
  }
  cg.tu = tuples(cg);
}
function makeCages(sol, d) {
  const own = Array(N * N).fill(-1),
    cages = [],
    dist = DIST[d],
    maxSz = N <= 4 ? 3 : 4;
  for (const s of shuf([...Array(N * N).keys()])) {
    if (own[s] >= 0) continue;
    let x = rng(),
      sz = 2;
    for (let k = 0; k < 4; k++) {
      if (x < dist[k]) {
        sz = k + 1;
        break;
      }
      x -= dist[k];
    }
    sz = Math.min(sz, maxSz);
    const cells = [s];
    own[s] = cages.length;
    while (cells.length < sz) {
      const f = [...new Set(cells.flatMap(nbs))].filter((j) => own[j] < 0);
      if (!f.length) break;
      const j = f[(rng() * f.length) | 0];
      own[j] = cages.length;
      cells.push(j);
    }
    cages.push({ cells });
  }
  // Stray single cells that nobody asked for: fold most of them into a neighbouring cage.
  if (d !== 'easy')
    for (let ci = 0; ci < cages.length; ci++) {
      const cg = cages[ci];
      if (cg.cells.length !== 1 || rng() < 0.3) continue;
      const i = cg.cells[0],
        opts = nbs(i)
          .map((j) => own[j])
          .filter((k) => k !== ci && cages[k].cells.length < maxSz);
      if (!opts.length) continue;
      const k = opts[(rng() * opts.length) | 0];
      cages[k].cells.push(i);
      own[i] = k;
      cg.cells = [];
    }
  const out = cages.filter((c) => c.cells.length);
  for (const cg of out) {
    cg.cells.sort((a, b) => a - b);
    setOp(cg, sol, d);
  }
  return out;
}
function mapCages() {
  CO = Array(N * N);
  CAGES.forEach((cg, k) => cg.cells.forEach((i) => (CO[i] = k)));
}

// Candidates from row/column exclusion plus one pass of cage arithmetic.
function candAll(V) {
  const n2 = N * N,
    B = Array(n2);
  for (let i = 0; i < n2; i++) {
    if (V[i]) {
      B[i] = 0;
      continue;
    }
    let m = 0;
    for (const p of P[i]) if (V[p]) m |= 1 << V[p];
    B[i] = FULL & ~m;
  }
  const C = B.slice();
  for (const cg of CAGES) {
    const cs = cg.cells;
    if (cs.every((i) => V[i])) continue;
    const un = cs.map(() => 0);
    for (const t of cg.tu) {
      let ok = true;
      for (let j = 0; j < cs.length; j++) {
        const i = cs[j];
        if (V[i] ? V[i] !== t[j] : !((B[i] >> t[j]) & 1)) {
          ok = false;
          break;
        }
      }
      if (ok) for (let j = 0; j < cs.length; j++) un[j] |= 1 << t[j];
    }
    cs.forEach((i, j) => {
      if (!V[i]) C[i] &= un[j];
    });
  }
  return C;
}

// ---- Techniques. Each takes X = {V, C} and returns one step or null. ----
const dig = (m) => {
  const o = [];
  for (let v = 1; v < 10; v++) if ((m >> v) & 1) o.push(v);
  return o.length > 1 ? o.slice(0, -1).join(', ') + ' and ' + o[o.length - 1] : o.join('');
};
const validT = (cg, X) =>
  cg.tu.filter((t) => cg.cells.every((i, j) => (X.V[i] ? X.V[i] === t[j] : (X.C[i] >> t[j]) & 1)));
function comboTxt(cg, vt) {
  const desc = cg.op === '−' || cg.op === '÷';
  const s = [
    ...new Set(
      vt.map((t) =>
        t
          .slice()
          .sort((a, b) => (desc ? b - a : a - b))
          .join(cg.op),
      ),
    ),
  ];
  if (s.length > 4) return `one of ${s.length} combinations`;
  return s.length > 1 ? s.slice(0, -1).join(', ') + ' or ' + s[s.length - 1] : s[0];
}
const mkEl = (X, name, pat, m, cells, why) => {
  const el = [];
  let dm = 0;
  for (const i of cells) {
    const e = X.C[i] & m;
    if (!pat.includes(i) && !X.V[i] && e) {
      el.push([i, e]);
      dm |= e;
    }
  }
  return el.length ? { name, pat, tgt: el.map((x) => x[0]), elims: el, dm, why } : null;
};
const T_naked1 = (X) => {
  for (let i = 0; i < N * N; i++)
    if (!X.V[i] && pc(X.C[i]) === 1)
      return {
        name: 'Naked single',
        i,
        v: 31 - Math.clz32(X.C[i]),
        pat: CAGES[CO[i]].cells,
        tgt: [],
        why: 'Its row, column and cage rule out every other number for this cell.',
      };
  return null;
};
const T_hidden1 = (X) => {
  for (let u = 0; u < 2 * N; u++)
    for (let v = 1; v <= N; v++) {
      if (U[u].some((i) => X.V[i] === v)) continue;
      const s = U[u].filter((i) => !X.V[i] && (X.C[i] >> v) & 1);
      if (s.length === 1)
        return {
          name: 'Hidden single',
          i: s[0],
          v,
          pat: U[u],
          tgt: [],
          why: `${v} can only go in one place in this ${ln(u)}.`,
        };
    }
  return null;
};
const T_cage = (X) => {
  for (const cg of CAGES) {
    const cs = cg.cells;
    if (cs.every((i) => X.V[i])) continue;
    const vt = validT(cg, X);
    if (!vt.length) continue;
    const un = cs.map(() => 0);
    for (const t of vt) t.forEach((v, j) => (un[j] |= 1 << v));
    const el = [];
    let dm = 0;
    cs.forEach((i, j) => {
      if (!X.V[i]) {
        const r = X.C[i] & ~un[j];
        if (r) {
          el.push([i, r]);
          dm |= r;
        }
      }
    });
    if (el.length)
      return {
        name: 'Cage math',
        pat: cs,
        tgt: el.map((e) => e[0]),
        elims: el,
        dm,
        why:
          cs.length === 1
            ? `This cell is its own cage, so it must be ${cg.t}.`
            : `Given what's still possible around it, the ${lab(cg)} cage can only be ${comboTxt(cg, vt)}. That rules out ${dig(dm)} in the red cell${el.length > 1 ? 's' : ''}.`,
      };
  }
  return null;
};
const T_line = (X) => {
  for (const cg of CAGES) {
    const cs = cg.cells;
    if (cs.length < 2 || cs.every((i) => X.V[i])) continue;
    const vt = validT(cg, X);
    if (!vt.length) continue;
    for (const o of [0, 1]) {
      const f = o ? cc : rr;
      for (const L of new Set(cs.map(f)))
        for (let v = 1; v <= N; v++) {
          if (!vt.every((t) => t.some((x, j) => x === v && f(cs[j]) === L))) continue;
          const nmL = o ? 'column' : 'row',
            inL = cs.filter((i) => f(i) === L);
          const r = mkEl(
            X,
            'Cage claims a ' + nmL,
            inL,
            1 << v,
            (o ? CL : RW)[L].filter((i) => !cs.includes(i)),
            `Every way to fill the ${lab(cg)} cage puts a ${v} in its highlighted cells, which share one ${nmL}. So ${v} can't go anywhere else in that ${nmL}.`,
          );
          if (r) return r;
        }
    }
  }
  return null;
};
const T_naked = (k) => (X) => {
  for (let u = 0; u < 2 * N; u++) {
    const e = U[u].filter((i) => !X.V[i] && X.C[i] && pc(X.C[i]) <= k);
    if (e.length < k) continue;
    for (const cb of combos(e, k)) {
      let m = 0;
      for (const i of cb) m |= X.C[i];
      if (pc(m) !== k) continue;
      const r = mkEl(
        X,
        k === 2 ? 'Naked pair' : 'Naked triple',
        cb,
        m,
        U[u],
        `These ${k} cells can only hold ${dig(m)} between them, so those numbers can't go anywhere else in this ${ln(u)}.`,
      );
      if (r) return r;
    }
  }
  return null;
};
const T_hidden = (k) => (X) => {
  for (let u = 0; u < 2 * N; u++) {
    const ds = digits().filter((v) => !U[u].some((i) => X.V[i] === v));
    if (ds.length <= k) continue;
    for (const cb of combos(ds, k)) {
      let dm = 0;
      for (const v of cb) dm |= 1 << v;
      const cs = U[u].filter((i) => !X.V[i] && X.C[i] & dm);
      if (cs.length !== k || !cb.every((v) => cs.some((i) => (X.C[i] >> v) & 1))) continue;
      const el = [];
      let x = 0;
      for (const i of cs) {
        const y = X.C[i] & ~dm;
        if (y) {
          el.push([i, y]);
          x |= y;
        }
      }
      if (el.length)
        return {
          name: k === 2 ? 'Hidden pair' : 'Hidden triple',
          pat: cs,
          tgt: cs,
          elims: el,
          dm: x,
          why: `In this ${ln(u)}, ${dig(dm)} can only go in these ${k} cells, so every other number can be removed from them.`,
        };
    }
  }
  return null;
};
const T_xwing = (X) => {
  for (let v = 1; v <= N; v++) {
    const m = 1 << v;
    for (const o of [0, 1]) {
      const at = (r, c) => (o ? c * N + r : r * N + c),
        base = [];
      for (let r = 0; r < N; r++) {
        const cs = [];
        for (let c = 0; c < N; c++) if (X.C[at(r, c)] & m) cs.push(c);
        if (cs.length === 2) base.push([r, cs]);
      }
      for (const [a, b] of combos(base, 2)) {
        if (a[1][0] !== b[1][0] || a[1][1] !== b[1][1]) continue;
        const pat = [at(a[0], a[1][0]), at(a[0], a[1][1]), at(b[0], b[1][0]), at(b[0], b[1][1])],
          cells = [];
        for (const c of a[1])
          for (let r = 0; r < N; r++) if (r !== a[0] && r !== b[0]) cells.push(at(r, c));
        const L = o ? 'columns' : 'rows',
          K = o ? 'rows' : 'columns';
        const res = mkEl(
          X,
          'X-Wing',
          pat,
          m,
          cells,
          `In two ${L}, ${v} only has two spots, and they line up in the same two ${K}. ${v} has to fill one in each, so it can't be anywhere else in those ${K}.`,
        );
        if (res) return res;
      }
    }
  }
  return null;
};
// Level 1: singles + cage math | Level 2: cage claims a line, pairs | Level 3: triples, X-Wing
const TECH = [
  [1, T_naked1],
  [1, T_hidden1],
  [1, T_cage],
  [2, T_line],
  [2, T_naked(2)],
  [2, T_hidden(2)],
  [3, T_naked(3)],
  [3, T_hidden(3)],
  [3, T_xwing],
];
function applyStep(X, s) {
  if (s.elims) for (const [i, m] of s.elims) X.C[i] &= ~m;
  else {
    X.V[s.i] = s.v;
    X.C[s.i] = 0;
    for (const p of P[s.i]) X.C[p] &= ~(1 << s.v);
  }
}
/**
 * Solves the current cages from an empty grid using techniques up to level `max`.
 * Returns { top, n2, n3 } (hardest level used and how many level-2 / level-3 steps),
 * or { top: 0, V } with the partly filled grid if it got stuck. A logic solve means
 * the solution is unique.
 */
function grade(max) {
  const V = Array(N * N).fill(0),
    X = { V, C: candAll(V) },
    T = TECH.filter((t) => t[0] <= max);
  let left = N * N,
    top = 1,
    n2 = 0,
    n3 = 0;
  while (left > 0) {
    let s = null,
      l = 0;
    for (const [lv, f] of T) {
      s = f(X);
      if (s) {
        l = lv;
        break;
      }
    }
    if (!s) return { top: 0, V };
    if (l > top) top = l;
    if (l === 2) n2++;
    if (l === 3) n3++;
    if (!s.elims) left--;
    applyStep(X, s);
  }
  return { top, n2, n3 };
}
// When the solver is stuck, split one unsolved cell off into its own cage.
function repair(sol, V, d) {
  const pool = [...Array(N * N).keys()].filter((i) => !V[i] && CAGES[CO[i]].cells.length > 1);
  if (!pool.length) return false;
  const i = pool[(rng() * pool.length) | 0],
    ci = CO[i],
    rest = CAGES[ci].cells.filter((x) => x !== i);
  CAGES.splice(ci, 1);
  const one = { cells: [i] };
  setOp(one, sol, d);
  CAGES.push(one);
  const seen = new Set();
  for (const s of rest) {
    if (seen.has(s)) continue;
    const comp = [s];
    seen.add(s);
    for (let q = 0; q < comp.length; q++)
      for (const nb of nbs(comp[q]))
        if (rest.includes(nb) && !seen.has(nb)) {
          seen.add(nb);
          comp.push(nb);
        }
    const c2 = { cells: comp.sort((a, b) => a - b) };
    setOp(c2, sol, d);
    CAGES.push(c2);
  }
  mapCages();
  return true;
}

/**
 * Makes a puzzle: { sol, cages, n, seed }. The size comes from the seed. Puzzles are only
 * kept if the logic solver (and so a human) can solve them without guessing, and the
 * requested level is the hardest technique needed. Logic-solvable => unique solution.
 * As a side effect the geometry globals (N, CAGES, ...) are left set for this puzzle.
 */
function generate(d, seed = makeSeed(d, N)) {
  const ps = parseSeed(seed);
  if (!ps) throw new Error('Invalid seed: ' + seed);
  geom(ps.size);
  const want = { easy: 1, medium: 2, hard: 3 }[d],
    // Attempts are cheap on small grids and costly on big ones, so Hard scales the count by size.
    tries = {
      easy: 8,
      medium: 60,
      hard: { 4: 150, 5: 500, 6: 600, 7: 600, 8: 350, 9: 200 }[ps.size],
    }[d];
  const outsideRng = rng;
  rng = mulberry32(hashSeed(ps.seed)); // all randomness below comes from the seed
  try {
    let best = null,
      bs = -1e9;
    // Fixed attempt counts (no time limits) so a seed gives the same puzzle on any device.
    for (let a = 0; a < tries; a++) {
      const sol = latin();
      CAGES = makeCages(sol, d);
      mapCages();
      let r = grade(want),
        fixes = 0;
      while (!r.top && repair(sol, r.V, d)) {
        fixes++;
        r = grade(want);
      }
      if (!r.top) continue;
      const singles = CAGES.filter((c) => c.cells.length === 1).length;
      const sc =
        (r.top === want ? 1000 : 0) -
        (want === 3 ? 12 * Math.min(r.n3, 6) + r.n2 : want === 2 ? 2 * Math.min(r.n2, 8) : 0) -
        (want === 1 ? 5 : 3) * singles -
        2 * fixes;
      if (sc > bs) {
        bs = sc;
        best = { sol, cages: CAGES, n: N, seed: ps.seed };
      }
      if (r.top === want && ((want === 2 && r.n2 >= 4) || (want === 3 && r.n3 >= 2))) break;
    }
    CAGES = best.cages;
    mapCages();
    return best;
  } finally {
    rng = outsideRng;
  }
}
