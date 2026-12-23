/**
 * Wiring that sits around the board: keyboard shortcuts, header controls
 * (pause, settings menu, theme), persisted preferences (localStorage) and seeds.
 */
document.addEventListener('keydown', (e) => {
  if (e.target.matches && e.target.matches('input, textarea')) return;
  if (e.ctrlKey || e.metaKey) {
    const k = e.key.toLowerCase();
    if (k === 'z' && !e.shiftKey) {
      e.preventDefault();
      $('#undo').click();
    } else if (k === 'y' || (k === 'z' && e.shiftKey)) {
      e.preventDefault();
      $('#redo').click();
    }
    return;
  }
  if (/^[1-9]$/.test(e.key)) input(+e.key);
  else if (e.key === 'Backspace' || e.key === 'Delete' || e.key === '0') erase();
  else if (e.key === 'n' || e.key === 'N' || e.key === ' ') {
    e.preventDefault();
    noteMode = !noteMode;
    render();
  } else if (e.key === 'h' || e.key === 'H') $('#hint').click();
  else if (e.key.startsWith('Arrow') && S.vals) {
    e.preventDefault();
    if (sel < 0) sel = 0;
    let r = rr(sel),
      c = cc(sel);
    if (e.key === 'ArrowUp') r = (r + N - 1) % N;
    if (e.key === 'ArrowDown') r = (r + 1) % N;
    if (e.key === 'ArrowLeft') c = (c + N - 1) % N;
    if (e.key === 'ArrowRight') c = (c + 1) % N;
    sel = r * N + c;
    tappedCell = -1;
    HX = null;
    render();
  }
});

// ---- header controls, settings menu, theme ----
const ICON_PAUSE =
    '<svg viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/></svg>',
  ICON_PLAY = '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>';
$('#pz').innerHTML = ICON_PAUSE;
$('#pz').onclick = () => {
  if (!S.vals || S.done) return;
  paused = !paused;
  board.classList.toggle('pause', paused);
  $('#pz').innerHTML = paused ? ICON_PLAY : ICON_PAUSE;
  $('#pz').setAttribute('aria-label', paused ? 'Resume' : 'Pause');
};
const store = {
  get(k, d) {
    try {
      const v = localStorage.getItem('kk.' + k);
      return v === null ? d : JSON.parse(v);
    } catch (e) {
      return d;
    }
  },
  set(k, v) {
    try {
      localStorage.setItem('kk.' + k, JSON.stringify(v));
    } catch (e) {}
  },
};
function setTheme(t) {
  store.set('theme', t);
  const r = document.documentElement;
  t === 'auto' ? r.removeAttribute('data-theme') : r.setAttribute('data-theme', t);
  $('#theme')
    .querySelectorAll('[data-t]')
    .forEach((b) => b.classList.toggle('on', b.dataset.t === t));
  requestAnimationFrame(() => {
    const bg = getComputedStyle(document.body).backgroundColor;
    document.querySelectorAll('meta[name=theme-color]').forEach((m) => {
      m.removeAttribute('media');
      m.setAttribute('content', bg);
    });
  });
}
$('#theme')
  .querySelectorAll('[data-t]')
  .forEach((b) => (b.onclick = () => setTheme(b.dataset.t)));
try {
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () =>
    setTheme(store.get('theme', 'auto')),
  );
} catch (e) {}
setTheme(store.get('theme', 'auto'));
for (const id of ['oErr', 'oClean', 'oPeer', 'oCage', 'oTint']) {
  const e = $('#' + id);
  e.checked = store.get(id, true);
  e.addEventListener('change', () => store.set(id, e.checked));
}
board.classList.toggle('notint', !$('#oTint').checked);

// Remember the last difficulty and grid size picked (a shared seed doesn't overwrite them).
const savedDiff = store.get('diff', 'medium'),
  savedSize = store.get('size', 6);
if (SEED_LEVELS[savedDiff[0].toUpperCase()] === savedDiff) diff = savedDiff;
if (savedSize >= 4 && savedSize <= 9) size = savedSize;
syncChoosers();
document
  .querySelectorAll('#diff button')
  .forEach((b) => b.addEventListener('click', () => store.set('diff', b.dataset.d)));
document
  .querySelectorAll('#size button')
  .forEach((b) => b.addEventListener('click', () => store.set('size', +b.dataset.n)));

const menu = $('#menu'),
  gear = $('#gear');
