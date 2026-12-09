// packages.js — what a job's production package is made of, and the fill.
//
// A PACKAGE is the paperwork a job goes to the floor with: its laser
// checklists and its combined drawing set. Which folders and documents make
// one up is a manager's decision, kept per item code (every job on that code)
// or per job (a one-off), as paths under the Stella Systems folder that
// OneDrive syncs to every PC. The paths are relative to that folder, so one
// package works on every PC whatever the Windows profile is called.
//
// A FOLDER in a package is searched each time, not remembered file by file:
// drafting's folders keep the current checklist in "Build Forms" and the
// drawing set as a "...Combined.pdf", and old revisions in an Archive folder,
// so a new revision is picked up without anyone touching the package. A
// single FILE in a package is that file and nothing else.
//
// Nothing here touches the disk or the network: stella-folder.js reads the
// folder and adapters/package-files.js does the bytes.

import { CATEGORY_RULES } from './rules.js';

export const ROOT_NAME = 'Stella Systems';
export const SCOPE = { item: 'item', job: 'job' };

// ---------------------------------------------------------------------------
// paths
// ---------------------------------------------------------------------------

/** Paths are kept as 'A/B/C' under the Stella Systems folder. */
export const splitPath = (p) => String(p ?? '').split('/').filter(Boolean);
export const joinPath = (parts) => parts.filter(Boolean).join('/');
export const parentPath = (p) => joinPath(splitPath(p).slice(0, -1));

/** The end of a path, which is the part anybody recognises. */
export function shortPath(p, keep = 2) {
  const parts = splitPath(p);
  const tail = parts.slice(-keep).join(' › ');
  return parts.length > keep ? `… › ${tail}` : tail;
}

// ---------------------------------------------------------------------------
// what a file is
// ---------------------------------------------------------------------------

/** A folder of old revisions, never the current paperwork. */
export const isArchiveName = (name) => /archiv|supersed/i.test(String(name ?? ''));

/**
 * What a file is to a package. A folder search takes checklists and drawing
 * sets only; a file dropped in on its own may be any Word document or PDF.
 * A checklist saved as a PDF beside its Word file is `checklistPdf`.
 * @returns {'checklist'|'checklistPdf'|'word'|'drawings'|'pdf'|null}
 */
export function docKind(name) {
  const n = String(name ?? '');
  if (/^~\$/.test(n)) return null;                    // Word's lock file for an open document
  const checklist = /check\s*-?\s*list/i.test(n);
  if (/\.docx$/i.test(n)) return checklist ? 'checklist' : 'word';
  if (/\.pdf$/i.test(n)) {
    if (isArchiveName(n)) return null;
    if (checklist) return 'checklistPdf';
    return /combined/i.test(n) ? 'drawings' : 'pdf';
  }
  return null;
}

export const KIND_LABEL = { checklist: 'Checklist', checklistPdf: 'Checklist', word: 'Word', drawings: 'Drawings', pdf: 'PDF' };
export const isPdfKind = (k) => k === 'drawings' || k === 'pdf';

// ---------------------------------------------------------------------------
// checklists: the PDF if there is a current one, the Word file if not
//
// Drafting saves each checklist as a PDF beside its Word file when it is made.
// The PDF prints with the drawings, the production number and due date
// written onto it; the Word file is the fallback - when there is no PDF, or
// when the Word file was saved after it, so the PDF may be out of date - and
// downloads filled in, to print from Word.
// ---------------------------------------------------------------------------

/** A PDF saved within this long before its Word file still counts as current. */
export const PDF_SLACK_MS = 60000;
export const WHY_TEXT = { nopdf: 'Word: no PDF', newer: 'Word: newer than its PDF' };

/**
 * Which file a checklist prints from.
 * @returns {{use: 'pdf'|'word'|null, why: 'nopdf'|'newer'|null}}
 */
export function checklistSource(word, pdf) {
  if (pdf && (!word || (word.lastModified ?? 0) <= (pdf.lastModified ?? 0) + PDF_SLACK_MS)) return { use: 'pdf', why: null };
  if (word) return { use: 'word', why: pdf ? 'newer' : 'nopdf' };
  return { use: null, why: null };
}

/** Does this document go into the printed PDF? (A Word checklist downloads instead.) */
export const printsAsPdf = (d) => isPdfKind(d?.kind) || (d?.kind === 'checklist' && d.use === 'pdf');
/** Does this document download as Word? */
export const downloadsAsWord = (d) => d?.kind === 'word' || (d?.kind === 'checklist' && d.use === 'word');

const baseOf = (name) => String(name ?? '').replace(/\.(docx|pdf)$/i, '').toLowerCase();

/**
 * A checklist's Word file and PDF, as one document: the file it prints from
 * carries the name, the date and the handle; `word` and `pdf` keep both.
 */
export function checklistDoc(word, pdf) {
  const src = checklistSource(word, pdf);
  const used = src.use === 'pdf' ? pdf : word;
  const named = word ?? pdf;
  return { kind: 'checklist', name: used.name, dirs: named.dirs ?? [], key: named.name,
    lastModified: used.lastModified, handle: used.handle, word, pdf, ...src };
}

/**
 * The documents a folder holds, from a listing of it.
 *
 * Archive folders are skipped. A checklist kept in "Build Forms" wins over a
 * copy elsewhere (drafting keeps a working copy beside the laser files), and
 * where the same file name turns up twice the newer copy wins.
 *
 * @param {Array<{dirs: string[], name: string, lastModified: number}>} entries
 *        every file under the folder, `dirs` being its folders below it
 */
