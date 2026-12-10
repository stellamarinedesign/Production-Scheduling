// adapters/package-files.js — the bytes of a production package.
//
// A checklist is a .docx, which is a zip; the fill rewrites one file inside
// it (packages.js decides what) and leaves every other part as it was. The
// drawing sets are PDFs, merged into one so a package is one print dialog.
//
// JSZip and pdf-lib are fetched the first time a package is printed, like
// ExcelJS on the parts page, and never on a PC that is only reading the board.

import { fillChecklistXml, styleTabsFrom, stampPlan, widenThinLines } from '../packages.js';

// Pinned: a silent major-version change here would change the files written.
// Kept in this repository (vendor/), copied unchanged from npm's own packages
// with their licences: a script loaded from another site would run where it
// could read every Stella app's saved sign-in on the device (Pete, 27 Nov
// 2026). Each folder names its version and carries no ?v=.
const kept = (path) => new URL(`../../vendor/${path}`, import.meta.url).href;
const JSZIP_URL = kept('jszip-3.10.1/jszip.min.js');
const PDFLIB_URL = kept('pdf-lib-1.17.1/pdf-lib.min.js');
// pdf.js reads a checklist PDF's text to find the box. pdf-lib writes but
// cannot read text.
const PDFJS_URL = kept('pdfjs-dist-4.10.38/pdf.min.mjs');
const PDFJS_WORKER_URL = kept('pdfjs-dist-4.10.38/pdf.worker.min.mjs');

const loading = {};

/** A reader that did not load: no document's fault, and said as that. */
const notLoaded = (what) => Object.assign(new Error(`The ${what} did not load`),
  { library: true, words: `the ${what} did not load. Check the connection and retry.` });

/** A UMD bundle, loaded on first use: a script tag rather than an import. */
function umd(url, global, what) {
  if (window[global]) return Promise.resolve(window[global]);
  loading[url] ??= new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = url;
    s.async = true;
    s.onload = () => (window[global] ? resolve(window[global]) : reject(notLoaded(what)));
    s.onerror = () => {
      delete loading[url];
      reject(notLoaded(what));
    };
    document.head.append(s);
  });
  return loading[url];
}

export const jszip = () => umd(JSZIP_URL, 'JSZip', 'Word document reader');
export const pdflib = () => umd(PDFLIB_URL, 'PDFLib', 'PDF merger');

let pdfjsLoading = null;

/** pdf.js, an ES module, loaded on first use; its worker is beside it in vendor/. */
export function pdfjs() {
  pdfjsLoading ??= import(PDFJS_URL)
    .then((m) => { m.GlobalWorkerOptions.workerSrc = PDFJS_WORKER_URL; return m; })
    .catch(() => {
      pdfjsLoading = null;
      throw notLoaded('PDF reader');
    });
  return pdfjsLoading;
}

// One pdf.js worker for the visit, started by the first PDF read and kept.
// Left to itself pdf.js starts a worker for every document and fetches its
// script again once the browser's copy is stale (ten minutes on the live
// site): with the connection gone, every checklist then failed to stamp,
// "Could not be read", while the drawings, which need no reading, printed.
// The worker is started here and handed to pdf.js, not started by pdf.js:
// one that pdf.js could not start makes it read every PDF on the page
// itself from then on, through a script it remembers failing to load, so
// nothing was read again until the page was refreshed. One that fails here
// is only not kept, and the next read starts another.
let visitWorker = null;

/** How long the worker may take to start, or one PDF to read, before it is taken to be stuck. */
const PDF_WITHIN_AT_FIRST = 60000;
let PDF_WITHIN = PDF_WITHIN_AT_FIRST;

/** Tests: a shorter limit; null puts the usual one back. */
export const _pdfLimit = (ms) => { PDF_WITHIN = ms ?? PDF_WITHIN_AT_FIRST; };

/** Tests: the worker kept for the visit, if one is, as `{ended}`; and ending it, as one stuck would be. */
export const _pdfWorker = () => visitWorker;
export const _endPdfWorker = () => { if (visitWorker) endWorker(visitWorker); };

