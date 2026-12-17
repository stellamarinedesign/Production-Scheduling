// gantt.js — start/end bars for the jobs on the board.
//
// One bar per production order, grouped by board category, positioned from
// `start_date` to `end_date`. Both fields are populated on every row of the
// ERP export, so this needs no new data.
//
// The layout is a pure function so it can be tested without a DOM. Only
// `renderGantt` and the order's pane touch elements.

import { CATEGORY_ORDER } from './rules.js';
import { toDateOnly, toISO, toAU, today as todayDate, jobTitle } from './transform.js';
import { capacityWeeks, isoWeek, LIMITED } from './capacity.js';
import { loadCell, productClass, PRODUCTS, weekDates } from './capacity-view.js';

// How far across the chart, in per cent, a bar may end and still have room for
// its dates on the right.
const DATES_FIT = 80;

// THE NARROWEST A DAY IS DRAWN. Below this the chart scrolls sideways rather
// than squeeze: at three pixels a day every short job was the same smudge and
// the bars could not be told apart (Pete, 10 Dec 2026). Six makes a week 42px.
export const MIN_PX_PER_DAY = 6;

const DAY = 86400000;
const utc = (d) => Date.UTC(d.y, d.m - 1, d.d);
const fromMs = (ms) => { const d = new Date(ms); return { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate() }; };
const daysBetween = (a, b) => Math.round((utc(b) - utc(a)) / DAY);
const addDays = (d, n) => fromMs(utc(d) + n * DAY);

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** Monday of the week containing d. */
function weekStart(d) {
  const dow = new Date(utc(d)).getUTCDay();       // 0 = Sunday
  return addDays(d, -((dow + 6) % 7));
}

/**
 * A day as the chart writes it: "16 Oct", with the year only when it is not
 * this year's. The scale already says which month; the year on every row was
 * noise.
 */
export const shortDay = (d, asOf) => `${d.d} ${MONTHS[d.m - 1]}${d.y === asOf.y ? '' : ` ${d.y}`}`;

/** A span the same way: "16 Oct – 2 Nov", and a one-day job as its one day. */
export const shortSpan = (s, e, asOf) =>
  (utc(s) === utc(e) ? shortDay(s, asOf) : `${shortDay(s, asOf)} – ${shortDay(e, asOf)}`);

/**
 * How an open order stands against its end date: 'late' once the date has
 * passed, 'week' while it is today or later in asOf's Monday-to-Sunday week,
 * and '' otherwise. Past due is asked first, so an order is never both: one
 * due on Monday is past due from Tuesday. The chart's bars and the orders
 * list's Due dates are marked by this one rule.
 */
export function dueMark(job, asOf = todayDate()) {
  const e = toDateOnly(job?.end_date ?? job?.due_date);
  if (!e || job?.completed) return '';
  if (utc(e) < utc(asOf)) return 'late';
  return utc(e) < utc(addDays(weekStart(asOf), 7)) ? 'week' : '';
}

/**
 * Work out where every bar sits, as percentages of the chart width.
 *
 * @param {Array} jobs      board jobs (hidden ones should already be gone)
 * @param {{asOf}} opts     defaults to today; drives the "now" marker
 * @returns {{start, end, totalDays, todayPct, groups, months, weeks, overdue, dueThisWeek}}
 */
