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
 * Pack rows into lanes so a category can occupy fewer lines.
 *
 * Greedy by start date: each job takes the first lane whose last job has
 * already finished, otherwise it opens a new one. Sorting by start first makes
 * this optimal — it uses the fewest lanes any arrangement could — which is the
 * standard interval-partitioning result, and the reason not to reach for
 * anything cleverer.
 *
 * `gapDays` keeps two bars that merely touch from reading as one continuous
 * block; a job ending Friday and the next starting Monday should still look
 * like two jobs.
 *
 * @returns {Array<Array<row>>} lanes, each a list of non-overlapping rows
 */
export function packLanes(rows, { gapDays = 1 } = {}) {
  const lanes = [];
  const ends = [];   // last end date per lane, as a comparable ISO string

  for (const r of [...rows].sort((a, b) =>
    String(a.start_date).localeCompare(String(b.start_date))
    || String(a.end_date).localeCompare(String(b.end_date)))) {
    const s = toDateOnly(r.start_date);
    let placed = false;
    for (let i = 0; i < lanes.length; i++) {
      const freeFrom = addDays(toDateOnly(ends[i]), gapDays);
      if (utc(s) > utc(freeFrom)) {
        lanes[i].push(r);
        ends[i] = r.end_date;
        placed = true;
        break;
      }
    }
    if (!placed) { lanes.push([r]); ends.push(r.end_date); }
  }
  return lanes;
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
      return { category, rows, lanes: packLanes(rows) };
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
      label: `${MONTHS[cursor.m - 1]} ${String(cursor.y).slice(2)}`,
      leftPct: pct(cursor),
      widthPct: ((daysBetween(cursor, stop)) / totalDays) * 100,
    });
    cursor = nextMonth;
  }

  // Weekly gridlines, each a Monday, with its day of the month for the scale.
  const weeks = [];
  for (let d = start; utc(d) < utc(end); d = addDays(d, 7)) weeks.push({ leftPct: pct(d), date: toISO(d), day: d.d });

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
  pane = { prod: r.prod_no, el: box, bar, row, chart, onScroll };
  openProd = r.prod_no;
}

// ---- the chart's height -----------------------------------------------------
// The chart scrolls inside its own box, both ways, so its month scale can stay
// at the top and its names at the left. The box runs to the foot of the window
// from where it starts, and no shorter than a useful chart.
function fitHeight(chart) {
  const top = chart.getBoundingClientRect().top + window.scrollY;
  if (Number.isFinite(top)) chart.style.setProperty('--g-top', `${Math.round(top)}px`);
}
let resizeWired = false;
function wireResize() {
  if (resizeWired) return;
  resizeWired = true;
  addEventListener('resize', () => { for (const c of document.querySelectorAll('.gantt')) fitHeight(c); }, { passive: true });
}

/**
 * Draw the chart into a host element.
 *
 * @param {Object} opts
 * @param {'rows'|'packed'} opts.mode   one bar per line, or lanes per category
 * @param {number|null} opts.pxPerDay   fixed scale (scrolls) instead of fitting
 * @param {(row)=>Node|null} opts.paneFor  the order's pane content; a bar with
 *   none is not pressable
 * @param {boolean} opts.partChips      mark part orders, as the board does
 */