let workerUrl = PDFJS_WORKER_URL;

/** Tests: the worker's script from elsewhere, as one that cannot be fetched; null puts it back. */
export const _pdfWorkerFrom = (url) => { workerUrl = url ?? PDFJS_WORKER_URL; };

/** The visit's worker, started on first use. One that could not start is not kept, and says the reader did not load. */
function pdfWorker(reader) {
  if (visitWorker && !visitWorker.ended) return visitWorker.ready;
  const mine = { ended: false, port: null, worker: null, ready: null };
  mine.ready = new Promise((resolve, reject) => {
    const port = new Worker(workerUrl, { type: 'module', name: 'package' });
    mine.port = port;
    // pdf.js's worker says "ready" once its script has loaded; a script that cannot load is an error.
    const heard = (e) => { if (e.data?.action === 'ready') done(null); };
    const broke = (e) => done(new Error(e.message || `${workerUrl} did not load`));
    const timer = setTimeout(() => done(new Error(`${workerUrl} did not answer`)), PDF_WITHIN);
    function done(e) {
      clearTimeout(timer);
      port.removeEventListener('message', heard);
      port.removeEventListener('error', broke);
      if (e) reject(e); else resolve();
    }
    port.addEventListener('message', heard);
    port.addEventListener('error', broke);
  }).then(() => {
    if (mine.ended) throw notLoaded('PDF reader');
    mine.worker = new reader.PDFWorker({ name: 'package', port: mine.port });
    return mine;
  }, (e) => {
    console.warn('[package] the PDF reader did not start', e);
    endWorker(mine);
    throw notLoaded('PDF reader');
  });
  visitWorker = mine;
  return mine.ready;
}

/** A worker that failed or stuck is ended; the next read starts another. pdf.js does not end a worker it was handed. */
function endWorker(mine) {
  mine.ended = true;
  if (visitWorker === mine) visitWorker = null;
  try { mine.worker?.destroy(); } catch { /* already ended */ }
  mine.port?.terminate();
}

/** `work` on the worker `mine` within the limit, else the worker is ended and it fails as late. */
async function inTime(work, mine, what) {
  let timer = null;
  const late = new Promise((resolve, reject) => {
    timer = setTimeout(() => {
      endWorker(mine);
      reject(new DOMException(`${what} did not finish`, 'TimeoutError'));
    }, PDF_WITHIN);
  });
  try { return await Promise.race([work, late]); } finally { clearTimeout(timer); }
}

/** A document closed, unless its worker has been ended: then nothing would answer, and there is nothing left to close. */
const closePdf = (src, mine) => (mine.ended ? Promise.resolve() : src.destroy());

/** A PDF's bytes opened by pdf.js on the visit's worker, and that worker. pdf.js takes the buffer it is given, so it gets a copy. */
async function openPdf(bytes) {
  const reader = await pdfjs();
  const mine = await pdfWorker(reader);
  return { mine, task: reader.getDocument({ data: new Uint8Array(bytes).slice(), isEvalSupported: false, worker: mine.worker }) };
}

/** A stream's bytes as text, one character per byte, and back. */
const byteText = (bytes) => {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return s;
};
const textBytes = (s) => Uint8Array.from(s, (c) => c.charCodeAt(0));

/**
 * Every line on a PDF's pages at least MIN_LINE_PT wide, the pictures the
 * pages draw included (see `widenThinLines`). Each stream it changes is
 * written anew; one it cannot read is left as it was.
 * @param {object} doc  a pdf-lib PDFDocument
 * @param {object} L    pdf-lib
 * @returns {number} how many lines it widened
 */