export function ganttLayout(jobs, { asOf = todayDate(), scaleFromAll = false } = {}) {
  const dated = jobs
    .map((j) => ({ job: j, s: toDateOnly(j.start_date), e: toDateOnly(j.end_date ?? j.due_date) }))
    .filter((r) => r.s && r.e);

  const undatedRows = jobs.filter((j) => !(toDateOnly(j.start_date) && toDateOnly(j.end_date ?? j.due_date)));
  const undated = undatedRows.length;
  if (!dated.length) {
    return { start: null, end: null, totalDays: 0, todayPct: null, groups: [], months: [], weeks: [], overdue: 0, dueThisWeek: 0, undated, undatedRows, unscheduled: [] };
  }

  // THE WINDOW IS SET BY COMMITTED WORK, NOT BY EVERY BAR.
  //
  // Stock builds ignore the horizon and carry no promised date, so their start
  // dates drift: on the 21/08 export the six earliest starts are all stock, the
  // oldest from 13 March. Letting them set the left edge stretches the chart
  // from 16 weeks to 35 and halves the width of every bar — five months of
  // empty grid so that two stale stock rows can begin on screen.
  //
  // So the scale comes from non-stock jobs, and a stock bar starting before the
  // window is clamped to the edge and marked as continuing off-chart. Nothing
  // is hidden; the scale just stops being dictated by rows with no commitment.
  // ...unless the caller can afford the full span. The everything-view scrolls
  // at a fixed day width rather than fitting, so compressing it costs nothing
  // and the historical stock bars are the whole point of looking.
  const committed = dated.filter((r) => !r.job.is_stock);
  const scaleFrom = scaleFromAll || !committed.length ? dated : committed;

  let min = scaleFrom[0].s, max = scaleFrom[0].e;
  for (const r of scaleFrom) {
    if (utc(r.s) < utc(min)) min = r.s;
    if (utc(r.e) > utc(max)) max = r.e;
  }
  // Always include today, even if no job spans it — a chart whose "now" marker
  // sits off the edge is disorienting.
  if (utc(asOf) < utc(min)) min = asOf;
  if (utc(asOf) > utc(max)) max = asOf;

  // Snap out to whole weeks so the gridlines land on Mondays.
  const start = weekStart(min);
  const end = addDays(weekStart(max), 7);
  const totalDays = daysBetween(start, end) || 1;
  const pct = (d) => (daysBetween(start, d) / totalDays) * 100;

  let overdue = 0;
  let dueThisWeek = 0;
  const byCat = new Map(CATEGORY_ORDER.map((c) => [c, []]));
  for (const { job, s, e } of dated) {
    // PAST DUE AS THE BOARD COUNTS IT: the end date has passed and the order is
    // still open, stock builds included. The board's "20 past due" and the
    // chart's count were two numbers for one thing while the chart left stock
    // out (Pete, 10 Dec 2026). Stock is still drawn as stock, dashed.
    const mark = dueMark(job, asOf);
    const isOverdue = mark === 'late';
    if (isOverdue) overdue += 1;
    // DUE THIS WEEK: still open, and the end date is today or later in the
    // Monday-to-Sunday week of asOf (dueMark, above).
    const isDueWeek = mark === 'week';
    if (isDueWeek) dueThisWeek += 1;

    // +1 so a same-day job still has width; every bar covers whole days.
    const rawLeft = pct(s);
    const rawWidth = ((daysBetween(s, e) + 1) / totalDays) * 100;

    // Clamp to the window rather than letting a bar overhang the chart.
    const clippedStart = rawLeft < -0.001;
    const clippedEnd = rawLeft + rawWidth > 100.001;
    const left = Math.max(0, rawLeft);
    const width = Math.max(0.4, Math.min(100, rawLeft + rawWidth) - left);

    const row = {
      ...job,
      startDisplay: toAU(s),
      endDisplay: toAU(e),
      span: shortSpan(s, e, asOf),
      days: daysBetween(s, e) + 1,
      leftPct: left,
      widthPct: width,
      clippedStart,
      clippedEnd,
      overdue: isOverdue,
      dueWeek: isDueWeek,
      startsBeforeToday: utc(s) < utc(asOf),
    };
    if (byCat.has(job.category)) byCat.get(job.category).push(row);
  }

  // A row whose whole span falls outside the window gets no useful bar — it
  // would be a sliver pinned to an edge, which reads as noise rather than as
  // information.
  //
  // On the 21/08 export that is every one of the seven stock builds: the latest
  // of them ended 16 June, two months before today. Stock sits on the board
  // indefinitely because it ignores the horizon, and its ERP dates are set when
  // the order is raised and never revised. The work may well be live in the
  // shop; the dates are simply not describing it.
  //
  // So they are listed separately, with their dates, rather than drawn. The
  // test is "outside the window", not "is stock" — a non-stock job with wild
  // dates would land here too, which is the behaviour worth having.
  const outside = (r) => utc(toDateOnly(r.end_date)) < utc(start) || utc(toDateOnly(r.start_date)) >= utc(end);

  const byStart = (a, b) =>
    String(a.start_date).localeCompare(String(b.start_date))
    || String(a.end_date).localeCompare(String(b.end_date));

  const groups = CATEGORY_ORDER
    .map((category) => {
      const rows = (byCat.get(category) ?? []).filter((r) => !outside(r)).sort(byStart);
      return { category, rows };
    })
    .filter((g) => g.rows.length);

  const unscheduled = CATEGORY_ORDER
    .flatMap((category) => (byCat.get(category) ?? []).filter(outside).map((r) => ({ ...r, category })))
    .sort(byStart);

  // Month bands for the header, clipped to the window.
  const months = [];
  let cursor = { y: start.y, m: start.m, d: 1 };
  if (utc(cursor) < utc(start)) cursor = start;
  while (utc(cursor) < utc(end)) {
    const nextMonth = cursor.m === 12 ? { y: cursor.y + 1, m: 1, d: 1 } : { y: cursor.y, m: cursor.m + 1, d: 1 };
    const stop = utc(nextMonth) < utc(end) ? nextMonth : end;
    months.push({
      label: `${MONTHS[cursor.m - 1]} ${String(cursor.y).slice(2)}`, m: cursor.m,
      leftPct: pct(cursor),
      widthPct: ((daysBetween(cursor, stop)) / totalDays) * 100,
    });
    cursor = nextMonth;
  }

  // Weekly gridlines, each a Monday, with its day of the month for the scale.
  const weeks = [];
  for (let d = start; utc(d) < utc(end); d = addDays(d, 7)) weeks.push({
    leftPct: pct(d), date: toISO(d), day: d.d, monday: d, week: isoWeek(d).week, now: utc(d) === utc(weekStart(asOf)),
  });

  const clipped = groups.flatMap((g) => g.rows).filter((r) => r.clippedStart || r.clippedEnd).length;

  return {
    start, end, totalDays, clipped, unscheduled,
    startDisplay: toAU(start), endDisplay: toAU(end),
    todayPct: pct(asOf),
    todayDisplay: toAU(asOf),
    groups, months, weeks, overdue, dueThisWeek, undated, undatedRows,
    rowCount: dated.length,
  };
}

// ---------------------------------------------------------------------------

const el = (tag, cls, text) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
};

// ---- THE ORDER'S PANE -------------------------------------------------------
// Pressing a bar opens the order beneath its row: the board's own row, opened,
// with its note, its status and its tools. Not a dialog: nothing is dimmed and
// nothing moves, the pane floats over the rows below (Pete, 10 Dec 2026). A
// press anywhere outside it shuts it, as does Escape; a dialog it opened (Hide,
// Complete, Label) is not outside it. It stays open through a redraw, so an
// edit made in it is seen in it, and goes when its order leaves the chart.

let openProd = null;     // the order whose pane is open, kept across redraws
let pane = null;         // { prod, el, bar, row, chart, onScroll }
let paneWired = false;

/** Shut the order's pane, if one is open. */
export function closePane() {
  openProd = null;
  dropPane();
}

/** Which order's pane is open, if any (tests). */
export const openPane = () => openProd;

function dropPane() {
  if (!pane) return;
  pane.el.remove();
  pane.row.classList.remove('is-picked');
  pane.bar.classList.remove('is-picked');
  pane.bar.setAttribute('aria-expanded', 'false');
  pane.chart.removeEventListener('scroll', pane.onScroll);
  pane.chart.parentElement?.classList.remove('has-pane');
  pane = null;
}

function wirePane() {
  if (paneWired) return;
  paneWired = true;
  // Capture, so the press is seen before whatever it lands on acts.
  document.addEventListener('pointerdown', (e) => {
    if (!pane) return;
    const t = e.target;
    if (!(t instanceof Element)) return;
    // Its own bar toggles it; a press on another bar shuts this one and opens that.
    if (pane.bar.contains(t)) return;
    if (t.closest('.g-pane, .overlay.show, #toast, dialog[open]')) return;
    closePane();
  }, true);
  // Escape shuts it, unless a dialog is open over it: that Escape is the
  // dialog's. Seen first, before the dialog's own handler takes the dialog away.
  window.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || !pane || document.querySelector('.overlay.show')) return;
    const { bar } = pane;
    closePane();
    bar.focus();
  }, true);
}

