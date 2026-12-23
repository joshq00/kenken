// Mobile-first layout, the settings dropdown, theme switching and installability.
// Runs on desktop, Pixel 7, iPhone 13 and a short 360x560 Android screen.
const { test, expect } = require('@playwright/test');
const { load, ready, fresh, topOf, openMenu } = require('./helpers');

test.describe('layout', () => {
  test('header controls are a single row (difficulty, timer + pause, gear, hint) under the title, with no status bar', async ({
    page,
  }) => {
    await load(page);
    await expect(page.locator('h1')).toHaveText('KenKen'); // title sits above the header row
    // Compare vertical centres: controls differ in height but must share one row.
    const centres = await page.evaluate(() =>
      ['#diff', '#tm', '#pz', '#gear', '#hint'].map((sel) => {
        const r = document.querySelector(sel).getBoundingClientRect();
        return r.top + r.height / 2;
      }),
    );
    expect(Math.max(...centres) - Math.min(...centres)).toBeLessThanOrEqual(6); // one line
  });

  test('header items are packed together on the left, not spread across the width', async ({
    page,
  }) => {
    await load(page);
    const m = await page.evaluate(() => {
      const r = (s) => document.querySelector(s).getBoundingClientRect();
      const app = r('.app');
      return {
        diffToTimer: r('.tmr').left - r('#diff').right,
        timerToGear: r('#gear').left - r('#pz').right,
        hintRight: r('#hint').right - app.left,
        hintVsGear: r('#hint').left - r('#gear').right,
        appW: app.width,
      };
    });
    expect(m.diffToTimer).toBeLessThanOrEqual(24);
    expect(m.timerToGear).toBeLessThanOrEqual(24);
    expect(m.hintVsGear).toBeLessThanOrEqual(12);
    if (m.appW > 450) expect(m.hintRight).toBeLessThan(m.appW * 0.8); // visibly packed left
  });

  test('on a narrow half-width screen the hint and settings buttons are still reachable', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 330, height: 700 });
    await load(page);
    const m = await page.evaluate(() => {
      const r = (s) => document.querySelector(s).getBoundingClientRect();
      return { hint: r('#hint').right, gear: r('#gear').right, vw: innerWidth };
    });
    expect(m.hint).toBeLessThanOrEqual(m.vw);
    expect(m.gear).toBeLessThanOrEqual(m.vw);
  });

  test('under the board: action buttons and digits side by side, digits on the right', async ({
    page,
  }) => {
    await load(page);
    await expect(page.locator('.tools button')).toHaveText([
      /Undo/,
      /Redo/,
      /Erase/,
      /Notes/,
      /Auto/,
    ]);
    await expect(page.locator('#pad button')).toHaveCount(6);
    const m = await page.evaluate(() => {
      const r = (s) => document.querySelector(s).getBoundingClientRect();
      return { pad: r('#pad'), tools: r('.tools'), boardBottom: r('#board').bottom };
    });
    expect(m.tools.left).toBeLessThan(m.pad.left); // digits on the right
    expect(m.pad.left).toBeGreaterThanOrEqual(m.tools.right - 1); // no overlap
    expect(Math.abs(m.pad.top - m.tools.top)).toBeLessThanOrEqual(2); // same row
    expect(m.pad.top).toBeGreaterThanOrEqual(m.boardBottom - 1);
  });

  test('the hint message sits underneath the buttons', async ({ page }) => {
    await load(page);
    const m = await page.evaluate(() => {
      const r = (s) => document.querySelector(s).getBoundingClientRect();
      return { padBottom: r('#pad').bottom, msgTop: r('#msg').top, toolsTop: r('.tools').top };
    });
    expect(m.msgTop).toBeGreaterThanOrEqual(m.padBottom - 1);
    expect(m.toolsTop).toBeLessThan(m.padBottom);
  });

  test('Notes is a tall button on the right, spanning the Erase and Auto rows', async ({
    page,
  }) => {
    await load(page);
    const r = await page.evaluate(() => {
      const b = (s) => document.querySelector(s).getBoundingClientRect();
      return { note: b('#note'), erase: b('#erase'), auto: b('#auto'), redo: b('#redo') };
    });
    expect(r.note.left).toBeGreaterThanOrEqual(r.erase.right - 1); // right column
    expect(Math.abs(r.note.top - r.erase.top)).toBeLessThanOrEqual(2); // starts at Erase's row
    expect(Math.abs(r.note.bottom - r.auto.bottom)).toBeLessThanOrEqual(2); // ends at Auto's row
    expect(r.auto.top).toBeGreaterThan(r.erase.bottom - 1); // Auto under Erase
    expect(Math.abs(r.auto.width - r.erase.width)).toBeLessThanOrEqual(2);
    expect(Math.abs(r.redo.left - r.note.left)).toBeLessThanOrEqual(2); // Redo above Notes
  });

  for (const n of [4, 6, 9])
    test(`every ${n}x${n} cell is the same size, even with an empty grid`, async ({ page }) => {
      await load(page);
      await fresh(page, 'medium', n);
      const spread = () =>
        page.evaluate(() => {
          const r = [...document.querySelectorAll('#board .c')].map((c) =>
            c.getBoundingClientRect(),
          );
          const range = (f) => Math.max(...r.map(f)) - Math.min(...r.map(f));
          return { w: range((x) => x.width), h: range((x) => x.height) };
        });
      const a = await spread();
      expect(a.w).toBeLessThanOrEqual(1);
      expect(a.h).toBeLessThanOrEqual(1);
      await page.evaluate(() => {
        S.vals = Array(N * N).fill(0);
        render();
      });
      const b = await spread();
      expect(b.w).toBeLessThanOrEqual(1);
      expect(b.h).toBeLessThanOrEqual(1);
    });

  for (const n of [4, 6, 9])
    test(`${n}x${n} fits the screen: nothing hidden, no page scroll, no sideways scroll`, async ({
      page,
    }) => {
      await load(page);
      await fresh(page, 'easy', n);
      const m = await page.evaluate(() => {
        const r = (s) => document.querySelector(s).getBoundingClientRect();
        const app = document.querySelector('.app');
        return {
          boardTop: r('#board').top,
          padBottom: r('#pad').bottom,
          vh: innerHeight,
          sx: document.documentElement.scrollWidth,
          vw: innerWidth,
          appOverflow: app.scrollHeight - app.clientHeight,
          scrollY,
        };
      });
      expect(m.boardTop).toBeGreaterThanOrEqual(0);
      expect(m.padBottom).toBeLessThanOrEqual(m.vh);
      expect(m.sx).toBeLessThanOrEqual(m.vw);
      expect(m.appOverflow).toBeLessThanOrEqual(1);
      expect(m.scrollY).toBe(0);
    });

  test('the board takes most of the screen width', async ({ page }) => {
    await load(page);
    const { w, vw } = await page.evaluate(() => ({
      w: document.querySelector('#board').getBoundingClientRect().width,
      vw: innerWidth,
    }));
    // Nearly full width on phones; on wide screens the app is capped at ~520px.
    // On very short screens the pad claims height, so allow a smaller board.
    const short = await page.evaluate(() => innerHeight < 600);
    expect(w).toBeGreaterThanOrEqual(short ? 240 : Math.min(vw * 0.9, 440));
  });

  test('clue text and notes stay readable on a 9x9 grid', async ({ page }) => {
    await load(page);
    await fresh(page, 'hard', 9);
    await page.click('#auto');
    const m = await page.evaluate(() => {
      const size = (sel) =>
        Math.min(
          ...[...document.querySelectorAll(sel)].map((e) =>
            parseFloat(getComputedStyle(e).fontSize),
          ),
        );
      return { clue: size('.lb'), note: size('.n span') };
    });
    expect(m.clue).toBeGreaterThanOrEqual(9);
    expect(m.note).toBeGreaterThanOrEqual(7.5);
  });

  test('every control is a comfortable tap target', async ({ page }) => {
    await load(page);
    const min = await page.evaluate(() => {
      const sizes = [...document.querySelectorAll('.app button')]
        .map((b) => b.getBoundingClientRect())
        .filter((r) => r.height > 0);
      return Math.min(...sizes.map((r) => Math.min(r.width, r.height)));
    });
    expect(min).toBeGreaterThanOrEqual(32);
  });

  test('a long hint message never moves the board', async ({ page }) => {
    await load(page);
    await fresh(page, 'easy');
    const board = await topOf(page, '#board');
    await page.evaluate(() => {
      msg(
        'Cage math: ' + 'The 12× cage can only be 3×4 or 2×6, so 1 and 5 are ruled out. '.repeat(8),
      );
      render();
    });
    expect(await topOf(page, '#board')).toBe(board);
    expect(await page.evaluate(() => scrollY)).toBe(0);
  });

  test('tapping pad, hint, undo and auto never scrolls the page', async ({ page }) => {
    await load(page);
    await fresh(page, 'easy');
    const board = await topOf(page, '#board');
    await page
      .locator('#board .c')
      .nth(await page.evaluate(() => S.vals.findIndex((v) => !v)))
      .click();
    for (const s of ['#pad button:nth-child(5)', '#hint', '#undo', '#auto']) {
      await page.locator(s).click();
    }
    expect(await topOf(page, '#board')).toBe(board);
    expect(await page.evaluate(() => scrollY)).toBe(0);
  });
});

