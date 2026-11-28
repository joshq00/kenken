// Seeds: the same seed must give the same puzzle everywhere; share/load must work.
const { test, expect } = require('@playwright/test');
const { load, ready, openMenu } = require('./helpers');

/** Everything that defines a puzzle, as one comparable string. */
const SIG = `(g) => JSON.stringify([g.sol, g.cages.map((c) => [c.cells, c.op, c.t])])`;

test.describe('seed logic', () => {
  test.beforeEach(async ({}, info) => {
    test.skip(info.project.name !== 'desktop', 'pure logic, runs once');
  });

  test('the same seed always gives the same puzzle, for every difficulty and size', async ({
    page,
  }) => {
    await load(page);
    const same = await page.evaluate(
      ([sig]) => {
        const f = eval(sig);
        return ['E4-ABC234', 'M6-ABC234', 'H5-ABC234', 'E9-ABC234', 'M7-ZZZ999'].map((seed) => {
          const d = SEED_LEVELS[seed[0]];
          return f(generate(d, seed)) === f(generate(d, seed));
        });
      },
      [SIG],
    );
    expect(same).toEqual([true, true, true, true, true]);
  });

  test('different seeds give different puzzles, and the puzzle stays valid and logic-solvable', async ({
    page,
  }) => {
    await load(page);
    const r = await page.evaluate(
      ([sig]) => {
        const f = eval(sig);
        const a = generate('medium', 'M6-AAAAAA');
        const sa = f(a);
        const solvable = grade(2).top > 0; // CAGES still belong to `a`
        const b = generate('medium', 'M6-BBBBBB');
        return {
          differ: sa !== f(b),
          solvable,
          consistent: a.cages.every((cg) => OPS[cg.op](cg.cells.map((i) => a.sol[i])) === cg.t),
          size: a.n,
        };
      },
      [SIG],
    );
    expect(r).toEqual({ differ: true, solvable: true, consistent: true, size: 6 });
  });

  test('the size and difficulty come from the seed', async ({ page }) => {
    await load(page);
    const r = await page.evaluate(() => [
      generate('easy', 'E4-ABC234').n,
      generate('hard', 'H9-ABC234').n,
      generate('medium', 'M7-ABC234').cages.length > 0,
    ]);
    expect(r).toEqual([4, 9, true]);
  });

  test('generating from a seed leaves Math.random alone', async ({ page }) => {
    await load(page);
    expect(await page.evaluate(() => (generate('easy', 'E6-ABC234'), rng === Math.random))).toBe(
      true,
    );
  });

  test('makeSeed and parseSeed round-trip, and input is forgiving', async ({ page }) => {
    await load(page);
    const r = await page.evaluate(() => ({
      made: makeSeed('hard', 8),
      lower: parseSeed('m6-7k3f2q'),
      spaced: parseSeed('  H 9 7K3F2Q '),
      link: parseSeed('https://joshq00.github.io/kenken/?seed=E4-7K3F2Q&x=1'),
      bad: [
        parseSeed('nope'),
        parseSeed(''),
        parseSeed('X6-7K3F2Q'),
        parseSeed('M-7K3F2Q'), // no size (a Sudoku seed)
        parseSeed('M3-7K3F2Q'), // size out of range
        parseSeed('M10-7K3F2Q'),
        parseSeed('M6-12'),
      ],
    }));
    expect(r.made).toMatch(/^H8-[A-Z2-9]{6}$/);
    expect(r.lower).toEqual({ difficulty: 'medium', size: 6, seed: 'M6-7K3F2Q' });
    expect(r.spaced).toEqual({ difficulty: 'hard', size: 9, seed: 'H9-7K3F2Q' });
    expect(r.link).toEqual({ difficulty: 'easy', size: 4, seed: 'E4-7K3F2Q' });
    expect(r.bad).toEqual([null, null, null, null, null, null, null]);
  });

  test('generate refuses a malformed seed', async ({ page }) => {
    await load(page);
    expect(
      await page.evaluate(() => {
        try {
          generate('easy', 'oops');
          return 'ok';
        } catch (e) {
          return 'threw';
        }
      }),
    ).toBe('threw');
  });
});

