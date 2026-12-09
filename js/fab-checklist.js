// fab-checklist.js - a lifter's fabrication checklist, made from its drawings.
//
// THE CHECKLIST was a Word file kept by hand for every lifter: a few
// standard rows (the arms, the crutch, the transom bracket...) that are the
// same on every lifter, and the 1" pins, whose lengths and quantities are
// that lifter's own. Copied by hand from the drawings, they drifted from them.
// Here the pins come from the drawings themselves, the standard rows from a
// list the managers keep (Firestore `packages/fabChecklist`), and the board
// writes the checklist as Word and PDF into the lifter's Build Forms folder,
// where the package finds it like any laser checklist (Pete, 9 Dec 2026).
//
// THE PINS are on the drawing set's machining page as one dimension: stacked
// lines like "103mm x2", "127mm x2 / 151mm x2", beside a label like `1" PINS`.
// The page is real text, read with pdf.js (adapters/package-files.js
// `pageTexts`). The strut tubes' lengths sit on the same page under their
// own label, and neither "the stack nearest each label" nor "the label
// nearest each stack" tells them apart: on some sheets the pins' label sits
// between the two stacks with the struts the nearer, on others the struts'
// stack is nearer the pins' label than its own. So the labels share the
// stacks out: each takes one, none twice, at the least distance in all
// (checked on every current lifter's drawings, 9 Dec 2026). Some sheets split
// the pins by "SMALL Pin Head with" / "BIG Pin Head with" headings, with no
// label at all; some have a pins page with a label per size (1", 1 1/4"). A
// sheet whose lengths are not text gives no pins, and they are typed in once
// instead.
//
// THE CHECK, each time the package opens: the pins on the checklist's PDF
// read back against the drawing's. Read from the PDF that prints rather than
// from a copy kept somewhere, so a checklist edited in Word and saved as PDF
// again is checked as it is. A difference is said on the row, and the
// checklist still prints (Pete: warn but print).
//
// Nothing here touches the disk, the network or the page.

import { splitPath } from './packages.js';

/** Where the standard rows are kept, beside the library and the plinths in `packages`. */
export const FAB_KEY = 'fabChecklist';

/**
 * The standard rows until a manager changes them: the newest of the hand-kept
 * checklists, with the pins where it had them. `{pins: true}` marks where the
 * drawing's pins go.
 */
export const DEFAULT_FAB_ROWS = Object.freeze([
  { item: 'Upper Arm', qty: '2' },
  { item: 'Lower Arm', qty: '2' },
  { item: 'Crutch', qty: '2' },
  { item: 'Transom Bracket', qty: '2' },
  { item: 'Lock Racks', qty: '2' },
  { item: 'U-Channel', qty: '2' },
  { pins: true },
  { item: 'Strut Pins', qty: '4' },
].map((r) => Object.freeze(r)));

export const ITEM_MAX = 60;
export const QTY_MAX = 24;

/**
 * The standard rows as kept, made safe to use: each a name and a quantity
 * (words allowed: "4 large, 2 small"), blank ones dropped, and the pins'
 * place once - at the end if it was lost.
 * @param {{rows?: Array}|null} stored  the `packages/fabChecklist` document
 * @returns {Array<{item: string, qty: string}|{pins: true}>}
 */
export function fabTemplate(stored) {
  const given = Array.isArray(stored?.rows) && stored.rows.length ? stored.rows : DEFAULT_FAB_ROWS;
  const out = [];
  let pins = false;
  for (const r of given) {
    if (r?.pins === true) {
      if (!pins) out.push({ pins: true });
      pins = true;
      continue;
    }
    const item = String(r?.item ?? '').trim().slice(0, ITEM_MAX);
    if (!item) continue;
    out.push({ item, qty: String(r?.qty ?? '').trim().slice(0, QTY_MAX) });
  }
  if (!pins) out.push({ pins: true });
  return out;
}

// ---------------------------------------------------------------------------
// text on a page, as lines
// ---------------------------------------------------------------------------

/**
 * A page's text items as pieces of line: items on one baseline, left to
 * right, split where a gap shows they are not one phrase (a title block puts
 * a dozen fields on one baseline).
 * @param {Array<{str: string, x: number, y: number, w: number, size: number}>} items  pdf.js units, y up
 * @returns {Array<{str: string, x0: number, x1: number, y: number, size: number}>}
 */
