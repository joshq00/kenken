// Puzzle generation and difficulty. Pure logic, so it only runs once (desktop).
const { test, expect } = require('@playwright/test');
const { load, fresh } = require('./helpers');

test.describe('puzzle generation', () => {
  test.beforeEach(async ({}, info) => {
    test.skip(info.project.name !== 'desktop', 'logic tests run once');
  });

  /** Facts about the current puzzle, computed in the page with the game's own code. */
  const facts = (page) =>
    page.evaluate(() => {
      const latin = U.every((u) => new Set(u.map((i) => S.sol[i])).size === N);
      const clues = CAGES.every((cg) => OPS[cg.op](cg.cells.map((i) => S.sol[i])) === cg.t);
      const covered = new Set(CAGES.flatMap((c) => c.cells)).size === N * N;
      const connected = CAGES.every((cg) => {
        const seen = new Set([cg.cells[0]]);
        for (let q = [...seen], k = 0; k < q.length; k++)
          for (const nb of nbs(q[k]))
            if (cg.cells.includes(nb) && !seen.has(nb)) {
              seen.add(nb);
              q.push(nb);
            }
        return seen.size === cg.cells.length;
      });
      const pairOps = CAGES.every((cg) => !cg.op || !'−÷'.includes(cg.op) || cg.cells.length === 2);
      return {
        n: N,
        latin,
        clues,
        covered,
        connected,
        pairOps,
        singlesOnly: grade(1).top,
        upToPairs: grade(2).top,
        upToXWing: grade(3).top,
      };
    });

  /** Counts solutions by brute force (fine up to 6x6), stopping at `lim`. */
  const solutions = (page, lim = 2) =>
    page.evaluate((lim) => {
      const v = Array(N * N).fill(0);
      let n = 0;
      const ok = () =>
        CAGES.every((cg) => {
          const x = cg.cells.map((i) => v[i]);
          return !x.every(Boolean) || OPS[cg.op](x) === cg.t;
        });
      const rec = (i) => {
        if (n >= lim) return;
        if (i === N * N) return void n++;
        for (let k = 1; k <= N; k++) {
          if (P[i].some((p) => v[p] === k)) continue;
          v[i] = k;
          if (ok()) rec(i + 1);
          v[i] = 0;
        }
      };
      rec(0);
      return n;
    }, lim);

  test('easy: valid, unique and solvable with singles and cage math only', async ({ page }) => {
    await load(page);
    await fresh(page, 'easy');
    const f = await facts(page);
    expect(f).toMatchObject({ n: 6, latin: true, clues: true, covered: true, connected: true });
    expect(f.pairOps).toBe(true);
    expect(f.singlesOnly).toBe(1);
    expect(await solutions(page)).toBe(1);
  });

  test('medium: unique and solvable without triples or X-Wing', async ({ page }) => {
    await load(page);
    await fresh(page, 'medium');
    const f = await facts(page);
    expect(f).toMatchObject({ latin: true, clues: true, covered: true, connected: true });
    expect(f.upToPairs).toBe(2);
    expect(await solutions(page)).toBe(1);
  });

  test('hard: unique, logic-solvable, and not finishable with singles alone', async ({ page }) => {
    await load(page);
    await fresh(page, 'hard');
    const f = await facts(page);
    expect(f).toMatchObject({ latin: true, clues: true, covered: true, connected: true });
    expect(f.upToXWing).toBe(3);
    expect(f.singlesOnly).toBe(0);
    expect(await solutions(page)).toBe(1);
  });

  for (const n of [4, 5, 6, 7, 8, 9])
    test(`${n}x${n}: every difficulty makes a valid, logic-solvable puzzle`, async ({ page }) => {
      test.setTimeout(120_000);
      await load(page);
      for (const d of ['easy', 'medium', 'hard']) {
        await fresh(page, d, n);
        const f = await facts(page);
        expect(f, `${d} ${n}x${n}`).toMatchObject({
          n,
          latin: true,
          clues: true,
          covered: true,
          connected: true,
          pairOps: true,
        });
        expect(f.upToXWing).toBeGreaterThan(0);
        if (d === 'easy') expect(f.singlesOnly).toBe(1);
        if (n <= 5) expect(await solutions(page)).toBe(1);
      }
    });

  test('hint eliminations never remove the true solution digit', async ({ page }) => {
    await load(page);
    const result = await page.evaluate(() => {
      start(generate('hard', makeSeed('hard', 7)));
      let wrong = 0,
        patternSteps = 0,
        solved = false;
      for (let k = 0; k < 400 && !solved; k++) {
        const h = findHint();
        if (h.elims) {
          patternSteps++;
          for (const [i, m] of h.elims) if ((m >> S.sol[i]) & 1) wrong++;
          for (const [i, m, f] of h.elims) S.elim[i] |= f || m;
        } else if (h.v) {
          if (h.v !== S.sol[h.i]) wrong++;
          S.vals[h.i] = h.v;
          solved = S.vals.every(Boolean);
        } else break;
      }
      return { wrong, patternSteps, solved };
    });
    expect(result.wrong).toBe(0);
    expect(result.solved).toBe(true); // hints alone can finish a hard puzzle
  });
});
