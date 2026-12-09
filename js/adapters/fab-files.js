// adapters/fab-files.js — a fabrication checklist's two files, written from nothing.
//
// The board makes a lifter's fabrication checklist (fab-checklist.js) as a
// PDF, which is what prints, and a Word file beside it for anyone who wants
// to change it by hand. Both are laid out like drafting's laser checklists:
// the file's name at the top, the logo, the production number and due date
// at the right, the title, and a table - here Item, Qty and Checked.
//
// The production number and due date are written as the laser checklists
// write them, a label and a run of underscores, so printing a package stamps
// them in the PDF (packages.js `stampPlan`) and Download Word fills them in
// the Word file (`fillChecklistXml`, which looks for them in a text box)
// with no change to either.
//
// pdf-lib's own Helvetica only: no font is fetched or kept for this.

import { jszip, pdflib } from './package-files.js';

const LOGO_URL = new URL('../../assets/logo.png', import.meta.url).href;
const LOGO_WITHIN = 8000;
let logoLoading = null;

/** The logo as PNG bytes, or null when it cannot be had - the checklist is made without it. */
export function fabLogo() {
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

// ---------------------------------------------------------------------------
// the PDF
// ---------------------------------------------------------------------------

// A4 in points; the laser checklist's margins and header, measured.
const PAGE = [595.28, 841.89];
const LEFT = 57;
const RIGHT = 538;
const COLON = 346;                   // where the header's colons end
const COLS = { item: [LEFT, 400], qty: [400, 462], check: [462, RIGHT] };
const HEAD_ROW = 22;
const ROW = 26;
const SIGN = 70;                     // the sign-off under the last row
const BOTTOM = 770;                  // no row below this (from the top)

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

/**
 * The checklist as a PDF.
 * @param {{fileTitle: string, model: string, source?: string,
 *          rows: Array<{item: string, qty: string}>, logo?: Uint8Array|null}} data
 * @returns {Promise<Uint8Array>}
 */
export async function buildFabPdf({ fileTitle, model, source = '', rows, logo = null }) {
  const { PDFDocument, StandardFonts, rgb } = await pdflib();
  const doc = await PDFDocument.create();
  doc.setTitle(String(fileTitle ?? ''));
  doc.setCreator('Stella production board');
  doc.setProducer('Stella production board');
  const regular = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const slant = await doc.embedFont(StandardFonts.HelveticaBoldOblique);
  let image = null;
  if (logo) { try { image = await doc.embedPng(logo); } catch { image = null; } }

  const ink = rgb(0, 0, 0);
  const dim = rgb(0.33, 0.33, 0.33);
  const at = (top) => PAGE[1] - top;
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
    text(fileTitle, LEFT, 50, { font: slant, size: 14 });
  };

  /** The table's heading row, at the top of each page's part of it. */
  const headRow = (top) => {
    page.drawRectangle({ x: LEFT, y: at(top + HEAD_ROW), width: RIGHT - LEFT, height: HEAD_ROW, color: rgb(0.8, 0.8, 0.8) });
    const base = top + 15;
    text('Item', COLS.item[0] + 6, base, { font: bold, size: 11 });
    centred('Qty', COLS.qty, base, { font: bold, size: 11 });
    centred('Checked', COLS.check, base, { font: bold, size: 11 });
    return top + HEAD_ROW;
  };

  // The first page's header: the logo, the box, the title.
  newPage();
  if (image) page.drawImage(image, { x: LEFT, y: at(110), width: 52, height: 52 });
  const blanks = (from, to, size) => '_'.repeat(Math.max(4, Math.floor((to - from) / regular.widthOfTextAtSize('_', size))));
  const label = (words, top) => text(words, COLON - width(words, bold, 14), top, { font: bold, size: 14 });
  label('Production Number:', 70);
  text(blanks(COLON + 4, RIGHT, 14), COLON + 4, 70, { size: 14 });
  label('Due Date:', 98);
  text('_____/_____/_______', COLON + 4, 98, { size: 14 });
  line(LEFT, RIGHT, 116, 0.5, rgb(0.6, 0.6, 0.6));
  const lead = `${model} - `;
  const titleWide = width(lead, bold, 14) + width('Fabrication Checklist', regular, 14);
  const titleX = (PAGE[0] - titleWide) / 2;
  text(lead, titleX, 140, { font: bold, size: 14 });
  text('Fabrication Checklist', titleX + width(lead, bold, 14), 140, { size: 14 });
  if (source) centred(source, [LEFT, RIGHT], 157, { size: 10, color: dim });

  let top = headRow(172);
  for (const [i, r] of (rows ?? []).entries()) {
    if (top + ROW > BOTTOM) {
      newPage();
      top = headRow(70);
    }
    if (i % 2 === 1) page.drawRectangle({ x: LEFT, y: at(top + ROW), width: RIGHT - LEFT, height: ROW, color: rgb(0.93, 0.93, 0.93) });
    const base = top + 17;
    const item = fitted(regular, drawable(regular, r.item), 12, COLS.item[1] - COLS.item[0] - 12);
    text(item.text, COLS.item[0] + 6, base, { size: item.size });
    const qty = fitted(regular, drawable(regular, r.qty), 12, COLS.qty[1] - COLS.qty[0] - 8);
    centred(qty.text, COLS.qty, base, { size: qty.size });
    const sq = 13;
    page.drawRectangle({ x: (COLS.check[0] + COLS.check[1] - sq) / 2, y: at(top + (ROW + sq) / 2), width: sq, height: sq,
      borderColor: ink, borderWidth: 0.9, color: rgb(1, 1, 1) });
    top += ROW;
  }
  line(LEFT, RIGHT, top, 0.5, rgb(0.6, 0.6, 0.6));

  // Who made it, on the last page.
  if (top + 30 + SIGN > BOTTOM + 30) {
    newPage();
    top = 70;
  }
  const sign = top + 46;
  text('Fabricated by:', LEFT, sign, { font: bold, size: 11 });
  line(LEFT + 80, 300, sign + 2);
  text('Signature:', 318, sign, { font: bold, size: 11 });
  line(378, RIGHT, sign + 2);
  text('Date:', LEFT, sign + 30, { font: bold, size: 11 });
  line(LEFT + 80, 300, sign + 32);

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

const BOX = String.fromCodePoint(0x2610);    // a ballot box, as Word's own check boxes use

/** A run: its text, bold or not, its size in half-points, its colour. */
function run(words, { b = false, i = false, sz = null, color = null, font = null } = {}) {
  const props = [font ? `<w:rFonts w:ascii="${font}" w:eastAsia="${font}" w:hAnsi="${font}"/>` : '',
    b ? '<w:b/><w:bCs/>' : '', i ? '<w:i/><w:iCs/>' : '', color ? `<w:color w:val="${color}"/>` : '',
    sz ? `<w:sz w:val="${sz}"/><w:szCs w:val="${sz}"/>` : ''].join('');
  return `<w:r>${props ? `<w:rPr>${props}</w:rPr>` : ''}<w:t xml:space="preserve">${esc(words)}</w:t></w:r>`;
}
const tab = (props = '') => `<w:r>${props ? `<w:rPr>${props}</w:rPr>` : ''}<w:tab/></w:r>`;
const para = (ppr, ...runs) => `<w:p>${ppr ? `<w:pPr>${ppr}</w:pPr>` : ''}${runs.join('')}</w:p>`;

// The box's lines as `fillChecklistXml` rebuilds them: the label right-aligned
// to the colon's stop, the blanks after it. 14pt, the size its stops are for.
const BOX_TABS = '<w:tabs><w:tab w:val="right" w:pos="2430"/><w:tab w:val="left" w:pos="2560"/><w:tab w:val="right" w:pos="4300"/></w:tabs>';
const boxLine = (label, blanks) => para(`${BOX_TABS}<w:spacing w:after="120"/>`,
  tab('<w:b/><w:bCs/><w:sz w:val="28"/><w:szCs w:val="28"/>'), run(label, { b: true, sz: 28 }),
  tab('<w:sz w:val="28"/><w:szCs w:val="28"/>'), run(blanks, { sz: 28 }));

const EMU = 12700;                  // per point
const LOGO_PT = 52;

function logoRun() {
  const e = LOGO_PT * EMU;
  return `<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${e}" cy="${e}"/>`
    + '<wp:docPr id="1" name="Logo" descr="Stella Marine"/><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">'
    + '<pic:pic><pic:nvPicPr><pic:cNvPr id="1" name="logo.png"/><pic:cNvPicPr/></pic:nvPicPr>'
    + '<pic:blipFill><a:blip r:embed="rIdLogo"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>'
    + `<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${e}" cy="${e}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr>`
    + '</pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>';
}

/** The production number and due date, in a text box at the right of the logo. */
function boxRun() {
  return '<w:r><w:pict>'
    + '<v:shapetype id="_x0000_t202" coordsize="21600,21600" o:spt="202" path="m,l,21600r21600,l21600,xe">'
    + '<v:stroke joinstyle="miter"/><v:path gradientshapeok="t" o:connecttype="rect"/></v:shapetype>'
    + '<v:shape id="ProductionBox" o:spid="_x0000_s1025" type="#_x0000_t202" filled="f" stroked="f" '
    + 'style="position:absolute;margin-left:0;margin-top:2pt;width:222pt;height:58pt;z-index:251659264;'
    + 'mso-position-horizontal:right;mso-position-horizontal-relative:margin;mso-position-vertical-relative:text">'
    + '<v:textbox inset="0,0,0,0"><w:txbxContent>'
    // As many as fit after the value's stop, in Calibri at 14pt: one more wraps.
    + boxLine('Production Number:', '____________')
    + boxLine('Due Date:', '___/___/____')
    + '</w:txbxContent></v:textbox><w10:wrap anchorx="margin"/></v:shape></w:pict></w:r>';
}

// Item, Qty, Checked across the A4 page's width inside 2 cm margins.
const GRID = [6860, 1240, 1538];
const cell = (w, body, { fill = null, center = false } = {}) => `<w:tc><w:tcPr><w:tcW w:w="${w}" w:type="dxa"/>`
  + `${fill ? `<w:shd w:val="clear" w:color="auto" w:fill="${fill}"/>` : ''}<w:vAlign w:val="center"/></w:tcPr>`
  + para(center ? '<w:jc w:val="center"/>' : '', body) + '</w:tc>';

function table(rows) {
  const head = '<w:tr><w:trPr><w:tblHeader/><w:trHeight w:val="440"/></w:trPr>'
    + cell(GRID[0], run('Item', { b: true }), { fill: 'CCCCCC' })
    + cell(GRID[1], run('Qty', { b: true }), { fill: 'CCCCCC', center: true })
    + cell(GRID[2], run('Checked', { b: true }), { fill: 'CCCCCC', center: true }) + '</w:tr>';
  const body = rows.map((r, i) => {
    const fill = i % 2 ? 'EDEDED' : null;
    return '<w:tr><w:trPr><w:cantSplit/><w:trHeight w:val="520"/></w:trPr>'
      + cell(GRID[0], run(r.item, { sz: 24 }), { fill })
      + cell(GRID[1], run(r.qty, { sz: 24 }), { fill, center: true })
      + cell(GRID[2], run(BOX, { sz: 32, font: 'MS Gothic' }), { fill, center: true }) + '</w:tr>';
  }).join('');
  return '<w:tbl><w:tblPr><w:tblW w:w="5000" w:type="pct"/><w:tblLayout w:type="fixed"/>'
    + '<w:tblBorders><w:bottom w:val="single" w:sz="4" w:space="0" w:color="999999"/></w:tblBorders>'
    + '<w:tblCellMar><w:left w:w="113" w:type="dxa"/><w:right w:w="113" w:type="dxa"/></w:tblCellMar><w:tblLook w:val="0000"/></w:tblPr>'
    + `<w:tblGrid>${GRID.map((w) => `<w:gridCol w:w="${w}"/>`).join('')}</w:tblGrid>${head}${body}</w:tbl>`;
}

// The sign-off, where the PDF has it: each line drawn by a stop's leader,
// from a stop of its own so the lines start together.
const SIGN_TABS = '<w:tabs><w:tab w:val="left" w:pos="1600"/><w:tab w:val="left" w:leader="underscore" w:pos="4860"/>'
  + '<w:tab w:val="left" w:pos="5220"/><w:tab w:val="left" w:pos="6420"/><w:tab w:val="right" w:leader="underscore" w:pos="9620"/></w:tabs>';

function documentXml({ model, source, rows, logo }) {
  return `${DECL}<w:document ${xmlns('w', 'r', 'wp', 'a', 'pic', 'v', 'o', 'w10')}><w:body>`
    + para('<w:spacing w:after="0"/>', logo ? logoRun() : '', boxRun())
    + para('<w:pBdr><w:bottom w:val="single" w:sz="4" w:space="4" w:color="999999"/></w:pBdr><w:spacing w:after="160"/>')
    + para('<w:jc w:val="center"/><w:spacing w:after="40"/>', run(`${model} - `, { b: true, sz: 28 }), run('Fabrication Checklist', { sz: 28 }))
    + (source ? para('<w:jc w:val="center"/><w:spacing w:after="200"/>', run(source, { sz: 20, color: '545454' })) : para('<w:spacing w:after="120"/>'))
    + table(rows)
    + para(`${SIGN_TABS}<w:spacing w:before="600" w:after="360"/>`, run('Fabricated by:', { b: true }), tab(), tab(), tab(),
      run('Signature:', { b: true }), tab(), tab())
    + para(`${SIGN_TABS}<w:spacing w:after="0"/>`, run('Date:', { b: true }), tab(), tab())
    + '<w:sectPr><w:headerReference w:type="default" r:id="rIdHeader"/><w:footerReference w:type="default" r:id="rIdFooter"/>'
    + '<w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1000" w:right="1134" w:bottom="1000" w:left="1134" w:header="567" w:footer="567" w:gutter="0"/>'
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
    + '<Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/>'
    + over('/word/document.xml', `${TYPE}.document.main+xml`) + over('/word/styles.xml', `${TYPE}.styles+xml`)
    + over('/word/settings.xml', `${TYPE}.settings+xml`) + over('/word/header1.xml', `${TYPE}.header+xml`)
    + over('/word/footer1.xml', `${TYPE}.footer+xml`) + '</Types>';
}

const rels = (list) => `${DECL}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">`
  + list.map(([id, type, target]) => `<Relationship Id="${id}" Type="${type}" Target="${target}"/>`).join('') + '</Relationships>';

/**
 * The checklist as a Word file, laid out as the PDF is. No document
 * properties part: Word does without one, and its schema would name a site
 * the board's code is checked never to (tests: code from other sites).
 * @param {{fileTitle: string, model: string, source?: string,
 *          rows: Array<{item: string, qty: string}>, logo?: Uint8Array|null}} data
 * @returns {Promise<Uint8Array>}
 */
export async function buildFabDocx({ fileTitle, model, source = '', rows, logo = null }) {
  const JSZip = await jszip();
  const zip = new JSZip();
  const put = (path, data) => zip.file(path, data, { createFolders: false });
  put('[Content_Types].xml', contentTypes());
  put('_rels/.rels', rels([['rId1', `${REL}/officeDocument`, 'word/document.xml']]));
  put('word/_rels/document.xml.rels', rels([
    ['rIdStyles', `${REL}/styles`, 'styles.xml'],
    ['rIdSettings', `${REL}/settings`, 'settings.xml'],
    ['rIdHeader', `${REL}/header`, 'header1.xml'],
    ['rIdFooter', `${REL}/footer`, 'footer1.xml'],
    ...(logo ? [['rIdLogo', `${REL}/image`, 'media/logo.png']] : []),
  ]));
  put('word/document.xml', documentXml({ model, source, rows: rows ?? [], logo }));
  put('word/styles.xml', STYLES);
  put('word/settings.xml', SETTINGS);
  put('word/header1.xml', headerXml(fileTitle));
  put('word/footer1.xml', footerXml());
  if (logo) put('word/media/logo.png', logo);
  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
}