test.describe('seed controls', () => {
  // Make clipboard/share deterministic: record what would be copied, and no native share sheet.
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'clipboard', {
        value: { writeText: async (t) => (window.__copied = t) },
        configurable: true,
      });
      Object.defineProperty(navigator, 'share', { value: undefined, configurable: true });
    });
  });

  test('the menu shows the seed of the current puzzle', async ({ page }) => {
    await load(page);
    await openMenu(page);
    await expect(page.locator('#seedText')).toHaveText(/^[EMH][4-9]-[A-Z2-9]{6}$/);
    expect(await page.evaluate(() => S.seed)).toBe(await page.locator('#seedText').textContent());
  });

  test('Copy puts the seed on the clipboard; Share link copies a ?seed= link', async ({ page }) => {
    await load(page);
    await openMenu(page);
    const seed = await page.evaluate(() => S.seed);
    await page.click('#copySeed');
    expect(await page.evaluate(() => window.__copied)).toBe(seed);
    await expect(page.locator('#copySeed')).toHaveText('Copied!');
    await page.click('#shareSeed');
    const link = await page.evaluate(() => window.__copied);
    expect(new URL(link).searchParams.get('seed')).toBe(seed);
  });

  test('if share and copy are both blocked, the link is shown to copy by hand', async ({
    page,
  }) => {
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'clipboard', {
        value: { writeText: async () => Promise.reject(new Error('blocked')) },
        configurable: true,
      });
      Object.defineProperty(navigator, 'share', {
        value: async () =>
          Promise.reject(Object.assign(new Error('no'), { name: 'NotAllowedError' })),
        configurable: true,
      });
      document.execCommand = () => false;
    });
    await load(page);
    await openMenu(page);
    await page.click('#shareSeed');
    await expect(page.locator('#linkOut')).toBeVisible();
    const link = await page.inputValue('#linkOut');
    expect(new URL(link).searchParams.get('seed')).toBe(await page.evaluate(() => S.seed));
  });

  test('cancelling the native share sheet shows no fallback', async ({ page }) => {
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'share', {
        value: async () => Promise.reject(Object.assign(new Error('x'), { name: 'AbortError' })),
        configurable: true,
      });
    });
    await load(page);
    await openMenu(page);
    await page.click('#shareSeed');
    await expect(page.locator('#linkBox')).toBeHidden();
  });

  test('the native share sheet gets a link that opens the same puzzle', async ({
    page,
    context,
  }) => {
    await page.addInitScript(() => {
      window.__shared = null;
      Object.defineProperty(navigator, 'share', {
        value: async (d) => (window.__shared = d),
        configurable: true,
      });
    });
    await load(page);
    await openMenu(page);
    const seed = await page.evaluate(() => S.seed);
    const mine = await page.evaluate(() => JSON.stringify(CAGES.map((c) => [c.cells, c.op, c.t])));
    await page.click('#shareSeed');
    const shared = await page.evaluate(() => window.__shared);
    expect(shared.url).toContain('seed=' + seed);
    const other = await context.newPage();
    await load(other, shared.url);
    expect(await other.evaluate(() => S.seed)).toBe(seed);
    expect(await other.evaluate(() => JSON.stringify(CAGES.map((c) => [c.cells, c.op, c.t])))).toBe(
      mine,
    );
  });

  test('loading a seed starts exactly that puzzle, switching size and difficulty', async ({
    page,
  }) => {
    await load(page);
    await openMenu(page);
    await page.fill('#seedIn', 'e4-abc234');
    await page.click('#loadSeed');
    await page.waitForFunction(() => S.seed === 'E4-ABC234');
    await ready(page);
    const same = await page.evaluate(() => {
      const g = generate('easy', 'E4-ABC234');
      return (
        JSON.stringify(g.cages.map((c) => [c.cells, c.op, c.t])) ===
        JSON.stringify(CAGES.map((c) => [c.cells, c.op, c.t]))
      );
    });
    expect(same).toBe(true);
    expect(await page.evaluate(() => N)).toBe(4);
    await expect(page.locator('#diff button[data-d=easy]')).toHaveClass(/on/);
    await expect(page.locator('#size button[data-n="4"]')).toHaveClass(/on/);
    await expect(page.locator('#menu')).not.toHaveClass(/open/); // menu closes
  });

  test('a pasted link works too, and a bad seed shows an error without changing the game', async ({
    page,
  }) => {
    await load(page);
    const before = await page.evaluate(() => S.seed);
    await openMenu(page);
    await page.fill('#seedIn', 'not a seed');
    await page.click('#loadSeed');
    await expect(page.locator('#seedErr')).toBeVisible();
    expect(await page.evaluate(() => S.seed)).toBe(before);

    await page.fill('#seedIn', 'http://localhost:4173/?seed=E5-ZZZ999');
    await page.click('#loadSeed');
    await page.waitForFunction(() => S.seed === 'E5-ZZZ999');
  });

  test('opening a shared link starts that puzzle', async ({ page }) => {
    await page.goto('/?seed=H7-ABC234');
    await page.waitForFunction(
      () => typeof S !== 'undefined' && S.vals && S.seed === 'H7-ABC234',
      null,
      {
        timeout: 30_000,
      },
    );
    await expect(page.locator('#diff button[data-d=hard]')).toHaveClass(/on/);
    expect(await page.evaluate(() => N)).toBe(7);
  });

  test('a shared link does not overwrite your saved size and difficulty', async ({ page }) => {
    await load(page);
    await openMenu(page);
    await page.click('#size [data-n="5"]');
    await ready(page);
    await page.goto('/?seed=E9-ABC234');
    await ready(page);
    expect(await page.evaluate(() => N)).toBe(9);
    // The 9x9 is now the game in progress, so it is what comes back...
    await page.goto('/');
    await ready(page);
    expect(await page.evaluate(() => S.seed)).toBe('E9-ABC234');
    // The chooser shows what is in play, but the size you picked yourself is still saved as 5.
    await expect(page.locator('#size button[data-n="9"]')).toHaveClass(/on/);
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('kk.size')))).toBe(5);
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('kk.diff')))).not.toBe('easy'); // the link's level
  });
});
