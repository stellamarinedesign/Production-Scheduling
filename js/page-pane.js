// page-pane.js - one page of a PDF in a pane beside the fields typed from it:
// the fab checklist's pins, checked against the machining drawing they were
// read from (package-dialog.js).
//
// THE WHEEL ZOOMS ONLY OVER THE PANE (Pete, 10 Dec 2026). Anywhere else it
// scrolls the dialog as ever; over the page it zooms about the pointer, and a
// drag moves the page. It opens on where the pins were read, when that is
// known, else on the whole page; a double-click goes back there. For the
// keyboard, once the pane has the focus: + and - zoom, the arrows move it, 0
// shows the whole page.
//
// SHARP AT ANY ZOOM, WITHIN A LIMIT. While the wheel turns, the page is the
// last drawing of it, stretched; once the wheel stops it is drawn again at the
// size it is seen - up to PIXELS in all, since a large sheet drawn at full
// size would take more memory than a PC can spare - and stretched past that.
//
// The page is the pane's from then on: `destroy` closes it.

const PIXELS = 16e6;          // the most pixels a drawing of the page may have
const SETTLE_MS = 160;        // the wheel at rest this long: the page is drawn again
const MAX_ZOOM = 10;          // screen pixels to a unit of the page (a point), at the most
const HOME_ZOOM = 2.5;        // and at the most when it opens on the pins
const STEP = 1.25;            // a key's zoom
const NUDGE = 60;             // an arrow key's move, in screen pixels
const KEEP = 0.2;             // the share of the pane the page always covers, across and down

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/**
 * @param {{width: number, height: number, toView: (x: number, y: number) => number[],
 *          draw: (scale: number) => Promise<HTMLCanvasElement>, close: () => Promise<void>}} page
 *        as `openPage` gives it (adapters/package-files.js)
 * @param {{focus?: {x0: number, y0: number, x1: number, y1: number}|null, label?: string,
 *          pixels?: number, settleMs?: number}} [opts]
 *        `focus` where to open, in the page's own units (y up), as readPins' `at`
 * @returns {{node: HTMLElement, ready: Promise<void>, resize: () => void, view: () => Object, destroy: () => void}}
 *   `node` to put where it is to be seen, and `resize` called once it is: it
 *   draws once it has a size there, and again whenever that changes.
 *   `ready` settles with the first drawing, and rejects if the page cannot be drawn.
 */