/** Puts the menu under the gear (clamped to the screen) instead of at a fixed screen edge. */
function placeMenu() {
  const g = gear.getBoundingClientRect();
  const w = Math.min(320, innerWidth - 20);
  const left = Math.max(10, Math.min(g.right - w, innerWidth - w - 10));
  menu.style.left = left + 'px';
  menu.style.right = 'auto';
  menu.style.top = g.bottom + 6 + 'px';
  menu.style.maxHeight = innerHeight - g.bottom - 16 + 'px';
}
const menuOpen = (o) => {
  if (o) placeMenu();
  menu.classList.toggle('open', o);
  gear.setAttribute('aria-expanded', o);
};
gear.onclick = () => menuOpen(!menu.classList.contains('open'));
document.addEventListener('pointerdown', (e) => {
  if (menu.classList.contains('open') && !menu.contains(e.target) && !gear.contains(e.target))
    menuOpen(false);
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') menuOpen(false);
});
$('#trim').addEventListener('click', () => menuOpen(false));

// Build stamp: show when the deployed commit was made, in the viewer's local time.
// Without a stamped value (local development) it just says "dev build".
(() => {
  const el = $('#build');
  const when = Date.parse(el.dataset.commit);
  el.textContent = Number.isNaN(when)
    ? 'dev build'
    : `${new Date(when).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })} · ${el.dataset.sha}`;
})();

// ---- Seeds: copy/share the current puzzle, or load someone else's ----
const seedLink = () => {
  const url = new URL(location.href);
  url.search = '';
  url.hash = '';
  url.searchParams.set('seed', S.seed);
  return url.toString();
};

/** Copies text to the clipboard (with a fallback for older browsers). Resolves true/false. */
async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch (e) {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.cssText = 'position:fixed;opacity:0';
    document.body.appendChild(ta);
    ta.select();
    let ok = false;
    try {
      ok = document.execCommand('copy');
    } catch (e2) {}
    ta.remove();
    return ok;
  }
}

/** Briefly replaces a button's label, e.g. "Copied!". */
function flashLabel(btn, text) {
  const old = btn.dataset.label || btn.textContent;
  btn.dataset.label = old;
  btn.textContent = text;
  setTimeout(() => (btn.textContent = old), 1500);
}

$('#copySeed').addEventListener('click', async (e) => {
  flashLabel(e.currentTarget, (await copyText(S.seed)) ? 'Copied!' : 'Press & hold');
});

/** Last resort when the browser blocks sharing and copying: show the link to long-press. */
function showLink(url) {
  const out = $('#linkOut');
  $('#linkBox').hidden = false;
  out.value = url;
  out.focus();
  out.select();
  out.setSelectionRange(0, url.length);
}

$('#shareSeed').addEventListener('click', async (e) => {
  const btn = e.currentTarget,
    url = seedLink();
  $('#linkBox').hidden = true;
  if (navigator.share) {
    // Phones: open the native share sheet. Cancelling it is fine and needs no fallback.
    try {
      await navigator.share({ title: 'KenKen', text: 'Try this KenKen (' + S.seed + ')', url });
      return;
    } catch (err) {
      if (err && err.name === 'AbortError') return;
    }
  }
  if (await copyText(url)) flashLabel(btn, 'Link copied!');
  else showLink(url);
});

$('#seedForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const parsed = parseSeed($('#seedIn').value);
  const err = $('#seedErr');
  if (!parsed) {
    err.textContent = 'That is not a valid seed. Seeds look like M6-7K3F2Q.';
    err.hidden = false;
    return;
  }
  err.hidden = true;
  $('#seedIn').value = '';
  menuOpen(false);
  setDiff(parsed.difficulty);
  setSize(parsed.size);
  newGame(parsed.seed);
});
$('#seedIn').addEventListener('input', () => ($('#seedErr').hidden = true));

// ---- Orientation ----
// Portrait only. The manifest asks for it (installed app); here we also ask the browser where
// it allows that. iOS never allows it for web pages, so when the phone is turned sideways we
// also pin the layout to the viewport and reset any scroll offset the rotation left behind.
try {
  screen.orientation.lock('portrait').catch(() => {});
} catch (e) {}

function resetViewport() {
  scrollTo(0, 0);
  document.querySelector('.app').scrollTop = 0;
}
addEventListener('orientationchange', () => setTimeout(resetViewport, 150));
addEventListener('resize', resetViewport);