export function pickDocuments(entries) {
  const live = (entries ?? []).filter((e) => !(e.dirs ?? []).some(isArchiveName));
  const found = live.map((e) => ({ ...e, kind: docKind(e.name) }));
  const isBuildForms = (e) => (e.dirs ?? []).some((d) => /^build\s*forms?$/i.test(d));
  const lists = found.filter((e) => e.kind === 'checklist' || e.kind === 'checklistPdf');
  const inForms = lists.some(isBuildForms) ? lists.filter(isBuildForms) : lists;
  const drawings = found.filter((e) => e.kind === 'drawings');
  const newer = (a, b) => (!a || (b.lastModified ?? 0) > (a.lastModified ?? 0) ? b : a);
  const byName = (a, b) => a.name.localeCompare(b.name, undefined, { numeric: true });

  // One checklist per name, Word and PDF taken together: the newest Word
  // file, and its PDF from the same folder where there is one.
  const groups = new Map();
  for (const e of inForms) {
    const g = groups.get(baseOf(e.name)) ?? [];
    g.push(e);
    groups.set(baseOf(e.name), g);
  }
  const checklists = [...groups.values()].map((g) => {
    const word = g.filter((e) => e.kind === 'checklist').reduce(newer, null);
    const pdfs = g.filter((e) => e.kind === 'checklistPdf');
    const beside = word ? pdfs.filter((p) => (p.dirs ?? []).join('/') === (word.dirs ?? []).join('/')) : pdfs;
    return checklistDoc(word, (beside.length ? beside : pdfs).reduce(newer, null));
  }).sort(byName);

  const sets = new Map();
  for (const e of drawings) sets.set(e.name.toLowerCase(), newer(sets.get(e.name.toLowerCase()), e));
  return [...checklists, ...[...sets.values()].sort(byName)];
}

// ---------------------------------------------------------------------------
// which package a job uses
// ---------------------------------------------------------------------------

/** A one-off: a custom code, or a standard code built as a one-off. */
export const isOneOff = (job) => /CUSTOM/i.test(job?.inventory_id ?? '') || Boolean(job?.is_custom);

/** Firestore cannot have '/' in a document id, and item codes do. */
export function packageKey(scope, job) {
  return scope === SCOPE.job
    ? `job~${job?.prod_no ?? ''}`
    : `item~${String(job?.inventory_id ?? '').replace(/\//g, '__')}`;
}

/**
 * The package a job uses: its own if it has one, else its item code's, else
 * an empty one at the scope it would be kept at - a one-off's own, anything
 * else its code's.
 * @param {Object} packages  key -> {sources: [{kind, path}]}
 */
export function packageFor(job, packages) {
  for (const scope of [SCOPE.job, SCOPE.item]) {
    const p = packages?.[packageKey(scope, job)];
    if (p && !isEmptyPackage(p)) return { ...p, scope, sources: p.sources ?? [] };
  }
  return { scope: isOneOff(job) ? SCOPE.job : SCOPE.item, sources: [] };
}

/**
 * The folders and files a package's documents come from: its own, or - a
 * job's package that has none, kept for a standard item swapped on that job
 * alone - its code's.
 */
export function ownSources(job, packages, scope) {
  const mine = packages?.[packageKey(scope, job)]?.sources ?? [];
  if (mine.length || scope === SCOPE.item) return mine;
  return packages?.[packageKey(SCOPE.item, job)]?.sources ?? [];
}

/** A list of folders and documents with some added, each path once. */
export const withSources = (sources, add) => (add ?? []).reduce(
  (list, s) => (list.some((o) => o.path === s.path) ? list : [...list, s]), [...(sources ?? [])]);

/** The print defaults a package's documents start with: its own, else - a job's - its code's. */
export function skipFor(job, packages, scope) {
  const mine = packages?.[packageKey(scope, job)];
  if (mine?.skip || scope === SCOPE.item) return mine?.skip ?? [];
  return packages?.[packageKey(SCOPE.item, job)]?.skip ?? [];
}

/** The copies a package's checklists start with: its own, else - a job's - its code's. */
export function copiesSaved(job, packages, scope) {
  const mine = packages?.[packageKey(scope, job)];
  if (mine?.copies || scope === SCOPE.item) return mine?.copies ?? [];
  return packages?.[packageKey(SCOPE.item, job)]?.copies ?? [];
}

/** A package with nothing left in it is removed rather than kept. */
export const isEmptyPackage = (p) => !p?.sources?.length && !Object.keys(p?.standard ?? {}).length
  && !p?.skip?.length && !p?.copies?.length && !p?.plinthModel;

const contents = (v) => {
  if (Array.isArray(v)) return v.map(contents);
  if (!v || typeof v !== 'object') return v;
  return Object.fromEntries(Object.keys(v).sort().filter((k) => k !== 'updatedAt' && k !== 'updatedBy').map((k) => [k, contents(v[k])]));
};

/** Do two copies - of every package, or of one - hold the same? When each was written, and by whom, aside. */
export const samePackages = (a, b) => JSON.stringify(contents(a)) === JSON.stringify(contents(b));

// ---------------------------------------------------------------------------
// standard items
//
// Folders and documents that many products share - a lock mechanism, a power
// pack frame - kept once, in a library, by name and by group. A category of
// the board takes one item per group by default (every cylinder lifter gets
// the standard lock), and a product or a job can swap it for another in the
// same group (a bigger lock for a heavier lift) or leave the group out. The
// library is one document beside the packages, `packages/library`.
// ---------------------------------------------------------------------------

export const LIBRARY_KEY = 'library';
export const NONE = 'none';