export function renderGantt(host, jobs, opts = {}) {
  // `isCollapsed` / `onToggleCategory` keep the persistence in app.js, where the
  // rest of the collapsed state already lives. This module still only draws.
  const {
    mode = 'rows', pxPerDay = null, paneFor = null, partChips = false,
    isCollapsed = () => false, onToggleCategory = null, toToday = true,
  } = opts;
  wirePane();
  wireResize();
  // A redraw - every edit is one - leaves a scrolled chart where it was.
  const was = host.querySelector('.gantt');
  const kept = was && !toToday ? { left: was.scrollLeft, top: was.scrollTop } : null;
  // The pane's element goes with the old chart; which order it was is kept.
  if (pane) { const keep = openProd; dropPane(); openProd = keep; }
  host.textContent = '';
  // A scrolling chart has no reason to narrow its window.
  const g = ganttLayout(jobs, { ...opts, scaleFromAll: opts.scaleFromAll ?? Boolean(pxPerDay) });

  if (!g.groups.length) {
    openProd = null;
    host.append(el('div', 'state', 'Nothing to chart — no job on the board has both a start and an end date.'));
    return g;
  }

  const chart = el('div', `gantt${mode === 'packed' ? ' is-packed' : ''}${pxPerDay ? ' is-wide' : ''}`);
  // The track is at least so many pixels a day; the everything-view is exactly
  // so many, because a two-year span squeezed into one screen is a smear.
  chart.style.setProperty('--g-days', String(g.totalDays));
  chart.style.setProperty('--g-px', `${pxPerDay ?? MIN_PX_PER_DAY}px`);
  chart.style.setProperty('--g-weeks', String(g.weeks.length));
  const canvas = el('div', 'g-canvas');
  const onChart = g.todayPct != null && g.todayPct >= 0 && g.todayPct <= 100;

  // --- the scale: months, each week's Monday, and today ---
  const head = el('div', 'g-row g-head');
  head.append(el('div', 'g-label'));
  const scale = el('div', 'g-scale');
  for (const m of g.months) {
    const band = el('div', 'g-month', m.label);
    band.style.left = `${m.leftPct}%`;
    band.style.width = `${m.widthPct}%`;
    scale.append(band);
  }
  for (const w of g.weeks) {
    const day = el('span', 'g-day', String(w.day));
    day.style.left = `${w.leftPct}%`;
    scale.append(day);
  }
  if (onChart) {
    const now = el('span', 'g-now', 'Today');
    now.style.left = `${g.todayPct}%`;
    now.title = g.todayDisplay;
    scale.append(now);
  }
  head.append(scale);
  canvas.append(head);

  const rowsByProd = new Map();

  const makeBar = (r, row, { showLabel }) => {
    // Finished work is not finished again, and opens nothing.
    const content = paneFor && !r.completed ? () => paneFor(r) : null;
    const bar = el('div', `g-bar${r.overdue ? ' is-overdue' : ''}${r.dueWeek ? ' is-due-week' : ''}${r.is_stock ? ' is-stock' : ''}`
      + `${r.completed ? ' is-done' : ''}`
      + `${r.clippedStart ? ' clip-start' : ''}${r.clippedEnd ? ' clip-end' : ''}`);
    bar.style.left = `${r.leftPct}%`;
    bar.style.width = `${r.widthPct}%`;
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
    if (showLabel) bar.append(el('span', 'g-bar-text', r.days >= 8 ? jobTitle(r) : ''));
    if (content) {
      const toggle = () => {
        if (openProd === r.prod_no && pane) { closePane(); return; }
        const node = content();
        if (!node) return;
        showPane({ r, row, bar, chart, canvas, content: node });
      };
      bar.classList.add('is-clickable');
      bar.tabIndex = 0;
      bar.setAttribute('role', 'button');
      bar.setAttribute('aria-expanded', 'false');
      bar.setAttribute('aria-label', `${r.prod_no}, ${jobTitle(r)}, ${r.span}`);
      bar.dataset.focus = `bar:${r.prod_no}`;
      bar.addEventListener('click', toggle);
      bar.addEventListener('keydown', (e) => {
        if (e.key !== 'Enter' && e.key !== ' ') return;
        e.preventDefault();
        toggle();
      });
      rowsByProd.set(r.prod_no, { r, row, bar, content });
    }
    return bar;
  };

  for (const group of g.groups) {
    const shut = isCollapsed(group.category);
    const card = el('section', `g-card${shut ? ' is-collapsed' : ''}`);

    // THE BOARD'S CATEGORY HEAD: a drawn caret, the name in Friz Quadrata, the
    // count beside it, and the red line under it while it is open. Its words
    // stay at the left while the chart scrolls sideways.
    const headRow = el('div', 'g-card-head');
    const cat = el(onToggleCategory ? 'button' : 'div', 'g-cat');
    if (onToggleCategory) {
      cat.type = 'button';
      cat.dataset.focus = `gantt:${group.category}`;
      cat.setAttribute('aria-expanded', String(!shut));
      cat.addEventListener('click', () => onToggleCategory(group.category));
    }
    cat.append(el('span', 'g-caret'), el('h2', null, group.category), el('span', 'n', String(group.rows.length)));
    headRow.append(cat);
    card.append(headRow);

    if (!shut) {
      const body = el('div', 'g-body');
      // The week lines and today's line are drawn once for the card, under its
      // rows, and never over the names at the left.
      body.append(el('div', 'g-grid'));
      if (onChart) {
        const now = el('div', 'g-today');
        now.style.setProperty('--at', String(g.todayPct));
        now.title = `Today — ${g.todayDisplay}`;
        body.append(now);
      }

      if (mode === 'packed') {
        // Every job in the category on as few lines as they fit on. Labels move
        // into the bars, because a lane holds several jobs and the label column
        // can only name one.
        group.lanes.forEach((lane, i) => {
          const row = el('div', 'g-row g-lane');
          const label = el('div', 'g-label');
          if (i === 0) label.append(el('span', 'g-name', `${group.lanes.length} lane${group.lanes.length > 1 ? 's' : ''}`));
          row.append(label);
          const track = el('div', 'g-track');
          for (const r of lane) track.append(makeBar(r, row, { showLabel: true }));
          row.append(track);
          body.append(row);
        });
      } else {
        for (const r of group.rows) {
          const row = el('div', `g-row${r.overdue ? ' is-overdue' : ''}${r.dueWeek ? ' is-due-week' : ''}${r.is_stock ? ' is-stock' : ''}`
            + `${r.completed ? ' is-done' : ''}`);

          const label = el('div', 'g-label');
          label.append(el('span', 'g-prod', r.prod_no));
          const name = el('span', 'g-name', jobTitle(r));
          label.append(name);
          if (partChips && r.part_order) label.append(el('span', 'part-chip', 'PART'));
          label.title = `${r.prod_no} — ${jobTitle(r)}`;
          row.append(label);

          const track = el('div', 'g-track');
          track.append(makeBar(r, row, { showLabel: true }));

          // The dates sit outside the bar so a short job is still readable, on
          // whichever side has room: past the right edge they widened the page.
          const tag = el('div', 'g-dates', r.span);
          if (r.leftPct + r.widthPct > DATES_FIT && r.leftPct > 100 - DATES_FIT) tag.style.right = `calc(${100 - r.leftPct}% + 4px)`;
          else if (r.leftPct + r.widthPct > DATES_FIT) tag.hidden = true;
          else tag.style.left = `calc(${r.leftPct + r.widthPct}% + 4px)`;
          track.append(tag);

          row.append(track);
          body.append(row);
        }
      }
      card.append(body);
    }
    canvas.append(card);
  }

  chart.append(canvas);
  host.append(chart);
  fitHeight(chart);

  // The names at the left gain an edge once bars can slide under them.
  const edge = () => chart.classList.toggle('is-scrolled', chart.scrollLeft > 0);
  chart.addEventListener('scroll', edge, { passive: true });

  // A scrolling chart opens on today, not on the oldest job. The history is
  // there to scroll back to; what the manager wants first is now and next.
  // A little context to the left, so today is not jammed against the edge.
  if (kept) {
    chart.scrollLeft = kept.left;
    chart.scrollTop = kept.top;
  } else if (onChart) {
    const scrollToToday = () => {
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
    };
    // Once now, and again next frame for the case where the tab is still
    // offstage and has no width yet.
    if (!scrollToToday()) requestAnimationFrame(() => { scrollToToday(); edge(); });
  }
  edge();

  // The pane that was open stays open, under its order, while it is here.
  if (openProd) {
    const at = rowsByProd.get(openProd);
    const node = at?.content();
    if (at && node) showPane({ r: at.r, row: at.row, bar: at.bar, chart, canvas, content: node });
    else openProd = null;
  }

  // What the chart cannot draw: dates wholly outside it, or none at all.
  const off = [...g.unscheduled, ...g.undatedRows.map((r) => ({ ...r, span: null }))];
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
