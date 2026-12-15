// capacity-view.js - the Capacity and Calendar views, and the settings behind them.
//
// Both draw one layout (capacity.js): Capacity as a table, a week to a row,
// what each limited range holds against its limit; Calendar as a column to a
// week, a card to an order. Screen only: neither is printed.
//
// The colour on a card is its range and nothing else. Red and amber keep the
// meanings they have everywhere on the board: past what it should be, and
// this week.

import { LIMITED, capacityWeeks, cellState, normaliseCapacity } from './capacity.js';
import { CATEGORY_ORDER } from './rules.js';
import { jobTitle, toDateOnly } from './transform.js';
import { refuse, accept } from './field.js';
import { closeOnBackdrop } from './dialog.js';

const el = (tag, cls, text) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined && text !== null) n.textContent = text;
  return n;
};

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September',
  'October', 'November', 'December'];
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

const shortDay = (d) => `${d.d} ${MONTHS[d.m - 1]}`;
/** Monday to Friday as the week's heading writes it: "14–18 Dec", "28 Dec – 1 Jan". */
export const weekDates = (w) => (w.monday.m === w.friday.m
  ? `${w.monday.d}–${w.friday.d} ${MONTHS[w.friday.m - 1]}`
  : `${shortDay(w.monday)} – ${shortDay(w.friday)}`);
const monthName = (m) => `${MONTH_NAMES[m.m - 1]} ${m.y}`;
const weekName = (w) => `W${w.iso.week}`;

// The stripe an order's card carries, by the board's own category.
const RANGE_CLASS = {
  'Launchers, Doors & Chocks': 'rg-launch',
  'Cylinder lifters': 'rg-cylinder',
  'Ladders and Chairs': 'rg-ladder',
  'Rotary Lifters': 'rg-rotary',
  'Davits': 'rg-davit',
  'Watermakers': 'rg-water',
  'Watermaker accessories': 'rg-wateracc',
};
export const rangeClass = (category) => RANGE_CLASS[category] ?? 'rg-none';
const swatch = (category) => { const s = el('span', `rg-dot ${rangeClass(category)}`); s.setAttribute('aria-hidden', 'true'); return s; };

const STATUS_WORD = { closed: 'Closed', over: 'Over', full: 'Full', free: 'Free' };

/** What a limited cell reads: "1 / 2", or the count alone where no limit is set. */
const cellText = (used, limit) => (limit === null ? String(used) : `${used} / ${limit}`);

/** The line beside a view's controls: how many orders it counts, and any it could not place. */
export const countWords = (layout) => `${layout.count} on the board`
  + (layout.undated.length ? ` · ${layout.undated.length} with no end date` : '');

// ---------------------------------------------------------------------------
// CAPACITY
// ---------------------------------------------------------------------------

/**
 * @param {Element} host
 * @param {Array} jobs       board jobs
 * @param {object} stored    the stored capacity settings
 * @param {{asOf}} opts
 * @returns the layout drawn
 */
