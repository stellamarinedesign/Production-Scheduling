// adapters/fab-files.js — the board's own checklists, written from nothing.
//
// The board makes a lifter's fabrication checklist (fab-checklist.js) as a
// PDF, which is what prints, and a Word file beside it for anyone who wants
// to change it by hand. Both are laid out as drafting's laser checklists
// are, measured from one: the file's name at the top left, the logo under
// it, the production number and due date at the right, a rule, the title,
// then a table - Item, Qty where the checklist counts, Checked - and the
// lines it is signed off on.
//
// The box's lines are written as the laser checklists write them, a label
// and a run of underscores, so printing a package stamps them in the PDF
// (packages.js `stampPlan`) and Download Word fills them in the Word file
// (`fillChecklistXml`, which looks for them in a text box) with no change to
// either. A checklist the same for every lifter has a line under its title,
// "Lifter:", filled at the same time with the job's name.
//
// pdf-lib's own Helvetica only: no font is fetched or kept for this.

import { jszip, pdflib } from './package-files.js';

// The laser checklists' logo, as drafting keeps it with its resources.
const LOGO_URL = new URL('../../assets/checklist-logo.jpg', import.meta.url).href;
const LOGO_WITHIN = 8000;
let logoLoading = null;

/** The logo as JPEG bytes, or null when it cannot be had - the checklist is made without it. */
export function checklistLogo() {
  logoLoading ??= fetch(LOGO_URL, { signal: AbortSignal.timeout(LOGO_WITHIN) })
    .then((r) => (r.ok ? r.arrayBuffer() : null))
    .then((b) => (b ? new Uint8Array(b) : null))
    .catch(() => null)
    .then((bytes) => {
      if (!bytes) logoLoading = null;
      return bytes;
    });
  return logoLoading;
}

/** A JPEG's size in pixels, from its frame header; null when it has none. */
export function jpegSize(b) {
  if (!b || b[0] !== 0xff || b[1] !== 0xd8) return null;
  let i = 2;
  while (i + 9 < b.length) {
    if (b[i] !== 0xff) return null;
    const m = b[i + 1];
    if (m === 0xff) { i += 1; continue; }
    if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) {
      return { width: (b[i + 7] << 8) | b[i + 8], height: (b[i + 5] << 8) | b[i + 6] };
    }
    i += 2 + ((b[i + 2] << 8) | b[i + 3]);
  }
  return null;
}

/** The box's lines: labels packages.js `FILL_LINES` fills. */
export const BOX_LABELS = ['Production Number:', 'Due Date:'];

/**
 * @typedef {Object} Checklist
 * @property {string} fileTitle   the file's name, at the top of every page
 * @property {string} [lead]      the title's bold part, "SL - AB0001"
 * @property {string} title       the rest, "Fabrication Checklist"
 * @property {string} [source]    a line under the title
 * @property {Array<{item: string, qty?: string}>} rows
 * @property {boolean} [qty]      a Qty column (true)
 * @property {boolean} [lifter] a line under the title for the lifter, filled at print (false)
 * @property {string} signedBy    "Fabricated by:"
 * @property {Uint8Array|null} [logo]  JPEG
 */

// ---------------------------------------------------------------------------
// the PDF
// ---------------------------------------------------------------------------

// A4 in points, and the laser checklist's layout measured from its PDF: its
// margins, the file's name, the logo, the box and its colons, each where it
// has them.
const PAGE = [595.28, 841.89];
const LEFT = 72;
const RIGHT = 522;
const FILE_TOP = 50;                 // the file's name, baseline
const FIELD_TOP = 70;                // the box's first line, baseline
const FIELD_GAP = 28;
const COLON = 350;                   // where the box's colons end
const BLANKS_END = 442;              // where Word's blanks end too
const LOGO_H = 50;
const LOGO_TOP = FIELD_TOP - 12;     // level with the box's first line
const QTY_W = 60;
const CHECK_W = 70;
const TICK = [24, 14];               // the box to tick, wide as the old checklists' were
const HEAD_ROW = 22;
const ROW = 26;
const SIGN = 70;                     // the sign-off under the last row
const BOTTOM = 770;                  // no row below this (from the top)
const DATE_BLANKS = '___/___/____';
const LIFTER = 'Lifter:';