function widenLines(doc, L) {
  const { PDFName, PDFArray, PDFDict, PDFNumber, PDFRawStream, decodePDFRawStream } = L;
  const ctx = doc.context;
  const N = (s) => PDFName.of(s);
  const get = (dict, key, type) => {
    const v = dict ? ctx.lookup(dict.get(N(key))) : undefined;
    return v instanceof type ? v : undefined;
  };
  const read = (stream) => {
    try {
      if (stream instanceof PDFRawStream) return byteText(decodePDFRawStream(stream).decode());
      if (typeof stream?.getUnencodedContents === 'function') return byteText(stream.getUnencodedContents());
    } catch { /* a filter pdf-lib cannot undo: left as it is */ }
    return null;
  };
  const widths = (resources) => {
    const out = {};
    for (const [name, ref] of get(resources, 'ExtGState', PDFDict)?.entries() ?? []) {
      const state = ctx.lookup(ref);
      const lw = state instanceof PDFDict ? get(state, 'LW', PDFNumber)?.asNumber() : undefined;
      if (Number.isFinite(lw)) out[name.decodeText()] = lw;
    }
    return out;
  };
  const streamKeys = new Set(['Filter', 'DecodeParms', 'Length', 'DL', 'F', 'FFilter', 'FDecodeParms'].map(N));
  const done = new Set();
  let widened = 0;

  const widenForms = (forms, resources) => {
    const xobjects = get(resources, 'XObject', PDFDict);
    for (const f of forms) {
      const ref = xobjects?.get(N(f.name));
      const form = ctx.lookup(ref);
      if (!(form instanceof PDFRawStream) || form.dict.get(N('Subtype')) !== N('Form')) continue;
      if (done.has(String(ref))) continue;
      done.add(String(ref));
      const m = get(form.dict, 'Matrix', PDFArray)?.asArray().map((x) => ctx.lookup(x)?.asNumber?.());
      const scale = m?.slice(0, 4).every(Number.isFinite) ? Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2])) : 1;
      const own = get(form.dict, 'Resources', PDFDict) ?? resources;
      const content = read(form);
      if (content === null) continue;
      const out = widenThinLines(content, { scale: f.scale * scale, lw: f.lw, gs: widths(own) });
      if (out.widened) {
        const fresh = ctx.flateStream(textBytes(out.text));
        for (const [k, v] of form.dict.entries()) if (!streamKeys.has(k)) fresh.dict.set(k, v);
        ctx.assign(ref, fresh);
        widened += out.widened;
      }
      widenForms(out.forms, own);
    }
  };

  for (const page of doc.getPages()) {
    const node = page.node;
    const contents = ctx.lookup(node.get(N('Contents')));
    const parts = (contents instanceof PDFArray ? contents.asArray().map((r) => ctx.lookup(r)) : [contents]).map(read);
    if (!parts.length || parts.includes(null)) continue;
    const resources = node.Resources();
    // A page's streams run on from one another, so they are read as one.
    const out = widenThinLines(parts.join(String.fromCharCode(10)), { gs: widths(resources) });
    if (out.widened) {
      node.set(N('Contents'), ctx.obj([ctx.register(ctx.flateStream(textBytes(out.text)))]));
      widened += out.widened;
    }
    widenForms(out.forms, resources);
  }
  return widened;
}

/** A page's text as pdf.js gives it, as plain items: the text, where it starts, how wide and how big. */
const itemsOf = (text) => text.items.filter((t) => 'str' in t).map((t) => ({
  str: t.str, x: t.transform[4], y: t.transform[5], w: t.width,
  size: Math.hypot(t.transform[2], t.transform[3]) || t.height,
}));

/** A PDF opened by pdf.js, for `use`, and closed again whatever happens. */
async function readPdf(bytes, use) {
  const { mine, task } = await openPdf(bytes);
  return inTime((async () => {
    const src = await task.promise;
    try { return await use(src); } finally { await closePdf(src, mine); }
  })(), mine, 'Reading the PDF');
}

/**
 * The page of a checklist PDF that has the box, and where on it the values
 * go (see `stampPlan`); no plan when none has.
 * @returns {Promise<{plan: Object|null, pageIndex: number}>}
 */
