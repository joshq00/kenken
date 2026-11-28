/** Entry point: runs last, once every other script has loaded. */
// A shared link like ?seed=M6-7K3F2Q opens that exact puzzle. With no link, carry on the saved
// game if there is one; otherwise start a random puzzle.
const linked = parseSeed(new URLSearchParams(location.search).get('seed')),
  saved = loadSave();
if (linked) {
  setDiff(linked.difficulty);
  setSize(linked.size);
  // Opening the link of the game you already have in progress resumes it.
  newGame(linked.seed, saved && saved.seed === linked.seed ? saved : undefined);
} else if (saved) {
  const ps = parseSeed(saved.seed);
  setDiff(ps.difficulty);
  setSize(ps.size);
  newGame(ps.seed, saved);
} else {
  newGame();
}
