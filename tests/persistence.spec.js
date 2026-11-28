// The game in progress is saved as you play and restored on the next visit.
const { test, expect } = require('@playwright/test');
const { load, ready, fresh, cell, firstEmpty, solutionAt, place, openMenu } = require('./helpers');

/** Everything about the player's progress, as one comparable object. */
const progress = (page) =>
  page.evaluate(() => ({
    seed: S.seed,
    vals: S.vals,
    notes: S.notes,
    elim: S.elim,
    mist: S.mist,
    hints: S.hints,
    undo: S.hist.length,
  }));

/** Plays a few moves: right and wrong numbers, notes, a hint. Returns the progress. */
async function play(page) {
  await page.click('#auto');
  const i = await firstEmpty(page);
  await place(page, i, await solutionAt(page, i));
  const j = await page.evaluate(() => S.vals.findIndex((v) => !v));
  await place(page, j, ((await solutionAt(page, j)) % 6) + 1); // a mistake
  await page.click('#hint');
  await page.click('#hint');
}

test('closing and reopening the app picks up the game exactly where it was left', async ({
  page,
}) => {
  await load(page);
  await fresh(page, 'medium');
  await play(page);
  const before = await progress(page);
  expect(before.mist).toBe(1);
  expect(before.hints).toBe(1);

  await page.reload(); // straight away: no waiting for any timer
  await ready(page);
  const after = await progress(page);
  expect(after).toEqual(before);
  await expect(page.locator('#msg')).toContainText('Welcome back');
  await expect(page.locator('#mist')).toHaveText('Mistakes: 1');
  // The board on screen shows the restored numbers and the right cages.
  expect(await page.locator('#board .v').count()).toBe(before.vals.filter(Boolean).length);
  expect(await page.locator('#board .lb').count()).toBe(await page.evaluate(() => CAGES.length));
});

test('size and difficulty come back with the game, and the choosers show them', async ({
  page,
}) => {
  await load(page);
  await fresh(page, 'hard', 5);
  await page.reload();
  await ready(page);
  expect(await page.evaluate(() => [N, diff, S.seed[0], S.seed[1]])).toEqual([5, 'hard', 'H', '5']);
  await expect(page.locator('#diff button[data-d=hard]')).toHaveClass(/on/);
  await expect(page.locator('#size button[data-n="5"]')).toHaveClass(/on/);
  await expect(page.locator('#pad button')).toHaveCount(5);
});

test('the clock is saved too, and keeps counting from where it stopped', async ({ page }) => {
  await load(page);
  await fresh(page, 'easy');
  await page.evaluate(() => {
    S.t = 125;
    time();
    render();
  });
  await page.reload();
  await ready(page);
  expect(await page.evaluate(() => S.t)).toBeGreaterThanOrEqual(125);
  expect(await page.evaluate(() => S.t)).toBeLessThan(135);
  await expect(page.locator('#tm')).toHaveText(/^2:0\d$/);
});

test('undo still works after coming back, and the selected cell is remembered', async ({
  page,
}) => {
  await load(page);
  await fresh(page, 'easy');
  const i = await firstEmpty(page);
  await place(page, i, await solutionAt(page, i));
  await page.reload();
  await ready(page);
  expect(await page.evaluate(() => sel)).toBe(i);
  expect(await page.evaluate((i) => S.vals[i], i)).toBeGreaterThan(0);
  await page.click('#undo');
  expect(await page.evaluate((i) => S.vals[i], i)).toBe(0);
  // Redo is not kept across a restart.
  await page.reload();
  await ready(page);
  expect(await page.evaluate(() => S.redo.length)).toBe(0);
});

test('moves made a moment before the tab is closed are not lost', async ({ page }) => {
  await load(page);
  await fresh(page, 'easy');
  const i = await firstEmpty(page);
  const d = await solutionAt(page, i);
  await cell(page, i).click();
  await page.keyboard.press(String(d));
  // Hiding the page (switching apps on a phone) writes the save immediately.
  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('kk.game')));
  expect(saved.vals[i]).toBe(d);
});