export function renderCapacity(host, jobs, stored, { asOf } = {}) {
  const layout = capacityWeeks(jobs, stored, { asOf });
  const { settings, weeks, earlier, later } = layout;
  host.replaceChildren();

  const table = el('table', 'cap');
  const heads = ['Week', 'Status', ...LIMITED.map((r) => (r.byDays ? `${r.category} (days)` : r.category)), 'Other', 'Total'];
  const thead = el('thead');
  const hr = el('tr');
  heads.forEach((words, i) => {
    const th = el('th', i < 2 ? '' : 'cap-num');
    th.scope = 'col';
    const limited = LIMITED[i - 2];
    if (limited) th.append(swatch(limited.category));
    th.append(document.createTextNode(words));
    hr.append(th);
  });
  thead.append(hr);
  table.append(thead);

  const body = el('tbody');
  const cell = (label, text, cls = '') => {
    const td = el('td', `cap-num ${cls}`.trim(), text);
    td.dataset.label = label;
    return td;
  };
  // The orders outside the weeks drawn: counted, with no limit to hold them to.
  const outside = (b, words, cls) => {
    if (!b.total) return;
    const tr = el('tr', cls);
    const th = el('th', 'cap-week', words);
    th.scope = 'row';
    tr.append(th, el('td', 'cap-status'));
    LIMITED.forEach((r, i) => tr.append(cell(heads[i + 2], String(b.used[r.key]), b.used[r.key] ? '' : 'is-zero')));
    tr.append(cell('Other', String(b.other), b.other ? '' : 'is-zero'), cell('Total', String(b.total)));
    body.append(tr);
  };

  outside(earlier, `Before ${shortDay(layout.first)}`, 'cap-earlier');
  for (const w of weeks) {
    if (w.newMonth) {
      const tr = el('tr', 'cap-month');
      const th = el('th', '', monthName(w.month));
      th.colSpan = heads.length;
      th.scope = 'rowgroup';
      tr.append(th);
      body.append(tr);
    }
    const tr = el('tr', `cap-row is-${w.status}${w.thisWeek ? ' is-this-week' : ''}`);
    const th = el('th', 'cap-week');
    th.scope = 'row';
    if (w.thisWeek) th.setAttribute('aria-current', 'date');
    th.append(el('b', '', weekName(w)), el('span', 'cap-dates', weekDates(w)));
    const st = el('td', `cap-status st-${w.status}`, STATUS_WORD[w.status]);
    st.dataset.label = 'Status';
    tr.append(th, st);
    LIMITED.forEach((r, i) => {
      const state = cellState(w, r.key, settings);
      const used = w.used[r.key];
      // A closed week has no limit to write, and nothing to say where it holds nothing.
      const text = w.closed ? (used ? String(used) : '') : cellText(used, settings.limits[r.key]);
      tr.append(cell(heads[i + 2], text, `is-${state}${used ? '' : ' is-zero'}`));
    });
    const plain = (n) => (w.closed && !n ? '' : String(n));
    tr.append(cell('Other', plain(w.other), w.other ? '' : 'is-zero'),
      cell('Total', plain(w.total), w.total ? '' : 'is-zero'));
    body.append(tr);
  }
  if (weeks.length) outside(later, `After ${shortDay(weeks[weeks.length - 1].friday)}`, 'cap-later');

  table.append(body);
  host.append(table);
  return layout;
}

// ---------------------------------------------------------------------------
// CALENDAR
// ---------------------------------------------------------------------------

function card(job) {
  const li = el('li', `cal-card ${rangeClass(job.category)}${job.past ? ' is-past' : ''}`);
  li.append(el('b', 'cc-name', jobTitle(job)));
  li.append(el('span', 'cc-line', [job.prod_no, job.status].filter(Boolean).join(' · ')));
  if (job.customer) li.append(el('span', 'cc-line', job.customer));
  const refs = [job.sales_order, job.customer_po ? `PO ${job.customer_po}` : ''].filter(Boolean).join(' · ');
  if (refs) li.append(el('span', 'cc-line', refs));
  if (job.hull) li.append(el('span', 'cc-line', job.hull));
  const end = toDateOnly(job.end_date ?? job.due_date);
  if (end) {
    const dow = DAYS[new Date(Date.UTC(end.y, end.m - 1, end.d)).getUTCDay()];
    li.append(el('span', 'cc-due', `${dow} ${shortDay(end)}`));
  }
  return li;
}

function column({ cls, name, dates, status, jobs, label }) {
  const col = el('section', `cal-col ${cls}`.trim());
  col.setAttribute('aria-label', label);
  // A div: the page's own `header` rule is the red-lined bar at the top.
  const head = el('div', 'cal-head');
  head.append(el('b', '', name), el('span', 'cal-dates', dates));
  if (status && status !== 'free') head.append(el('span', `cal-st st-${status}`, STATUS_WORD[status]));
  col.append(head);
  const list = el('ul', 'cal-list');
  for (const j of jobs) list.append(card(j));
  col.append(list);
  return col;
}

/**
 * @param {Element} host
 * @param {Array} jobs
 * @param {object} stored
 * @param {{asOf}} opts
 * @returns the layout drawn
 */
