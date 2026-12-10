// update-check.js - an open page takes a new build of itself, when it is safe to.
//
// A page runs the build it loaded for as long as it stays open: a floor screen
// or a desk tab left up for days kept last week's board until somebody pressed
// refresh (Pete, 10 Dec 2026: "Yes, add the version check").
//
// HOW IT KNOWS. It reads the live js/version.js, past every cache, ten minutes
// after the last look, and again whenever the tab comes back into view or the
// connection comes back. A build other than its own is a new one; an older one
// counts too, as a release taken back is still the one to be on.
//
// WHEN IT RELOADS. Only when nobody is in the middle of something:
//   - no dialog, and no order open beneath a Gantt bar;
//   - no typing left in a field with the cursor still in it (a search box
//     does not count: it is put back after the reload);
//   - no edit the server has yet to take;
//   - no key, press or pointer for two minutes while the page is in view, or
//     for thirty seconds while it is hidden.
// Until then it waits, and looks again every fifteen seconds.
//
// WHERE IT PUTS YOU BACK. Just before the reload the page leaves itself a note,
// for this tab only: the scroll, what was typed in its search boxes, and what
// the page itself adds (the board: its view and the orders opened). The page
// reads it at start-up, once, and only if it is fresh.
//
// ONCE PER BUILD. A reload that comes back on the old build (a cache somewhere
// not cleared yet) does not try for the same build again for ten minutes, so
// a page can never reload itself in a loop.
//
// Nothing is said on screen: the page simply comes back on the new build.

export const CHECK_EVERY = 10 * 60 * 1000;
export const QUIET_SHOWN = 2 * 60 * 1000;
export const QUIET_HIDDEN = 30 * 1000;
export const RETRY_AFTER = 10 * 60 * 1000;
export const LOOK_AGAIN = 15 * 1000;
/** A note older than this is not the reload's: a later reload by hand starts plainly. */
export const PLACE_FRESH = 2 * 60 * 1000;
/** How long the live build may take to answer before the look is given up until the next. */
const LIMIT = 15 * 1000;
/** The quickest a return to the tab looks again. */
const MIN_GAP = 60 * 1000;

const TRIED = 'stella.update.tried';
const PLACE = 'stella.update.place';

/** The build a version.js names, or null. */
export const versionIn = (text) => /export const VERSION = '([^']+)'/.exec(text ?? '')?.[1] ?? null;

/** The build on the site now, read past the browser's and the server's caches. */
export async function fetchLiveVersion() {
  const url = new URL('./version.js', import.meta.url);
  url.search = `?live=${Date.now()}`;
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), LIMIT);
  try {
    const res = await fetch(url, { cache: 'no-store', signal: ctl.signal });
    return res.ok ? versionIn(await res.text()) : null;
  } finally {
    clearTimeout(timer);
  }
}

// Fields whose value is a choice rather than typing.
const NOT_TYPED = new Set(['search', 'button', 'submit', 'reset', 'checkbox', 'radio', 'file', 'range', 'color', 'image', 'hidden']);

/** Is somebody in the middle of something on this page? */
export function pageBusy(doc = document) {
  if (doc.querySelector('.overlay.show, dialog[open], .g-pane')) return true;
  const a = doc.activeElement;
  if (!a || a === doc.body) return false;
  if (a.isContentEditable) return true;
  if (a.tagName === 'TEXTAREA') return a.value !== '';
  if (a.tagName === 'INPUT') return !NOT_TYPED.has(a.type) && a.value !== '';
  return false;
}

/** Quiet enough to reload: nothing under way, and nobody at it for long enough. */
export const readyToReload = ({ busy, hidden, quietFor }) =>
  !busy && quietFor >= (hidden ? QUIET_HIDDEN : QUIET_SHOWN);

const read = (store, key) => { try { return JSON.parse(store.getItem(key) ?? 'null'); } catch { return null; } };
const write = (store, key, v) => { try { store.setItem(key, JSON.stringify(v)); return true; } catch { return false; } };
const remove = (store, key) => { try { store.removeItem(key); } catch { /* nothing kept, nothing to take */ } };