function showPane({ r, row, bar, chart, canvas, content }) {
  dropPane();
  const box = el('div', 'g-pane');
  box.setAttribute('role', 'region');
  box.setAttribute('aria-label', `${r.prod_no}, ${jobTitle(r)}`);
  box.append(content);
  canvas.append(box);
  // Under the row, across the part of the chart that is on screen.
  const place = () => {
    const c = canvas.getBoundingClientRect();
    box.style.top = `${row.getBoundingClientRect().bottom - c.top + 4}px`;
    box.style.left = `${chart.scrollLeft + 8}px`;
    box.style.width = `${Math.max(280, chart.clientWidth - 16)}px`;
  };
  place();
  const onScroll = () => { box.style.left = `${chart.scrollLeft + 8}px`; };
  chart.addEventListener('scroll', onScroll, { passive: true });
  row.classList.add('is-picked');
  bar.classList.add('is-picked');
  bar.setAttribute('aria-expanded', 'true');
  // The faded edges would fade the pane too: they go while it is open.
  chart.parentElement?.classList.add('has-pane');
  pane = { prod: r.prod_no, el: box, bar, row, chart, onScroll };
  openProd = r.prod_no;
}

// ---- the chart's height -----------------------------------------------------
// The chart scrolls inside its own box, both ways, so its scale stays at the
// top and its names at the left. The box is as tall as the window under the bar
// it docks beneath (the view's own, with the count and the options), so the
// page scrolls what is above that bar away and the chart has the rest of the
// screen. On a touch screen, until the box is all in view or its bar is up at
// the top, the page scrolls and the chart does not: a swipe brings it up first.
const docks = new WeakMap();      // a chart, and the bar it docks beneath
function fitHeight(chart, dock) {
  if (dock) docks.set(chart, dock);
  const bar = (docks.get(chart) ?? chart).getBoundingClientRect().top;
  chart.style.setProperty('--g-lead', `${Math.max(0, Math.round(chart.getBoundingClientRect().top - bar))}px`);
  settle(chart);
}
// Under the strip that says the board is in test mode, when it is.
const underStrip = (chart) => parseFloat(getComputedStyle(chart).getPropertyValue('--test-h')) || 0;
// How much further the page goes before the chart docks: its bar at the top,
// or its foot at the window's.
function toDock(chart) {
  const bar = (docks.get(chart) ?? chart).getBoundingClientRect().top;
  return Math.min(bar - underStrip(chart), chart.getBoundingClientRect().bottom - innerHeight);
}
function settle(chart) {
  // Only a chart with more than its box holds back (style.css: a swipe on a touch screen).
  chart.classList.toggle('is-below', chart.scrollHeight > chart.clientHeight && toDock(chart) > 1);
}