export function piecesOf(items) {
  const rows = [];
  for (const it of items ?? []) {
    if (!it?.str || !it.str.trim()) continue;
    let row = rows.find((r) => Math.abs(r.y - it.y) < 1.5);
    if (!row) { row = { y: it.y, items: [] }; rows.push(row); }
    row.items.push(it);
  }
  const out = [];
  for (const row of rows) {
    const its = [...row.items].sort((a, b) => a.x - b.x);
    let cur = null;
    for (const it of its) {
      const size = it.size || 10;
      const gap = cur ? it.x - cur.x1 : Infinity;
      if (cur && gap <= Math.max(cur.size, size) * 1.2) {
        cur.str += (gap > size * 0.15 && !/\s$/.test(cur.str) && !/^\s/.test(it.str) ? ' ' : '') + it.str;
        cur.x1 = Math.max(cur.x1, it.x + it.w);
        cur.size = Math.max(cur.size, size);
      } else {
        cur = { str: it.str, x0: it.x, x1: it.x + it.w, y: row.y, size };
        out.push(cur);
      }
    }
  }
  for (const p of out) p.str = p.str.replace(/\s+/g, ' ').trim();
  return out;
}

const box = (p) => ({ x0: p.x0, x1: p.x1, y0: p.y - p.size * 0.3, y1: p.y + p.size * 0.9 });

/** The gap between two boxes, 0 where they touch or overlap. */
function gap(a, b) {
  const dx = Math.max(0, a.x0 - b.x1, b.x0 - a.x1);
  const dy = Math.max(0, a.y0 - b.y1, b.y0 - a.y1);
  return Math.hypot(dx, dy);
}

// ---------------------------------------------------------------------------
// the pins on a drawing set
// ---------------------------------------------------------------------------

// `1" PINS`, `1" Pin`, `1 1/4" Pin`: the size, then the word. Not "Pin Head",
// not "Strut pin" - other parts.
const INCH = `(?:"|''|”|″)`;
const LABEL = new RegExp(`^((?:\\d+\\s+)?\\d+(?:/\\d+)?)\\s*${INCH}\\s*pins?$`, 'i');
const DIM = /(\d+(?:\.\d+)?)\s*mm\s*[x×]\s*(\d+)/gi;
const DIM_LINE = /^(?:\s*\d+(?:\.\d+)?\s*mm\s*[x×]\s*\d+\s*[/,]?\s*)+$/i;
const HEAD = /^(small|big|large)\s+pin\s+head\b/i;
// Another part's label: its stack is not the pins'. "STRUT TUBES", and not a
// strut's length ("330mm Strut").
const OTHER = /\bstrut/i;
// The most a label's dimension stands from it, in points: a stack further
// off is some other part's.
const NEAR = 160;

const sizeOf = (label) => `${label.replace(/\s+/g, ' ').trim()}"`;
const headOf = (word) => (/small/i.test(word) ? 'small' : 'big');

/** Stacks of dimension lines and head headings: one under the other, overlapping across. */
function stacks(pieces) {
  const lines = pieces.filter((p) => DIM_LINE.test(p.str) || HEAD.test(p.str)).sort((a, b) => b.y - a.y);
  const out = [];
  for (const p of lines) {
    const s = out.find((c) => {
      const last = c.lines.at(-1);
      return last.y - p.y > 0 && last.y - p.y <= Math.max(last.size, p.size) * 1.7
        && p.x0 <= c.x1 + p.size && p.x1 >= c.x0 - p.size;
    });
    if (s) {
      s.lines.push(p);
      s.x0 = Math.min(s.x0, p.x0); s.x1 = Math.max(s.x1, p.x1);
      s.y0 = Math.min(s.y0, box(p).y0);
    } else out.push({ lines: [p], ...box(p) });
  }
  return out;
}

/** A stack's pins: every "Nmm xQ" in it, under the head heading above it if there is one. */
function pinsIn(stack, size) {
  const out = [];
  let head = null;
  for (const line of stack.lines) {
    const h = HEAD.exec(line.str);
    if (h) { head = headOf(h[1]); continue; }
    for (const m of line.str.matchAll(DIM)) out.push({ size, head, mm: Number(m[1]), qty: Number(m[2]) });
  }
  return out;
}

const HEAD_ORDER = { small: 0, big: 1 };

/** Pins of one kind and length together, their quantities added, in order: size as found, small heads first, shortest first. */
export function tidyPins(pins) {
  const sizes = [];
  const byKey = new Map();
  for (const p of pins ?? []) {
    const mm = Number(p?.mm);
    const qty = Number(p?.qty);
    if (!(mm > 0) || !(qty > 0)) continue;
    const size = p.size ?? null;
    const head = p.head ?? null;
    if (!sizes.includes(size)) sizes.push(size);
    const key = `${size}|${head}|${mm}`;
    const had = byKey.get(key);
    if (had) had.qty += qty; else byKey.set(key, { size, head, mm, qty });
  }
  return [...byKey.values()].sort((a, b) => sizes.indexOf(a.size) - sizes.indexOf(b.size)
    || (HEAD_ORDER[a.head] ?? 2) - (HEAD_ORDER[b.head] ?? 2) || a.mm - b.mm);
}