test.describe('settings dropdown', () => {
  test('opens from the gear, floats over the board and closes on outside tap or Escape', async ({
    page,
  }) => {
    await load(page);
    const board = await topOf(page, '#board');
    await page.click('#gear');
    await expect(page.locator('#menu')).toHaveClass(/open/);
    expect(await topOf(page, '#board')).toBe(board); // overlay, nothing reflows
    const fits = await page.evaluate(() => {
      const r = document.querySelector('#menu').getBoundingClientRect();
      return r.left >= 0 && r.right <= innerWidth && r.bottom <= innerHeight;
    });
    expect(fits).toBe(true);

    await page.mouse.click(5, 400 > (await page.evaluate(() => innerHeight)) - 5 ? 5 : 400);
    await expect(page.locator('#menu')).not.toHaveClass(/open/);
    await page.click('#gear');
    await page.keyboard.press('Escape');
    await expect(page.locator('#menu')).not.toHaveClass(/open/);
  });

  test('the menu opens under the gear and stays on screen', async ({ page }) => {
    await load(page);
    await page.click('#gear');
    const m = await page.evaluate(() => {
      const r = (s) => document.querySelector(s).getBoundingClientRect();
      return { menu: r('#menu'), gear: r('#gear'), vw: innerWidth };
    });
    expect(m.menu.left).toBeGreaterThanOrEqual(0);
    expect(m.menu.right).toBeLessThanOrEqual(m.vw);
    expect(m.menu.top).toBeGreaterThanOrEqual(m.gear.bottom - 1);
    expect(m.menu.left).toBeLessThanOrEqual(m.gear.right); // anchored near the gear
  });

  test('theme: Light, Dark and Auto apply immediately and are remembered', async ({ page }) => {
    await load(page);
    const theme = () => page.evaluate(() => document.documentElement.getAttribute('data-theme'));
    const bg = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor);

    await openMenu(page);
    await page.click('#theme [data-t=dark]');
    expect(await theme()).toBe('dark');
    const dark = await bg();

    await page.click('#theme [data-t=light]');
    expect(await theme()).toBe('light');
    expect(await bg()).not.toBe(dark);

    await page.click('#theme [data-t=dark]');
    await page.reload();
    await ready(page);
    expect(await theme()).toBe('dark'); // persisted

    await openMenu(page);
    await page.click('#theme [data-t=auto]');
    expect(await theme()).toBeNull();
  });

  test('preferences, grid size and difficulty persist across reloads', async ({ page }) => {
    await load(page);
    await openMenu(page);
    await page.uncheck('#oClean');
    await page.uncheck('#oCage');
    await page.click('#size [data-n="5"]');
    await page.click('#diff [data-d=hard]');
    await ready(page);
    await page.reload();
    await ready(page);
    await expect(page.locator('#oClean')).not.toBeChecked();
    await expect(page.locator('#oCage')).not.toBeChecked();
    expect(await page.evaluate(() => [N, diff])).toEqual([5, 'hard']);
    await expect(page.locator('#diff [data-d=hard]')).toHaveClass(/on/);
  });

  test('the settings menu still fits the screen with every row', async ({ page }) => {
    await load(page);
    await openMenu(page);
    const fits = await page.evaluate(() => {
      const r = document.querySelector('#menu').getBoundingClientRect();
      return r.top >= 0 && r.bottom <= innerHeight && r.right <= innerWidth;
    });
    expect(fits).toBe(true);
  });
});