/**
 * Watch for a new build and take it when the page is quiet.
 *
 * @param {object} o
 * @param {string} o.running  the build on screen (version.js)
 * @param {() => boolean} [o.unsaved]  edits the server has yet to take
 * @param {() => object|null} [o.place]  what the page adds to its note
 * The rest are the browser's, given for the tests.
 * @returns {{check: () => Promise<void>, settle: () => boolean, touched: () => void, stop: () => void}}
 */
export function watchForUpdates({
  running,
  unsaved = () => false,
  place = () => null,
  fetchLive = fetchLiveVersion,
  busy = () => pageBusy(),
  hidden = () => document.visibilityState === 'hidden',
  online = () => navigator.onLine !== false,
  reload = () => location.reload(),
  now = () => Date.now(),
  store = sessionStorage,
  win = window,
  doc = document,
  timers = true,
} = {}) {
  // A page just loaded counts as touched: nothing reloads in its first moments.
  let lastInput = now();
  let lastCheck = now();
  let live = null;        // a build other than this one, found on the site
  let looking = false;

  // Back on the build the last reload was for: it worked.
  if (read(store, TRIED)?.to === running) remove(store, TRIED);

  async function check() {
    if (looking || !online()) return;
    looking = true;
    lastCheck = now();
    try {
      const v = await fetchLive();
      if (v) live = v === running ? null : v;
    } catch {
      // Offline or slow: the next look.
    } finally {
      looking = false;
    }
    settle();
  }

  function settle() {
    if (!live) return false;
    const tried = read(store, TRIED);
    if (tried?.to === live && now() - tried.at < RETRY_AFTER) return false;
    if (!online() || unsaved()) return false;
    if (!readyToReload({ busy: busy(), hidden: hidden(), quietFor: now() - lastInput })) return false;
    // A tab whose storage is refused cannot tell itself it tried: it does not try.
    if (!write(store, TRIED, { to: live, at: now() })) return false;
    write(store, PLACE, { at: now(), y: Math.round(win.scrollY ?? 0), fields: searchFields(doc), ...(place() ?? {}) });
    reload();
    return true;
  }

  const touched = () => { lastInput = now(); };
  const stops = [];
  if (timers) {
    for (const ev of ['pointerdown', 'pointermove', 'keydown', 'wheel', 'touchstart']) {
      win.addEventListener(ev, touched, { capture: true, passive: true });
      stops.push(() => win.removeEventListener(ev, touched, { capture: true }));
    }
    const shown = () => { if (!hidden() && now() - lastCheck >= MIN_GAP) check(); };
    const back = () => check();
    doc.addEventListener('visibilitychange', shown);
    win.addEventListener('online', back);
    const id = win.setInterval(() => {
      if (now() - lastCheck >= CHECK_EVERY) check();
      else settle();
    }, LOOK_AGAIN);
    stops.push(() => doc.removeEventListener('visibilitychange', shown),
      () => win.removeEventListener('online', back), () => win.clearInterval(id));
  }
  return { check, settle, touched, stop: () => { for (const s of stops) s(); } };
}

/** What is typed in the page's search boxes, by id. */
export function searchFields(doc = document) {
  const out = {};
  for (const f of doc.querySelectorAll('input[type="search"][id]')) if (f.value) out[f.id] = f.value;
  return out;
}

/** The note the last reload left, once, if it is fresh; null otherwise. */
export function takePlace({ store = sessionStorage, now = () => Date.now() } = {}) {
  const p = read(store, PLACE);
  remove(store, PLACE);
  return p && now() - (p.at ?? 0) < PLACE_FRESH ? p : null;
}

/** Put back the search boxes and the scroll a note holds. */
export function restorePlace(p, { doc = document, win = window } = {}) {
  if (!p) return;
  for (const [id, value] of Object.entries(p.fields ?? {})) {
    const f = doc.getElementById(id);
    if (!f || f.value) continue;
    f.value = value;
    f.dispatchEvent(new Event('input', { bubbles: true }));
  }
  // After the page has drawn what it draws at once.
  if (p.y) win.requestAnimationFrame(() => win.requestAnimationFrame(() => win.scrollTo(0, p.y)));
}