// What Helvetica cannot draw, as near as it can.
const PLAIN = new Map([[0x2018, "'"], [0x2019, "'"], [0x2032, "'"], [0x201c, '"'], [0x201d, '"'], [0x2033, '"'],
  [0x2013, '-'], [0x2014, '-'], [0x2212, '-'], [0x00a0, ' '], [0x2009, ' '], [0x202f, ' ']]);

function drawable(font, text) {
  let out = '';
  for (const ch of String(text ?? '')) {
    const c = PLAIN.get(ch.codePointAt(0)) ?? ch;
    try { font.encodeText(c); out += c; } catch { out += '?'; }
  }
  return out;
}

/** Text that fits a width: smaller, down to `least`, then cut short. */
function fitted(font, text, size, width, least = 9) {
  let s = size;
  while (s > least && font.widthOfTextAtSize(text, s) > width) s -= 0.5;
  if (font.widthOfTextAtSize(text, s) <= width) return { text, size: s };
  let cut = text;
  while (cut.length > 1 && font.widthOfTextAtSize(`${cut}...`, s) > width) cut = cut.slice(0, -1);
  return { text: `${cut.trimEnd()}...`, size: s };
}

/** The table's columns, left to right. */
function columns(qty) {
  const check = [RIGHT - CHECK_W, RIGHT];
  const count = qty ? [check[0] - QTY_W, check[0]] : null;
  return { item: [LEFT, (count ?? check)[0]], qty: count, check };
}

/**
 * A checklist as a PDF.
 * @param {Checklist} data
 * @returns {Promise<Uint8Array>}
 */