function findBox(bytes) {
  return readPdf(bytes, async (src) => {
    let plan = null;
    let pageIndex = -1;
    for (let n = 1; n <= src.numPages && !plan; n++) {
      plan = stampPlan(itemsOf(await (await src.getPage(n)).getTextContent()));
      if (plan) pageIndex = n - 1;
    }
    return { plan, pageIndex };
  });
}

/**
 * Every page's text, for reading what a drawing set or a checklist says
 * (fab-checklist.js). Text only: nothing is drawn.
 * @param {ArrayBuffer|Uint8Array} bytes
 * @returns {Promise<Array<Array<{str: string, x: number, y: number, w: number, size: number}>>>}
 */
export function pageTexts(bytes) {
  return readPdf(bytes, async (src) => {
    const out = [];
    for (let n = 1; n <= src.numPages; n++) out.push(itemsOf(await (await src.getPage(n)).getTextContent()));
    return out;
  });
}

/**
 * Is the page being painted? pdf.js paces a drawing on screen by the screen's
 * frames, and a page nobody can see - a tab at the back - is given none, so
 * the drawing would wait until it was looked at. There it is drawn in one go.
 */
const painting = () => new Promise((resolve) => {
  const none = setTimeout(() => resolve(false), 100);
  requestAnimationFrame(() => { clearTimeout(none); resolve(true); });
});

/**
 * One page of a PDF, kept open to be drawn at whatever size it is looked at:
 * a drawing set's machining page beside the pins typed from it. pdf.js holds
 * its own copy of the bytes until `close`, which must be called.
 * @param {ArrayBuffer|Uint8Array} bytes
 * @param {number} pageIndex  counting from 0
 * @returns {Promise<{width: number, height: number, toView: (x: number, y: number) => number[],
 *          draw: (scale: number) => Promise<HTMLCanvasElement>, close: () => Promise<void>}>}
 *   `width` and `height` as the page is seen, turned if it is; `toView` takes a
 *   point in the page's own units (y up, as its text is placed) to that view,
 *   y down; `draw` paints the page at `scale` pixels to a unit, and a draw
 *   asked for while one is under way stops that one (it rejects, cancelled)
 */
export async function openPage(bytes, pageIndex) {
  const { mine, task } = await openPdf(bytes);
  const src = await inTime(task.promise, mine, 'Opening the PDF');
  try {
    const page = await inTime(src.getPage(pageIndex + 1), mine, 'Opening the page');
    const view = page.getViewport({ scale: 1 });
    let task = null;
    return {
      width: view.width,
      height: view.height,
      toView: (x, y) => view.convertToViewportPoint(x, y),
      async draw(scale) {
        task?.cancel();
        const at = page.getViewport({ scale });
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.floor(at.width));
        canvas.height = Math.max(1, Math.floor(at.height));
        const intent = (await painting()) ? 'display' : 'print';
        const mine = page.render({ canvasContext: canvas.getContext('2d'), viewport: at, intent });
        task = mine;
        try { await mine.promise; } finally { if (task === mine) task = null; }
        return canvas;
      },
      async close() {
        task?.cancel();
        task = null;
        await closePdf(src, mine);
      },
    };
  } catch (e) {
    await closePdf(src, mine);
    throw e;
  }
}

/**
 * Has a checklist the box for the production number? Read without writing
 * anything, for a row to say so before it is printed.
 * @param {ArrayBuffer|Uint8Array} bytes
 * @param {'pdf'|'word'} form  the file it prints from
 */
export async function hasBox(bytes, form) {
  if (form === 'pdf') return Boolean((await findBox(bytes)).plan);
  const part = (await (await jszip()).loadAsync(bytes)).file('word/document.xml');
  return Boolean(part) && fillChecklistXml(await part.async('string'), {}).filled > 0;
}

/**
 * A checklist PDF ready to print: every line thick enough to print as a line
 * (see `MIN_LINE_PT`), and the production number and due date written in -
 * the blanks covered, each value in place and underlined (see `stampPlan`),
 * the line run on under a value longer than the others' - and the lifter
 * where the checklist has a line for it.
 * @param {ArrayBuffer|Uint8Array} bytes
 * @param {{prodNo: string, due: string, lifter?: string}} values
 * @returns {Promise<{bytes: Uint8Array, filled: number, widened: number}>}
 *          `filled` is 0 when no page has the box, and nothing is then written in
 */