// ---- the wheel ------------------------------------------------------------------
// What the pointer is over scrolls: over the chart the chart, over the rest of
// its view the page. Once that one is at its end the rest of the turn goes on
// to the other, so a turn never stops dead while the other has further to go
// (the browser keeps a whole turn to the one scroller it began on). Over the
// chart the turn is followed here, each scroller easing toward where the wheel
// has sent it: a notch moves that mark on and the scroller keeps its pace. A
// smooth scrollTo set off again from rest at every notch, so it crawled while
// the wheel turned and lurched once it stopped. Over the page the browser
// scrolls it, and the chart is moved only once the page is at its end.
// Sideways, with Shift, or with Ctrl (zoom), the wheel is the browser's.
const runs = new Map();           // a scroller, and where it is easing to
const EASE_MS = 50;               // most of the way there in three of these
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
const room = (el) => el.scrollHeight - el.clientHeight;
const mark = (el) => runs.get(el)?.to ?? el.scrollTop;
// How far a scroller can still go the way the wheel turns.
const ahead = (el, dy) => (dy > 0 ? room(el) - mark(el) : mark(el));
function ease(el, by, smooth) {
  let run = runs.get(el);
  // Moved by something else meanwhile, its scrollbar say: on from where it is.
  if (run && Math.abs(el.scrollTop - run.set) > 2) { runs.delete(el); run = null; }
  const to = Math.max(0, Math.min(room(el), (run ? run.to : el.scrollTop) + by));
  if (run) { run.to = to; return; }
  if (!smooth) { el.scrollTop = to; return; }
  run = { to, at: el.scrollTop, set: el.scrollTop, t: performance.now() };
  runs.set(el, run);
  const step = (now) => {
    if (runs.get(el) !== run) return;
    if (Math.abs(el.scrollTop - run.set) > 2) { runs.delete(el); return; }
    run.at += (run.to - run.at) * (1 - Math.exp(-Math.max(0, now - run.t) / EASE_MS));
    run.t = now;
    if (Math.abs(run.to - run.at) < 0.5) run.at = run.to;
    el.scrollTop = run.at;
    run.set = el.scrollTop;
    if (run.at === run.to) runs.delete(el);
    else requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}
// Whether the pointer is over something in the view that scrolls itself, a
// panel say: that is the browser's.
function inOther(t, view) {
  for (let n = t; n && n !== view; n = n.parentElement) {
    if (n.scrollHeight > n.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(n).overflowY)) return true;
  }
  return false;
}
function onWheel(e) {
  if (e.ctrlKey || e.shiftKey || !e.deltaY || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
  const view = e.currentTarget;
  const chart = view.classList.contains('gantt') ? view : view.querySelector('.gantt');
  if (!chart || room(chart) < 1) return;
  const t = e.target instanceof Element ? e.target : null;
  const over = Boolean(t && chart.contains(t));
  if (!over && (!t || inOther(t, view))) return;
  const page = document.scrollingElement;
  const unit = e.deltaMode === 1 ? 40 : e.deltaMode === 2 ? chart.clientHeight : 1;
  const dy = e.deltaY * unit;
  // A notch of a wheel eases, as the browser's own does; a touchpad's many
  // small steps are followed as they come.
  const smooth = Math.abs(dy) >= 50 && !reduced.matches;
  // Over the rest of the view, or a turn the browser began there: the page is
  // the browser's, and the chart takes the turn once the page is at its end.
  if (!over || !e.cancelable) {
    if (ahead(page, dy) >= 1) return;
    if (e.cancelable) e.preventDefault();
    ease(chart, dy, smooth);
    return;
  }
  e.preventDefault();
  if (e.deltaX) chart.scrollLeft += e.deltaX * unit;
  const mine = Math.sign(dy) * Math.min(Math.abs(dy), Math.max(0, ahead(chart, dy)));
  if (Math.abs(mine) >= 0.5) ease(chart, mine, smooth);
  if (Math.abs(dy - mine) >= 0.5) ease(page, dy - mine, smooth);
}
// One listener a view: the chart in it is drawn again at every edit.
const wheeled = new WeakSet();
function wireWheel(chart) {
  const view = docks.get(chart)?.parentElement ?? chart;
  if (wheeled.has(view)) return;
  wheeled.add(view);
  view.addEventListener('wheel', onWheel, { passive: false });
}
/** Fit the chart in a host again, once what is above it has changed (its count). */
export function fitGantt(host) {
  for (const c of host.querySelectorAll('.gantt')) fitHeight(c);
}
let resizeWired = false;
function wireResize() {
  if (resizeWired) return;
  resizeWired = true;
  addEventListener('resize', () => { for (const c of document.querySelectorAll('.gantt')) fitHeight(c); }, { passive: true });
  // At most once a frame; it reads two boxes.
  addEventListener('scroll', () => { for (const c of document.querySelectorAll('.gantt')) settle(c); }, { passive: true });
}

/**
 * Draw the chart into a host element.
 *
 * One chart, laid out two ways on one scale: the months, and the weeks by
 * their numbers. By category, a bar to an order from its start to its end, in
 * the board's category cards. By week, a tile to an order in the week it is
 * due, the weeks side by side, as the scheduler lays them out. Capacity is
 * drawn over either, or not at all.
 *
 * @param {Object} opts
 * @param {'rows'|'weeks'} opts.mode   by category, or by week
 * @param {number|null} opts.pxPerDay   fixed scale (scrolls) instead of fitting
 * @param {(row)=>Node|null} opts.paneFor  the order's pane content; a bar or a
 *   tile with none is not pressable
 * @param {boolean} opts.partChips      mark part orders, as the board does
 * @param {Element|null} opts.dock      the bar the chart's box docks beneath:
 *   the box is as tall as the window under it. None: as tall as the window.
 * @param {object|null} opts.capacity   the stored capacity settings: what each
 *   week holds against its limits, and the days the workshop is shut. Null
 *   draws neither.
 */
export function renderGantt(host, jobs, opts = {}) {
  // `isCollapsed` / `onToggleCategory` keep the persistence in app.js, where the
  // rest of the collapsed state already lives. This module still only draws.
  const {
    mode = 'rows', pxPerDay = null, paneFor = null, partChips = false,
    isCollapsed = () => false, onToggleCategory = null, toToday = true, capacity = null, dock = null,
  } = opts;
  wirePane();
  wireResize();
  // A redraw - every edit is one - leaves a scrolled chart where it was.
  const was = host.querySelector('.gantt');
  const kept = was && !toToday ? { left: was.scrollLeft, top: was.scrollTop } : null;
  // The pane's element goes with the old chart; which order it was is kept.
  if (pane) { const keep = openProd; dropPane(); openProd = keep; }
  host.textContent = '';
  const asOf = opts.asOf ?? todayDate();
  const weekly = mode === 'weeks';
  // A scrolling chart has no reason to narrow its window.
  const g = ganttLayout(jobs, { ...opts, asOf, scaleFromAll: opts.scaleFromAll ?? Boolean(pxPerDay) });

  if (!weekly && !g.groups.length) {
    openProd = null;
    host.append(el('div', 'state', 'Nothing to chart — no job on the board has both a start and an end date.'));
    return g;
  }

  const chart = el('div', `gantt${weekly ? ' is-weeks' : ''}${weekly && !capacity ? ' no-cap' : ''}${pxPerDay && !weekly ? ' is-wide' : ''}`);
  const canvas = el('div', 'g-canvas');
  const pressables = new Map();

  // A bar or a tile that opens its order beneath it. Finished work is not
  // finished again, and opens nothing.
  const pressable = (r, row, target, words, focus) => {
    const content = paneFor && !r.completed ? () => paneFor(r) : null;
    if (!content) return;
    const toggle = () => {
      if (openProd === r.prod_no && pane) { closePane(); return; }
      const node = content();
      if (!node) return;
      showPane({ r, row, bar: target, chart, canvas, content: node });
    };
    target.classList.add('is-clickable');
    target.tabIndex = 0;
    target.setAttribute('role', 'button');
    target.setAttribute('aria-expanded', 'false');
    target.setAttribute('aria-label', words);
    target.dataset.focus = focus;
    target.addEventListener('click', toggle);
    target.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      e.preventDefault();
      toggle();
    });
    pressables.set(r.prod_no, { r, row, target, content });
  };

  const ctx = { jobs, chart, canvas, asOf, capacity, partChips, pressable, lead: 0 };
  const off = weekly
    ? drawByWeek(ctx)
    : drawByCategory(g, { ...ctx, pxPerDay, isCollapsed, onToggleCategory });

  // The chart in a frame, which holds its faded edges over it.
  const frame = el('div', 'g-frame');
  chart.append(canvas);
  frame.append(chart);
  host.append(frame);
  fitHeight(chart, dock);
  wireWheel(chart);

  // The names at the left gain an edge once the chart can slide under them.
  const edge = () => chart.classList.toggle('is-scrolled', chart.scrollLeft > 0);
  chart.addEventListener('scroll', edge, { passive: true });

  // A scrolling chart opens on today, not on the oldest job. The history is
  // there to scroll back to; what the manager wants first is now and next.
  // By week opens on last week, so this one is beside what went before it.
  // Once now, and again next frame for the case where the tab is still
  // offstage and has no width yet.
  if (kept) {
    chart.scrollLeft = kept.left;
    chart.scrollTop = kept.top;
  } else if (weekly) {
    if (!scrollToWeek(chart, ctx.lead)) requestAnimationFrame(() => { scrollToWeek(chart, ctx.lead); edge(); });
  } else if (g.todayPct != null && g.todayPct >= 0 && g.todayPct <= 100) {
    if (!scrollToToday(chart)) requestAnimationFrame(() => { scrollToToday(chart); edge(); });
  }
  edge();
  wireEdges(frame, chart);

  // The pane that was open stays open, under its order, while it is here.
  if (openProd) {
    const at = pressables.get(openProd);
    const node = at?.content();
    if (at && node) showPane({ r: at.r, row: at.row, bar: at.target, chart, canvas, content: node });
    else openProd = null;
  }

  // What the chart cannot draw: dates wholly outside it, or none at all.
  if (off.length) {
    const box = el('section', 'g-unscheduled');
    // Headed as a category card is: the name, then its count.
    const head = el('div', 'g-unsched-head');
    head.append(el('h2', null, 'Not on the chart'), el('span', 'n', String(off.length)));
    box.append(head);
    for (const r of off) {
      const row = el('div', 'g-unsched-row');
      row.append(el('span', 'g-prod', r.prod_no));
      row.append(el('span', 'g-name', jobTitle(r)));
      row.append(el('span', 'g-cat', r.category ?? ''));
      row.append(el('span', 'g-when', r.span ?? 'No dates'));
      box.append(row);
    }
    host.append(box);
  }

  return g;
}