export async function buildChecklistPdf({ fileTitle, lead = '', title, source = '', rows, qty = true,
  lifter = false, signedBy, logo = null }) {
  const { PDFDocument, StandardFonts, rgb } = await pdflib();
  const doc = await PDFDocument.create();
  doc.setTitle(String(fileTitle ?? ''));
  doc.setCreator('Stella production board');
  doc.setProducer('Stella production board');
  const regular = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const slant = await doc.embedFont(StandardFonts.HelveticaBoldOblique);
  let image = null;
  if (logo) { try { image = await doc.embedJpg(logo); } catch { image = null; } }

  const ink = rgb(0, 0, 0);
  const dim = rgb(0.33, 0.33, 0.33);
  const grey = rgb(0.6, 0.6, 0.6);
  const at = (top) => PAGE[1] - top;
  const cols = columns(qty);
  const pages = [];
  let page = null;

  const text = (str, x, top, { font = regular, size = 12, color = ink } = {}) => {
    page.drawText(drawable(font, str), { x, y: at(top), size, font, color });
  };
  const width = (str, font, size) => font.widthOfTextAtSize(drawable(font, str), size);
  const centred = (str, [x0, x1], top, opts) => text(str, (x0 + x1 - width(str, opts.font ?? regular, opts.size)) / 2, top, opts);
  const line = (x0, x1, top, thickness = 0.6, color = ink) => page.drawLine({ start: { x: x0, y: at(top) }, end: { x: x1, y: at(top) }, thickness, color });

  const newPage = () => {
    page = doc.addPage(PAGE);
    pages.push(page);
    text(fileTitle, LEFT, FILE_TOP, { font: slant, size: 14 });
  };

  /** The table's heading row, at the top of each page's part of it. */
  const headRow = (top) => {
    page.drawRectangle({ x: LEFT, y: at(top + HEAD_ROW), width: RIGHT - LEFT, height: HEAD_ROW, color: rgb(0.8, 0.8, 0.8) });
    const base = top + 15;
    text('Item', cols.item[0] + 6, base, { font: bold, size: 11 });
    if (cols.qty) centred('Qty', cols.qty, base, { font: bold, size: 11 });
    centred('Checked', cols.check, base, { font: bold, size: 11 });
    return top + HEAD_ROW;
  };

  // The first page's header: the logo, the box, the title.
  newPage();
  let logoBottom = LOGO_TOP;
  if (image) {
    page.drawImage(image, { x: LEFT - 2, y: at(LOGO_TOP + LOGO_H), width: (image.width / image.height) * LOGO_H, height: LOGO_H });
    logoBottom = LOGO_TOP + LOGO_H;
  }
  const blanks = (from, to, size) => '_'.repeat(Math.max(4, Math.floor((to - from) / regular.widthOfTextAtSize('_', size))));
  for (const [i, words] of BOX_LABELS.entries()) {
    const base = FIELD_TOP + i * FIELD_GAP;
    text(words, COLON - width(words, bold, 14), base, { font: bold, size: 14 });
    text(/^due\b/i.test(words) ? DATE_BLANKS : blanks(COLON + 4, BLANKS_END, 14), COLON + 4, base, { size: 14 });
  }
  const rule = Math.max(logoBottom, FIELD_TOP + (BOX_LABELS.length - 1) * FIELD_GAP + 6) + 8;
  line(LEFT, RIGHT, rule, 0.5, grey);
  const titleTop = rule + 24;
  const leadWords = lead ? `${lead} - ` : '';
  const titleX = (PAGE[0] - width(leadWords, bold, 14) - width(title, regular, 14)) / 2;
  if (leadWords) text(leadWords, titleX, titleTop, { font: bold, size: 14 });
  text(title, titleX + width(leadWords, bold, 14), titleTop, { size: 14 });
  let below = titleTop;
  if (source) {
    below += 17;
    centred(source, [LEFT, RIGHT], below, { size: 10, color: dim });
  }
  // The lifter's line: the label and its blanks centred together, for the print to fill.
  if (lifter) {
    below += 20;
    const blanks20 = '_'.repeat(20);
    const lead2 = width(LIFTER, bold, 12) + width(' ', regular, 12);
    const x = (LEFT + RIGHT - lead2 - width(blanks20, regular, 12)) / 2;
    text(LIFTER, x, below, { font: bold, size: 12 });
    text(blanks20, x + lead2, below, { size: 12 });
  }

  let top = headRow(below + (lifter ? 16 : source ? 15 : 20));
  for (const [i, r] of (rows ?? []).entries()) {
    if (top + ROW > BOTTOM) {
      newPage();
      top = headRow(70);
    }
    if (i % 2 === 1) page.drawRectangle({ x: LEFT, y: at(top + ROW), width: RIGHT - LEFT, height: ROW, color: rgb(0.93, 0.93, 0.93) });
    const base = top + 17;
    const item = fitted(regular, drawable(regular, r.item), 12, cols.item[1] - cols.item[0] - 12);
    text(item.text, cols.item[0] + 6, base, { size: item.size });
    if (cols.qty) {
      const count = fitted(regular, drawable(regular, r.qty), 12, cols.qty[1] - cols.qty[0] - 8);
      centred(count.text, cols.qty, base, { size: count.size });
    }
    const [w, h] = TICK;
    page.drawRectangle({ x: (cols.check[0] + cols.check[1] - w) / 2, y: at(top + (ROW + h) / 2), width: w, height: h,
      borderColor: ink, borderWidth: 0.9, color: rgb(1, 1, 1) });
    top += ROW;
  }
  line(LEFT, RIGHT, top, 0.5, grey);

  // Who did it, on the last page.
  if (top + 30 + SIGN > BOTTOM + 30) {
    newPage();
    top = 70;
  }
  const sign = top + 46;
  const mid = (LEFT + RIGHT) / 2 + 8;
  text(signedBy, LEFT, sign, { font: bold, size: 11 });
  line(LEFT + 80, mid - 18, sign + 2);
  text('Signature:', mid, sign, { font: bold, size: 11 });
  line(mid + 60, RIGHT, sign + 2);
  text('Date:', LEFT, sign + 30, { font: bold, size: 11 });
  line(LEFT + 80, mid - 18, sign + 32);

  for (const [n, p] of pages.entries()) {
    page = p;
    const words = `Page ${n + 1} of ${pages.length}`;
    text(words, RIGHT - width(words, regular, 10), 806, { size: 10 });
  }
  return doc.save();
}

// ---------------------------------------------------------------------------
// the Word file
// ---------------------------------------------------------------------------

const NS = {
  w: 'http://schemas.openxmlformats.org/wordprocessingml/2006/main',
  r: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships',
  wp: 'http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing',
  a: 'http://schemas.openxmlformats.org/drawingml/2006/main',
  pic: 'http://schemas.openxmlformats.org/drawingml/2006/picture',
  v: 'urn:schemas-microsoft-com:vml',
  o: 'urn:schemas-microsoft-com:office:office',
  w10: 'urn:schemas-microsoft-com:office:word',
};
const xmlns = (...keys) => keys.map((k) => `xmlns:${k}="${NS[k]}"`).join(' ');
const DECL = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\r\n';
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const TYPE = 'application/vnd.openxmlformats-officedocument.wordprocessingml';