/** The library as the app holds it: items, and each category's defaults. */
export function normaliseLibrary(d) {
  const items = (Array.isArray(d?.items) ? d.items : [])
    .filter((i) => i?.id && i.path && i.group && i.name)
    .map((i) => ({ id: String(i.id), name: String(i.name), group: String(i.group), kind: i.kind === 'file' ? 'file' : 'folder', path: String(i.path) }));
  const ids = new Set(items.map((i) => i.id));
  const categories = {};
  for (const [cat, groups] of Object.entries(d?.categories ?? {})) {
    const kept = Object.fromEntries(Object.entries(groups ?? {}).filter(([, id]) => ids.has(id)));
    if (Object.keys(kept).length) categories[cat] = kept;
  }
  return { ...(d ?? {}), items, categories };
}

export const newItemId = (now = Date.now()) => `s${now.toString(36)}${Math.random().toString(36).slice(2, 6)}`;
export const groupsOf = (library) => [...new Set((library?.items ?? []).map((i) => i.group))]
  .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));

/**
 * The standard items of a package, a row per group: the package's own choice
 * where it made one, else what it inherits - a job's, its code's choice; then
 * either, its category's default. A choice naming an item no longer in the
 * library counts as no choice.
 * @returns {Array<{group, id: string|null, own: string|undefined, inherited: string|null}>}
 *   `id` the item that goes in (null: none), `own` the package's choice (an
 *   id, or NONE to leave the group out), `inherited` what it would be without
 */
export function standardFor(job, packages, library, scope = SCOPE.job) {
  const known = new Set((library?.items ?? []).map((i) => i.id));
  const real = (id) => (id === NONE || known.has(id) ? id : undefined);
  const cat = library?.categories?.[job?.category] ?? {};
  const item = packages?.[packageKey(SCOPE.item, job)]?.standard ?? {};
  const own = scope === SCOPE.job ? packages?.[packageKey(SCOPE.job, job)]?.standard ?? {} : item;
  const above = scope === SCOPE.job ? [item, cat] : [cat];
  const groups = new Set([cat, item, own].flatMap((m) => Object.keys(m).filter((g) => real(m[g]) !== undefined)));
  return [...groups].map((group) => {
    const mine = real(own[group]);
    const inherited = above.map((m) => real(m[group])).find((id) => id !== undefined) ?? NONE;
    const id = mine ?? inherited;
    return { group, id: id === NONE ? null : id, own: mine, inherited: inherited === NONE ? null : inherited };
  }).sort((a, b) => a.group.localeCompare(b.group, undefined, { numeric: true }));
}

/** A package's standard choices with one changed: `value` an item id, NONE, or '' to inherit. */
export function withChoice(standard, group, value) {
  const next = { ...(standard ?? {}) };
  if (value) next[group] = value; else delete next[group];
  return next;
}

/** The standard items chosen, as sources, after the package's own; each path once. */
export function withStandardSources(own, rows, library) {
  const items = new Map((library?.items ?? []).map((i) => [i.id, i]));
  const out = [...(own ?? [])];
  for (const r of rows ?? []) {
    const it = items.get(r.id);
    if (it && !out.some((o) => o.path === it.path)) out.push({ kind: it.kind, path: it.path, standard: it.id });
  }
  return out;
}

/** The library with an item added (or replaced, by id). */
export const withItem = (library, item) => normaliseLibrary({
  ...library, items: [...(library?.items ?? []).filter((i) => i.id !== item.id), item],
});

/** The library without an item, and without any category default that named it. */
export const withoutItem = (library, id) => normaliseLibrary({
  ...library, items: (library?.items ?? []).filter((i) => i.id !== id),
});

/** Where a standard item is used by choice: how many packages name it, and the categories whose default it is. */
export function usesOf(id, packages, library) {
  return {
    packages: Object.values(packages ?? {}).filter((p) => Object.values(p?.standard ?? {}).includes(id)).length,
    categories: Object.entries(library?.categories ?? {}).filter(([, groups]) => Object.values(groups ?? {}).includes(id)).map(([c]) => c),
  };
}

/** The library with a category's default for a group set, or cleared (null). */
export function withCategoryDefault(library, category, group, id) {
  const categories = { ...(library?.categories ?? {}) };
  const groups = { ...(categories[category] ?? {}) };
  if (id) groups[group] = id; else delete groups[group];
  categories[category] = groups;
  return normaliseLibrary({ ...library, categories });
}

// ---------------------------------------------------------------------------
// suggestions
// ---------------------------------------------------------------------------

// Words that say what the product is rather than which boat it is for.
const GENERIC = new Set(('stella lifter lifters custom single double arm stepped davit davits '
  + 'launcher launch tender system hydraulic garage door doors ladder boarding folding chair '
  + 'helm seat box plinth power pack powerpack rotary cylinder and the for with used by stock '
  + 'manual luff slew extension stage').split(' '));

export const nameTokens = (s) => String(s ?? '').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);

/**
 * A product's family: the item code prefix the board's categories are read
 * by (rules.js), a one-off's with its custom marker dropped - SDC for a
 * davit, SL for a cylinder lifter, SWD for a watertight door. Null for a code
 * no rule knows. The board's reading, not the parts page's (parts.js
 * familyOf): a land-based watermaker, STLB, is a water product here.
 */
export function productFamily(code) {
  const c = String(code ?? '').trim().toUpperCase();
  const rule = CATEGORY_RULES.find(([prefix]) => c.startsWith(prefix));
  return rule ? rule[0].replace(/CUSTOM$/, '') : null;
}

/**
 * Where to look for a job's folders: beside the folders other packages of
 * its own product line use. The product line is the top folder below
 * Stella Systems that its family's packages keep their folders in ("Stella
 * Davits and Cranes"), so a davit is never offered a cylinder lifter's
 * vessel folder, and a garage door and a watertight door share the doors'.
 * A family with no package yet has nowhere to look.
 * @param {Object} packages  key -> package
 * @returns {string[]}  folder paths, whose folders are the candidates
 */