/** The width of the names at the left while they stay put, and none when they scroll away (a phone, by week). */
function stickyLabel(chart) {
  const label = chart.querySelector('.g-head .g-label');
  return label && getComputedStyle(label).position === 'sticky' ? label.getBoundingClientRect().width : 0;
}

/** By week: scroll so week k sits where the first week does, beside the names. */
function scrollToWeek(chart, k) {
  if (!chart.clientWidth) return false;
  const cols = chart.querySelectorAll('.g-wk-col');
  const max = chart.scrollWidth - chart.clientWidth;
  if (!cols[k] || max <= 0) return true;
  const into = cols[k].getBoundingClientRect().x - cols[0].getBoundingClientRect().x;
  chart.scrollLeft = Math.max(0, Math.min(max, Math.round(into)));
  return true;
}

// ---- the edges ------------------------------------------------------------------
// Where more of the chart lies past its box, that edge is faded, softly
// blurred, so a week or a row cut off reads as more to scroll to and not as
// the end. Under the scale, which stays put. Beside the names each line fades
// itself (style.css), so a title over nothing that scrolls is left whole; with
// no names at the left (by week, capacity off, or on a phone) the box's left
// edge is faded here, below the scale and its months.
let edgeWatch = null;
function wireEdges(frame, chart) {
  edgeWatch?.disconnect();
  const edges = {};
  for (const side of ['left', 'right', 'top', 'bottom']) {
    edges[side] = el('div', `g-edge g-edge-${side}`);
    edges[side].setAttribute('aria-hidden', 'true');
    frame.append(edges[side]);
  }
  let queued = false;
  const update = () => {
    queued = false;
    if (!chart.isConnected) return;
    const head = chart.querySelector('.g-canvas > .g-head');
    const under = head ? head.offsetHeight : 0;
    const beside = Math.round(stickyLabel(chart));
    const right = chart.offsetWidth - chart.clientWidth;      // the scrollbars
    const bottom = chart.offsetHeight - chart.clientHeight;
    const place = (e, at) => { for (const [k, v] of Object.entries(at)) e.style[k] = `${v}px`; };
    place(edges.left, { left: 0, top: under, bottom });
    place(edges.right, { right, top: 0, bottom });
    place(edges.top, { top: under, left: 0, right });
    place(edges.bottom, { bottom, left: 0, right });
    edges.left.classList.toggle('is-on', !beside && chart.scrollLeft > 1);
    edges.right.classList.toggle('is-on', chart.scrollLeft < chart.scrollWidth - chart.clientWidth - 1);
    edges.top.classList.toggle('is-on', chart.scrollTop > 1);
    edges.bottom.classList.toggle('is-on', chart.scrollTop < chart.scrollHeight - chart.clientHeight - 1);
  };
  const queue = () => { if (!queued) { queued = true; requestAnimationFrame(update); } };
  chart.addEventListener('scroll', queue, { passive: true });
  edgeWatch = new ResizeObserver(queue);
  edgeWatch.observe(chart);
  edgeWatch.observe(chart.firstElementChild);
  update();
}

/** Scroll a chart so today is on screen with a little history to its left. */
function scrollToToday(chart) {
  // Reading geometry forces layout, so the element really is scrollable by
  // the time scrollLeft is assigned. Setting it inside a bare rAF ran
  // before the new rows had their width and silently did nothing.
  const max = chart.scrollWidth - chart.clientWidth;
  if (max <= 0) return false;

  // Measure where the marker actually is rather than deriving it: todayPct
  // is a share of the TRACK, while scrollWidth also contains the frozen
  // label column, so arithmetic on the two overshoots by the label width.
  const line = chart.querySelector('.g-today');
  if (!line) return false;
  const label = chart.querySelector('.g-head .g-label')?.getBoundingClientRect().width ?? 0;
  const into = (line.getBoundingClientRect().x - chart.getBoundingClientRect().x)
    + chart.scrollLeft - label;

  // Keep a little history on screen so today is not jammed against the edge.
  const lead = Math.min(180, (chart.clientWidth - label) * 0.18);
  chart.scrollLeft = Math.max(0, Math.min(max, into - lead));
  return true;
}

