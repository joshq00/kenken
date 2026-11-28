/**
 * Game state and rendering: board DOM, number input, notes, errors,
 * timer, win detection and the Auto/Trim notes tools.
 *
 * State lives in the global `S` (one object per game) plus a few UI globals
 * (`sel`, `noteMode`, `paused`, `HX` = current hint, `size` = chosen grid size).
 */
let S = {},
  tappedCell = -1, // square last selected by tapping (see the cell tap handler)
  diff = 'medium',
  size = 6,
  sel = -1,
  noteMode = false,
  HX = null,
  tick = null,
  paused = false;
const board = $('#board'),
  pad = $('#pad');

/** Number pad and note grids use the same shape: columns per row for each grid size. */
const padCols = (n) => (n === 4 ? 2 : n <= 6 ? 3 : n <= 8 ? 4 : 3);

/** Cell size drives the font sizes (set as --cs on the board). */
function sizeVars() {
  board.style.setProperty('--cs', board.clientWidth / N + 'px');
}
try {
  new ResizeObserver(sizeVars).observe(board);
} catch (e) {}

/** (Re)builds the board and number pad for the current N and cages. */
function buildBoard() {
  board.innerHTML = '';
  board.style.gridTemplateColumns = `repeat(${N}, minmax(0, 1fr))`;
  board.style.gridTemplateRows = `repeat(${N}, minmax(0, 1fr))`;
  board.style.setProperty('--nc', padCols(N));
  const B = 'var(--bold)',
    T = 'var(--line)';
  for (let i = 0; i < N * N; i++) {
    const d = document.createElement('div'),
      r = rr(i),
      c = cc(i),
      k = CO[i],
      sh = [];
    d.className = 'c';
    // Thin lines inside a cage, heavy walls between cages.
    if (c < N - 1) d.style.borderRight = `1px solid ${CO[i + 1] !== k ? B : T}`;
    if (r < N - 1) d.style.borderBottom = `1px solid ${CO[i + N] !== k ? B : T}`;
    if (r && CO[i - N] !== k) sh.push(`inset 0 1px 0 ${B}`);
    if (r < N - 1 && CO[i + N] !== k) sh.push(`inset 0 -1px 0 ${B}`);
    if (c && CO[i - 1] !== k) sh.push(`inset 1px 0 0 ${B}`);
    if (c < N - 1 && CO[i + 1] !== k) sh.push(`inset -1px 0 0 ${B}`);
    if (sh.length) d.style.boxShadow = sh.join(',');
    d.onclick = () => {
      if (!S.vals) return;
      // Tapping the already-selected square again flips notes mode, like the Notes button.
      // (Only a square you selected by tapping counts: the one picked automatically at the
      // start of a game, or by the arrow keys, needs one tap first.)
      if (i === sel && i === tappedCell && !paused && !S.done) noteMode = !noteMode;
      sel = tappedCell = i;
      HX = null;
      render();
    };
    board.appendChild(d);
  }
  const cols = padCols(N);
  pad.innerHTML = '';
  pad.style.setProperty('--pcols', cols);
  pad.style.setProperty('--prows', Math.ceil(N / cols));
  for (let v = 1; v <= N; v++) {
    const b = document.createElement('button');
    b.textContent = v;
    b.dataset.v = v;
    b.onclick = () => input(v);
    pad.appendChild(b);
  }
  sizeVars();
}

/**
 * Starts a new game at the current difficulty and size. Pass a seed string to replay a puzzle,
 * and a saved game (see save.js) to carry on where it was left.
 */