export function suggestionBases(job, packages) {
  const family = productFamily(job?.inventory_id);
  if (!family) return [];
  const folders = Object.values(packages ?? {}).flatMap((p) => (p?.sources ?? [])
    .filter((s) => s.kind === 'folder' && splitPath(s.path).length > 1)
    .map((s) => ({ path: s.path, family: productFamily(p.inventoryId) })));
  const lines = new Set(folders.filter((f) => f.family === family).map((f) => splitPath(f.path)[0]));
  return [...new Set(folders.filter((f) => lines.has(splitPath(f.path)[0])).map((f) => parentPath(f.path)))];
}

/** The words of a job that could name its folder: a vessel code, a boat name. */
export function matchTokens(job) {
  const words = [...nameTokens(job?.label), ...nameTokens(job?.description)];
  return [...new Set(words.filter((w) => !GENERIC.has(w) && !/^\d+$/.test(w)
    && (w.length >= 4 || /\d/.test(w))))];
}

/**
 * Folders that look like this job's, from folders beside ones already used
 * in packages: a vessel folder is suggested from the folder its neighbours
 * were dropped from. A word common to several folders (a builder's name)
 * says nothing about which one, so only a word found in at most two counts.
 * Between folders that match as well, the one sharing more of the job's
 * plain words goes first ("350kg Single Stage" for a single stage davit,
 * before "350kg Fixed Boom"), then the plainest.
 *
 * @param {Array<{name: string, path: string}>} candidates
 * @returns {Array<{name, path, hits: string[]}>} best first, at most five
 */
export function suggestFolders(job, candidates, { exclude = [] } = {}) {
  const tokens = matchTokens(job);
  if (!tokens.length || !candidates?.length) return [];
  const plain = new Set([...nameTokens(job?.label), ...nameTokens(job?.description)]);
  const sets = candidates.map((c) => new Set(nameTokens(c.name)));
  const spread = new Map(tokens.map((t) => [t, sets.filter((s) => s.has(t)).length]));
  // Equal matches go plainest first: a folder named just "Zulu" before
  // "Yankee - Zulu Marine".
  return candidates
    .map((c, i) => {
      const hits = tokens.filter((t) => sets[i].has(t) && spread.get(t) <= 2);
      const shared = [...sets[i]].filter((w) => plain.has(w)).length;
      return { ...c, hits, score: hits.reduce((n, t) => n + 1 / spread.get(t), 0), shared, words: sets[i].size };
    })
    .filter((c) => c.score > 0 && !exclude.includes(c.path))
    .sort((a, b) => b.score - a.score || b.shared - a.shared || a.words - b.words || a.name.localeCompare(b.name))
    .slice(0, 5)
    .map(({ score, shared, words, ...c }) => c);
}

// ---------------------------------------------------------------------------
// the fill
//
// Every laser checklist carries the same box: a borderless table in a text
// box, "Production Number: ____" over a centred "Due Date: __/__/____". It is
// in the file twice, as a drawing and as the older fallback copy, and both
// are filled. Each line is rebuilt so its label ends on one right-aligned tab
// stop - the colons line up whatever is written after them - then a tab to
// where the value starts, the value underlined, and an underlined tab that
// runs the line on to an end both lines share.
//
// A checklist the same for every lifter has a line of its own under its
// title, "Lifter: ____", for the job's name. It is filled where it stands,
// its blanks giving way to the value, underlined. No laser checklist has the
// word (checked across drafting's).
//
// The stops are measured for the template's 14pt Calibri bold and scale with
// the label's size: "Production Number:" is 2377 twips wide at 14pt.
// ---------------------------------------------------------------------------

const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
export const FILL_LINES = [['Production Number:', 'prodNo'], ['Due Date:', 'due'], ['Lifter:', 'lifter', { own: true }]];
export const FILL_STOPS = { colon: 2430, value: 2560, end: 4300, atSize: 28 };

/** What a job's checklists are filled with: its production number, its due date, and the lifter as the board names the job. */
export const fillValues = (job) => ({ prodNo: job?.prod_no ?? '', due: job?.due_display ?? '', lifter: job?.label ?? '' });

// Schema order inside w:pPr and w:rPr: a child has to go before the first of
// these that is present.
const AFTER_TABS = ['suppressAutoHyphens', 'kinsoku', 'wordWrap', 'overflowPunct', 'topLinePunct',
  'autoSpaceDE', 'autoSpaceDN', 'bidi', 'adjustRightInd', 'snapToGrid', 'spacing', 'ind',
  'contextualSpacing', 'mirrorIndents', 'suppressOverlap', 'jc', 'textDirection', 'textAlignment',
  'textboxTightWrap', 'outlineLvl', 'divId', 'cnfStyle', 'rPr', 'sectPr', 'pPrChange'];
const AFTER_JC = ['textDirection', 'textAlignment', 'textboxTightWrap', 'outlineLvl', 'divId',
  'cnfStyle', 'rPr', 'sectPr', 'pPrChange'];
const AFTER_U = ['effect', 'bdr', 'shd', 'fitText', 'vertAlign', 'rtl', 'cs', 'em', 'lang',
  'eastAsianLayout', 'specVanish', 'oMath'];

const kids = (node, local) => [...node.childNodes].filter((n) => n.nodeType === 1 && n.namespaceURI === W
  && (!local || n.localName === local));
const textOf = (node) => [...node.getElementsByTagNameNS(W, 't')].map((t) => t.textContent).join('');

function insertInOrder(parent, child, before) {
  const next = kids(parent).find((n) => before.includes(n.localName));
  parent.insertBefore(child, next ?? null);
}

/**
 * Tab stops each paragraph style sets, following basedOn, so a filled line
 * can clear them: the template's Header style has stops of its own that
 * would otherwise catch the value's tab.
 * @returns {Object<string, number[]>} style id -> positions
 */
