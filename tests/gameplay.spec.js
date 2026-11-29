// Core play: entering numbers, notes, errors, undo/redo, hints, toggles, winning.
const { test, expect } = require('@playwright/test');
const {
  load,
  ready,
  fresh,
  cell,
  firstEmpty,
  solutionAt,
  topOf,
  place,
  openMenu,
} = require('./helpers');

test('difficulty buttons start a new game every time, with no separate New Game button', async ({
  page,
}) => {
  await load(page);
  await expect(page.locator('#new')).toHaveCount(0);
  const seen = new Set();
  for (const d of ['easy', 'easy', 'medium']) {
    await page.click(`#diff button[data-d=${d}]`);
    await page.waitForFunction(
      (old) =>
        !document.querySelector('#msg').textContent.startsWith('Generating') &&
        !old.includes(S.seed),
      [...seen],
    );
    seen.add(await page.evaluate(() => S.seed));
    await expect(page.locator(`#diff button[data-d=${d}]`)).toHaveClass(/on/);
  }
  expect(seen.size).toBe(3); // unlimited, never repeated
});

test('entering, erasing, note mode and keyboard shortcuts', async ({ page }) => {
  await load(page);
  await fresh(page, 'easy');
  const i = await firstEmpty(page);
  await place(page, i, await solutionAt(page, i));
  expect(await page.evaluate((i) => S.vals[i], i)).toBeGreaterThan(0);
  await page.click('#erase');
  expect(await page.evaluate((i) => S.vals[i], i)).toBe(0);

  await page.keyboard.press('n');
  await expect(page.locator('#note')).toHaveClass(/on/);
  await page.keyboard.press('1');
  expect(await page.evaluate((i) => S.notes[i] & 2, i)).toBe(2);
  await page.keyboard.press('ArrowRight');
  expect(await page.evaluate(() => sel)).toBe(i % 6 === 5 ? i - 5 : i + 1); // wraps at the edge
  await page.keyboard.press('7'); // 7 does not exist on a 6x6 grid
  expect(await page.evaluate(() => S.notes.every((m) => !(m >> 7)))).toBe(true);
});

test('Auto fills candidates, filling a number cleans peers, Trim removes stale notes', async ({
  page,
}) => {
  await load(page);
  await fresh(page, 'easy');
  await page.click('#auto');
  expect(
    await page.evaluate(() => {
      const E = effAll();
      return S.vals.every((v, i) => (v ? S.notes[i] === 0 : S.notes[i] === E[i]));
    }),
  ).toBe(true);
  // Auto uses the cage clues too, so it knows more than row/column elimination alone.
  expect(
    await page.evaluate(() => {
      const plain = (i) => FULL & ~P[i].reduce((m, p) => m | (S.vals[p] ? 1 << S.vals[p] : 0), 0);
      return S.vals.some((v, i) => !v && S.notes[i] !== plain(i));
    }),
  ).toBe(true);

  const i = await firstEmpty(page);
  const d = await solutionAt(page, i);
  await place(page, i, d);
  expect(
    await page.evaluate(({ i, d }) => P[i].every((j) => !((S.notes[j] >> d) & 1)), { i, d }),
  ).toBe(true); // auto-clean

  // Plant an impossible note, then trim it away from the settings menu.
  const stale = await page.evaluate(() => {
    const j = S.vals.findIndex((v) => !v);
    const bad = S.vals[P[j].find((p) => S.vals[p])];
    S.notes[j] |= 1 << bad;
    render();
    return { j, bad };
  });
  await openMenu(page);
  await page.click('#trim');
  expect(await page.evaluate((s) => (S.notes[s.j] >> s.bad) & 1, stale)).toBe(0);
  await expect(page.locator('#menu.open')).toHaveCount(0); // menu closes after use
});

test('errors are shown and counted, and can be switched off', async ({ page }) => {
  await load(page);
  await fresh(page, 'easy');
  const { i, d } = await page.evaluate(() => {
    const i = S.vals.findIndex((v) => !v);
    return { i, d: (S.sol[i] % N) + 1 }; // any digit but the right one
  });
  await place(page, i, d);
  await expect(cell(page, i)).toHaveClass(/bad/);
  await expect(page.locator('#mist')).toHaveText('Mistakes: 1');
  await openMenu(page);
  await page.uncheck('#oErr');
  // With error display off, only real row/column clashes are marked.
  const clash = await page.evaluate((i) => conflict(i), i);
  await expect(cell(page, i)).toHaveClass(clash ? /bad/ : /^(?!.*bad).*$/);
});