export function renderCalendar(host, jobs, stored, { asOf } = {}) {
  const layout = capacityWeeks(jobs, stored, { asOf });
  const { weeks, earlier, later } = layout;
  host.replaceChildren();

  // The ranges on the page, in the board's order, so a stripe can be read.
  const shown = new Set([earlier, later, ...weeks].flatMap((b) => b.jobs.map((j) => j.category)));
  const key = el('div', 'cal-key');
  for (const c of CATEGORY_ORDER.filter((x) => shown.has(x))) {
    const item = el('span', 'cal-key-item');
    item.append(swatch(c), document.createTextNode(c));
    key.append(item);
  }
  if (key.childElementCount) host.append(key);

  const scroller = el('div', 'cal');
  const grid = el('div', 'cal-grid');
  let at = 1;
  if (earlier.total) {
    const col = column({ cls: 'is-earlier', name: `Before ${shortDay(layout.first)}`, dates: '', jobs: earlier.jobs,
      label: `Before ${shortDay(layout.first)}` });
    col.style.gridColumn = String(at);
    col.style.gridRow = '2';
    grid.append(col);
    at += 1;
  }
  let month = 0;
  for (const w of weeks) {
    // The month a run of weeks belongs to, over them, and a line where it
    // begins. Ahead of its first week in the document, for a narrow screen
    // where the weeks run down the page.
    if (w.newMonth) {
      const m = layout.months[month++];
      const band = el('div', 'cal-month');
      band.append(el('span', '', monthName(m)));
      band.style.gridColumn = `${at} / span ${m.weeks}`;
      band.style.gridRow = '1';
      grid.append(band);
    }
    const col = column({
      cls: `is-${w.status}${w.thisWeek ? ' is-this-week' : ''}${w.newMonth ? ' is-new-month' : ''}${w.jobs.length ? '' : ' is-empty'}`,
      name: weekName(w), dates: weekDates(w), status: w.status, jobs: w.jobs,
      label: `Week ${w.iso.week}, ${weekDates(w)}`,
    });
    if (w.thisWeek) col.setAttribute('aria-current', 'date');
    col.style.gridColumn = String(at);
    col.style.gridRow = '2';
    grid.append(col);
    at += 1;
  }
  if (later.total && weeks.length) {
    const words = `After ${shortDay(weeks[weeks.length - 1].friday)}`;
    const col = column({ cls: 'is-later', name: words, dates: '', jobs: later.jobs, label: words });
    col.style.gridColumn = String(at);
    col.style.gridRow = '2';
    grid.append(col);
  }
  scroller.append(grid);
  host.append(scroller);
  return layout;
}

// ---------------------------------------------------------------------------
// SETTINGS
// ---------------------------------------------------------------------------

let overlay = null;
let saving = null;

function build() {
  overlay = el('div', 'overlay');
  overlay.id = 'capOverlay';
  const box = el('div', 'box cap-box');
  box.append(el('h3', '', 'Capacity settings'));

  const limits = el('fieldset', 'cap-set');
  limits.append(el('legend', '', 'Limit a week'));
  const grid = el('div', 'cap-limits');
  for (const r of LIMITED) {
    const f = el('div', 'field');
    const label = el('label', '', r.byDays ? `${r.category} (days)` : r.category);
    const input = el('input');
    input.type = 'number'; input.min = '0'; input.step = 'any'; input.inputMode = 'decimal';
    input.id = `capLimit-${r.key}`;
    label.htmlFor = input.id;
    f.append(label, input);
    grid.append(f);
  }
  limits.append(grid);

  const days = el('fieldset', 'cap-set');
  days.append(el('legend', '', 'Days per watermaker'));
  const dayRows = el('div', 'cap-rows');
  dayRows.id = 'capDayRows';
  const addDay = el('button', 'mini', 'Add watermaker');
  addDay.type = 'button';
  addDay.addEventListener('click', () => { const row = dayRow({}); dayRows.append(row); row.querySelector('input').focus(); });
  days.append(dayRows, addDay);

  const closed = el('fieldset', 'cap-set');
  closed.append(el('legend', '', 'Closed'));
  const closedRows = el('div', 'cap-rows');
  closedRows.id = 'capClosedRows';
  const addClosed = el('button', 'mini', 'Add closure');
  addClosed.type = 'button';
  addClosed.addEventListener('click', () => { const row = closedRow({}); closedRows.append(row); row.querySelector('input').focus(); });
  closed.append(closedRows, addClosed);

  const err = el('div', 'field-err');
  err.id = 'capErr';
  err.setAttribute('role', 'alert');
  err.hidden = true;

  const actions = el('div', 'actions');
  const save = el('button', 'primary', 'Save settings');
  save.id = 'capSave';
  const cancel = el('button', 'ghost', 'Cancel');
  cancel.id = 'capCancel';
  save.addEventListener('click', submit);
  cancel.addEventListener('click', close);
  actions.append(save, cancel);

  box.append(limits, days, closed, err, actions);
  overlay.append(box);
  document.body.append(overlay);
  closeOnBackdrop(overlay, close);
}

function removeButton(row, what) {
  const b = el('button', 'mini', 'Remove');
  b.type = 'button';
  b.setAttribute('aria-label', `Remove ${what}`);
  b.addEventListener('click', () => {
    const next = row.nextElementSibling ?? row.previousElementSibling;
    row.remove();
    (next?.querySelector('input') ?? overlay.querySelector('#capSave')).focus();
  });
  return b;
}

