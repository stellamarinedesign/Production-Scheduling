// hub-card.js - the board's card on the Hubinator page: the next orders due.
//
// The hub page imports this file from the site and calls `card` as the person
// looking, with a Firestore LITE handle on this project (the recipe is in the
// Stella-Hubinator repo, "The overview card"). It returns data only; the hub
// draws it. It must import nothing that loads Firebase or the store: what it
// takes from the board is plain functions (floor-board.js, transform.js).
//
// ONE READ, THE FLOOR'S. `settings/floor` is what a floor screen shows, about
// 13 KB, kept by the managers' browsers after every edit, with hidden and
// completed jobs already out (floor-board.js). Only while there is none, as
// on the floor, is the newest import read instead: one document, up to a few
// hundred KB, cut down the same way. Every load of the hub page by every
// person reads it, against this project's daily quota. The one thing it
// cannot say, the orders completed this week, the managers' browsers count and
// write beside the jobs (`done`, floor-board.js).
//
// FOR THE PEOPLE WHO HAVE THE BOARD: managers, testers, sales and the floor.
// An engineer's account has no board, so no card (null). Sales has the
// manager's card less its two jobs: the lines, the chart and the meter are
// all read, and Import and Print board are not theirs.
//
// NEXT DUE is by the board's own due date, soonest first. Stock builds have
// none (they print STOCK) and are not orders anybody is waiting on. One past
// its date is drawn late and counted: that is the number that needs attention.

import { floorBoard, weekOf } from './floor-board.js';
import { toDateOnly, toISO, today } from './transform.js';

const BOARD = '/Production-Scheduling/';
const SHOWN = 3;                                     // what the hub draws
const FOR = ['manager', 'tester', 'sales', 'floor'];
// A manager's two jobs, each opened over the hub's front page at that job
// (hub-job.js). A tester's too: theirs stay in test mode. The floor has none.
const JOBS_FOR = ['manager', 'tester'];
const JOBS = [
  { label: 'Import', href: `${BOARD}?do=import`, panel: true },
  { label: 'Print board', href: `${BOARD}?do=print`, panel: true },
];
// THE CHART, on a manager's tile and a tester's (Pete's go, 10 Dec 2026, after
// trying it on the hub): the orders due each day of this week as bars, today
// marked. The hub draws it (its js/chart.js); the card sends the numbers, from
// what it has read. The floor keeps its three lines. Sales reads the chart too.
const CHART_FOR = ['manager', 'tester', 'sales'];
// Its meter goes where it goes, under it.
const METER_TITLE = 'Completed this week';
const DAY_MS = 86400000;
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** A job's due date as yyyy-mm-dd, from the floor's dd/mm/yyyy; null for stock. */
const dueOf = (j) => (j?.is_stock ? null : toISO(toDateOnly(j?.due_display)));

/**
 * The card, from a floor board ({ jobs }). Pure.
 * @param {{jobs?: Array}} board
 * @param {{y: number, m: number, d: number}} [asOf]  today, a calendar day
 */
export function cardFrom(board, asOf = today()) {
  const now = toISO(asOf);
  const due = (board?.jobs ?? [])
    .map((j) => ({ j, at: dueOf(j) }))
    .filter((x) => x.at)
    .sort((a, b) => a.at.localeCompare(b.at) || String(a.j.prod_no).localeCompare(String(b.j.prod_no)));
  return {
    title: 'Next orders due',
    count: due.filter((x) => x.at < now).length,
    href: BOARD,
    empty: 'No orders due.',
    items: due.slice(0, SHOWN).map(({ j, at }) => ({
      title: j.label || j.prod_no,
      sub: [j.prod_no, j.hull, j.on_hold ? 'On hold' : null].filter(Boolean).join(' · '),
      when: j.due_display,
      href: BOARD,
      late: at < now,
    })),
  };
}

