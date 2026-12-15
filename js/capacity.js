// capacity.js - the weeks ahead, what each one holds, and what it can.
//
// An order sits in the week of its end date, Monday to Sunday, as the
// scheduler's own sheet places it. Four ranges have a limit a week: three by
// the count of orders, watermakers by the days each one takes. An order counts
// against a limit when the ERP tracks it by serial number - its Lot/Serial
// Class names the range - which is how a unit is told from the kits, hoses and
// spares ordered under the same prefix. Every other order is counted and has
// no limit.
//
// The limits, the days a watermaker takes and the days the workshop is shut
// are settings (settings/board, `capacity`): they are the scheduler's to
// refine, and the watermaker codes are not this repository's to hold.
//
// Pure: no DOM, no storage. capacity-view.js draws what this works out.

import { CATEGORY_ORDER } from './rules.js';
import { toDateOnly, toISO } from './transform.js';

const DAY = 86400000;
const utc = (d) => Date.UTC(d.y, d.m - 1, d.d);
const fromMs = (ms) => { const d = new Date(ms); return { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate() }; };
const daysBetween = (a, b) => Math.round((utc(b) - utc(a)) / DAY);

export const addDays = (d, n) => fromMs(utc(d) + n * DAY);

/** Monday of the week holding d. */
export const mondayOf = (d) => addDays(d, -((new Date(utc(d)).getUTCDay() + 6) % 7));

/**
 * The ISO 8601 week of a day, which is the number the scheduler's sheet
 * writes: a week belongs to the year its Thursday is in, and 4 January is
 * always in week 1.
 */
export function isoWeek(d) {
  const thursday = addDays(mondayOf(d), 3);
  const first = addDays(mondayOf({ y: thursday.y, m: 1, d: 4 }), 3);
  return { year: thursday.y, week: 1 + Math.round(daysBetween(first, thursday) / 7) };
}

// THE RANGES WITH A LIMIT, in the board's own order and the board's own words.
// `lot` is the ERP's Lot/Serial Class for a unit of that range.
export const LIMITED = [
  { key: 'cylinder', category: 'Cylinder lifters', lot: 'SL' },
  { key: 'rotary', category: 'Rotary Lifters', lot: 'SRL' },
  { key: 'davits', category: 'Davits', lot: 'SDC' },
  { key: 'watermakers', category: 'Watermakers', lot: 'ST', byDays: true },
];

// The scheduler's starting rules (15 Dec 2026): two cylinder lifters, one
// rotary lifter and one davit a week, and five days of watermakers.
export const DEFAULT_CAPACITY = Object.freeze({
  limits: Object.freeze({ cylinder: 2, rotary: 1, davits: 1, watermakers: 5 }),
  watermakerDays: Object.freeze([]),
  closures: Object.freeze([]),
});

/** A watermaker whose code no row of the settings names takes this long. */
export const OTHER_WATERMAKER_DAYS = 1;

const amount = (v) => {
  if (v === null || v === undefined || String(v).trim() === '') return null;
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? n : null;
};
const isoDay = (v) => { const d = toDateOnly(v); return d ? toISO(d) : null; };

/**
 * The stored settings as the board uses them: tidy, over the defaults.
 *
 * A limit that is null means the range is counted and has no limit. A limit
 * the document does not mention is the default; one it holds as null stays
 * null, so "no limit" survives a save.
 */
export function normaliseCapacity(stored) {
  const s = stored && typeof stored === 'object' ? stored : {};
  const given = s.limits && typeof s.limits === 'object' ? s.limits : {};
  const limits = {};
  for (const r of LIMITED) {
    limits[r.key] = Object.hasOwn(given, r.key) ? amount(given[r.key]) : DEFAULT_CAPACITY.limits[r.key];
  }

  const seen = new Set();
  const watermakerDays = [];
  for (const row of Array.isArray(s.watermakerDays) ? s.watermakerDays : []) {
    const prefix = String(row?.prefix ?? '').trim().toUpperCase();
    const days = amount(row?.days);
    if (!prefix || !days || seen.has(prefix)) continue;
    seen.add(prefix);
    watermakerDays.push({ prefix, days });
  }

  const closures = [];
  for (const row of Array.isArray(s.closures) ? s.closures : []) {
    const a = isoDay(row?.from);
    const b = isoDay(row?.to ?? row?.from);
    if (!a || !b) continue;
    closures.push(a <= b ? { from: a, to: b } : { from: b, to: a });
  }
  closures.sort((x, y) => x.from.localeCompare(y.from) || x.to.localeCompare(y.to));

  return { limits, watermakerDays, closures };
}

/**
 * Which limit an order counts against, or null for none.
 *
 * The ERP's Lot/Serial Class decides: a unit is tracked by serial number and
 * its class names its range; a kit, a hose pack or a spare under the same
 * prefix is not tracked. An import from before the board kept that column has
 * no class, and the board's own reading stands in: the category, less the
 * part orders.
 */
export function limitedRange(job) {
  const lot = String(job?.lot_class ?? '').trim().toUpperCase();
  if (lot) return LIMITED.find((r) => r.lot === lot)?.key ?? null;
  if (job?.part_order) return null;
  return LIMITED.find((r) => r.category === job?.category)?.key ?? null;
}