function dayRow({ prefix = '', days = '' }) {
  const row = el('div', 'cap-line inline');
  const code = el('input');
  code.type = 'text'; code.autocomplete = 'off'; code.spellcheck = false;
  code.value = prefix;
  code.className = 'cap-code';
  code.setAttribute('aria-label', 'Code begins with');
  code.placeholder = 'Code begins with';
  const n = el('input');
  n.type = 'number'; n.min = '0'; n.step = 'any'; n.inputMode = 'decimal';
  n.value = days;
  n.className = 'cap-days';
  n.setAttribute('aria-label', 'Days');
  n.placeholder = 'Days';
  row.append(code, n, removeButton(row, 'watermaker'));
  return row;
}

function closedRow({ from = '', to = '' }) {
  const row = el('div', 'cap-line inline');
  const a = el('input');
  a.type = 'date'; a.value = from; a.className = 'cap-from';
  a.setAttribute('aria-label', 'First day closed');
  const b = el('input');
  b.type = 'date'; b.value = to; b.className = 'cap-to';
  b.setAttribute('aria-label', 'Last day closed');
  row.append(a, b, removeButton(row, 'closure'));
  return row;
}

function close() {
  overlay?.classList.remove('show');
  saving = null;
}

/** What the dialog holds, or null with the first wrong field refused. */
function read() {
  const out = { limits: {}, watermakerDays: [], closures: [] };
  for (const r of LIMITED) {
    const input = overlay.querySelector(`#capLimit-${r.key}`);
    const raw = input.value.trim();
    if (raw === '') { out.limits[r.key] = null; continue; }
    const n = Number(raw);
    if (!Number.isFinite(n) || n < 0) { refuse(input, 'A number, or blank for no limit.'); return null; }
    out.limits[r.key] = n;
  }
  for (const row of overlay.querySelectorAll('#capDayRows .cap-line')) {
    const code = row.querySelector('.cap-code');
    const n = row.querySelector('.cap-days');
    const prefix = code.value.trim().toUpperCase();
    if (!prefix && n.value.trim() === '') continue;
    if (!prefix) { refuse(code, 'The letters the code begins with.'); return null; }
    if (!(Number(n.value) > 0)) { refuse(n, 'The days it takes.'); return null; }
    out.watermakerDays.push({ prefix, days: Number(n.value) });
  }
  for (const row of overlay.querySelectorAll('#capClosedRows .cap-line')) {
    const a = row.querySelector('.cap-from');
    const b = row.querySelector('.cap-to');
    if (!a.value && !b.value) continue;
    if (!a.value) { refuse(a, 'The first day closed.'); return null; }
    if (b.value && b.value < a.value) { refuse(b, 'The last day is before the first.'); return null; }
    out.closures.push({ from: a.value, to: b.value || a.value });
  }
  return normaliseCapacity(out);
}

async function submit() {
  if (!saving) return;
  const value = read();
  if (!value) return;
  const err = overlay.querySelector('#capErr');
  const save = overlay.querySelector('#capSave');
  err.hidden = true;
  save.disabled = true;
  save.textContent = 'Saving…';
  const onSave = saving;
  let refused = null;
  try { refused = await onSave(value); } catch (e) { refused = String(e?.message ?? e); }
  save.disabled = false;
  save.textContent = 'Save settings';
  if (refused) { err.textContent = refused; err.hidden = false; return; }
  close();
}

/**
 * The limits, the days a watermaker takes and the days the workshop is shut.
 *
 * @param {object} stored  the stored capacity settings
 * @param {{onSave: (capacity) => Promise<string|null>}} opts
 *   onSave answers null when it was saved, or the words for why it was not.
 */
export function openCapacitySettings(stored, { onSave }) {
  if (!overlay) build();
  const s = normaliseCapacity(stored);
  for (const r of LIMITED) {
    const input = overlay.querySelector(`#capLimit-${r.key}`);
    accept(input);
    input.value = s.limits[r.key] === null ? '' : String(s.limits[r.key]);
  }
  overlay.querySelector('#capDayRows').replaceChildren(...s.watermakerDays.map(dayRow));
  overlay.querySelector('#capClosedRows').replaceChildren(...s.closures.map(closedRow));
  overlay.querySelector('#capErr').hidden = true;
  saving = onSave;
  overlay.classList.add('show');
  overlay.querySelector(`#capLimit-${LIMITED[0].key}`).focus();
}

export const capacitySettingsOpen = () => Boolean(overlay?.classList.contains('show'));