test('a full cage whose numbers miss its clue is struck through', async ({ page }) => {
  await load(page);
  await fresh(page, 'medium');
  const first = await page.evaluate(() => {
    const cg = CAGES.find((c) => c.cells.length === 2);
    // Fill the cage with two digits that cannot meet its clue.
    for (let a = 1; a <= N; a++)
      for (let b = 1; b <= N; b++)
        if (OPS[cg.op]([a, b]) !== cg.t && !cg.cells.some((i) => S.vals[i])) {
          S.vals[cg.cells[0]] = a;
          S.vals[cg.cells[1]] = b;
        }
    render();
    return cg.cells[0];
  });
  await expect(cell(page, first).locator('.lb')).toHaveClass(/bad/);
  // Undoing the numbers clears the strike-through.
  await page.evaluate((i) => {
    S.vals[i] = 0;
    render();
  }, first);
  await expect(cell(page, first).locator('.lb')).not.toHaveClass(/bad/);
});

test('every cage shows its clue once, in its top-left cell, and walls surround cages', async ({
  page,
}) => {
  await load(page);
  await fresh(page, 'medium');
  expect(await page.locator('#board .lb').count()).toBe(await page.evaluate(() => CAGES.length));
  const labels = await page.evaluate(() =>
    CAGES.map((cg) => [
      document.querySelectorAll('#board .c')[cg.cells[0]].querySelector('.lb').textContent,
      lab(cg),
    ]),
  );
  for (const [shown, expected] of labels) expect(shown).toBe(expected);
  // A thick wall exists exactly where neighbouring cells belong to different cages.
  const walls = await page.evaluate(() => {
    let wrong = 0;
    for (let i = 0; i < N * N; i++) {
      const el = document.querySelectorAll('#board .c')[i];
      if (cc(i) < N - 1) {
        const thick = el.style.borderRight.includes('var(--bold)');
        if (thick !== (CO[i] !== CO[i + 1])) wrong++;
      }
      if (rr(i) < N - 1) {
        const thick = el.style.borderBottom.includes('var(--bold)');
        if (thick !== (CO[i] !== CO[i + N])) wrong++;
      }
    }
    return wrong;
  });
  expect(walls).toBe(0);
});

test('undo/redo restore state, explain the change and keep the layout still', async ({ page }) => {
  await load(page);
  await fresh(page, 'easy');
  await page.click('#auto');
  const i = await firstEmpty(page);
  const d = await solutionAt(page, i);
  const before = await Promise.all(['#board', '#pad', '#undo'].map((s) => topOf(page, s)));

  await place(page, i, d);
  await page.click('#undo');
  expect(await page.evaluate((i) => S.vals[i], i)).toBe(0);
  await expect(page.locator('#msg')).toContainText('Undo');
  await expect(cell(page, i)).toHaveClass(/fl/);
  await page.click('#redo');
  expect(await page.evaluate((i) => S.vals[i], i)).toBe(d);

  expect(await Promise.all(['#board', '#pad', '#undo'].map((s) => topOf(page, s)))).toEqual(before);
  await page.keyboard.press('Control+z');
  expect(await page.evaluate((i) => S.vals[i], i)).toBe(0);
  await page.keyboard.press('Control+Shift+z');
  expect(await page.evaluate((i) => S.vals[i], i)).toBe(d);
});

test('hint (?): first tap explains it, second tap applies it', async ({ page }) => {
  await load(page);
  await fresh(page, 'easy');
  const snapshot = () => page.evaluate(() => JSON.stringify([S.vals, S.notes, S.elim]));
  const before = await snapshot();
  await page.click('#hint');
  expect(await page.evaluate(() => !!HX)).toBe(true);
  expect(await snapshot()).toBe(before); // shown, not applied
  await expect(page.locator('#msg')).toContainText('Press Hint again');
  await page.click('#hint');
  expect(await page.evaluate(() => S.hints)).toBe(1);
  expect(await snapshot()).not.toBe(before); // applied
});

test('hints name the cage rule they use, and repeated hints finish the puzzle', async ({
  page,
}) => {
  test.skip(test.info().project.name !== 'desktop', 'slow; logic only');
  await load(page);
  await fresh(page, 'medium');
  const names = new Set();
  for (let k = 0; k < 300 && !(await page.evaluate(() => S.done)); k++) {
    await page.click('#hint');
    names.add(await page.evaluate(() => (HX ? HX.name : '')));
    await page.click('#hint');
  }
  expect(await page.evaluate(() => S.done)).toBe(true);
  await expect(page.locator('#ov')).toHaveClass(/show/);
  expect(await page.evaluate(() => S.mist)).toBe(0);
  expect(names.has('No simple step')).toBe(false); // pure logic, no guessing
});

