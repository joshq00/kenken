/**
 * Saves the game in progress to localStorage so closing the app (or the browser killing the
 * tab) never loses it. Only the player's moves are stored: the puzzle itself is rebuilt from
 * its seed, which always gives the same cages. A fingerprint of the solution is saved too, so
 * if a later version of the app ever changed how puzzles are made, the stale save is ignored
 * instead of being applied to a different puzzle.
 */
const SAVE_KEY = 'game',
  SAVE_VERSION = 1,
  SAVE_UNDO = 50; // how much undo history to keep across a restart

/** Writes the current game now. A finished game clears the save. */
function saveGame() {
  clearTimeout(saveTimer);
  if (!S.vals) return;
  if (S.done) return store.set(SAVE_KEY, null);
  store.set(SAVE_KEY, {
    v: SAVE_VERSION,
    seed: S.seed,
    sig: S.sol.join(''),
    vals: S.vals,
    notes: S.notes,
    elim: S.elim,
    mist: S.mist,
    hints: S.hints,
    hk: S.hintKey, // so a hint that is still showing is not charged again after a restart
    t: S.t,
    sel,
    hist: S.hist.slice(-SAVE_UNDO),
  });
}
/** Called after every change; batches rapid taps into one write. */
let saveTimer = 0;
function scheduleSave() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(saveGame, 300);
}

/** The saved game if it looks usable (right version, valid seed), else null. */
function loadSave() {
  const d = store.get(SAVE_KEY, null);
  return d && d.v === SAVE_VERSION && d.seed && parseSeed(d.seed) ? d : null;
}

const okArr = (a, max) =>
  Array.isArray(a) &&
  a.length === N * N &&
  a.every((x) => Number.isInteger(x) && x >= 0 && x <= max);
/** Puts saved moves onto the freshly built puzzle `S`. Returns false (and changes nothing) if the save does not fit. */
function applySave(d) {
  try {
    if (d.sig !== S.sol.join('')) return false;
    const full = (1 << (N + 1)) - 1;
    if (!okArr(d.vals, N) || !okArr(d.notes, full) || !okArr(d.elim, full)) return false;
    const hist = (Array.isArray(d.hist) ? d.hist : []).filter(
      (h) => h && okArr(h.v, N) && okArr(h.n, full) && okArr(h.e, full),
    );
    if (d.vals.every((v, i) => v === S.sol[i])) return false; // already solved: start fresh
    S.vals = d.vals;
    S.notes = d.notes;
    S.elim = d.elim;
    S.hist = hist;
    S.mist = Math.max(0, d.mist | 0);
    S.hints = Math.max(0, d.hints | 0);
    S.hintKey = typeof d.hk === 'string' ? d.hk : undefined;
    S.t = Math.max(0, d.t | 0);
    if (Number.isInteger(d.sel) && d.sel >= 0 && d.sel < N * N) sel = d.sel;
    time();
    msg('Welcome back. Picking up where you left off.');
    render();
    return true;
  } catch (e) {
    return false;
  }
}

// Save while playing (the clock keeps running with no taps), and the moment the page is hidden
// or closed, which is the last chance on phones.
setInterval(() => {
  if (S.vals && !S.done && !paused) saveGame();
}, 5000);
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') saveGame();
});
addEventListener('pagehide', saveGame);
