// Shared helpers. The game exposes its state as globals (S, sel, HX, N, CAGES...), so
// tests can drive and inspect it directly with page.evaluate.

/** Open the app and wait until the first puzzle has been generated. */
async function load(page, url = '/') {
  await page.goto(url);
  await ready(page);
}

/** Wait until a puzzle is on screen (not still generating). */
async function ready(page) {
  await page.waitForFunction(
    () =>
      typeof S !== 'undefined' &&
      S.vals &&
      document.querySelectorAll('#board .c').length === N * N &&
      !document.querySelector('#msg').textContent.startsWith('Generating'),
    null,
    { timeout: 30_000 },
  );
}

/** Replace the current game with a freshly generated puzzle (default 6x6). */
async function fresh(page, difficulty, n = 6) {
  await page.evaluate(([d, n]) => start(generate(d, makeSeed(d, n))), [difficulty, n]);
  await ready(page);
}

const cell = (page, i) => page.locator('#board .c').nth(i);
const firstEmpty = (page) => page.evaluate(() => S.vals.findIndex((v) => !v));
const solutionAt = (page, i) => page.evaluate((i) => S.sol[i], i);
const topOf = (page, selector) =>
  page.evaluate((s) => Math.round(document.querySelector(s).getBoundingClientRect().top), selector);

/** Tap a cell, then a digit on the number pad. */
async function place(page, i, digit) {
  await cell(page, i).click();
  await page
    .locator('#pad button')
    .nth(digit - 1)
    .click();
}

/** Open the settings dropdown (no-op if already open). */
async function openMenu(page) {
  if (!(await page.locator('#menu.open').count())) await page.click('#gear');
  await page.locator('#menu.open').waitFor();
}

module.exports = { load, ready, fresh, cell, firstEmpty, solutionAt, topOf, place, openMenu };