test('a finished game is not restored: reopening starts a new puzzle', async ({ page }) => {
  await load(page);
  await fresh(page, 'easy');
  const seed = await page.evaluate(() => S.seed);
  await page.evaluate(() => {
    const i = S.vals.findIndex((v) => !v);
    S.vals = S.sol.slice();
    S.vals[i] = 0;
    sel = i;
    input(S.sol[i]);
  });
  await expect(page.locator('#ov')).toHaveClass(/show/);
  await page.reload();
  await ready(page);
  expect(await page.evaluate(() => S.seed)).not.toBe(seed);
  expect(await page.evaluate(() => S.vals.every((v) => !v))).toBe(true);
  expect(await page.evaluate(() => localStorage.getItem('kk.game'))).not.toContain(seed);
});

test('starting a new game replaces the saved one', async ({ page }) => {
  await load(page);
  await fresh(page, 'easy');
  await play(page);
  const old = await page.evaluate(() => S.seed);
  await page.click('#diff button[data-d=medium]');
  await page.waitForFunction((old) => !!S.vals && S.seed !== old, old);
  await ready(page);
  const now = await page.evaluate(() => S.seed);
  await page.reload();
  await ready(page);
  expect(await page.evaluate(() => S.seed)).toBe(now);
  expect(await page.evaluate(() => S.vals.every((v) => !v))).toBe(true);
});

test('loading a seed from the menu replaces the saved game too', async ({ page }) => {
  await load(page);
  await fresh(page, 'easy');
  await play(page);
  await openMenu(page);
  await page.fill('#seedIn', 'e4-abc234');
  await page.click('#loadSeed');
  await page.waitForFunction(() => S.vals && S.seed === 'E4-ABC234');
  await ready(page);
  await page.reload();
  await ready(page);
  expect(await page.evaluate(() => S.seed)).toBe('E4-ABC234');
});

test.describe('shared links and saved games', () => {
  test('a link to a different puzzle starts that puzzle instead', async ({ page }) => {
    await load(page);
    await fresh(page, 'easy');
    await play(page);
    await page.goto('/?seed=M7-ABC234');
    await ready(page);
    expect(await page.evaluate(() => S.seed)).toBe('M7-ABC234');
    expect(await page.evaluate(() => S.vals.every((v) => !v))).toBe(true);
  });

  test('a link to the puzzle you already have in progress resumes it', async ({ page }) => {
    await load(page);
    await fresh(page, 'easy');
    await play(page);
    const before = await progress(page);
    await page.goto('/?seed=' + before.seed);
    await ready(page);
    expect(await progress(page)).toEqual(before);
  });
});

test.describe('bad or outdated saves are ignored', () => {
  /** Saves a played game, edits the saved copy with `edit`, and reopens the app. */
  async function reopenWith(page, edit) {
    await load(page);
    await fresh(page, 'medium');
    await play(page);
    await page.evaluate((src) => {
      saveGame();
      const d = JSON.parse(localStorage.getItem('kk.game'));
      new Function('d', src)(d);
      localStorage.setItem('kk.game', JSON.stringify(d));
      S.vals = null; // so the page's own save-on-close cannot overwrite the edited copy
    }, edit);
    await page.reload();
    await ready(page);
  }
  const blank = (page) => page.evaluate(() => S.vals.every((v) => !v));

  test('garbage in storage does not break the app', async ({ page }) => {
    await load(page);
    await page.evaluate(() => localStorage.setItem('kk.game', '{not json'));
    await page.reload();
    await ready(page);
    expect(await blank(page)).toBe(true);
  });

  test('a save whose numbers have the wrong shape is ignored', async ({ page }) => {
    await reopenWith(page, 'd.vals = d.vals.slice(0, 5);');
    expect(await blank(page)).toBe(true);
  });

  test('a save with numbers out of range is ignored', async ({ page }) => {
    await reopenWith(page, 'd.vals[0] = 42;');
    expect(await blank(page)).toBe(true);
  });

  test('a save for a puzzle that no longer matches its seed is ignored', async ({ page }) => {
    // Pretend a later version generates different puzzles for the same seed.
    await reopenWith(page, 'd.sig = d.sig.replace(/\\d/, (c) => String((+c % 6) + 1));');
    expect(await blank(page)).toBe(true);
  });

  test('an unknown save version is ignored and a new puzzle starts', async ({ page }) => {
    await reopenWith(page, 'd.v = 99;');
    expect(await blank(page)).toBe(true);
  });

  test('a save for an invalid seed is ignored', async ({ page }) => {
    await reopenWith(page, "d.seed = 'nonsense';");
    expect(await blank(page)).toBe(true);
  });
});