/**
 * Which stack each label takes: one each, none twice, none further than
 * NEAR, at the least distance in all - a label left without one costing more
 * than any it could take. A page has a few labels and stacks, so every way is tried.
 * @returns {number[]} per label, the index of its stack, or -1
 */
function shareOut(labels, stacks) {
  const far = labels.map((l) => stacks.map((s) => gap(l, s)));
  let best = { cost: Infinity, pick: [] };
  const used = new Set();
  const go = (i, cost, pick) => {
    if (cost >= best.cost) return;
    if (i === labels.length) { best = { cost, pick }; return; }
    for (const [j, d] of far[i].entries()) {
      if (used.has(j) || d > NEAR) continue;
      used.add(j);
      go(i + 1, cost + d, [...pick, j]);
      used.delete(j);
    }
    go(i + 1, cost + 2 * NEAR, [...pick, -1]);
  };
  go(0, 0, []);
  return best.pick;
}

/** The drawing number and revision in a page's title block, and the model its title names. */
function titleBlock(pieces) {
  const dwg = pieces.find((p) => /^[A-Z0-9][^\s]*-\d{4}-[^\s]+$/i.test(p.str))?.str ?? null;
  const label = pieces.find((p) => /^revision$/i.test(p.str));
  const rev = label ? pieces.filter((p) => p !== label && Math.abs(p.y - label.y) < 2 && p.x0 > label.x1
    && /^[A-Z0-9]{1,3}$/i.test(p.str)).sort((a, b) => a.x0 - b.x0)[0]?.str ?? null : null;
  // "AB0001 - Machining": the dashes of a drawing number have no spaces round them.
  const model = pieces.map((p) => /^(.+?)\s+-\s+machining$/i.exec(p.str)?.[1]).find(Boolean) ?? null;
  return { dwg, rev, model };
}

/** The smallest box round some boxes; null round none. */
const around = (boxes) => (boxes.length ? {
  x0: Math.min(...boxes.map((b) => b.x0)), y0: Math.min(...boxes.map((b) => b.y0)),
  x1: Math.max(...boxes.map((b) => b.x1)), y1: Math.max(...boxes.map((b) => b.y1)),
} : null);

/**
 * The pins a drawing set's pages give.
 * @param {Array<Array<{str, x, y, w, size}>>} pages  each page's text items (pdf.js, y up)
 * @returns {null | {pins: Array<{size: string|null, head: 'small'|'big'|null, mm: number, qty: number}>,
 *           dwg: string|null, rev: string|null, model: string|null, page: number,
 *           at: {x0: number, y0: number, x1: number, y1: number}|null}}
 *          null for a set with no machining page and no pins anywhere; `pins`
 *          empty for a machining page whose lengths could not be read. `page` counts from 0.
 *          `at` is where on that page they were read - the labels used and
 *          their dimensions, in the page's own units, y up - for a view of the
 *          page to open on; null where none were.
 */
export function readPins(pages) {
  const found = [];
  let first = null;
  let at = null;
  let machining = null;
  for (const [n, items] of (pages ?? []).entries()) {
    const pieces = piecesOf(items);
    if (machining === null && pieces.some((p) => /machining/i.test(p.str) && /-\s*machining$|-\d{4}-.*machining/i.test(p.str))) machining = n;
    const labels = pieces.flatMap((p) => {
      const m = LABEL.exec(p.str);
      if (m) return [{ p, size: sizeOf(m[1]) }];
      return OTHER.test(p.str) && !/\d\s*mm/i.test(p.str) ? [{ p, other: true }] : [];
    });
    const all = stacks(pieces);
    const dims = all.filter((s) => s.lines.some((l) => DIM_LINE.test(l.str)));
    const pick = shareOut(labels.map((l) => box(l.p)), dims);
    const taken = new Set(pick.filter((j) => j >= 0).map((j) => dims[j]));
    const here = [];
    const read = [];
    for (const [i, l] of labels.entries()) {
      if (l.other) continue;
      read.push(box(l.p));
      if (pick[i] >= 0) { here.push(...pinsIn(dims[pick[i]], l.size)); read.push(dims[pick[i]]); }
    }
    // The pins split by head, with no label of their own.
    for (const s of all) {
      if (!taken.has(s) && s.lines.some((l) => HEAD.test(l.str))) { here.push(...pinsIn(s, null)); read.push(s); }
    }
    if ((here.length || labels.some((l) => !l.other)) && first === null) { first = n; at = around(read); }
    found.push(...here);
  }
  const page = first ?? machining;
  if (page === null) return null;
  return { pins: tidyPins(found), ...titleBlock(piecesOf(pages[page])), page, at: first === null ? null : at };
}