export function styleTabsFrom(stylesXml) {
  if (!stylesXml) return {};
  const doc = new DOMParser().parseFromString(stylesXml, 'application/xml');
  const styles = new Map();
  for (const s of doc.getElementsByTagNameNS(W, 'style')) {
    const id = s.getAttributeNS(W, 'styleId');
    const ppr = kids(s, 'pPr')[0];
    const tabs = ppr ? kids(ppr, 'tabs')[0] : null;
    const own = tabs ? kids(tabs, 'tab')
      .filter((t) => t.getAttributeNS(W, 'val') !== 'clear')
      .map((t) => Number(t.getAttributeNS(W, 'pos'))) : [];
    styles.set(id, { own, basedOn: kids(s, 'basedOn')[0]?.getAttributeNS(W, 'val') ?? null });
  }
  const out = {};
  for (const id of styles.keys()) {
    const seen = new Set(); const all = [];
    for (let cur = id; cur && styles.has(cur) && !seen.has(cur); cur = styles.get(cur).basedOn) {
      seen.add(cur); all.push(...styles.get(cur).own);
    }
    if (all.length) out[id] = [...new Set(all)].sort((a, b) => a - b);
  }
  return out;
}

/**
 * Fill the production number and due date in a checklist's document.xml.
 * @param {string} xml   word/document.xml
 * @param {{prodNo: string, due: string, lifter?: string}} values
 * @param {{styleTabs?: Object<string, number[]>}} [opts]
 * @returns {{xml: string, filled: number}}  `filled` counts lines rebuilt;
 *          a checklist with the box gives 4 (two lines, two copies)
 */
export function fillChecklistXml(xml, values, { styleTabs = {} } = {}) {
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  if (doc.getElementsByTagName('parsererror').length) throw new Error('The checklist could not be read.');
  let filled = 0;
  const boxed = FILL_LINES.filter(([, , how]) => !how?.own);
  for (const box of [...doc.getElementsByTagNameNS(W, 'txbxContent')]) {
    for (const p of [...box.getElementsByTagNameNS(W, 'p')]) {
      const text = textOf(p).trim();
      const line = boxed.find(([label]) => text.startsWith(label));
      if (!line) continue;
      rebuildLine(doc, p, line[0], String(values?.[line[1]] ?? ''), styleTabs);
      filled++;
    }
  }
  const own = FILL_LINES.filter(([, , how]) => how?.own);
  for (const p of [...doc.getElementsByTagNameNS(W, 'p')]) {
    const text = textOf(p).trim();
    const line = own.find(([label]) => text.startsWith(label));
    if (!line) continue;
    fillInPlace(doc, p, String(values?.[line[1]] ?? ''));
    filled++;
  }
  if (!filled) return { xml, filled };
  let out = new XMLSerializer().serializeToString(doc);
  const decl = /^<\?xml[^>]*\?>/.exec(xml);
  if (decl && !out.startsWith('<?xml')) out = `${decl[0]}\r\n${out}`;
  return { xml: out, filled };
}

function rebuildLine(doc, p, label, value, styleTabs) {
  const mk = (local, attrs = {}) => {
    const n = doc.createElementNS(W, `w:${local}`);
    for (const [k, v] of Object.entries(attrs)) n.setAttributeNS(W, `w:${k}`, v);
    return n;
  };
  const runs = [...p.getElementsByTagNameNS(W, 'r')];
  const labelRun = runs.find((r) => textOf(r).trim().length && label.startsWith(textOf(r).trim().slice(0, 4)))
    ?? runs[0];
  const after = runs.slice(runs.indexOf(labelRun) + 1);
  const rpr = (r) => (r ? kids(r, 'rPr')[0] : null);
  const labelRpr = rpr(labelRun)?.cloneNode(true) ?? mk('rPr');
  const blankRpr = rpr(after.find((r) => textOf(r).includes('_')) ?? after.find((r) => textOf(r).trim()))
    ?.cloneNode(true) ?? labelRpr.cloneNode(true);
  for (const n of kids(blankRpr, 'b').concat(kids(blankRpr, 'bCs'))) n.remove();
  const valueRpr = blankRpr.cloneNode(true);
  for (const n of kids(valueRpr, 'u')) n.remove();
  insertInOrder(valueRpr, mk('u', { val: 'single' }), AFTER_U);

  // Stops scale with the label's size; the template's is 14pt (28 half-points).
  const size = Number(kids(labelRpr, 'sz')[0]?.getAttributeNS(W, 'val')) || FILL_STOPS.atSize;
  const at = (twips) => String(Math.round((twips * size) / FILL_STOPS.atSize));

  let ppr = kids(p, 'pPr')[0];
  if (!ppr) { ppr = mk('pPr'); p.insertBefore(ppr, p.firstChild); }
  for (const n of [...kids(ppr, 'tabs'), ...kids(ppr, 'jc')]) n.remove();
  const tabs = mk('tabs');
  const style = kids(ppr, 'pStyle')[0]?.getAttributeNS(W, 'val');
  for (const pos of styleTabs[style] ?? []) tabs.append(mk('tab', { val: 'clear', pos: String(pos) }));
  tabs.append(mk('tab', { val: 'right', pos: at(FILL_STOPS.colon) }));
  tabs.append(mk('tab', { val: 'left', pos: at(FILL_STOPS.value) }));
  tabs.append(mk('tab', { val: 'right', pos: at(FILL_STOPS.end) }));
  insertInOrder(ppr, tabs, AFTER_TABS);
  insertInOrder(ppr, mk('jc', { val: 'left' }), AFTER_JC);

  for (const n of [...p.childNodes]) if (n !== ppr) n.remove();
  const run = (r, content) => {
    const n = mk('r');
    n.append(r.cloneNode(true));
    if (content === '\t') n.append(mk('tab'));
    else { const t = mk('t'); t.textContent = content; n.append(t); }
    p.append(n);
  };
  run(labelRpr, '\t');
  run(labelRpr, label);
  run(blankRpr, '\t');
  run(valueRpr, value);
  run(valueRpr, '\t');
}