// ---- THE MONTHS, BANDED --------------------------------------------------------
// Every other month is banded the length of the chart, as a table bands its
// columns. The even months (Feb, Apr ... Dec) take the band, so a month keeps it
// however far the chart reaches back. It is one image across the scale, which
// the scale and each card draw, and the patches of the row's colour, the dates
// and a stock bar, from where each sits (style.css, --g-mbands and --g-at).
function monthBands(months) {
  const at = (x) => +x.toFixed(4);
  const stops = months.filter((m) => m.m % 2 === 0).map((m) => {
    const l = at(m.leftPct);
    const r = at(m.leftPct + m.widthPct);
    return `transparent ${l}%, var(--wash-1) ${l}% ${r}%, transparent ${r}%`;
  });
  return stops.length ? `linear-gradient(to right, ${stops.join(', ')})` : 'none';
}

// ---- THE SCALE --------------------------------------------------------------

/**
 * The scale at the top of the chart: the months, then each week by its ISO
 * number, the one the scheduler's sheet writes, and this week's in today's
 * red. By week each also says its dates, or that it is closed.
 */
function drawScale({ months, weeks, dates, shut }, cls) {
  const head = el('div', cls);
  head.append(el('div', 'g-label'));
  const scale = el('div', 'g-scale');
  for (const x of shut) scale.append(shutBand(x, 'g-shut-head'));
  for (const m of months) {
    const band = el('div', 'g-month');
    band.append(el('span', null, m.label));
    band.style.left = `${m.leftPct}%`;
    band.style.width = `${m.widthPct}%`;
    scale.append(band);
  }
  for (const w of weeks) {
    const n = el('span', `g-week${w.now ? ' is-now' : ''}${w.closed ? ' is-closed' : ''}`);
    n.append(el('b', null, `W${w.week}`));
    if (dates) n.append(el('span', 'g-week-dates', w.closed ? 'Closed' : w.dates));
    n.title = `Week ${w.week}, ${w.dates}${w.closed ? ', closed' : ''}`;
    if (w.now) n.setAttribute('aria-current', 'date');
    n.style.left = `${w.leftPct}%`;
    n.style.width = `${w.widthPct}%`;
    scale.append(n);
  }
  head.append(scale);
  return head;
}

/** The days the workshop is shut, as shares of a scale from `start` that runs `totalDays`. */
function shutBands(closures, start, totalDays) {
  return closures.map((c) => {
    const l = Math.max(0, (daysBetween(start, toDateOnly(c.from)) / totalDays) * 100);
    const r = Math.min(100, ((daysBetween(start, toDateOnly(c.to)) + 1) / totalDays) * 100);
    return { l, w: r - l };
  }).filter((x) => x.w > 0);
}

const shutBand = (x, cls) => {
  const band = el('div', cls);
  band.style.setProperty('--at', String(x.l));
  band.style.setProperty('--w', String(x.w));
  return band;
};

// ---- BY CATEGORY ------------------------------------------------------------