/** The days one watermaker takes: the longest code prefix the settings name, else one. */
export function watermakerDaysFor(inventoryId, settings) {
  const inv = String(inventoryId ?? '').trim().toUpperCase();
  const rows = [...(settings?.watermakerDays ?? [])].sort((a, b) => b.prefix.length - a.prefix.length);
  return rows.find((r) => inv.startsWith(r.prefix))?.days ?? OTHER_WATERMAKER_DAYS;
}

/** The orders these views count: open production orders that are on the board. */
export const capacityJobs = (jobs) => (jobs ?? [])
  .filter((j) => !j.hidden && !j.completed && (j.lane ?? 'production') === 'production');

const shut = (day, closures) => { const iso = toISO(day); return closures.some((c) => c.from <= iso && iso <= c.to); };

const rank = (j) => { const i = CATEGORY_ORDER.indexOf(j.category); return i < 0 ? CATEGORY_ORDER.length : i; };
const inOrder = (a, b) => rank(a) - rank(b)
  || String(a.label ?? '').localeCompare(String(b.label ?? ''))
  || String(a.prod_no ?? '').localeCompare(String(b.prod_no ?? ''));

/**
 * Every week from this one, with what it holds; or, `back`, from the week the
 * oldest order on the board ended in.
 *
 * @param {Array} jobs       board jobs; hidden, finished and other lanes are left out here
 * @param {object} stored    settings/board's `capacity`, as stored
 * @param {{asOf, minWeeks, maxWeeks, back}} opts  the weeks counted from this one
 * @returns {{settings, first, now, weeks, earlier, later, undated, months, count}}
 *   `now` is this week's place among the weeks. `earlier` holds the orders
 *   that ended before the first week drawn, `later` those past the last,
 *   `undated` those with no end date.
 */
export function capacityWeeks(jobs, stored, { asOf, minWeeks = 8, maxWeeks = 53, back = false } = {}) {
  const settings = normaliseCapacity(stored);
  const blank = () => ({ jobs: [], used: Object.fromEntries(LIMITED.map((r) => [r.key, 0])), other: 0, total: 0 });
  const earlier = blank();
  const later = blank();
  const undated = [];
  const buckets = [];

  const counted = capacityJobs(jobs);
  const ends = counted.map((job) => toDateOnly(job.end_date ?? job.due_date));
  let first = mondayOf(asOf);
  if (back) for (const e of ends) if (e && utc(e) < utc(first)) first = mondayOf(e);
  const now = Math.round(daysBetween(first, mondayOf(asOf)) / 7);
  counted.forEach((job, k) => {
    const e = ends[k];
    if (!e) { undated.push(job); return; }
    const n = Math.floor(daysBetween(first, e) / 7);
    const b = n < 0 ? earlier : n >= now + maxWeeks ? later : (buckets[n] ??= blank());
    const range = limitedRange(job);
    b.jobs.push({ ...job, range, past: utc(e) < utc(asOf) });
    b.total += 1;
    if (!range) b.other += 1;
    else b.used[range] += LIMITED.find((r) => r.key === range).byDays ? watermakerDaysFor(job.inventory_id, settings) : 1;
  });
  for (const b of [earlier, later, ...buckets]) b?.jobs.sort(inOrder);

  const limited = LIMITED.filter((r) => settings.limits[r.key] !== null);
  const count = now + Math.min(maxWeeks, Math.max(minWeeks, buckets.length - now));
  const weeks = [];
  const months = [];
  for (let i = 0; i < count; i++) {
    const monday = addDays(first, 7 * i);
    const b = buckets[i] ?? blank();
    const openDays = [0, 1, 2, 3, 4].filter((n) => !shut(addDays(monday, n), settings.closures)).length;
    const closed = openDays === 0;
    const over = closed ? [] : limited
      .filter((r) => b.used[r.key] > settings.limits[r.key])
      .map((r) => ({ key: r.key, by: b.used[r.key] - settings.limits[r.key] }));
    const full = !closed && !over.length && limited.length > 0
      && limited.every((r) => b.used[r.key] === settings.limits[r.key]);

    // A week belongs to the month its Thursday is in, as its number does.
    const thursday = addDays(monday, 3);
    const last = months[months.length - 1];
    const newMonth = !last || last.y !== thursday.y || last.m !== thursday.m;
    if (newMonth) months.push({ y: thursday.y, m: thursday.m, weeks: 1 });
    else last.weeks += 1;

    weeks.push({
      ...b,
      index: i,
      monday,
      friday: addDays(monday, 4),
      iso: isoWeek(monday),
      month: { y: thursday.y, m: thursday.m },
      newMonth,
      thisWeek: i === now,
      past: i < now,
      openDays,
      closed,
      over,
      status: closed ? 'closed' : over.length ? 'over' : full ? 'full' : 'free',
    });
  }

  return { settings, first, now, weeks, earlier, later, undated, months, count: counted.length };
}

/**
 * How one limited cell of a week stands: 'over', 'full', 'free', or 'none'
 * with no limit set. A week gone by is 'past', whatever it holds: its orders
 * are late, which their own marks say, and no limit is left to plan against.
 */
export function cellState(week, key, settings) {
  const limit = settings.limits[key];
  const used = week.used[key];
  if (week.past) return week.closed && !used ? 'closed' : 'past';
  if (week.closed) return used > 0 ? 'over' : 'closed';
  if (limit === null) return 'none';
  return used > limit ? 'over' : used === limit ? 'full' : 'free';
}