export async function stampChecklistPdf(bytes, values) {
  const { plan, pageIndex } = await findBox(bytes);
  const L = await pdflib();
  const { PDFDocument, StandardFonts, rgb, ParseSpeeds } = L;
  const doc = await PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false, parseSpeed: ParseSpeeds.Fastest });
  // Before anything is drawn on, so only drafting's own lines are looked at.
  let widened = 0;
  try { widened = widenLines(doc, L); } catch { /* printed as drafting saved it */ }
  if (plan) {
    const page = doc.getPage(pageIndex);
    const font = await doc.embedFont(StandardFonts.Helvetica);
    const ink = rgb(0, 0, 0);
    const wideAt = (value, size) => { try { return font.widthOfTextAtSize(value, size); } catch { return 0; } };
    for (const line of plan.lines) {
      // A line of its own (the lifter's) has its own place and size.
      const { valueX, size: at } = line.valueX === undefined ? plan : line;
      const value = String(values?.[line.key] ?? '');
      // A value too long for the page - a lifter's name can be - is made
      // smaller to fit, to 8pt at least: to the page's edge in the box, to
      // its margin on a line of its own.
      const right = page.getWidth() - (line.valueX === undefined ? 40 : 72);
      let size = at;
      while (size > 8 && wideAt(value, size) > right - valueX) size -= 0.5;
      const endX = Math.max(line.endX ?? plan.endX, valueX + wideAt(value, size) + at * 0.2);
      const [x0, y0, x1, y1] = line.cover;
      page.drawRectangle({ x: x0, y: y0, width: Math.max(x1, endX + at * 0.1) - x0, height: y1 - y0, color: rgb(1, 1, 1) });
      page.drawText(value, { x: valueX, y: line.baseline, size, font, color: ink });
      const under = line.baseline - at * 0.12;
      page.drawLine({ start: { x: valueX, y: under }, end: { x: endX, y: under },
        thickness: Math.max(0.6, at * 0.05), color: ink });
    }
  }
  if (!plan && !widened) return { bytes: new Uint8Array(bytes), filled: 0, widened };
  return { bytes: await doc.save({ objectsPerTick: Infinity }), filled: plan?.lines.length ?? 0, widened };
}

/** What each page of a copy is numbered with: "Copy 2 of 5", the numbers bold as drafting's page numbers are. */
export const copyWords = (k, n) => [['Copy ', false], [String(k), true], [' of ', false], [String(n), true]];

/**
 * Where: at the left of the line drafting's "Page 1 of 2" stands on at the
 * right, as far in from the left edge as the page number ends from the right;
 * in points from the foot and left of the page as it is seen, at `size`.
 */
export const COPY_AT = { left: 69, up: 38, size: 11 };

/**
 * A checklist in copies, one after another, every page of each numbered
 * "Copy 2 of 5" at the foot. One copy is the checklist as it was.
 * @param {ArrayBuffer|Uint8Array} bytes  the checklist, stamped
 * @param {number} n  how many
 * @returns {Promise<Uint8Array>}
 */
export async function copiesPdf(bytes, n) {
  const count = Math.floor(Number(n));
  if (!(count > 1)) return new Uint8Array(bytes);
  const { PDFDocument, StandardFonts, ParseSpeeds, rgb, degrees } = await pdflib();
  const src = await PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false, parseSpeed: ParseSpeeds.Fastest });
  const out = await PDFDocument.create({ updateMetadata: false });
  const fonts = [await out.embedFont(StandardFonts.Helvetica), await out.embedFont(StandardFonts.HelveticaBold)];
  const ink = rgb(0, 0, 0);
  for (let k = 1; k <= count; k++) {
    // Each copy its own pages, so what is drawn on one is on no other.
    for (const page of await out.copyPages(src, src.getPageIndices())) {
      out.addPage(page);
      numberCopy(page, copyWords(k, count), fonts, ink, degrees);
    }
  }
  return out.save({ objectsPerTick: Infinity });
}