// ---------------------------------------------------------------------------
// the checklist's rows
// ---------------------------------------------------------------------------

const mmText = (mm) => String(Math.round(Number(mm) * 100) / 100);

/** More than one size of pin: each row says which. */
const sizesShown = (pins) => new Set((pins ?? []).map((p) => p.size).filter(Boolean)).size > 1;

/** A pin's row as the checklist says it: "Pin 103mm", "Pin 138mm (small head)", `1 1/4" Pin 307mm`. */
export function pinText(p, { sizes = false } = {}) {
  return `${sizes && p.size ? `${p.size} ` : ''}Pin ${mmText(p.mm)}mm${p.head ? ` (${p.head} head)` : ''}`;
}

/**
 * The checklist's rows: the standard ones, the pins where they go.
 * @returns {Array<{item: string, qty: string, pin?: true}>}
 */
export function fabRows(template, pins) {
  const tidy = tidyPins(pins);
  const sizes = sizesShown(tidy);
  return fabTemplate({ rows: template }).flatMap((r) => (r.pins
    ? tidy.map((p) => ({ item: pinText(p, { sizes }), qty: String(p.qty), pin: true }))
    : [{ item: r.item, qty: r.qty }]));
}

// Read back off a checklist: a pin's row, and its quantity on the same line.
const PIN_ROW = new RegExp(`^(?:((?:\\d+\\s+)?\\d+(?:/\\d+)?)\\s*${INCH}\\s+)?pin\\s+(\\d+(?:\\.\\d+)?)\\s*mm(?:\\s*\\((small|big)\\s+head\\))?$`, 'i');

/**
 * The pins a checklist lists, read from its PDF's text: each "Pin 103mm" row
 * with the quantity beside it.
 * @param {Array<Array<{str, x, y, w, size}>>} pages
 */
export function pinsOnChecklist(pages) {
  const out = [];
  for (const items of pages ?? []) {
    const pieces = piecesOf(items);
    for (const p of pieces) {
      const m = PIN_ROW.exec(p.str);
      if (!m) continue;
      const qty = pieces.filter((q) => q !== p && Math.abs(q.y - p.y) < 2 && q.x0 > p.x1 && /^\d+$/.test(q.str))
        .sort((a, b) => a.x0 - b.x0)[0];
      out.push({ size: m[1] ? sizeOf(m[1]) : null, head: m[3] ? headOf(m[3]) : null, mm: Number(m[2]), qty: Number(qty?.str ?? 0) });
    }
  }
  return tidyPins(out);
}

/**
 * Do two lists of pins agree? Lengths, quantities and heads; the size only
 * where either list has more than one, since a checklist with one size does
 * not print it.
 */
export function samePins(a, b) {
  const multi = sizesShown(a) || sizesShown(b);
  const keyed = (list) => {
    const m = new Map();
    for (const p of tidyPins(list)) {
      const k = `${multi ? p.size ?? '' : ''}|${p.head ?? ''}|${p.mm}`;
      m.set(k, (m.get(k) ?? 0) + p.qty);
    }
    return m;
  };
  const x = keyed(a);
  const y = keyed(b);
  return x.size === y.size && [...x].every(([k, q]) => y.get(k) === q);
}

/** The pins that differ, in words, for the row: "165mm x4 on the drawing, x2 on the checklist". */
export function pinDifference(drawing, checklist) {
  const multi = sizesShown(drawing) || sizesShown(checklist);
  const text = (p) => pinText(p, { sizes: multi }).replace(/^Pin /, '').replace(/^(.+?) Pin /, '$1 ');
  const keyed = (list) => new Map(tidyPins(list).map((p) => [`${multi ? p.size ?? '' : ''}|${p.head ?? ''}|${p.mm}`, p]));
  const d = keyed(drawing);
  const c = keyed(checklist);
  const out = [];
  for (const [k, p] of d) {
    const q = c.get(k);
    if (!q) out.push(`${text(p)} x${p.qty} not on the checklist`);
    else if (q.qty !== p.qty) out.push(`${text(p)} x${p.qty} on the drawing, x${q.qty} on the checklist`);
  }
  for (const [k, q] of c) if (!d.has(k)) out.push(`${text(q)} not on the drawing`);
  return out;
}