function newGame(seed, saved) {
  clearInterval(tick);
  $('#ov').classList.remove('show');
  msg(`Generating a ${size}×${size} ${diff} puzzle…`);
  board.style.opacity = 0.4;
  setTimeout(() => {
    const g = generate(diff, typeof seed === 'string' ? seed : makeSeed(diff, size));
    board.style.opacity = 1;
    start(g);
    if (saved) applySave(saved); // picks up a saved game if it fits this puzzle
  }, 30);
}
function start({ sol, cages, n, seed }) {
  geom(n);
  CAGES = cages;
  mapCages();
  size = n;
  diff = SEED_LEVELS[seed[0]];
  S = {
    seed,
    sol,
    vals: Array(N * N).fill(0),
    notes: Array(N * N).fill(0),
    elim: Array(N * N).fill(0),
    redo: [],
    hist: [],
    mist: 0,
    hints: 0,
    t: 0,
    done: false,
  };
  buildBoard();
  // Start on a one-cell cage if there is one (it is a free answer), else the first cell.
  const one = CAGES.find((c) => c.cells.length === 1);
  sel = one ? one.cells[0] : 0;
  tappedCell = -1;
  HX = null;
  paused = false;
  board.classList.remove('pause');
  $('#pz').innerHTML = ICON_PAUSE;
  $('#ov').classList.remove('show');
  msg('');
  $('#seedText').textContent = seed;
  syncChoosers();
  clearInterval(tick);
  tick = setInterval(() => {
    if (!paused && !S.done) {
      S.t++;
      time();
    }
  }, 1000);
  time();
  render();
}
function time() {
  const t = S.t;
  $('#tm').textContent = ((t / 60) | 0) + ':' + String(t % 60).padStart(2, '0');
}
function msg(t) {
  $('#msg').textContent = t;
}
function snap() {
  S.hist.push({ v: S.vals.slice(), n: S.notes.slice(), e: S.elim.slice() });
  if (S.hist.length > 200) S.hist.shift();
  S.redo = [];
  FL = {};
}

function input(v) {
  if (!S.vals || S.done || paused || sel < 0 || v > N) return;
  HX = null;
  msg('');
  if (noteMode) {
    if (S.vals[sel]) return;
    snap();
    S.notes[sel] ^= 1 << v;
  } else {
    snap();
    if (S.vals[sel] === v) {
      S.vals[sel] = 0;
    } else {
      S.vals[sel] = v;
      S.notes[sel] = 0;
      if (v !== S.sol[sel]) S.mist++;
      if ($('#oClean').checked) for (const p of P[sel]) S.notes[p] &= ~(1 << v);
    }
  }
  render();
  check();
}
function erase() {
  if (!S.vals || S.done || paused || sel < 0) return;
  if (!S.vals[sel] && !S.notes[sel]) return;
  snap();
  S.vals[sel] = 0;
  S.notes[sel] = 0;
  render();
}
function check() {
  if (S.vals.every((v, i) => v === S.sol[i])) {
    S.done = true;
    HX = null;
    clearInterval(tick);
    $('#ovt').textContent =
      `${N}×${N} ${diff} in ${$('#tm').textContent} with ${S.mist} mistake${S.mist == 1 ? '' : 's'} and ${S.hints} hint${S.hints == 1 ? '' : 's'}.`;
    setTimeout(() => $('#ov').classList.add('show'), 350);
  }
}

const conflict = (i) => {
  const v = S.vals[i];
  return v && P[i].some((p) => S.vals[p] === v);
};
const wrong = (i) => S.vals[i] && S.vals[i] !== S.sol[i];
/** A cage whose cells are all filled but whose numbers don't make the clue. */
const cageBad = (cg) =>
  cg.cells.every((i) => S.vals[i]) && OPS[cg.op](cg.cells.map((i) => S.vals[i])) !== cg.t;