test('installable web app: manifest, icons, service worker and iOS tags', async ({
  page,
  request,
}) => {
  await load(page);
  const manifest = await (await request.get('/manifest.webmanifest')).json();
  expect(manifest.name).toBe('KenKen');
  expect(manifest.display).toBe('standalone');
  expect(manifest.start_url).toBe('./');
  for (const icon of manifest.icons) expect((await request.get('/' + icon.src)).ok()).toBe(true);
  const sw = await request.get('/sw.js');
  expect(sw.ok()).toBe(true);
  const swText = await sw.text();
  for (const f of ['css/styles.css', 'js/main.js']) expect(swText).toContain(f); // precached
  expect(swText).toMatch(/fetch\(event\.request, \{ cache: 'no-cache' \}\)/); // network first, revalidated
  expect((await request.get('/icons/icon-180.png')).ok()).toBe(true);

  await expect(page.locator('link[rel=manifest]')).toHaveCount(1);
  await expect(page.locator('link[rel=apple-touch-icon]')).toHaveAttribute(
    'href',
    'icons/icon-180.png',
  );
  await expect(page.locator('meta[name=apple-mobile-web-app-capable]')).toHaveAttribute(
    'content',
    'yes',
  );
  await expect(page.locator('meta[name=viewport]')).toHaveAttribute(
    'content',
    /viewport-fit=cover/,
  );
});