/**
 * The orders due each day of this week, as the hub's bars: Monday to Friday,
 * and a Saturday or Sunday only when something is due on it. Today is marked.
 * At a weekend the week is the coming one, its work days all ahead. An order
 * still open from earlier in the week stays on its day; one from before the
 * week is in the card's late count instead. Stock builds have no due date and
 * are not here. Pure.
 * @param {{jobs?: Array}} board
 * @param {{y: number, m: number, d: number}} [asOf]  today, a calendar day
 */
export function weekChart(board, asOf = today()) {
  const at = Date.UTC(asOf.y, asOf.m - 1, asOf.d);
  const dow = new Date(at).getUTCDay();
  const weekend = dow === 0 || dow === 6;
  const monday = at + (dow === 0 ? 1 : dow === 6 ? 2 : 1 - dow) * DAY_MS;
  const now = toISO(asOf);
  const due = new Map();
  for (const j of board?.jobs ?? []) {
    const d = dueOf(j);
    if (d) due.set(d, (due.get(d) ?? 0) + 1);
  }
  const bars = [];
  for (let i = 0; i < 7; i++) {
    const t = new Date(monday + i * DAY_MS);
    const iso = toISO({ y: t.getUTCFullYear(), m: t.getUTCMonth() + 1, d: t.getUTCDate() });
    const value = due.get(iso) ?? 0;
    if (i >= 5 && !value) continue;
    bars.push({ label: DAYS[t.getUTCDay()], value, ...(iso === now ? { now: true } : {}) });
  }
  return { kind: 'bars', title: weekend ? 'Orders due next week' : 'Orders due this week', unit: 'orders', bars };
}

/**
 * The meter under the chart (hub 2026-12-09.2): the orders completed this
 * week, out of this week's whole, the late ones of the rest in amber.
 *
 * ONE WHOLE, SO THE PARTS ADD UP: what has been completed this week, and what
 * is still open and due by Sunday, the late ones from before the week
 * included. The week is the one today is in, Monday to Sunday, so at a weekend
 * it is the week just done while the chart has moved on to the coming one.
 * Stock builds have no due date and are in neither part.
 *
 * The completed count is the managers' (floor-board.js `done`). A floor
 * written before it was kept, or the newest import read instead, has none: no
 * meter, rather than a guess. Nothing done and nothing due is none either.
 * Pure.
 * @param {{jobs?: Array, done?: {week: string, orders: number}}} board
 * @param {{y: number, m: number, d: number}} [asOf]  today, a calendar day
 */
export function weekMeter(board, asOf = today()) {
  const done = board?.done;
  if (!done || !Number.isInteger(done.orders) || done.orders < 0) return null;
  const week = weekOf(asOf);
  const now = toISO(asOf);
  const open = (board.jobs ?? [])
    .map((j) => (j?.is_stock ? null : toDateOnly(j?.due_display)))
    .filter((d) => d && weekOf(d) <= week);
  const value = done.week === week ? done.orders : 0;
  const late = open.filter((d) => toISO(d) < now).length;
  const total = value + open.length;
  if (!total) return null;
  return { title: METER_TITLE, unit: 'orders', value, total, ...(late ? { late } : {}) };
}

/** Read by the hub page. Throws on failure: the hub says "not available" and carries on. */
export async function card({ db, fs, role }) {
  if (!FOR.includes(role)) return null;
  const floor = await fs.getDoc(fs.doc(db, 'settings', 'floor'));
  let board = floor.exists() ? floor.data() : null;
  if (!board?.jobs?.length) {
    const snap = await fs.getDocs(fs.query(fs.collection(db, 'imports'), fs.orderBy('retrievedAt', 'desc'), fs.limit(1)));
    const rec = snap.docs[0]?.data() ?? null;
    board = rec ? floorBoard({ jobs: rec.jobs ?? [] }, rec) : null;
  }
  const out = cardFrom(board);
  if (CHART_FOR.includes(role)) {
    out.chart = weekChart(board);
    const meter = weekMeter(board);
    if (meter) out.meter = meter;
  }
  return JOBS_FOR.includes(role) ? { ...out, actions: JOBS.map((a) => ({ ...a })) } : out;
}
