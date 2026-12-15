// capacity-view.js - capacity as the Gantt draws it, and the settings behind it.
//
// The Gantt draws capacity over either of its layouts (gantt.js): beside each
// range with a limit, what each week holds against it, and the days the
// workshop is shut. Screen only: the Gantt is not printed.
//
// The colour of a product is its stripe and nothing else. Red and amber keep
// the meanings they have everywhere on the board: past what it should be, and
// at it.

import { LIMITED, cellState, normaliseCapacity, limitedRange } from './capacity.js';
import { refuse, accept } from './field.js';
import { closeOnBackdrop } from './dialog.js';

const el = (tag, cls, text) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined && text !== null) n.textContent = text;
  return n;
};

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const shortDay = (d) => `${d.d} ${MONTHS[d.m - 1]}`;
/** Monday to Friday as a week's heading writes it: "14–18 Dec", "28 Dec – 1 Jan". */
export const weekDates = (w) => (w.monday.m === w.friday.m
  ? `${w.monday.d}–${w.friday.d} ${MONTHS[w.friday.m - 1]}`
  : `${shortDay(w.monday)} – ${shortDay(w.friday)}`);

// THE PRODUCTS a tile's stripe tells apart: each code family in the
// scheduler's colours (her workbook's legend), the board's order. Lifters,
// davits and watermakers have parts, drawn paler than their units, as she
// draws them. A family is read from the board's category and, where one
// category holds several, from the code's start.
export const PRODUCTS = [
  { key: 'stl', codes: ['STL'], name: 'Launchers' },
  { key: 'sgd', codes: ['SGD'], name: 'Garage doors' },
  { key: 'swd', codes: ['SWD'], name: 'Watertight doors' },
  { key: 'stc', codes: ['STC'], name: 'Chocks' },
  { key: 'sl', codes: ['SL'], name: 'Cylinder lifters', parts: 'Cylinder lifter parts' },
  { key: 'sbl', codes: ['SBL'], name: 'Boarding ladders' },
  { key: 'shc', codes: ['SHC'], name: 'Helm seat boxes' },
  { key: 'srl', codes: ['SRL'], name: 'Rotary lifters', parts: 'Rotary lifter parts' },
  { key: 'sdc', codes: ['SDC'], name: 'Davits', parts: 'Davit parts' },
  { key: 'st', codes: ['ST', 'SS'], name: 'Watermakers', parts: 'Watermaker accessories' },
  { key: 'other', codes: [], name: 'Other' },
];
const BY_CATEGORY = { 'Cylinder lifters': 'sl', 'Rotary Lifters': 'srl', 'Davits': 'sdc', 'Watermakers': 'st', 'Watermaker accessories': 'st' };
const BY_CODE = ['stl', 'sgd', 'swd', 'stc', 'sbl', 'shc'].map((k) => PRODUCTS.find((p) => p.key === k));

/** An order's product, and whether it is a part of one: {key, part}. */
export function productOf(job) {
  const key = BY_CATEGORY[job?.category]
    ?? BY_CODE.find((p) => String(job?.inventory_id ?? '').trim().toUpperCase().startsWith(p.codes[0]))?.key
    ?? 'other';
  const part = key === 'st' ? job.category === 'Watermaker accessories'
    : ['sl', 'srl', 'sdc'].includes(key) ? limitedRange(job) === null : false;
  return { key, part };
}
/** The stripe's classes: the product, and paler for a part. */
export const productClass = (job) => { const p = productOf(job); return `rg-${p.key}${p.part ? ' rg-part' : ''}`; };

/**
 * What one limited range holds in one week: the count, or nothing where it
 * holds none; amber at its limit, red past it, and a closed week hatched. Its
 * words say the limit, which the cell leaves out.
 */
export function loadCell(week, range, settings) {
  const used = week.used[range.key];
  const limit = settings.limits[range.key];
  const days = (n) => (range.byDays ? (n === 1 ? ' day' : ' days') : '');
  const cell = el('span', `g-load-cell is-${cellState(week, range.key, settings)}`, used ? String(used) : '');
  cell.title = `Week ${week.iso.week}: ${used}${limit === null ? `${days(used)}, no limit` : ` of ${limit}${days(limit)}`}`
    + `${week.closed ? ', closed' : ''}`;
  return cell;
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