/**
 * A line of its own filled where it stands: its blanks give way to the value,
 * underlined, in the blanks' own size; the label and the line's alignment
 * are left as they are.
 */
function fillInPlace(doc, p, value) {
  const runs = [...p.getElementsByTagNameNS(W, 'r')].filter((r) => textOf(r).includes('_'));
  if (!runs.length) return;
  const first = runs[0];
  const rpr = kids(first, 'rPr')[0]?.cloneNode(true) ?? doc.createElementNS(W, 'w:rPr');
  for (const n of [...kids(rpr, 'b'), ...kids(rpr, 'bCs'), ...kids(rpr, 'u')]) n.remove();
  const u = doc.createElementNS(W, 'w:u');
  u.setAttributeNS(W, 'w:val', 'single');
  insertInOrder(rpr, u, AFTER_U);
  const r = doc.createElementNS(W, 'w:r');
  const t = doc.createElementNS(W, 'w:t');
  t.setAttribute('xml:space', 'preserve');
  t.textContent = value;
  r.append(rpr, t);
  first.parentNode.insertBefore(r, first);
  // The blanks go; anything else written in the same runs stays.
  for (const run of runs) {
    for (const n of run.getElementsByTagNameNS(W, 't')) n.textContent = n.textContent.replace(/_+/g, '');
    if (!textOf(run).trim()) run.remove();
  }
}

/** "P00000 - SL-...-LaserChecklist.docx": the job's number in front. */
export const filledName = (prodNo, name) => `${prodNo} - ${name}`;

/**
 * Where a checklist PDF takes the production number and due date, from one
 * page's text in PDF units, y up: [{str, x, y, w, size}].
 *
 * Each label is found at the start of its line - spaces ignored, since a PDF
 * may keep them as text or leave them as gaps - and ends where its colon
 * does. The blanks after it are covered; both values start together just
 * past the further colon (the template's two colons sit within a point or two
 * of each other) and are underlined to an end both share, as the Word fill.
 * Null when the page has neither label.
 *
 * @returns {null | {size, valueX, endX, lines: [{key, baseline, cover: [x0, y0, x1, y1]}]}}
 */
export function stampPlan(items) {
  const rows = [];
  for (const it of items ?? []) {
    if (!it?.str) continue;
    let row = rows.find((r) => Math.abs(r.y - it.y) < 1.5);
    if (!row) { row = { y: it.y, items: [] }; rows.push(row); }
    row.items.push(it);
  }
  const found = [];
  for (const [label, key, how] of FILL_LINES) {
    const want = label.replace(/\s+/g, '');
    for (const row of rows) {
      const its = [...row.items].sort((a, b) => a.x - b.x);
      if (!its.map((i) => i.str).join('').replace(/\s+/g, '').startsWith(want)) continue;
      // Walk to the colon, counting characters that are not spaces.
      let left = want.length;
      let end = null;
      let size = null;
      for (const it of its) {
        const chars = [...it.str];
        for (let i = 0; i < chars.length && end === null; i++) {
          if (/\s/.test(chars[i])) continue;
          if (--left === 0) { end = it.x + (it.w * (i + 1)) / chars.length; size = it.size; }
        }
        if (end !== null) break;
      }
      if (end === null) continue;
      const blanksEnd = Math.max(end, ...its.filter((i) => i.x + i.w > end + 0.5).map((i) => i.x + i.w));
      found.push({ key, own: Boolean(how?.own), baseline: row.y, end, blanksEnd, size });
      break;
    }
  }
  if (!found.length) return null;
  // The box's lines share where their values start and end; a line of its
  // own (the lifter's, under a title) has its own, past its own colon and on
  // to the end of its blanks.
  const place = (lines, own) => {
    const size = Math.max(...lines.map((f) => f.size || 0)) || 12;
    const valueX = Math.max(...lines.map((f) => f.end)) + size * 0.45;
    const endX = Math.max(valueX + size * 6.2, ...(own ? lines.map((f) => f.blanksEnd) : []));
    return { size, valueX, endX };
  };
  const boxed = found.filter((f) => !f.own);
  const main = place(boxed.length ? boxed : found.filter((f) => f.own), !boxed.length);
  const line = (f, at) => ({
    key: f.key, baseline: f.baseline,
    cover: [f.end + at.size * 0.04, f.baseline - at.size * 0.3, Math.max(f.blanksEnd, at.endX) + at.size * 0.1, f.baseline + at.size * 0.95],
  });
  return {
    ...main,
    lines: found.map((f) => {
      if (!f.own || !boxed.length) return line(f, main);
      const at = place([f], true);
      return { ...line(f, at), ...at };
    }),
  };
}

// The thinnest line a checklist PDF prints with, in points: about an eighth
// of a millimetre, chosen from a test print beside the same checklist
// printed from Word. Drafting's pictures are WMF files, and Word writes their
// lines into the PDF about a hundredth of a point wide, far finer than any
// printer's dot. A line that fine prints as whatever the program printing it
// makes of it, and the browser's print makes the finest of them.
export const MIN_LINE_PT = 0.35;

const PDF_SPACE = new Set([0, 9, 10, 12, 13, 32]);
const PDF_DELIM = '()<>[]{}/%';
const PDF_NUMBER = /^[+-]?([0-9]+[.]?[0-9]*|[.][0-9]+)$/;
const STROKES = new Set(['S', 's', 'B', 'B*', 'b', 'b*']);
const PAINTS = new Set([...STROKES, 'f', 'F', 'f*', 'n']);