test('every file the service worker precaches exists', async ({ request }) => {
  const sw = await (await request.get('/sw.js')).text();
  const files = [...sw.matchAll(/^\s+'([^']+)',?$/gm)].map((m) => m[1]).filter((f) => f !== './');
  expect(files.length).toBeGreaterThan(8);
  for (const f of files) expect((await request.get('/' + f)).ok(), f).toBe(true);
});

test.describe('rotation', () => {
  test('rotating sideways and back leaves the layout exactly where it was', async ({ page }) => {
    await load(page);
    await fresh(page, 'easy');
    const { width, height } = page.viewportSize();
    const snapshot = () =>
      page.evaluate(() => {
        const r = (s) => {
          const b = document.querySelector(s).getBoundingClientRect();
          return [Math.round(b.left), Math.round(b.top), Math.round(b.width), Math.round(b.height)];
        };
        return { board: r('#board'), pad: r('#pad'), top: r('.top'), scrollY, scrollX };
      });
    const before = await snapshot();
    await page.setViewportSize({ width: height, height: width }); // sideways
    await page.evaluate(
      () => (window.scrollTo(30, 40), (document.querySelector('.app').scrollTop = 25)),
    );
    await page.setViewportSize({ width, height }); // back upright
    await page.waitForTimeout(250);
    expect(await snapshot()).toEqual(before);
  });

  test('the page is pinned to the viewport and cannot be scrolled out of place', async ({
    page,
  }) => {
    await load(page);
    const pos = await page.evaluate(() => [
      getComputedStyle(document.documentElement).position,
      getComputedStyle(document.querySelector('.app')).position,
    ]);
    expect(pos).toEqual(['fixed', 'fixed']);
  });

  test('on a phone held sideways, a "turn your phone upright" cover is shown', async ({
    page,
  }, info) => {
    test.skip(info.project.name === 'desktop', 'desktop windows are not asked to rotate');
    await load(page);
    const { width, height } = page.viewportSize();
    await expect(page.locator('#rotate')).toBeHidden();
    await page.setViewportSize({ width: Math.max(width, height), height: Math.min(width, height) });
    await expect(page.locator('#rotate')).toBeVisible();
    await page.setViewportSize({ width: Math.min(width, height), height: Math.max(width, height) });
    await expect(page.locator('#rotate')).toBeHidden();
  });

  test('portrait is requested in the manifest', async ({ request }) => {
    const m = await (await request.get('/manifest.webmanifest')).json();
    expect(m.orientation).toBe('portrait');
  });
});