/** The copy's number on one page, the right way up however the page is turned. */
function numberCopy(page, runs, fonts, ink, degrees) {
  const { left, up, size } = COPY_AT;
  const box = page.getCropBox();
  const turn = ((page.getRotation().angle % 360) + 360) % 360;
  const wideOf = ([s, bold]) => fonts[Number(bold)].widthOfTextAtSize(s, size);
  // A point on the page as it is seen, back in the page's own terms.
  const at = (sx, sy) => {
    if (turn === 90) return [box.x + box.width - sy, box.y + sx];
    if (turn === 180) return [box.x + box.width - sx, box.y + box.height - sy];
    if (turn === 270) return [box.x + sy, box.y + box.height - sx];
    return [box.x + sx, box.y + sy];
  };
  let sx = left;
  for (const run of runs) {
    const [x, y] = at(sx, up);
    page.drawText(run[0], { x, y, size, font: fonts[Number(run[1])], color: ink, rotate: degrees(turn) });
    sx += wideOf(run);
  }
}

export const DOCX_TYPE = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

/**
 * A checklist with the production number and due date written in, and the
 * lifter where it has a line for it.
 * @param {ArrayBuffer|Uint8Array} bytes  the .docx as drafting saved it
 * @param {{prodNo: string, due: string, lifter?: string}} values
 * @returns {Promise<{bytes: Uint8Array, filled: number}>} `filled` is 0 when the
 *          document has no box to fill, and the bytes are then a plain copy
 */
export async function fillChecklistDocx(bytes, values) {
  const JSZip = await jszip();
  const zip = await JSZip.loadAsync(bytes);
  const part = zip.file('word/document.xml');
  if (!part) throw new Error('That is not a Word document.');
  const styles = zip.file('word/styles.xml');
  const { xml, filled } = fillChecklistXml(await part.async('string'), values, {
    styleTabs: styleTabsFrom(styles ? await styles.async('string') : ''),
  });
  if (!filled) return { bytes: new Uint8Array(bytes), filled };
  // createFolders off: JSZip would otherwise add a "word/" folder entry that
  // Word never wrote.
  zip.file('word/document.xml', xml, { createFolders: false });
  return { bytes: await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' }), filled };
}

/**
 * PDFs, one after another, as one PDF.
 *
 * At full speed. By default pdf-lib pauses on a timer every hundred or so
 * objects to keep the page responsive, and a drawing set is thousands of
 * objects: 48 pauses for three of them. A browser holds a background tab's
 * timers to about one a second, so the merge that takes a twentieth of a
 * second in front took twenty behind a tab that had just opened.
 *
 * @param {Array<ArrayBuffer|Uint8Array>} list
 * @param {{title?: string, leftOut?: (i: number, e: Error) => void}} [opts]
 *        `title` is shown by the PDF viewer. With `leftOut`, one that cannot be
 *        read is left out and reported by its place in the list; without, it throws
 * @returns {Promise<Uint8Array>}
 */
export async function mergePdfs(list, { title = '', leftOut = null } = {}) {
  const { PDFDocument, ParseSpeeds } = await pdflib();
  const out = await PDFDocument.create();
  for (const [i, bytes] of list.entries()) {
    let pages;
    try {
      const src = await PDFDocument.load(bytes, {
        ignoreEncryption: true, updateMetadata: false, parseSpeed: ParseSpeeds.Fastest,
      });
      pages = await out.copyPages(src, src.getPageIndices());
    } catch (e) {
      if (!leftOut) throw e;
      leftOut(i, e);
      continue;
    }
    for (const page of pages) out.addPage(page);
  }
  if (title) out.setTitle(title, { showInWindowTitleBar: true });
  return out.save({ objectsPerTick: Infinity });
}