function drawByCategory(g, {
  jobs, chart, canvas, asOf, capacity, partChips, pressable, pxPerDay, isCollapsed, onToggleCategory,
}) {
  // The track is at least so many pixels a day; the everything-view is exactly
  // so many, because a two-year span squeezed into one screen is a smear.
  chart.style.setProperty('--g-days', String(g.totalDays));
  chart.style.setProperty('--g-px', `${pxPerDay ?? MIN_PX_PER_DAY}px`);
  chart.style.setProperty('--g-weeks', String(g.weeks.length));
  chart.style.setProperty('--g-mbands', monthBands(g.months));
  const onChart = g.todayPct != null && g.todayPct >= 0 && g.todayPct <= 100;
  const weekPct = (7 / g.totalDays) * 100;

  // CAPACITY, when it is drawn: what each week holds, on the head of each
  // range with a limit, and the days the workshop is shut, through it all.
  const cap = capacity ? capacityWeeks(jobs, capacity, { asOf, maxWeeks: 520, back: true }) : null;
  const capWeek = new Map((cap?.weeks ?? []).map((w) => [toISO(w.monday), w]));
  const shut = cap ? shutBands(cap.settings.closures, g.start, g.totalDays) : [];

  const weeks = g.weeks.map((w) => ({
    ...w, widthPct: weekPct,
    dates: weekDates({ monday: w.monday, friday: addDays(w.monday, 4) }),
    closed: Boolean(capWeek.get(w.date)?.closed),
  }));
  canvas.append(drawScale({ months: g.months, weeks, dates: false, shut }, 'g-row g-head'));

  const makeBar = (r, row) => {
    const bar = el('div', `g-bar${r.overdue ? ' is-overdue' : ''}${r.dueWeek ? ' is-due-week' : ''}${r.is_stock ? ' is-stock' : ''}`
      + `${r.completed ? ' is-done' : ''}`
      + `${r.clippedStart ? ' clip-start' : ''}${r.clippedEnd ? ' clip-end' : ''}`);
    bar.style.left = `${r.leftPct}%`;
    bar.style.width = `${r.widthPct}%`;
    if (r.is_stock) bar.style.setProperty('--g-at', `${-r.leftPct}cqw 0`);
    bar.title = `${r.prod_no} — ${jobTitle(r)}`
      + `\n${r.span}  (${r.days} ${r.days === 1 ? 'day' : 'days'})`
      + `${r.is_stock ? '\nStock build — no committed date' : ''}`
      + `${r.completed ? '\nCompleted' : ''}`
      + `${r.overdue ? '\nPast due' : ''}`
      + `${r.dueWeek ? '\nDue this week' : ''}`
      + `${r.clippedStart ? '\nStarts before this chart begins' : ''}`
      + `${r.clippedEnd ? '\nRuns past the end of this chart' : ''}`;

    // Progress fill. Nothing sets this yet beyond completion, but a done job
    // reads as full immediately rather than waiting on floor tracking.
    if (typeof r.progress === 'number' && r.progress > 0) {
      const fill = el('div', 'g-fill');
      fill.style.width = `${Math.min(100, r.progress * 100)}%`;
      bar.append(fill);
    }
    bar.append(el('span', 'g-bar-text', r.days >= 8 ? jobTitle(r) : ''));
    pressable(r, row, bar, `${r.prod_no}, ${jobTitle(r)}, ${r.span}`, `bar:${r.prod_no}`);
    return bar;
  };

  for (const group of g.groups) {
    const shutCard = isCollapsed(group.category);
    const card = el('section', `g-card${shutCard ? ' is-collapsed' : ''}`);

    // THE BOARD'S CATEGORY HEAD: a drawn caret, the name in Friz Quadrata, the
    // count beside it, and the red line under it while it is open. Its words
    // stay at the left while the chart scrolls sideways.
    const headRow = el('div', 'g-card-head');
    const cat = el(onToggleCategory ? 'button' : 'div', 'g-cat');
    if (onToggleCategory) {
      cat.type = 'button';
      cat.dataset.focus = `gantt:${group.category}`;
      cat.setAttribute('aria-expanded', String(!shutCard));
      cat.addEventListener('click', () => onToggleCategory(group.category));
    }
    cat.append(el('span', 'g-caret'), el('h2', null, group.category), el('span', 'n', String(group.rows.length)));
    headRow.append(cat);
    // What the range holds each week, beside its name, open or shut: shut
    // every one and the chart is the scheduler's capacity table on its side.
    const range = cap ? LIMITED.find((x) => x.category === group.category) : null;
    if (range) {
      const load = el('div', 'g-load');
      for (const w of weeks) {
        const wk = capWeek.get(w.date);
        if (!wk) continue;
        const cell = loadCell(wk, range, cap.settings);
        cell.style.left = `${w.leftPct}%`;
        cell.style.width = `${weekPct}%`;
        load.append(cell);
      }
      headRow.classList.add('has-load');
      headRow.append(load);
    }
    card.append(headRow);

    if (!shutCard) {
      const body = el('div', 'g-body');
      // The week lines and today's line are drawn once for the card, under its
      // rows, and never over the names at the left.
      body.append(el('div', 'g-grid'));
      for (const x of shut) body.append(shutBand(x, 'g-shut'));
      if (onChart) {
        const now = el('div', 'g-today');
        now.style.setProperty('--at', String(g.todayPct));
        now.title = `Today — ${g.todayDisplay}`;
        body.append(now);
      }

      for (const r of group.rows) {
        const row = el('div', `g-row${r.overdue ? ' is-overdue' : ''}${r.dueWeek ? ' is-due-week' : ''}${r.is_stock ? ' is-stock' : ''}`
          + `${r.completed ? ' is-done' : ''}`);

        const label = el('div', 'g-label');
        label.append(el('span', 'g-prod', r.prod_no));
        label.append(el('span', 'g-name', jobTitle(r)));
        if (partChips && r.part_order) label.append(el('span', 'part-chip', 'PART'));
        label.title = `${r.prod_no} — ${jobTitle(r)}`;
        row.append(label);

        const track = el('div', 'g-track');
        track.append(makeBar(r, row));

        // The dates sit outside the bar so a short job is still readable, on
        // whichever side has room: past the right edge they widened the page.
        const tag = el('div', 'g-dates', r.span);
        if (r.leftPct + r.widthPct > DATES_FIT && r.leftPct > 100 - DATES_FIT) {
          tag.style.right = `calc(${100 - r.leftPct}% + 4px)`;
          tag.style.setProperty('--g-at', `right calc(${r.leftPct - 100}cqw - 4px) top 0`);
        } else if (r.leftPct + r.widthPct > DATES_FIT) tag.hidden = true;
        else {
          tag.style.left = `calc(${r.leftPct + r.widthPct}% + 4px)`;
          tag.style.setProperty('--g-at', `calc(${-(r.leftPct + r.widthPct)}cqw - 4px) 0`);
        }
        track.append(tag);

        row.append(track);
        body.append(row);
      }
      card.append(body);
    }
    canvas.append(card);
  }

  return [...g.unscheduled, ...g.undatedRows.map((r) => ({ ...r, span: null }))];
}

// ---- BY WEEK ----------------------------------------------------------------
// The scheduler's weekly layout on the chart's scale: no categories, a column
// to a week, from the one the oldest order on the board ended in, and in each
// a tile to each order due that week. The tile's stripe is its product; red
// and amber keep their meanings.

/** How wide a week is drawn by week: room for a tile, and five or more weeks on a desktop. */
export const WEEK_PX = 140;

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const rank = (c) => { const i = CATEGORY_ORDER.indexOf(c); return i < 0 ? CATEGORY_ORDER.length : i; };
/**
 * A week's tiles by the day each is due, earliest first, as the scheduler
 * reads them; on the same day, in the board's range order (17 Dec 2026).
 */
const dueOf = (j) => String(j.end_date ?? j.due_date ?? '');
const byDue = (list) => [...list].sort((a, b) => dueOf(a).localeCompare(dueOf(b))
  || rank(a.category) - rank(b.category)
  || String(a.prod_no).localeCompare(String(b.prod_no)));