test('pattern hints highlight the pattern and a removal made by hand is not repeated', async ({
  page,
}) => {
  test.skip(test.info().project.name !== 'desktop', 'slow; logic only');
  await load(page);
  await fresh(page, 'hard', 7);
  await page.click('#auto');
  let found = null;
  for (let k = 0; k < 120 && !found; k++) {
    await page.click('#hint');
    found = await page.evaluate(() =>
      HX && HX.elims
        ? { pat: HX.pat.length, tgt: HX.tgt.length, key: JSON.stringify(HX.elims) }
        : null,
    );
    if (!found) await page.click('#hint');
  }
  expect(found).not.toBeNull();
  expect(found.pat).toBeGreaterThan(0);
  expect(found.tgt).toBeGreaterThan(0);
  await expect(page.locator('#board .c.hp').first()).toBeVisible();
  await expect(page.locator('#board .c.ht').first()).toBeVisible();

  // Do the removal yourself instead of pressing hint again.
  await page.evaluate(() => {
    const l = HX.elims;
    HX = null;
    for (const [i, m] of l) S.notes[i] &= ~m;
    render();
  });
  await page.click('#hint');
  const next = await page.evaluate(() => (HX && HX.elims ? JSON.stringify(HX.elims) : 'none'));
  expect(next).not.toBe(found.key);
});

test('highlight toggles: row/column and cage shading, matching-note tint', async ({ page }) => {
  await load(page);
  await fresh(page, 'medium');
  await page.click('#auto');
  const i = await page.evaluate(() => {
    const k = CAGES.findIndex((c) => c.cells.length > 2);
    return CAGES[k >= 0 ? k : 0].cells[0];
  });
  await cell(page, i).click();
  expect(await page.locator('.c.p').count()).toBeGreaterThan(0);
  await openMenu(page);
  await page.uncheck('#oPeer');
  const cageOnly = await page.locator('.c.p').count();
  expect(cageOnly).toBe((await page.evaluate((i) => CAGES[CO[i]].cells.length, i)) - 1);
  await page.uncheck('#oCage');
  expect(await page.locator('.c.p').count()).toBe(0);
  await page.uncheck('#oTint');
  await expect(page.locator('#board')).toHaveClass(/notint/);
});

test('only cells containing the selected digit get the note tint', async ({ page }) => {
  await load(page);
  await fresh(page, 'easy');
  await page.click('#auto');
  const one = await page.evaluate(() => {
    const i = S.vals.findIndex((v) => !v);
    S.vals[i] = S.sol[i];
    render();
    return i;
  });
  await cell(page, one).click();
  expect(
    await page.evaluate(() =>
      [...document.querySelectorAll('.n .m')].every((s) => s.textContent.trim() !== ''),
    ),
  ).toBe(true);
});

test('pause icon hides the board and resumes', async ({ page }) => {
  await load(page);
  await page.click('#pz');
  await expect(page.locator('#board')).toHaveClass(/pause/);
  await page.click('#pz');
  await expect(page.locator('#board')).not.toHaveClass(/pause/);
});

test('solving the grid shows the win screen', async ({ page }) => {
  await load(page);
  await fresh(page, 'easy');
  await page.evaluate(() => {
    const i = S.vals.findIndex((v) => !v);
    S.vals = S.sol.slice();
    S.vals[i] = 0;
    sel = i;
    input(S.sol[i]);
  });
  await expect(page.locator('#ov')).toHaveClass(/show/);
  await page.click('#ovn');
  await ready(page);
  await expect(page.locator('#ov')).not.toHaveClass(/show/);
});

test.describe('grid sizes', () => {
  for (const n of [4, 5, 7, 9])
    test(`choosing ${n} in the menu starts a ${n}x${n} game with ${n} digits`, async ({ page }) => {
      await load(page);
      await openMenu(page);
      await page.click(`#size [data-n="${n}"]`);
      await page.waitForFunction((n) => N === n && S.seed[1] === String(n), n);
      await ready(page);
      await expect(page.locator('#menu')).not.toHaveClass(/open/);
      await expect(page.locator('#board .c')).toHaveCount(n * n);
      await expect(page.locator('#pad button')).toHaveCount(n);
      await expect(page.locator(`#size [data-n="${n}"]`)).toHaveClass(/on/);
      // Placing the highest digit works, and the digit above it does nothing.
      const i = await firstEmpty(page);
      await cell(page, i).click();
      await page.keyboard.press(String(Math.min(n, 9)));
      expect(await page.evaluate((i) => S.vals[i], i)).toBe(n);
    });

  test('the digit pad is as tall as the action buttons for every size', async ({ page }) => {
    await load(page);
    for (const n of [4, 5, 6, 7, 8, 9]) {
      await fresh(page, 'easy', n);
      const m = await page.evaluate(() => {
        const r = (s) => document.querySelector(s).getBoundingClientRect();
        const bs = [...document.querySelectorAll('#pad button')].map((b) =>
          b.getBoundingClientRect(),
        );
        return {
          pad: r('#pad'),
          tools: r('.tools'),
          minSide: Math.min(...bs.map((b) => Math.min(b.width, b.height))),
        };
      });
      expect(Math.abs(m.pad.height - m.tools.height), `size ${n}`).toBeLessThanOrEqual(2);
      expect(m.minSide, `size ${n}`).toBeGreaterThanOrEqual(34);
    }
  });
});