/** A number as a PDF writes one: plain digits, never an exponent. */
function pdfNumber(x) {
  if (!Number.isFinite(x)) return '0';
  const places = Math.min(12, Math.max(3, 3 - Math.floor(Math.log10(Math.abs(x) || 1))));
  const s = x.toFixed(places);
  return s.includes('.') ? s.replace(/[.]?0+$/, '') : s;
}

/**
 * One PDF content stream with every line it strokes thinner than `min`
 * points drawn at `min` instead: the width set just before the line and put
 * back just after it, so nothing else on the page changes.
 *
 * A line's width on paper is its `w` times the scale it is drawn at, which
 * `cm` and the stream's start set; `scale` and `lw` are those where the
 * stream starts (a picture inherits them from the page that draws it). The
 * pictures the stream draws come back in `forms`, with the scale and width
 * each is drawn at, for the caller to look up and widen in turn.
 *
 * @param {string} text  the stream's bytes, one character per byte
 * @param {{scale?: number, lw?: number, min?: number, gs?: Object<string, number>}} [opts]
 *        `gs`: the line width each graphics state sets, by name, where one does
 * @returns {{text: string, widened: number, forms: Array<{name: string, scale: number, lw: number}>}}
 */
export function widenThinLines(text, { scale = 1, lw = 1, min = MIN_LINE_PT, gs = {} } = {}) {
  const src = String(text ?? '');
  const n = src.length;
  const stack = [];
  let st = { scale, lw };
  const inserts = [];
  const forms = [];
  let operands = [];
  let pathStart = -1;
  let widened = 0;
  const regular = (c) => !PDF_SPACE.has(c.charCodeAt(0)) && !PDF_DELIM.includes(c);
  const nums = () => operands.map((o) => o.v);

  let i = 0;
  while (i < n) {
    const c = src[i];
    if (PDF_SPACE.has(src.charCodeAt(i))) { i++; continue; }
    if (c === '%') { while (i < n && src[i] !== String.fromCharCode(10) && src[i] !== String.fromCharCode(13)) i++; continue; }
    const start = i;
    if (c === '(') {
      // A string, which may hold brackets of its own and escaped ones.
      let depth = 0;
      for (; i < n; i++) {
        if (src.charCodeAt(i) === 92) { i++; continue; }
        if (src[i] === '(') depth++;
        else if (src[i] === ')' && --depth === 0) { i++; break; }
      }
      operands.push({ start, v: null });
      continue;
    }
    if (c === '<' && src[i + 1] !== '<') {
      const close = src.indexOf('>', i);
      i = close < 0 ? n : close + 1;
      operands.push({ start, v: null });
      continue;
    }
    if (PDF_DELIM.includes(c) && c !== '/') {
      i += (c === '<' || c === '>') && src[i + 1] === c ? 2 : 1;
      operands.push({ start, v: null });
      continue;
    }
    if (c === '/') {
      i++;
      while (i < n && regular(src[i])) i++;
      operands.push({ start, v: src.slice(start, i) });
      continue;
    }
    while (i < n && regular(src[i])) i++;
    const tok = src.slice(start, i);
    if (PDF_NUMBER.test(tok)) { operands.push({ start, v: Number(tok) }); continue; }
    if (tok === 'true' || tok === 'false' || tok === 'null') { operands.push({ start, v: null }); continue; }

    // An operator, and what it means for the lines.
    const first = operands.length ? operands[0].start : start;
    if (tok === 'q') stack.push({ ...st });
    else if (tok === 'Q') st = stack.pop() ?? st;
    else if (tok === 'cm') {
      const [a, b, cc, d] = nums();
      if ([a, b, cc, d].every(Number.isFinite)) st.scale *= Math.sqrt(Math.abs(a * d - b * cc));
    } else if (tok === 'w') {
      const [width] = nums();
      if (Number.isFinite(width)) st.lw = width;
    } else if (tok === 'gs') {
      const name = String(operands[0]?.v ?? '').slice(1);
      if (Number.isFinite(gs[name])) st.lw = gs[name];
    } else if (tok === 'm' || tok === 're') {
      if (pathStart < 0) pathStart = first;
    } else if (PAINTS.has(tok)) {
      if (STROKES.has(tok) && pathStart >= 0 && st.scale > 0 && st.lw * st.scale < min) {
        inserts.push([pathStart, `${pdfNumber(min / st.scale)} w `], [i, ` ${pdfNumber(st.lw)} w`]);
        widened++;
      }
      pathStart = -1;
    } else if (tok === 'Do') {
      const name = operands[0]?.v;
      if (typeof name === 'string' && name.startsWith('/')) {
        forms.push({
          name: name.slice(1).replace(/#([0-9a-fA-F]{2})/g, (m, h) => String.fromCharCode(parseInt(h, 16))),
          scale: st.scale, lw: st.lw,
        });
      }
    } else if (tok === 'ID') {
      // An image's own bytes follow, up to an "EI" on its own.
      i++;
      while (i < n && !(src[i] === 'E' && src[i + 1] === 'I' && PDF_SPACE.has(src.charCodeAt(i - 1))
        && (i + 2 >= n || PDF_SPACE.has(src.charCodeAt(i + 2))))) i++;
      i = Math.min(n, i + 2);
    }
    operands = [];
  }

  if (!inserts.length) return { text: src, widened, forms };
  let out = '';
  let at = 0;
  for (const [pos, add] of inserts.sort((a, b) => a[0] - b[0])) {
    out += src.slice(at, pos) + add;
    at = pos;
  }
  return { text: out + src.slice(at), widened, forms };
}

// ---------------------------------------------------------------------------
// print defaults
//
// Plenty of products keep laminated drawings on the floor, so their sets need
// not print with every job. A package remembers which documents start
// unticked: `skip`, each with the file's date when it was set aside. A file
// changed since then starts ticked again - a laminated copy of an old
// revision is the thing to replace.
// ---------------------------------------------------------------------------

/** Slack for file dates that round differently on the way back from disk. */
const SAME_FILE_MS = 2000;

/** Does a document start ticked? */
export function printsByDefault(path, lastModified, skip) {
  const s = (skip ?? []).find((x) => x.path === path);
  return !s || (lastModified ?? 0) > (s.modified ?? 0) + SAME_FILE_MS;
}

// A checklist can come plain and for a batch: "-x5" in its name
// ("...-x5-LaserChecklist") is the number it is laser cut for, the plain one
// being for one. A job prints the one its quantity calls for, not all of them.
const BATCH_RE = /(?:^|[-_\s])x(\d+)(?=[-_\s.]|$)/i;

/** The number a checklist is for: its "-x5", or 1. */
export const batchOf = (name) => Number(BATCH_RE.exec(String(name ?? ''))?.[1] ?? 1);

/**
 * Which of a checklist's batches a job starts with ticked: where a checklist
 * comes in more than one, the one for the largest batch the job's quantity
 * fills, else the smallest there is; the others start unticked. The quantity
 * decides over a print default saved for any of them.
 * @param {Array<{path: string, name: string, key?: string, kind: string}>} docs
 * @param {number} qty  the job's quantity
 * @returns {Map<string, boolean>}  path -> starts ticked, for those checklists only
 */
export function batchTicks(docs, qty) {
  const n = Math.max(1, Number(qty) || 1);
  const families = new Map();
  for (const d of docs ?? []) {
    if (d.kind !== 'checklist') continue;
    const name = d.key ?? d.name;
    const family = baseOf(String(name).replace(BATCH_RE, ''));
    families.set(family, [...(families.get(family) ?? []), { path: d.path, size: batchOf(name) }]);
  }
  const out = new Map();
  for (const list of families.values()) {
    const sizes = [...new Set(list.map((d) => d.size))];
    if (sizes.length < 2) continue;
    const fit = sizes.filter((b) => b <= n);
    const pick = fit.length ? Math.max(...fit) : Math.min(...sizes);
    for (const d of list) out.set(d.path, d.size === pick);
  }
  return out;
}

/** The documents left unticked, as a package's `skip`. */
export const skipFrom = (docs) => (docs ?? [])
  .filter((d) => !d.checked)
  .map((d) => ({ path: d.path, modified: d.lastModified ?? 0 }));

// ---------------------------------------------------------------------------
// copies
//
// A part checklist goes in each box for delivery, and a Riv checklist goes
// with each unit too, so each prints once per unit of the job; any other
// checklist once. A package can keep another number for a checklist:
// `copies`, each `{path, unit: true}` - one per unit - or `{path, n}`.
// ---------------------------------------------------------------------------

const PER_UNIT_RE = /(?:parts?|riv)[\s_-]*check\s*-?\s*list/i;

/** The most copies of one checklist a print takes. */
export const COPIES_MAX = 999;

/** Does a checklist of this name print once per unit of the job? */
export const perUnitByName = (name) => PER_UNIT_RE.test(String(name ?? ''));

/** A job's units: its quantity, one at least. */
export const unitsOf = (qty) => Math.max(1, Math.floor(Number(qty)) || 1);

/** Does a document print in copies? A checklist printed from its PDF does. */
export const hasCopies = (d) => d?.kind === 'checklist' && printsAsPdf(d);

/** A number of copies as typed: a whole number from 1, else null. */
export function copiesCount(typed) {
  const s = String(typed ?? '').trim();
  const n = /^\d+$/.test(s) ? Number(s) : 0;
  return n >= 1 && n <= COPIES_MAX ? n : null;
}

/**
 * How many copies of a checklist a job starts with: the number the package
 * keeps for it, else one per unit for a part or Riv checklist, else one.
 * @param {{name: string, path: string}} d
 * @param {number} qty  the job's quantity
 * @param {Array<{path: string, unit?: boolean, n?: number}>} saved  the package's `copies`
 */
export function copiesFor(d, qty, saved) {
  const s = (saved ?? []).find((x) => x.path === d.path);
  if (s) return s.unit ? unitsOf(qty) : (copiesCount(s.n) ?? 1);
  return perUnitByName(d.name) ? unitsOf(qty) : 1;
}

/**
 * The copies a package keeps, from the checklists as they stand. A number
 * changed on a ticked checklist is kept one per unit where it is the job's
 * quantity, else as it is; one left as it started keeps what was kept for
 * it; one the rule gives anyway is not kept.
 * @param {Array<{path: string, name: string, checked: boolean, copies: string|number, defaultCopies: number}>} docs
 * @param {number} qty
 * @param {Array<{path: string, unit?: boolean, n?: number}>} saved  what the package keeps now
 */
export function copiesFrom(docs, qty, saved) {
  const units = unitsOf(qty);
  const out = [];
  for (const d of (docs ?? []).filter(hasCopies)) {
    const n = copiesCount(d.copies);
    const was = (saved ?? []).find((s) => s.path === d.path);
    const now = !d.checked || n === null || n === d.defaultCopies ? was
      : units > 1 && n === units ? { path: d.path, unit: true } : { path: d.path, n };
    if (!now || (perUnitByName(d.name) ? now.unit : !now.unit && now.n === 1)) continue;
    out.push(now.unit ? { path: d.path, unit: true } : { path: d.path, n: now.n });
  }
  return out;
}