function drawByWeek(ctx) {
  const { jobs, chart, canvas, asOf, capacity, partChips, pressable } = ctx;
  // The weeks as the scheduler counts them, from the oldest order on the board
  // to the last holding one, a year ahead at most. It opens on last week.
  const lay = capacityWeeks(jobs, capacity, { asOf, back: true });
  ctx.lead = Math.max(0, lay.now - 1);
  const n = lay.weeks.length;
  chart.style.setProperty('--g-days', String(n * 7));
  chart.style.setProperty('--g-px', `${WEEK_PX / 7}px`);
  chart.style.setProperty('--g-weeks', String(n));
  const at = (i) => (i / n) * 100;

  let i = 0;
  const months = lay.months.map((m) => {
    const band = { label: `${MONTHS[m.m - 1]} ${String(m.y).slice(2)}`, m: m.m, leftPct: at(i), widthPct: at(m.weeks) };
    i += m.weeks;
    return band;
  });
  const weeks = lay.weeks.map((w, k) => ({
    leftPct: at(k), widthPct: at(1), week: w.iso.week, now: w.thisWeek, dates: weekDates(w),
    closed: Boolean(capacity) && w.closed,
  }));
  const shut = capacity ? shutBands(lay.settings.closures, lay.first, n * 7) : [];
  chart.style.setProperty('--g-mbands', monthBands(months));
  // This week is marked as by category, with today's red line, down its left
  // edge: from beside its number, through the capacity and down the columns.
  // A week's tiles sit inside its edge, so the line never crosses one.
  const nowAt = lay.weeks.findIndex((w) => w.thisWeek);
  const nowLine = () => {
    const x = el('div', 'g-today');
    x.style.setProperty('--at', String(at(nowAt)));
    x.setAttribute('aria-hidden', 'true');
    return x;
  };

  // The head stays at the top: the scale, and under it what each limited
  // range holds each week.
  const top = el('div', 'g-head');
  top.append(drawScale({ months, weeks, dates: true, shut }, 'g-row g-scale-row'));
  if (capacity) {
    for (const range of LIMITED) {
      const row = el('div', 'g-row g-cap-row');
      const name = el('div', 'g-label');
      name.append(el('span', 'g-name', range.category));
      const load = el('div', 'g-load');
      lay.weeks.forEach((w, k) => {
        const cell = loadCell(w, range, lay.settings);
        cell.style.left = `${at(k)}%`;
        cell.style.width = `${at(1)}%`;
        load.append(cell);
      });
      row.append(name, load);
      top.append(row);
    }
  }
  if (nowAt >= 0) top.append(nowLine());
  canvas.append(top);

  const tile = (j) => {
    const mark = dueMark(j, asOf);
    const t = el('div', `g-tile ${productClass(j)}${mark === 'late' ? ' is-late' : mark === 'week' ? ' is-due-week' : ''}`
      + `${j.is_stock ? ' is-stock' : ''}`);
    t.append(el('b', 'gt-name', jobTitle(j)));
    const cat = el('span', 'gt-cat', j.category ?? '');
    if (partChips && j.part_order) cat.append(el('span', 'part-chip', 'PART'));
    t.append(cat);
    t.append(el('span', 'gt-line', [j.prod_no, j.hull].filter(Boolean).join(' · ')));
    // The sales order under its production number, as the ERP writes it: it
    // carries its own letters (17 Dec 2026).
    if (j.sales_order) t.append(el('span', 'gt-line gt-so', j.sales_order));
    const who = [j.customer, j.customer_po ? `PO ${j.customer_po}` : ''].filter(Boolean).join(' · ');
    if (who) t.append(el('span', 'gt-line', who));
    const e = toDateOnly(j.end_date ?? j.due_date);
    const day = e ? `${DAYS[new Date(utc(e)).getUTCDay()]} ${shortDay(e, asOf)}` : '';
    // The day it is due, and under it the status: beside the day there was no
    // room for it, and it was cut short.
    const foot = el('span', 'gt-foot');
    const due = el('span', 'gt-due', day);
    if (mark) due.title = mark === 'late' ? 'Past due' : 'Due this week';
    foot.append(due);
    t.append(foot);
    if (j.status) t.append(el('span', 'gt-status', j.status));
    pressable(j, t, t, `${j.prod_no}, ${jobTitle(j)}, due ${day}`, `tile:${j.prod_no}`);
    return t;
  };

  const body = el('div', 'g-wk-body');
  body.append(el('div', 'g-grid'));
  for (const x of shut) body.append(shutBand(x, 'g-shut'));
  if (nowAt >= 0) body.append(nowLine());
  const row = el('div', 'g-row');
  // Under the names over capacity the column is kept clear, so each week's
  // tiles stay under its number as the weeks slide beneath.
  const gutter = el('div', 'g-label g-wk-gutter');
  gutter.setAttribute('aria-hidden', 'true');
  const cols = el('div', 'g-wk-cols');
  cols.style.gridTemplateColumns = `repeat(${n}, minmax(0, 1fr))`;
  for (const w of lay.weeks) {
    const col = el('div', `g-wk-col${w.thisWeek ? ' is-now' : ''}${w.past ? ' is-past' : ''}`);
    col.setAttribute('aria-label', `Week ${w.iso.week}, ${weekDates(w)}`);
    if (w.thisWeek) col.setAttribute('aria-current', 'date');
    col.append(...byDue(w.jobs).map(tile));
    cols.append(col);
  }
  row.append(gutter, cols);
  body.append(row);
  canvas.append(body);

  return [
    ...lay.later.jobs.map((r) => ({ ...r, span: shortSpan(toDateOnly(r.start_date) ?? toDateOnly(r.end_date), toDateOnly(r.end_date), asOf) })),
    ...lay.undated.map((r) => ({ ...r, span: null })),
  ];
}

// ---- THE KEY --------------------------------------------------------------------

/**
 * What the chart's colours and marks mean, for the layout drawn: by week, the
 * products, a tile's stripe being one; an order's marks; and capacity's, when
 * it is drawn.
 */
export function ganttKey({ weeks = false, capacity = false, all = false } = {}) {
  const box = el('div', 'k-body');
  const swatch = (cls) => { const s = el('span', `k-sw ${cls}`); s.setAttribute('aria-hidden', 'true'); return s; };
  const section = (title, rows, cls) => {
    const sec = el('section', `k-sec${cls ? ` ${cls}` : ''}`);
    sec.append(el('h3', 'k-head', title));
    const list = el('ul', 'k-list');
    for (const [sw, words, codes] of rows) {
      const li = el('li', 'k-row');
      li.append(swatch(sw), el('span', 'k-words', words));
      if (codes) li.append(el('span', 'k-code', codes));
      list.append(li);
    }
    sec.append(list);
    return sec;
  };
  if (weeks) {
    const rows = [];
    for (const p of PRODUCTS) {
      rows.push([`k-tile rg-${p.key}`, p.name, p.codes.join(' · ')]);
      if (p.parts) rows.push([`k-tile rg-${p.key} rg-part`, p.parts, p.codes[0]]);
    }
    box.append(section('Products', rows, 'k-products'));
  }
  const mark = weeks ? 'k-tile' : 'k-bar';
  const orders = [[`${mark} is-late`, 'Past due'], [`${mark} is-due-week`, 'Due this week'], [`${mark} is-stock`, 'Stock build']];
  if (all && !weeks) orders.push(['k-bar is-done', 'Completed']);
  box.append(section('Orders', orders));
  if (capacity) box.append(section('Capacity', [['k-cell is-full', 'Full'], ['k-cell is-over', 'Over'], ['k-cell is-closed', 'Closed']]));
  return box;
}