// ---------------------------------------------------------------------------
// names
// ---------------------------------------------------------------------------

/** A fabrication checklist, by its name: "...-Fab Checklist", "XX01 Fab checklist". */
export const isFabName = (name) => /\bfab(?:rication)?\b/i.test(String(name ?? ''));

/** Is a package's folder a lifter's? Drafting keeps lifters under a top folder of their own. */
export const isLifterPath = (path) => /lifter/i.test(splitPath(path)[0] ?? '');

const stem = (name) => String(name ?? '').replace(/\.(docx|pdf)$/i, '').trim();

// What a name carries that is not the lifter's: a laser checklist's own
// revision, `SL-AB0001[3]` or "... revision 1", and the drawing set's, "-R2".
const unrevised = (s) => s.replace(/\s*\[\d+\]/g, '').replace(/[-_\s]+rev(?:ision)?\s*\d+$/i, '').trim();
const drawingBase = (name) => unrevised(stem(name).replace(/^[_\s]+/, '')
  .replace(/[-_\s]*(?:\d{4}[-_\s]*)?combined.*$/i, '').replace(/[-_\s]+R\d+$/i, ''));

/**
 * What the checklist is called: its laser checklist's name with Fab for
 * Laser, or, with none, the drawing set's. Neither one's revision: the
 * checklist is made again under the same name when the drawings change, and
 * says which drawing it is from on its face. `SL-AB0001[3]-Laser Checklist`
 * and `_SL-AB0001-R2-2999-Combined` both give `SL-AB0001-Fab Checklist`.
 * Without its extension.
 */
export function fabName(laserName, drawingName) {
  const laser = unrevised(stem(laserName));
  if (laser && /laser/i.test(laser)) {
    const named = laser.replace(/laser/i, 'Fab');
    return /check\s*-?\s*list/i.test(named) ? named : `${named} Checklist`;
  }
  return `${drawingBase(drawingName) || 'Lifter'}-Fab Checklist`;
}

/** A name as a title writes it, drafting's prefix set apart: "SL-AB0001" -> "SL - AB0001". */
function spaced(code) {
  const s = String(code ?? '').trim();
  const m = /^(SL)[-_\s]+(.+)$/i.exec(s);
  return m ? `${m[1].toUpperCase()} - ${m[2].trim()}` : s;
}

/**
 * The lifter the checklist is for, as its title says it, prefix first: from
 * the laser checklist's name (`SL-AB0001[3]-Laser Checklist` and
 * `SL-AB0001-LaserChecklist` -> `SL - AB0001`), else the drawing set's, else
 * the machining page's title - the names are drafting's one way of writing
 * it, the titles vary.
 */
export function fabModel(laserName, model, drawingName) {
  const laser = /^(.+?)\s*[-_\s]+laser/i.exec(unrevised(stem(laserName)))?.[1];
  if (laser) return spaced(laser);
  const drawing = drawingBase(drawingName);
  return (drawing ? spaced(drawing) : '') || (model ? String(model).trim() : '') || 'Lifter';
}

/** A drawing and its revision as drafting writes them, "SL-AB0001-R2-2007-Machining R2"; nothing without a drawing. */
export function drawingRef(read) {
  if (!read?.dwg) return '';
  const rev = String(read.rev ?? '').trim();
  if (!rev) return read.dwg;
  return `${read.dwg} ${/^r/i.test(rev) ? rev.toUpperCase() : `R${rev}`}`;
}

/** "Pins from SL-AB0001-R2-2007-Machining R2", or nothing to say. */
export function sourceLine(read) {
  const ref = drawingRef(read);
  return ref ? `Pins from ${ref}` : '';
}

/** Pins as typed into the panel: lengths and quantities, the blank rows left out; null with the first that is wrong. */
export function typedPins(rows) {
  const out = [];
  for (const [i, r] of (rows ?? []).entries()) {
    const mmText = String(r?.mm ?? '').trim().replace(/\s*mm$/i, '');
    const qtyText = String(r?.qty ?? '').trim();
    if (!mmText && !qtyText) continue;
    const mm = Number(mmText);
    if (!(mm > 0) || mm > 5000) return { bad: i, field: 'mm' };
    const qty = Number(qtyText);
    if (!Number.isInteger(qty) || qty < 1 || qty > 999) return { bad: i, field: 'qty' };
    out.push({ size: r.size ?? null, head: r.head ?? null, mm, qty });
  }
  return { pins: out };
}