function render() {
  const cells = board.children,
    sv = sel >= 0 ? S.vals[sel] : 0,
    showErr = $('#oErr').checked,
    peer = $('#oPeer').checked,
    cageHl = $('#oCage').checked,
    selCage = sel >= 0 ? CO[sel] : -1,
    gh = {};
  if (HX && HX.elims) for (const [i, m] of HX.elims) gh[i] = (gh[i] || 0) | m;
  for (const i in FL) gh[i] = (gh[i] || 0) | FL[i].r;
  for (let i = 0; i < N * N; i++) {
    const el = cells[i],
      v = S.vals[i],
      cg = CAGES[CO[i]];
    let cl = 'c';
    if (v) cl += ' u';
    if (sel >= 0) {
      if (i === sel) cl += ' sel';
      else if ((peer && P[sel].includes(i)) || (cageHl && CO[i] === selCage)) cl += ' p';
      if (sv && v === sv && i !== sel) cl += ' s2';
    }
    if (HX) {
      if (HX.i === i && i !== sel) cl += ' hl';
      if (HX.pat && HX.pat.includes(i)) cl += ' hp';
      if (HX.tgt && HX.tgt.includes(i)) cl += ' ht';
    }
    if (FL[i]) cl += ' fl';
    if (v && ((showErr && wrong(i)) || (!showErr && conflict(i)))) cl += ' bad';
    el.className = cl;
    // The clue sits in the cage's top-left cell.
    let h =
      cg.cells[0] === i ? `<span class="lb${cageBad(cg) ? ' bad' : ''}">${lab(cg)}</span>` : '';
    if (v) h += `<span class="v">${v}</span>`;
    else {
      const m = S.notes[i];
      if (m || gh[i]) {
        h += '<div class="n">';
        for (let k = 1; k <= N; k++) {
          const x = ((gh[i] || 0) >> k) & 1,
            on = (m >> k) & 1;
          h += `<span class="${x ? 'x' : sv === k && on ? 'm' : ''}${(((FL[i] && FL[i].a) || 0) >> k) & 1 ? ' f' : ''}">${on || x ? k : ''}</span>`;
        }
        h += '</div>';
      }
    }
    el.innerHTML = h;
  }
  const cnt = Array(N + 1).fill(0);
  S.vals.forEach((v) => cnt[v]++);
  pad.querySelectorAll('button').forEach((b) => b.classList.toggle('done', cnt[b.dataset.v] >= N));
  $('#mist').textContent = 'Mistakes: ' + S.mist;
  $('#note').classList.toggle('on', noteMode);
  $('#hn').textContent = 'Hints: ' + S.hints;
  $('#undo').style.opacity = S.hist.length ? 1 : 0.4;
  $('#redo').style.opacity = S.redo.length ? 1 : 0.4;
  scheduleSave();
}

/** What each empty cell can still be: row/column/cage logic minus hinted-away candidates. */
const effAll = () => candAll(S.vals).map((m, i) => (S.vals[i] ? 0 : m & ~S.elim[i]));

$('#erase').onclick = erase;
$('#note').onclick = () => {
  noteMode = !noteMode;
  render();
};
$('#auto').onclick = () => {
  if (!S.vals || S.done || paused) return;
  snap();
  const E = effAll();
  for (let i = 0; i < N * N; i++) if (!S.vals[i]) S.notes[i] = E[i];
  msg('Filled in every candidate that fits its row, column and cage.');
  render();
};
$('#trim').onclick = () => {
  if (!S.vals || S.done || paused) return;
  snap();
  const C = candAll(S.vals);
  let n = 0;
  for (let i = 0; i < N * N; i++) {
    if (S.vals[i]) {
      S.notes[i] = 0;
      continue;
    }
    const o = S.notes[i];
    S.notes[i] &= C[i];
    if (S.notes[i] !== o) n++;
  }
  msg(n ? `Cleaned up ${n} cell${n == 1 ? '' : 's'}.` : 'Nothing to trim.');
  render();
};
$('#ovn').onclick = () => newGame();
$('#ovc').onclick = () => $('#ov').classList.remove('show');
$('#oErr').onchange = render;
$('#oPeer').onchange = render;
$('#oCage').onchange = render;
$('#oTint').onchange = () => board.classList.toggle('notint', !$('#oTint').checked);

/** Difficulty and size choosers: tapping one starts a new puzzle. */
function setDiff(d) {
  diff = d;
  syncChoosers();
}
function setSize(n) {
  size = n;
  syncChoosers();
}
function syncChoosers() {
  document
    .querySelectorAll('#diff button')
    .forEach((b) => b.classList.toggle('on', b.dataset.d === diff));
  document
    .querySelectorAll('#size button')
    .forEach((b) => b.classList.toggle('on', +b.dataset.n === size));
}
document.querySelectorAll('#diff button').forEach(
  (b) =>
    (b.onclick = () => {
      setDiff(b.dataset.d);
      newGame();
    }),
);
document.querySelectorAll('#size button').forEach(
  (b) =>
    (b.onclick = () => {
      setSize(+b.dataset.n);
      menuOpen(false);
      newGame();
    }),
);
