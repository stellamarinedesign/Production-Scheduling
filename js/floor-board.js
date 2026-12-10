// floor-board.js - the board a floor screen shows.
//
// A floor screen used to read the last import as it was published, so a job
// completed, hidden or relabelled after it stayed as it had been until the
// next one, and a screen left open never changed at all. The managers' board
// now keeps one small document of what the floor is shown, written again a
// moment after each edit, and the floor watches it. It carries the fields a
// floor row is drawn from and nothing else; the import, with its raw rows, is
// a hundred times the size and a phone had to fetch all of it.
//
// IT ALSO CARRIES ONE COUNT FOR THE HUB: the orders completed this week
// (`done`), which the hub's card cannot work out from the floor's jobs because
// completed ones are not among them (hub-card.js, the meter).

import { ERP_CLOSER } from './rules.js';
import { toISO, today } from './transform.js';

const DAY_MS = 86400000;

/** What a floor row is drawn from. */
export const FLOOR_FIELDS = ['prod_no', 'label', 'qty', 'category', 'hull', 'due_display',
  'is_stock', 'is_custom', 'on_hold', 'part_order'];

const pick = (j) => Object.fromEntries(FLOOR_FIELDS.map((k) => [k, j[k] ?? null]));

/**
 * The document, from a board built with no job held back.
 * @param {{jobs: Array, meta: Object}} board
 * @param {Object} source  where the board came from, as `state.source` has it
 */
export function floorBoard(board, source, asOf = today()) {
  const jobs = (board?.jobs ?? []).filter((j) => !j.hidden && !j.completed).map(pick);
  return {
    jobs,
    meta: { job_count: jobs.length },
    sourceLabel: source?.sourceLabel ?? null,
    sourceId: source?.sourceId ?? null,
    retrievedAt: source?.retrievedAt ?? null,
    uploadedBy: source?.uploadedBy ?? null,
    // Only from a board that has its completed work: an import read on its
    // own (the hub card's fallback) has none, and no count beats a wrong one.
    ...(Array.isArray(board?.completed) ? { done: doneThisWeek(board.completed, asOf) } : {}),
  };
}

/** The Monday of the week a calendar day is in, as yyyy-mm-dd. A week runs Monday to Sunday. */
export function weekOf(day) {
  const at = Date.UTC(day.y, day.m - 1, day.d);
  const t = new Date(at - ((new Date(at).getUTCDay() + 6) % 7) * DAY_MS);
  return toISO({ y: t.getUTCFullYear(), m: t.getUTCMonth() + 1, d: t.getUTCDate() });
}

/** The calendar day a moment fell on, here: a completion is stamped in UTC. */
const dayOf = (stamp) => {
  const t = new Date(stamp);
  return Number.isNaN(t.getTime()) ? null : { y: t.getFullYear(), m: t.getMonth() + 1, d: t.getDate() };
};

/**
 * Finished work, for the hub's count. A completion somebody made counts, and so
 * does one the ERP made, including an order that only dropped off the export
 * (Pete, 10 Dec 2026: count those for now; it may be revisited). An order the
 * ERP says was cancelled was not done.
 */
const finished = (j) => j.completed_by !== ERP_CLOSER || !/^cancel/i.test(j.closed_status ?? '');

/**
 * The production orders completed this week, today's week. Stock builds are
 * left out as the hub's chart leaves them out: nobody is waiting on one.
 * @param {Array} completed  the board's completed jobs, all lanes
 * @param {{y: number, m: number, d: number}} [asOf]  today, a calendar day
 * @returns {{week: string, orders: number}}  `week` its Monday, so a count from
 *   an earlier week is never read as this one's
 */
export function doneThisWeek(completed, asOf = today()) {
  const week = weekOf(asOf);
  const orders = (completed ?? []).filter((j) => (j.lane ?? 'production') === 'production' && !j.is_stock
    && finished(j) && dayOf(j.completed_at) && weekOf(dayOf(j.completed_at)) === week).length;
  return { week, orders };
}

/** The part of it that matters: two boards that read the same are the same. */
export const floorSignature = (rec) => JSON.stringify([rec?.retrievedAt ?? null,
  (rec?.jobs ?? []).map((j) => FLOOR_FIELDS.map((k) => j[k] ?? null))]);

/** What the managers' boards compare before writing it again: that, and the hub's count. */
export const shareSignature = (rec) => JSON.stringify([floorSignature(rec), rec?.done ?? null]);