/** Text as XML may hold it: escaped, and without the characters XML 1.0 forbids. */
const esc = (s) => String(s ?? '')
  .replace(/[^\t\n\r\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu, '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** A run: its text, bold or not, its size in half-points, its colour. */
function run(words, { b = false, i = false, sz = null, color = null } = {}) {
  const props = [b ? '<w:b/><w:bCs/>' : '', i ? '<w:i/><w:iCs/>' : '', color ? `<w:color w:val="${color}"/>` : '',
    sz ? `<w:sz w:val="${sz}"/><w:szCs w:val="${sz}"/>` : ''].join('');
  return `<w:r>${props ? `<w:rPr>${props}</w:rPr>` : ''}<w:t xml:space="preserve">${esc(words)}</w:t></w:r>`;
}
const tab = (props = '') => `<w:r>${props ? `<w:rPr>${props}</w:rPr>` : ''}<w:tab/></w:r>`;
const para = (ppr, ...runs) => `<w:p>${ppr ? `<w:pPr>${ppr}</w:pPr>` : ''}${runs.join('')}</w:p>`;
const tw = (pt) => Math.round(pt * 20);

// The page as the PDF's: A4, the laser checklist's inch margins, the text
// between them 9026 twips wide.
const WIDE = 11906 - 2 * tw(LEFT);

// The box's lines as `fillChecklistXml` rebuilds them: the label right-aligned
// to the colon's stop, the blanks after it. 14pt, the size its stops are for.
// The box is placed so the colons end where the PDF's do.
const COLON_STOP = 2430;
const BOX_TABS = `<w:tabs><w:tab w:val="right" w:pos="${COLON_STOP}"/><w:tab w:val="left" w:pos="2560"/><w:tab w:val="right" w:pos="4300"/></w:tabs>`;
// Calibri's 14pt line is 17.1pt: the rest of the PDF's gap goes after it.
const boxLine = (label, blanks, last) => para(`${BOX_TABS}<w:spacing w:after="${last ? 0 : tw(FIELD_GAP - 17.1)}"/>`,
  tab('<w:b/><w:bCs/><w:sz w:val="28"/><w:szCs w:val="28"/>'), run(label, { b: true, sz: 28 }),
  tab('<w:sz w:val="28"/><w:szCs w:val="28"/>'), run(blanks, { sz: 28 }));

const EMU = 12700;                  // per point

function logoRun(size) {
  const cx = Math.round((size.width / size.height) * LOGO_H * EMU);
  const cy = LOGO_H * EMU;
  return `<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/>`
    + '<wp:docPr id="1" name="Logo" descr="Stella Marine"/><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">'
    + '<pic:pic><pic:nvPicPr><pic:cNvPr id="1" name="logo.jpeg"/><pic:cNvPicPr/></pic:nvPicPr>'
    + '<pic:blipFill><a:blip r:embed="rIdLogo"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>'
    + `<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr>`
    + '</pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>';
}

/** The box, in a text box beside the logo, its colons over the PDF's. */
function boxRun() {
  const left = COLON - COLON_STOP / 20 - LEFT;
  return '<w:r><w:pict>'
    + '<v:shapetype id="_x0000_t202" coordsize="21600,21600" o:spt="202" path="m,l,21600r21600,l21600,xe">'
    + '<v:stroke joinstyle="miter"/><v:path gradientshapeok="t" o:connecttype="rect"/></v:shapetype>'
    + '<v:shape id="ProductionBox" o:spid="_x0000_s1025" type="#_x0000_t202" filled="f" stroked="f" '
    + `style="position:absolute;margin-left:${left}pt;margin-top:-1pt;width:${RIGHT - LEFT - left}pt;height:${BOX_LABELS.length * FIELD_GAP}pt;`
    + 'z-index:251659264;mso-position-horizontal-relative:margin;mso-position-vertical-relative:text">'
    + '<v:textbox inset="0,0,0,0"><w:txbxContent>'
    // As many as fit before the value's end stop, in Calibri at 14pt: one more wraps.
    + BOX_LABELS.map((f, i) => boxLine(f, /^due\b/i.test(f) ? '___/___/____' : '____________', i === BOX_LABELS.length - 1)).join('')
    + '</w:txbxContent></v:textbox><w10:wrap anchorx="margin"/></v:shape></w:pict></w:r>';
}

// The tick box: a paragraph's border, the PDF's size, in the middle of its cell.
const CELL_PAD = 113;
const tickPara = () => {
  const side = Math.round((tw(CHECK_W) - 2 * CELL_PAD - tw(TICK[0])) / 2);
  const edge = (s) => `<w:${s} w:val="single" w:sz="7" w:space="0" w:color="000000"/>`;
  return para(`<w:pBdr>${['top', 'left', 'bottom', 'right'].map(edge).join('')}</w:pBdr><w:shd w:val="clear" w:color="auto" w:fill="FFFFFF"/>`
    + `<w:spacing w:line="${tw(TICK[1] - 1)}" w:lineRule="exact"/><w:ind w:left="${side}" w:right="${side}"/><w:rPr><w:sz w:val="2"/></w:rPr>`);
};

const cell = (w, body, { fill = null, center = false } = {}) => `<w:tc><w:tcPr><w:tcW w:w="${w}" w:type="dxa"/>`
  + `${fill ? `<w:shd w:val="clear" w:color="auto" w:fill="${fill}"/>` : ''}<w:vAlign w:val="center"/></w:tcPr>`
  + (body.startsWith('<w:p>') ? body : para(center ? '<w:jc w:val="center"/>' : '', body)) + '</w:tc>';

function table(rows, qty) {
  const grid = qty ? [WIDE - tw(QTY_W) - tw(CHECK_W), tw(QTY_W), tw(CHECK_W)] : [WIDE - tw(CHECK_W), tw(CHECK_W)];
  const [itemW, ...rest] = grid;
  const checkW = rest[rest.length - 1];
  const head = `<w:tr><w:trPr><w:tblHeader/><w:trHeight w:val="${tw(HEAD_ROW)}"/></w:trPr>`
    + cell(itemW, run('Item', { b: true }), { fill: 'CCCCCC' })
    + (qty ? cell(tw(QTY_W), run('Qty', { b: true }), { fill: 'CCCCCC', center: true }) : '')
    + cell(checkW, run('Checked', { b: true }), { fill: 'CCCCCC', center: true }) + '</w:tr>';
  const body = rows.map((r, i) => {
    const fill = i % 2 ? 'EDEDED' : null;
    return `<w:tr><w:trPr><w:cantSplit/><w:trHeight w:val="${tw(ROW)}"/></w:trPr>`
      + cell(itemW, run(r.item, { sz: 24 }), { fill })
      + (qty ? cell(tw(QTY_W), run(r.qty, { sz: 24 }), { fill, center: true }) : '')
      + cell(checkW, tickPara(), { fill }) + '</w:tr>';
  }).join('');
  return '<w:tbl><w:tblPr><w:tblW w:w="5000" w:type="pct"/><w:tblLayout w:type="fixed"/>'
    + '<w:tblBorders><w:bottom w:val="single" w:sz="4" w:space="0" w:color="999999"/></w:tblBorders>'
    + `<w:tblCellMar><w:left w:w="${CELL_PAD}" w:type="dxa"/><w:right w:w="${CELL_PAD}" w:type="dxa"/></w:tblCellMar><w:tblLook w:val="0000"/></w:tblPr>`
    + `<w:tblGrid>${grid.map((w) => `<w:gridCol w:w="${w}"/>`).join('')}</w:tblGrid>${head}${body}</w:tbl>`;
}

// The sign-off, where the PDF has it: each line drawn by a stop's leader,
// from a stop of its own so the lines start together.
const MID = (LEFT + RIGHT) / 2 + 8 - LEFT;
const SIGN_TABS = `<w:tabs><w:tab w:val="left" w:pos="${tw(80)}"/><w:tab w:val="left" w:leader="underscore" w:pos="${tw(MID - 18)}"/>`
  + `<w:tab w:val="left" w:pos="${tw(MID)}"/><w:tab w:val="left" w:pos="${tw(MID + 60)}"/>`
  + `<w:tab w:val="right" w:leader="underscore" w:pos="${WIDE - 6}"/></w:tabs>`;

// Where the rule goes, from the top of the page: under the logo's line (its
// 50pt, measured in Word) or under the box, whichever is lower, as the PDF
// has it. The page's text starts where the logo does.
function ruleBefore(logo) {
  const logoLine = tw(LOGO_TOP) + (logo ? tw(LOGO_H) : tw(13.4));
  const rule = tw(Math.max(LOGO_TOP + LOGO_H, FIELD_TOP + (BOX_LABELS.length - 1) * FIELD_GAP + 6) + 8);
  return Math.max(0, rule - logoLine - tw(1));
}

// The lines under the title, spaced as the PDF's: each gap less the
// descent above it and the ascent of its own line, Calibri's.
function underTitle({ title, lead, source, lifter }) {
  const out = [para(`<w:spacing w:before="${tw(24 - 13.3)}" w:after="${source || lifter ? 0 : tw(20 - 3.8)}"/><w:jc w:val="center"/>`,
    lead ? run(`${lead} - `, { b: true, sz: 28 }) : '', run(title, { sz: 28 }))];
  if (source) {
    out.push(para(`<w:spacing w:before="${tw(17 - 3.8 - 9.5)}" w:after="${lifter ? 0 : tw(15 - 2.7)}"/><w:jc w:val="center"/>`,
      run(source, { sz: 20, color: '545454' })));
  }
  if (lifter) {
    out.push(para(`<w:spacing w:before="${tw(20 - (source ? 2.7 : 3.8) - 11.4)}" w:after="${tw(16 - 3.2)}"/><w:jc w:val="center"/>`,
      run(LIFTER, { b: true, sz: 24 }), run(' ', { sz: 24 }), run('_'.repeat(20), { sz: 24 })));
  }
  return out.join('');
}

function documentXml({ lead, title, source, rows, qty, lifter, signedBy, logo }) {
  return `${DECL}<w:document ${xmlns('w', 'r', 'wp', 'a', 'pic', 'v', 'o', 'w10')}><w:body>`
    + para('', logo ? logoRun(logo) : '', boxRun())
    + para('<w:pBdr><w:bottom w:val="single" w:sz="4" w:space="0" w:color="999999"/></w:pBdr>'
      + `<w:spacing w:before="${ruleBefore(logo)}" w:after="0" w:line="20" w:lineRule="exact"/><w:rPr><w:sz w:val="2"/></w:rPr>`)
    + underTitle({ title, lead, source, lifter })
    + table(rows, qty)
    + para(`${SIGN_TABS}<w:spacing w:before="600" w:after="360"/>`, run(signedBy, { b: true }), tab(), tab(), tab(),
      run('Signature:', { b: true }), tab(), tab())
    + para(`${SIGN_TABS}<w:spacing w:after="0"/>`, run('Date:', { b: true }), tab(), tab())
    + '<w:sectPr><w:headerReference w:type="default" r:id="rIdHeader"/><w:footerReference w:type="default" r:id="rIdFooter"/>'
    + `<w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="${tw(LOGO_TOP)}" w:right="${tw(LEFT)}" w:bottom="${tw(LEFT)}" w:left="${tw(LEFT)}" w:header="720" w:footer="720" w:gutter="0"/>`
    + '</w:sectPr></w:body></w:document>';
}

const headerXml = (fileTitle) => `${DECL}<w:hdr ${xmlns('w', 'r')}>${para('', run(fileTitle, { b: true, i: true, sz: 28 }))}</w:hdr>`;

const field = (code, shown) => `<w:fldSimple w:instr=" ${code} "><w:r><w:rPr><w:b/><w:bCs/></w:rPr><w:t>${shown}</w:t></w:r></w:fldSimple>`;
const footerXml = () => `${DECL}<w:ftr ${xmlns('w', 'r')}>`
  + para('<w:jc w:val="right"/>', run('Page '), field('PAGE', '1'), run(' of '), field('NUMPAGES', '1')) + '</w:ftr>';

const STYLES = `${DECL}<w:styles ${xmlns('w')}><w:docDefaults><w:rPrDefault><w:rPr>`
  + '<w:rFonts w:ascii="Calibri" w:eastAsia="Calibri" w:hAnsi="Calibri" w:cs="Calibri"/><w:sz w:val="22"/><w:szCs w:val="22"/><w:lang w:val="en-AU"/>'
  + '</w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="0" w:line="240" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>'
  + '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>'
  + '<w:style w:type="table" w:default="1" w:styleId="TableNormal"><w:name w:val="Normal Table"/><w:uiPriority w:val="99"/><w:semiHidden/>'
  + '<w:tblPr><w:tblInd w:w="0" w:type="dxa"/><w:tblCellMar><w:top w:w="0" w:type="dxa"/><w:left w:w="108" w:type="dxa"/>'
  + '<w:bottom w:w="0" w:type="dxa"/><w:right w:w="108" w:type="dxa"/></w:tblCellMar></w:tblPr></w:style></w:styles>';

const SETTINGS = `${DECL}<w:settings ${xmlns('w')}><w:compat>`
  + '<w:compatSetting w:name="compatibilityMode" w:uri="http://schemas.microsoft.com/office/word" w:val="15"/></w:compat></w:settings>';

function contentTypes() {
  const over = (part, type) => `<Override PartName="${part}" ContentType="${type}"/>`;
  return `${DECL}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">`
    + '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
    + '<Default Extension="xml" ContentType="application/xml"/><Default Extension="jpeg" ContentType="image/jpeg"/>'
    + over('/word/document.xml', `${TYPE}.document.main+xml`) + over('/word/styles.xml', `${TYPE}.styles+xml`)
    + over('/word/settings.xml', `${TYPE}.settings+xml`) + over('/word/header1.xml', `${TYPE}.header+xml`)
    + over('/word/footer1.xml', `${TYPE}.footer+xml`) + '</Types>';
}

const rels = (list) => `${DECL}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">`
  + list.map(([id, type, target]) => `<Relationship Id="${id}" Type="${type}" Target="${target}"/>`).join('') + '</Relationships>';

/**
 * A checklist as a Word file, laid out as the PDF is. No document
 * properties part: Word does without one, and its schema would name a site
 * the board's code is checked never to (tests: code from other sites).
 * @param {Checklist} data
 * @returns {Promise<Uint8Array>}
 */
export async function buildChecklistDocx({ fileTitle, lead = '', title, source = '', rows, qty = true,
  lifter = false, signedBy, logo = null }) {
  const JSZip = await jszip();
  const zip = new JSZip();
  const size = logo ? jpegSize(logo) : null;
  const put = (path, data) => zip.file(path, data, { createFolders: false });
  put('[Content_Types].xml', contentTypes());
  put('_rels/.rels', rels([['rId1', `${REL}/officeDocument`, 'word/document.xml']]));
  put('word/_rels/document.xml.rels', rels([
    ['rIdStyles', `${REL}/styles`, 'styles.xml'],
    ['rIdSettings', `${REL}/settings`, 'settings.xml'],
    ['rIdHeader', `${REL}/header`, 'header1.xml'],
    ['rIdFooter', `${REL}/footer`, 'footer1.xml'],
    ...(size ? [['rIdLogo', `${REL}/image`, 'media/logo.jpeg']] : []),
  ]));
  put('word/document.xml', documentXml({ lead, title, source, rows: rows ?? [], qty, lifter, signedBy, logo: size }));
  put('word/styles.xml', STYLES);
  put('word/settings.xml', SETTINGS);
  put('word/header1.xml', headerXml(fileTitle));
  put('word/footer1.xml', footerXml());
  if (size) put('word/media/logo.jpeg', logo);
  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
}

// ---------------------------------------------------------------------------
// the fabrication checklist
// ---------------------------------------------------------------------------

const fab = ({ fileTitle, model, source = '', rows, logo = null }) => ({
  fileTitle, lead: model, title: 'Fabrication Checklist', source, rows, signedBy: 'Fabricated by:', logo,
});

/**
 * A lifter's fabrication checklist as a PDF.
 * @param {{fileTitle: string, model: string, source?: string,
 *          rows: Array<{item: string, qty: string}>, logo?: Uint8Array|null}} data
 */
export const buildFabPdf = (data) => buildChecklistPdf(fab(data));

/** The same as a Word file. */
export const buildFabDocx = (data) => buildChecklistDocx(fab(data));