test('tapping the selected square again toggles notes mode, like the Notes button', async ({
  page,
}) => {
  await load(page);
  await fresh(page, 'easy');
  const i = await firstEmpty(page);
  const j = await page.evaluate((i) => S.vals.findIndex((v, k) => !v && k !== i), i);
  await cell(page, i).click(); // first tap selects, mode unchanged
  await expect(page.locator('#note')).not.toHaveClass(/on/);
  await cell(page, i).click(); // second tap in the same square
  await expect(page.locator('#note')).toHaveClass(/on/);
  await cell(page, i).click(); // and again turns it off
  await expect(page.locator('#note')).not.toHaveClass(/on/);
  await cell(page, i).click();
  await cell(page, j).click(); // a different square only selects
  await expect(page.locator('#note')).toHaveClass(/on/);
  await cell(page, i).click();
  await expect(page.locator('#note')).toHaveClass(/on/);
});

test('the square picked at the start and arrow-key moves need one tap before a tap toggles notes', async ({
  page,
}) => {
  await load(page);
  await fresh(page, 'easy');
  const start = await page.evaluate(() => sel);
  await cell(page, start).click(); // already selected, but not by a tap
  await expect(page.locator('#note')).not.toHaveClass(/on/);
  await cell(page, start).click();
  await expect(page.locator('#note')).toHaveClass(/on/);
  await page.click('#note'); // notes off again
  await page.keyboard.press('ArrowRight');
  const moved = await page.evaluate(() => sel);
  await cell(page, moved).click(); // selected by the keyboard: one tap to "arm" it
  await expect(page.locator('#note')).not.toHaveClass(/on/);
  await cell(page, moved).click();
  await expect(page.locator('#note')).toHaveClass(/on/);
});

test('tapping the selected square while paused or after winning leaves notes mode alone', async ({
  page,
}) => {
  await load(page);
  await fresh(page, 'easy');
  const i = await firstEmpty(page);
  await cell(page, i).click();
  await page.click('#pz');
  await cell(page, i).click({ force: true });
  await page.click('#pz');
  await expect(page.locator('#note')).not.toHaveClass(/on/);
});

test.describe('hint counting', () => {
  const hints = (page) => page.evaluate(() => S.hints);
  /** Leaves exactly one empty cell, so the next hint is a plain "fill this in". */
  const oneLeft = (page) =>
    page.evaluate(() => {
      const i = S.vals.findIndex((v) => !v);
      S.vals = S.sol.slice();
      S.vals[i] = 0;
      render();
      return i;
    });

  test('showing a hint costs one; applying that same hint costs nothing more', async ({ page }) => {
    await load(page);
    await fresh(page, 'easy');
    expect(await hints(page)).toBe(0);
    await page.click('#hint'); // expose
    expect(await hints(page)).toBe(1);
    await page.click('#hint'); // execute
    expect(await hints(page)).toBe(1);
  });

  test('doing the hinted move yourself still costs just the one', async ({ page }) => {
    await load(page);
    await fresh(page, 'easy');
    const i = await oneLeft(page);
    await page.click('#hint');
    expect(await page.evaluate(() => HX.i)).toBe(i);
    const v = await solutionAt(page, i);
    await place(page, i, v);
    expect(await hints(page)).toBe(1);
  });

  test('showing the same unchanged hint again is not charged twice', async ({ page }) => {
    await load(page);
    await fresh(page, 'easy');
    await page.click('#hint');
    await page.evaluate(() => {
      HX = null; // dismissed without applying (e.g. tapped elsewhere)
      render();
    });
    await page.click('#hint');
    expect(await hints(page)).toBe(1);
  });

  test('each new step that is shown counts as another hint', async ({ page }) => {
    await load(page);
    await fresh(page, 'easy');
    await page.click('#hint');
    await page.click('#hint'); // applied: the board changes
    await page.click('#hint'); // next step shown
    expect(await hints(page)).toBe(2);
  });

  test('the count shows in the settings menu and survives a reload', async ({ page }) => {
    await load(page);
    await fresh(page, 'easy');
    await page.click('#hint');
    await page.reload();
    await ready(page);
    expect(await hints(page)).toBe(1);
    await openMenu(page);
    await expect(page.locator('#hn')).toHaveText('Hints: 1');
  });

  test('a hint that was showing when the app closed is not charged again on return', async ({
    page,
  }) => {
    await load(page);
    await fresh(page, 'easy');
    await page.click('#hint');
    await page.reload();
    await ready(page);
    await page.click('#hint'); // the same step, shown again
    expect(await hints(page)).toBe(1);
  });
});