export function pagePane(page, { focus = null, label = '', pixels = PIXELS, settleMs = SETTLE_MS } = {}) {
  const node = document.createElement('div');
  node.className = 'page-pane';
  node.tabIndex = 0;
  node.setAttribute('role', 'img');
  if (label) node.setAttribute('aria-label', label);
  const stage = document.createElement('div');
  stage.className = 'page-stage';
  node.append(stage);

  const W = page.width;
  const H = page.height;
  const cap = Math.sqrt(pixels / (W * H));
  let view = null;           // {z, x, y}: screen pixels to a unit, and where the page's corner is
  let canvas = null;
  let drawnAt = 0;           // the canvas's pixels to a unit
  let gen = 0;
  let settle = null;
  let moved = false;         // zoomed or moved since it opened
  let gone = false;
  let drag = null;
  let first = { done: null, failed: null };
  const ready = new Promise((resolve, reject) => { first = { done: resolve, failed: reject }; });
  ready.catch(() => {});

  const size = () => [node.clientWidth, node.clientHeight];
  const fit = () => { const [w, h] = size(); return Math.min(w / W, h / H); };

  /** Some of the page always in the pane: it cannot be lost off an edge. */
  function keepOn(v) {
    const [w, h] = size();
    return { z: v.z, x: clamp(v.x, w * KEEP - W * v.z, w * (1 - KEEP)), y: clamp(v.y, h * KEEP - H * v.z, h * (1 - KEEP)) };
  }

  function whole() {
    const [w, h] = size();
    const z = fit() * 0.96;
    return { z, x: (w - W * z) / 2, y: (h - H * z) / 2 };
  }

  /** Pins near an edge of the page: the page moved in to fill the pane, not the pane left part empty. */
  function fill(v) {
    const [w, h] = size();
    return { z: v.z, x: W * v.z > w ? clamp(v.x, w - W * v.z, 0) : v.x, y: H * v.z > h ? clamp(v.y, h - H * v.z, 0) : v.y };
  }

  /** Where it opens: the pins and a margin round them, or the whole page. */
  function home() {
    if (!focus) return whole();
    const pts = [[focus.x0, focus.y0], [focus.x1, focus.y0], [focus.x0, focus.y1], [focus.x1, focus.y1]]
      .map(([x, y]) => page.toView(x, y));
    const xs = pts.map((p) => p[0]);
    const ys = pts.map((p) => p[1]);
    const r = { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
    const pad = Math.max(r.x1 - r.x0, r.y1 - r.y0) * 0.4 + 24;
    const [w, h] = size();
    const z = Math.max(fit(), Math.min(HOME_ZOOM, w / (r.x1 - r.x0 + 2 * pad), h / (r.y1 - r.y0 + 2 * pad)));
    return keepOn(fill({ z, x: w / 2 - ((r.x0 + r.x1) / 2) * z, y: h / 2 - ((r.y0 + r.y1) / 2) * z }));
  }

  function show() {
    if (view && canvas) stage.style.transform = `translate(${view.x}px, ${view.y}px) scale(${view.z / drawnAt})`;
  }

  /** Draw the page at the size it is seen, unless the drawing there is near enough. */
  async function draw() {
    const want = Math.min(cap, view.z * (window.devicePixelRatio || 1));
    if (canvas && Math.abs(want - drawnAt) / drawnAt < 0.15) return;
    const mine = ++gen;
    let c;
    try {
      c = await page.draw(want);
    } catch (e) {
      // A newer drawing stopped this one, or the pane has gone. Only the first says.
      if (!canvas && !gone && mine === gen) first.failed(e);
      return;
    }
    if (gone || mine !== gen) { c.width = 0; return; }
    c.style.width = `${c.width}px`;
    c.style.height = `${c.height}px`;
    const old = canvas;
    stage.replaceChildren(c);
    if (old) old.width = 0;                 // its memory back now, not whenever
    canvas = c;
    drawnAt = c.width / W;
    show();
    first.done();
  }

  const later = () => {
    clearTimeout(settle);
    settle = setTimeout(() => { if (!gone) draw(); }, settleMs);
  };

  function zoomAt(f, cx, cy) {
    const r = node.getBoundingClientRect();
    const px = cx - r.left;
    const py = cy - r.top;
    const z = clamp(view.z * f, fit() * 0.5, Math.max(MAX_ZOOM, fit()));
    const k = z / view.z;
    view = keepOn({ z, x: px - (px - view.x) * k, y: py - (py - view.y) * k });
    moved = true;
    show();
    later();
  }

  const goTo = (v, wasMoved) => {
    view = v;
    moved = wasMoved;
    show();
    later();
  };

  // A size at last, or a new one: the dialog widened, the window resized. Also
  // asked for straight after the pane is put in place, since a page in a tab
  // at the back is told of no size until it comes to the front.
  function measure() {
    const [w, h] = size();
    if (gone || !w || !h) return;
    if (!view) { view = home(); draw(); return; }
    view = moved ? keepOn(view) : home();
    show();
    later();
  }
  const seen = new ResizeObserver(measure);
  seen.observe(node);

  node.addEventListener('wheel', (e) => {
    if (!view) return;
    e.preventDefault();
    const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? node.clientHeight : 1;
    // Sideways, from a touchpad: across the page, not a zoom.
    if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) {
      goTo(keepOn({ ...view, x: view.x - e.deltaX * unit }), true);
      return;
    }
    zoomAt(Math.exp(-e.deltaY * unit * 0.0015), e.clientX, e.clientY);
  }, { passive: false });

  node.addEventListener('pointerdown', (e) => {
    if (!view || e.button !== 0) return;
    e.preventDefault();                      // no text picked up on the way
    node.classList.add('by-pointer');        // the keys work; no ring, as for a click anywhere
    node.focus({ preventScroll: true });
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY };
    try { node.setPointerCapture(e.pointerId); } catch { /* a pointer the browser no longer has */ }
    node.classList.add('is-dragging');
  });
  node.addEventListener('pointermove', (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    view = keepOn({ ...view, x: view.x + e.clientX - drag.x, y: view.y + e.clientY - drag.y });
    drag.x = e.clientX;
    drag.y = e.clientY;
    moved = true;
    show();
  });
  const end = (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    drag = null;
    node.classList.remove('is-dragging');
    try { node.releasePointerCapture(e.pointerId); } catch { /* already let go */ }
  };
  node.addEventListener('pointerup', end);
  node.addEventListener('pointercancel', end);
  node.addEventListener('dblclick', () => { if (view) goTo(home(), false); });
  node.addEventListener('blur', () => node.classList.remove('by-pointer'));

  node.addEventListener('keydown', (e) => {
    if (!view || e.ctrlKey || e.metaKey || e.altKey) return;
    const r = node.getBoundingClientRect();
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2;
    const by = { ArrowLeft: [NUDGE, 0], ArrowRight: [-NUDGE, 0], ArrowUp: [0, NUDGE], ArrowDown: [0, -NUDGE] }[e.key];
    if (e.key === '+' || e.key === '=') zoomAt(STEP, cx, cy);
    else if (e.key === '-' || e.key === '_') zoomAt(1 / STEP, cx, cy);
    else if (e.key === '0') goTo(whole(), true);
    else if (by) goTo(keepOn({ ...view, x: view.x + by[0], y: view.y + by[1] }), true);
    else return;
    e.preventDefault();
  });

  return {
    node,
    ready,
    /** Measure the pane where it now is. */
    resize: measure,
    /** Where it is: zoom, the page's corner, the scale it was drawn at. For the tests. */
    view: () => (view ? { ...view, drawnAt, moved } : null),
    destroy() {
      if (gone) return;
      gone = true;
      gen++;
      clearTimeout(settle);
      seen.disconnect();
      if (canvas) canvas.width = 0;
      canvas = null;
      node.remove();
      page.close().catch(() => {});
    },
  };
}
