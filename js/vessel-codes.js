// vessel-codes.js — Stella code derivation, boat grouping, board labels.
//
// The manufacturer issues concept hull codes to conceal unreleased vessel
// models, so a Stella item code (XX16) and the model actually used in practice
// (XX06) can differ. Which one the floor uses is a HUMAN decision — it cannot be
// derived. This module derives what can be derived and resolves the rest
// through the hand-maintained `display` field.

// ---------------------------------------------------------------------------
// THE BUILDER IS CONFIGURATION, NOT SOURCE.
//
// A vessel-coded item code carries the boat builder's marker and then the
// model: SWD4PD + ZZZ + XX02, where ZZZ stands for the marker in every example
// in this codebase. The ERP's production descriptions name the builder in
// front of its model the same way. Both belong to the builder, and the repo is
// public, so neither is written here: they come from the board settings
// (`settings/board`, `builders: [{ name, marker }]`) through `setBuilders`,
// before anything is derived. See the private SETUP document.
//
// Until then no item carries a vessel code, and the board refuses to import or
// publish (`buildersConfigured`) rather than print a sheet with every boat
// missing from it.
// ---------------------------------------------------------------------------

let codeRe = null;    // the marker, then the code: what `stellaCode` reads
let modelRe = null;   // the builder's name, then its model, in a description

/** A builder's name as a pattern: words as written, any run of spaces between. */
const namePattern = (name) => name.split(/\s+/)
  .map((w) => w.replace(/[^A-Za-z0-9]/g, (c) => `[${c}]`))
  .join(String.raw`\s+`);

/**
 * Set the builders whose vessel codes the board reads.
 *
 * A marker is letters and digits only; a name is letters, digits, spaces and
 * `&'.-`. Anything else is ignored rather than turned into a pattern.
 *
 * @param {Array<{name?: string, marker?: string}>} builders
 * @returns {boolean} whether any marker is now set
 */
export function setBuilders(builders) {
  const list = Array.isArray(builders) ? builders : [];
  const pick = (key, ok) => [...new Set(list.map((b) => String(b?.[key] ?? '').trim())
    .filter((v) => v && ok.test(v)))]
    // Longest first, so a marker that begins another cannot cut it short.
    .sort((a, b) => b.length - a.length);
  const markers = pick('marker', /^[A-Za-z0-9]+$/);
  const names = pick('name', /^[A-Za-z0-9 &'.-]+$/);

  // Everything after the marker is the code. Anchoring on the marker rather
  // than on the first digit is what makes SWD4PDZZZXX02 resolve to XX02 and not
  // 4PDZZZ. A code may join two models with '/' or '-' (XX01/XX02, XX68-72);
  // without the '-' such an item read as carrying no code at all, so it was
  // never asked about and never reached the codes page.
  codeRe = markers.length
    ? new RegExp(String.raw`(?:${markers.join('|')})([A-Z0-9/-]+?)(?:\(\d+\)|\/\d+)?$`, 'i')
    : null;
  modelRe = names.length
    ? new RegExp(String.raw`(?:${names.map(namePattern).join('|')})\s+([0-9][0-9A-Z/\s]*?)\s*(?:-|$)`, 'i')
    : null;
  return Boolean(codeRe);
}

/** Can vessel codes be read at all? False until the builders are set. */
export const buildersConfigured = () => Boolean(codeRe);

// ---------------------------------------------------------------------------
// THE MODEL LIST USED TO BE STORED UNDER THE BUILDER'S NAME.
//
// `models` is the field now. A record written before the rename carries its
// list under the old key: it is read as `models` here, and the store rewrites it
// the first time a manager loads the codes (see `Store.loadCodes`). Old backup
// files load through the same door.
//
// TRANSITIONAL. Once every record and every kept backup has been rewritten,
// this block and its one mention of the old key go. See the private SETUP
// document.
// ---------------------------------------------------------------------------

export const LEGACY_MODELS_KEY = 'riviera';

/**
 * Read a code map written before the rename.
 * @returns {{map: Object, upgraded: string[]}} the map with `models` in place of
 *   the old key, and the codes that needed it
 */
export function upgradeCodeMap(map) {
  const out = {};
  const upgraded = [];
  for (const [code, entry] of Object.entries(map ?? {})) {
    if (!entry || typeof entry !== 'object' || !Object.hasOwn(entry, LEGACY_MODELS_KEY)) {
      out[code] = entry;
      continue;
    }
    const { [LEGACY_MODELS_KEY]: legacy, ...rest } = entry;
    out[code] = { ...rest, models: rest.models ?? legacy ?? [] };
    upgraded.push(code);
  }
  return { map: out, upgraded };
}

// Product wording per item-code prefix. {code} is the resolved display code.
// Ordered: the first matching prefix wins.
export const PRODUCT_TEMPLATE = [
  ['SGD', '{code} Garage Door'],
  ['STL', '{code} Launcher'],
  ['SBL', 'Boarding Ladder {code}'],
  // The four-point dog mechanism is ordered apart from its door; under the
  // door's wording the sheet named it as a door. The inventory calls it a dog
  // mechanism; the board says Door Mechanism, which reads plainer here (Pete,
  // 15 Dec 2026). Above SWD, which it also begins with.
  ['SWD4PD', '4 Point Door Mechanism {code}'],
  ['SWD', 'Watertight Door {code}'],
  ['SHC', 'Helm Seat Box {code}'],
  ['SRL', '{code}'],
  ['SL',  '{code}'],
];

// Item-code prefixes that carry a vessel code at all. ST* is watermakers but
// STL* is tender launchers, so the check has to be specific.
//
// SDC is deliberately ABSENT. Some davits are built for a specific boat and say
// so in the code; most are not, and a generic davit has no boat to record.
// Adding the prefix would work — `stellaCode` already tells them apart — but it
// makes the manufacturer's own model codes into vessel codes, which every
// deployment would then be asked to resolve on its next import. That is a
// decision, not a detail.
const VESSEL_CODED_PREFIXES = ['SL', 'SRL', 'SBL', 'SGD', 'STL', 'SWD', 'SHC'];

/** The Stella code — the token after the marker. Null when the item carries none. */
export function stellaCode(inventoryId) {
  const m = codeRe?.exec(String(inventoryId ?? ''));
  return m ? m[1].toUpperCase() : null;
}

/** Does this item code belong to a vessel-coded product line? */
export function isVesselCoded(inventoryId) {
  const u = String(inventoryId ?? '').toUpperCase();
  if (u.includes('COMMISSION') || u.startsWith('SLPOWER')) return false;
  return VESSEL_CODED_PREFIXES.some((p) => u.startsWith(p));
}

// ---------------------------------------------------------------------------
// BOAT GROUPS
//
// Two or more Stella codes can name the same boat. The map is keyed on the
// Stella code, so SLZZZXX01(24) and SHCELECPLINTHZZZXX11 became independent
// entries and nothing ever compared them.
//
// Grouping is MANUAL, via the `boat` field. It has to be: the upstream codes
// are not consistently managed, so no derivable signal gets this right.
//
//   - 06 / XX16 / XX05 are one boat. The manufacturer call it XX06 and also XX15;
//     `06` was a lazy office entry for XX06. Their manufacturer models do not match
//     as strings, so a model-matching rule splits them wrongly.
//   - 06 and XX05 share the hull prefix 0000 — but hull prefixes are a third
//     code system and a XX06-model part can be fitted to a 0000 hull, so hull
//     is not evidence of identity either.
//
// A shared manufacturer model is still a good SUGGESTION for a code nobody has
// assigned yet, so it seeds the group for un-assigned codes only. The moment a
// human sets `boat`, that wins — in both directions. Two codes sharing a model
// but carrying different `boat` values stay split, because someone said so.
// ---------------------------------------------------------------------------

/** The group key for a code: explicit when assigned, else null. */
export const boatOf = (codeMap, code) => codeMap[code]?.boat ?? null;

/**
 * Partition the code map into boat groups.
 * @returns {Array<{codes: string[], models: string[], boat: string|null, assigned: boolean}>}
 */
export function aliasGroups(codeMap) {
  const parent = new Map();
  const find = (x) => {
    while (parent.get(x) !== x) { parent.set(x, parent.get(parent.get(x))); x = parent.get(x); }
    return x;
  };
  const union = (a, b) => { const ra = find(a), rb = find(b); if (ra !== rb) parent.set(ra, rb); };

  for (const code of Object.keys(codeMap)) if (!parent.has(code)) parent.set(code, code);

  // 1. Explicit assignment is authoritative.
  const byBoat = new Map();
  for (const code of Object.keys(codeMap)) {
    const boat = boatOf(codeMap, code);
    if (!boat) continue;
    const key = boat.toUpperCase();
    if (byBoat.has(key)) union(code, byBoat.get(key));
    else byBoat.set(key, code);
  }

  // 2. THE DISPLAY IS THE BOAT, so two codes printing the same thing are one
  //    boat whatever their stored key says.
  //
  //    This is what makes the model self-healing. `boat` and `display` are
  //    written together now, but Firestore still holds entries from before they
  //    were aligned — XX01 stored with boat 'XX11' — and a code given the
  //    display 'XX01' by hand takes boat 'XX01'. Grouping on the key alone put
  //    those on two rows that both printed XX01, which is precisely the
  //    confusion the page exists to remove. No migration needed: they merge on
  //    what they print.
  const byDisplay = new Map();
  for (const [code, entry] of Object.entries(codeMap)) {
    const d = entry?.display;
    if (!d) continue;
    const key = String(d).trim().toUpperCase();
    if (byDisplay.has(key)) union(code, byDisplay.get(key));
    else byDisplay.set(key, code);
  }

  // 3. A shared manufacturer model only suggests a group, and only for codes nobody
  //    has assigned. Never merge across two different explicit assignments.
  const byModel = new Map();
  for (const [code, entry] of Object.entries(codeMap)) {
    for (const model of entry?.models ?? []) {
      const key = String(model).toUpperCase();
      const seen = byModel.get(key);
      if (!seen) { byModel.set(key, code); continue; }
      const a = boatOf(codeMap, code);
      const b = boatOf(codeMap, seen);
      if (a && b && a.toUpperCase() !== b.toUpperCase()) continue;   // deliberately split
      union(code, seen);
    }
  }

  const groups = new Map();
  for (const code of Object.keys(codeMap)) {
    const root = find(code);
    if (!groups.has(root)) groups.set(root, []);
    groups.get(root).push(code);
  }

  return [...groups.values()]
    .map((codes) => {
      const models = new Set();
      let boat = null;
      let display = null;
      for (const c of codes) {
        for (const m of codeMap[c]?.models ?? []) models.add(String(m).toUpperCase());
        boat ??= boatOf(codeMap, c);
        // A confirmed display speaks for the group; fall back to any display.
        if (codeMap[c]?._confirmed && codeMap[c]?.display) display ??= codeMap[c].display;
      }
      for (const c of codes) display ??= codeMap[c]?.display;
      // Report the boat as what it prints. The stored key may still be a legacy
      // value; the display is the identity.
      return {
        codes: codes.sort(), models: [...models].sort(),
        boat: display ?? boat, assigned: Boolean(boat ?? display),
      };
    })
    .sort((a, b) => a.codes[0].localeCompare(b.codes[0]));
}

/**
 * Resolve the display code for every Stella code, applying alias groups.
 *
 * Within a group: a confirmed entry supplies the display code. Two confirmed
 * entries that disagree are a conflict — surfaced, never silently resolved.
 * A group with no confirmed entry needs a decision and is surfaced too, using
 * its existing value provisionally.
 *
 * @returns {{display: Map<string,string>, groups: Array, conflicts: Array, undecided: Array}}
 */
export function resolveDisplays(codeMap) {
  const display = new Map();
  const conflicts = [];
  const undecided = [];
  const groups = aliasGroups(codeMap);

  for (const group of groups) {
    const entries = group.codes.map((c) => ({ code: c, ...(codeMap[c] ?? {}) }));
    const confirmed = entries.filter((e) => e._confirmed);
    const distinct = [...new Set(confirmed.map((e) => e.display).filter(Boolean))];

    let chosen;
    if (distinct.length === 1) {
      chosen = distinct[0];
    } else if (distinct.length > 1) {
      // Two hand-confirmed answers for one boat. Do not guess.
      chosen = distinct[0];
      conflicts.push({
        codes: group.codes,
        models: group.models,
        values: confirmed.filter((e) => e.display).map((e) => ({ code: e.code, display: e.display })),
      });
    } else {
      // Nothing confirmed — keep whatever is there, flag for a decision.
      chosen = entries.find((e) => e.display)?.display || group.codes[0];
      undecided.push({ codes: group.codes, models: group.models, provisional: chosen });
    }

    for (const c of group.codes) display.set(c, chosen);
  }

  // Codes whose display now differs from what the raw map holds — i.e. the
  // ones the alias rule corrected. Worth showing on the vessel codes page.
  for (const group of groups) {
    group.display = display.get(group.codes[0]);
    group.corrected = group.codes.filter((c) => (codeMap[c]?.display ?? c) !== display.get(c));
  }

  return { display, groups, conflicts, undecided };
}

/** Display code for one Stella code, honouring alias groups. */
export function displayFor(code, resolved, codeMap = {}) {
  if (!code) return null;
  return resolved?.display?.get(code) ?? codeMap[code]?.display ?? code;
}

/**
 * Wrap a display code in this item's product wording.
 * 'XX03' + SGDZZZXX03 -> 'XX03 Garage Door'.
 */
export function applyTemplate(inventoryId, displayCode) {
  const inv = String(inventoryId ?? '').toUpperCase();
  for (const [prefix, tmpl] of PRODUCT_TEMPLATE) {
    if (inv.startsWith(prefix)) return tmpl.replace('{code}', displayCode).trim();
  }
  return displayCode;
}

/**
 * Full board label for a vessel-coded item — 'XX03 Garage Door',
 * 'Boarding Ladder XX06'. Null when the item carries no vessel code.
 */
export function labelFor(inventoryId, resolved, codeMap = {}) {
  const code = stellaCode(inventoryId);
  if (!code) return null;
  return applyTemplate(inventoryId, displayFor(code, resolved, codeMap));
}

/**
 * Derive the code cross-reference from an export — the columns that CAN be
 * derived. Merged into the stored map without ever overwriting a `display`.
 * @returns {Object} code -> { models[], hull_prefix[], items[], descriptions[], count }
 */
export function deriveFromRows(rows) {
  const out = {};
  for (const r of rows) {
    const inv = String(r['Inventory ID'] ?? '');
    if (!isVesselCoded(inv)) continue;
    const code = stellaCode(inv);
    if (!code) continue;

    const e = (out[code] ??= {
      models: new Set(), hull_prefix: new Set(), items: new Set(),
      descriptions: new Set(), count: 0,
    });
    e.items.add(inv);
    e.count += 1;

    const prodDesc = String(r['Production Description'] ?? '').trim();
    if (prodDesc) e.descriptions.add(prodDesc);

    const blob = `${r['Description'] ?? ''} ${prodDesc}`;
    const h = /Used by\s*([A-Z0-9]+)\s*\//i.exec(blob);
    if (h) e.hull_prefix.add(h[1].toUpperCase());

    // The builder's own name for the boat, where the description gives one.
    const dm = modelRe?.exec(prodDesc);
    if (dm) e.models.add(dm[1].trim().replace(/\s*\/\s*/g, '/').toUpperCase());
  }
  return Object.fromEntries(
    Object.entries(out).map(([k, v]) => [k, {
      models: [...v.models].sort(),
      hull_prefix: [...v.hull_prefix].sort(),
      items: [...v.items].sort(),
      descriptions: [...v.descriptions],
      count: v.count,
    }]),
  );
}

/**
 * Codes in this export that the map has never seen.
 *
 * Upstream does not manage these consistently, so a new code must never be
 * auto-accepted — the board would print a guess. Each one is handed to the
 * manager with what can be derived and the choices available.
 *
 * @returns {Array<{code, models[], hull_prefix[], items[], descriptions[],
 *                  count, suggestion: {stella, model: string|null}}>}
 */
export function detectNewCodes(rows, codeMap) {
  const derived = deriveFromRows(rows);
  return Object.entries(derived)
    .filter(([code]) => !codeMap[code])
    .map(([code, v]) => ({
      code,
      ...v,
      suggestion: {
        // What the item code itself says — always available.
        stella: code,
        // What the ERP description says the manufacturer calls it — often absent.
        model: v.models[0] ?? null,
      },
    }))
    .sort((a, b) => a.code.localeCompare(b.code));
}

// ---------------------------------------------------------------------------
// BOATS FOR THE CODES PAGE
//
// The display code IS the boat. That is the identity everyone actually uses —
// the floor reads "XX06", not "XX16" — so it is the key, the first column, and
// the thing you edit. `boat` still stores it, but the two are kept equal: a row
// whose display says one thing and whose grouping key says another was the main
// source of confusion on the old page, where XX01 and XX11 sat on separate
// lines despite printing the same code.
//
// Category comes from the item codes a boat carries, through the same prefix
// rules the board uses. A boat usually has several — a XX06 has a lifter AND a
// boarding ladder — so there are two ways to look at it:
//
//   'boats'    one line per boat, tagged with its PRIMARY category
//   'products' one line per boat per category, so the XX06 lifter and the
//              XX06 boarding ladder are separate rows
// ---------------------------------------------------------------------------

// Which category speaks for a boat when it has several. Lifters first because
// that is the product line most boats are known by, rotary next, then the rest
// in board order.
export const CATEGORY_PRIORITY = [
  'Cylinder lifters',
  'Rotary Lifters',
  'Launchers, Doors & Chocks',
  'Ladders and Chairs',
  'Davits',
];

const categoryRank = (c) => {
  const i = CATEGORY_PRIORITY.indexOf(c);
  return i === -1 ? CATEGORY_PRIORITY.length : i;
};

/**
 * One row per boat, or one row per boat per product category.
 *
 * @param {Object} codeMap
 * @param {(inv:string)=>({category:string|null})} classify  from rules.js
 * @param {{mode:'boats'|'products'}} opts
 */
/** Customer order numbers seen for a set of item codes, deduped. */
function ordersFor(items, facts) {
  if (!facts) return [];
  const out = new Set();
  for (const i of items) for (const o of facts.get(i)?.orders ?? []) out.add(o);
  return [...out].sort();
}

/**
 * Hulls for a set of items, from the export where it is available.
 *
 * THE STORED MAP KEEPS HULLS AGAINST THE CODE, and a code can cover several
 * products — so a hull belonging to one of them appeared against all of them.
 * A seat box fitted to another boat's hull put that hull on the watertight
 * door's line as well, which is a claim about the door that nothing in the data
 * supports.
 *
 * Falls back to the code's stored hulls when there is no export to read, so a
 * page with no import behind it still shows something, just less precisely.
 */
function hullsFor(items, codes, codeMap, facts) {
  if (facts && items.length) {
    const out = new Set();
    let known = false;
    for (const i of items) {
      const h = facts.get(i)?.hulls;
      // AN EMPTY LIST IS NOT KNOWLEDGE. `[]` is truthy, so a product the export
      // mentions but never ties to a hull counted as "we know, and the answer
      // is none" — which suppressed the fall-back below and printed a blank
      // hull for products whose boat has a perfectly good hull family recorded.
      if (!h?.length) continue;
      known = true;
      for (const x of h) out.add(x);
    }
    if (known) return [...out].sort();
  }
  return [...new Set(codes.flatMap((c) => codeMap[c]?.hull_prefix ?? []))].sort();
}

/**
 * A hull reference inside a "Used by" clause: a code, a slash, a hull number.
 *
 * NO SHAPE RULE ON THE CODE. This used to insist on letters-digits-letters,
 * which cannot express a family written digits-letter-digit — the match then
 * started mid-token, and two whole families were stored under the same wrong
 * two-character stub. Requiring a letter, to keep capacities out, silently drops
 * an all-numeric family for the same reason: the rule described some of the
 * codes rather than the thing that makes one a hull.
 *
 * So the code is whatever precedes the slash, and the HULL NUMBER decides.
 * Group 2 matches only when it disqualifies the whole thing:
 *   - digits with a letter hard against them are a model pair or a unit
 *     (one product built for two models, or a capacity such as 450/500KG);
 *   - digits followed by another /digits are a capacity run or a date.
 * A hull number is followed by a space, a comma, a bracket or nothing.
 */
const HULL_RE = /\b([A-Z0-9]{2,10})\s*\/\s*[0-9]{1,4}(?![0-9])([A-Z]|\s*\/\s*[0-9])?/gi;

/**
 * What the latest export knows about each item code.
 *
 * The code map holds item codes and nothing else about them — it is a map of
 * boats, not an order book. The codes page needs more: the customer's order
 * number, the item's own description, and the hulls THIS item was fitted to.
 *
 * Optional throughout. With no rows this is empty and the page shows what it
 * always showed.
 *
 * @param {Array<Object>} rows RawRow[] from the latest import
 * @returns {Map<string, {description: string, orders: string[], hulls: string[]}>}
 */
export function itemFacts(rows) {
  const out = new Map();
  for (const r of rows ?? []) {
    const inv = String(r['Inventory ID'] ?? '').trim();
    if (!inv) continue;
    if (!out.has(inv)) out.set(inv, { description: '', orders: new Set(), hulls: new Set() });
    const f = out.get(inv);
    const desc = String(r['Item Description'] ?? '').trim();
    if (desc && !f.description) f.description = desc;
    const order = String(r['Customer Order Nbr.'] ?? '').trim();
    if (order) f.orders.add(order);
    // EVERY hull in the "Used by" clause, not just the first: "Used by
    // XX01/010, /011, XX02/002" names two boats, and reading one of them is how
    // a hull went missing from the line it belonged to.
    //
    // Anchored on "Used by" still: outside that clause the same shape is hose
    // sizes, due dates, project numbers and item codes.
    const blob = `${r['Description'] ?? ''} ${r['Production Description'] ?? ''}`;
    for (const clause of blob.matchAll(/Used\s*by\s*([^.;]*)/gi)) {
      for (const m of clause[1].matchAll(HULL_RE)) {
        if (m[2]) continue;                  // a model pair, a unit, or a date
        f.hulls.add(m[1].toUpperCase());
      }
    }
  }
  for (const f of out.values()) {
    f.orders = [...f.orders].sort();
    f.hulls = [...f.hulls].sort();
  }
  return out;
}

/** Bumped whenever the hull rule changes, so stored hulls are re-read. */
export const HULL_RULE_REV = 2;
/** Reserved key in the stored facts object. Never an item code. */
export const FACTS_REV_KEY = '_hullRule';

/**
 * Fold a fresh reading of the export into the stored one.
 *
 * THE PRODUCT LIST IS A TOTAL, NOT A SNAPSHOT. An applied import keeps only
 * open rows, so read from those alone a product vanishes from the code sheet
 * the moment its last order closes — and a boat's fitments are no less true for
 * nobody having ordered one this month.
 *
 * Hulls and descriptions accumulate; nothing is removed automatically. A line
 * that has genuinely gone away is hidden by hand, which is a deliberate act and
 * reversible. See `sheetHidden`.
 *
 * @param {Object} stored  plain object, as it comes back from the store
 * @param {Map} fresh      from `itemFacts`
 * @returns {Object} inventoryId -> { description, hulls[] }
 */
export function mergeItemFacts(stored, fresh) {
  const out = {};
  // Hulls accumulate and are never dropped automatically — except when the rule
  // that read them has changed. The text they came from is not kept, so a stored
  // hull cannot be re-checked; the only honest move is to drop them and read
  // them again from this export. Descriptions are untouched, and the list
  // rebuilds on the next import like it did the first time.
  const stale = Number(stored?.[FACTS_REV_KEY] ?? 0) !== HULL_RULE_REV;
  for (const [inv, f] of Object.entries(stored ?? {})) {
    if (inv === FACTS_REV_KEY) continue;
    out[inv] = { description: f?.description ?? '', hulls: stale ? [] : [...(f?.hulls ?? [])] };
  }
  for (const [inv, f] of (fresh ?? new Map()).entries()) {
    const now = out[inv] ?? { description: '', hulls: [] };
    out[inv] = {
      // A description that has been filled in is not replaced by a blank one.
      description: f.description || now.description,
      hulls: [...new Set([...now.hulls, ...(f.hulls ?? [])])].sort(),
    };
  }
  out[FACTS_REV_KEY] = HULL_RULE_REV;
  return out;
}

/** Were the stored hulls read by a rule we have since replaced? */
export const factsAreStale = (obj) => Number(obj?.[FACTS_REV_KEY] ?? 0) !== HULL_RULE_REV;

/** The stored facts object, as the Map the rest of this module expects. */
export const factsFromStore = (obj) => new Map(Object.entries(obj ?? {})
  .filter(([inv]) => inv !== FACTS_REV_KEY)
  .map(([inv, f]) => [inv, { description: f?.description ?? '', orders: [], hulls: f?.hulls ?? [] }]));

export function boatRows(codeMap, classify, { mode = 'boats', facts = null } = {}) {
  const groups = aliasGroups(codeMap);

  const built = groups.map((g) => {
    const display = codeMap[g.codes.find((c) => codeMap[c]?._confirmed) ?? g.codes[0]]?.display
      ?? g.boat ?? g.codes[0];

    // Item codes bucketed by the board category their prefix resolves to.
    const byCategory = new Map();
    const models = new Set();
    const hulls = new Set();
    for (const code of g.codes) {
      const e = codeMap[code] ?? {};
      for (const m of e.models ?? []) models.add(m);
      for (const h of e.hull_prefix ?? []) hulls.add(h);
      for (const item of e.items ?? []) {
        const { category } = classify(item);
        if (!category) continue;
        if (!byCategory.has(category)) byCategory.set(category, []);
        byCategory.get(category).push({ item, code });
      }
    }

    const categories = [...byCategory.keys()].sort((a, b) => categoryRank(a) - categoryRank(b));
    return {
      display,
      boat: g.boat ?? display,
      codes: g.codes,
      confirmed: g.codes.some((c) => codeMap[c]?._confirmed),
      models: [...models].sort(),
      // What the code sheet's Model column prints: the override where one is
      // set, every derived code otherwise.
      model: modelFor(g, codeMap),
      modelSet: g.codes.some((c) => String(codeMap[c]?.sheetModel ?? '').trim()),
      hulls: [...hulls].sort(),
      byCategory,
      categories,
      primaryCategory: categories[0] ?? null,
      itemCount: [...byCategory.values()].reduce((n, v) => n + v.length, 0),
      orders: ordersFor(g.codes.flatMap((c) => codeMap[c]?.items ?? []), facts),
      // Kept off the printed sheet by hand — an old line nobody builds any more.
      // It stays on this page, so hiding is visible and reversible.
      sheetHidden: g.codes.some((c) => codeMap[c]?.sheetHidden === true),
    };
  });

  if (mode === 'products') {
    // A boat appears once per category it builds for, so the XX06 lifter and
    // the XX06 boarding ladder are separate lines.
    return built
      .flatMap((b) => (b.categories.length ? b.categories : [null]).map((category) => {
        const codes = category
          ? [...new Set(b.byCategory.get(category).map((x) => x.code))].sort()
          : b.codes;
        // HULLS AND MODEL CODES BELONG TO THESE CODES, not to the boat. This
        // narrowed the item codes and left the rest of the row alone, so a
        // lifter line listed every hull the boat had ever been fitted to —
        // including hulls that belong to a different product entirely.
        //
        // THE FALL-BACK NARROWS TOO. Widening it to the whole boat, to fill in a
        // product whose own code had no family recorded, put a sibling
        // product's hulls on the line instead — a door borrowed the hulls of
        // the seat box beside it, which is this same bug wearing hull_prefix
        // instead of item facts. A hull nobody can attribute to the line is
        // worse on the floor than no hull at all, so a blank stays blank.
        const group = { codes };
        return {
          ...b,
          category,
          items: category ? b.byCategory.get(category) : [],
          codes,
          hulls: hullsFor(category ? b.byCategory.get(category).map((x) => x.item) : [],
            codes, codeMap, facts),
          models: [...new Set(codes.flatMap((c) => codeMap[c]?.models ?? []))].sort(),
          model: modelFor(group, codeMap),
          modelSet: codes.some((c) => String(codeMap[c]?.sheetModel ?? '').trim()),
          orders: ordersFor((category ? b.byCategory.get(category) : []).map((x) => x.item), facts),
        };
      }))
      .sort((a, x) => categoryRank(a.category) - categoryRank(x.category)
        || a.display.localeCompare(x.display));
  }

  return built
    .map((b) => ({
      ...b,
      category: b.primaryCategory,
      items: [...b.byCategory.values()].flat(),
    }))
    .sort((a, x) => categoryRank(a.category) - categoryRank(x.category)
      || a.display.localeCompare(x.display));
}

/**
 * Existing boats, for the "add to an existing code" dropdown.
 * @returns {Array<{boat, codes[], display}>}
 */
/**
 * What the Model column prints for a boat.
 *
 * A hull often carries several manufacturer codes — a plain one, the same code
 * with a voltage, one with a note somebody appended — and the code sheet is a
 * single sheet of paper. Which of them to show is a decision, and sometimes the
 * answer is none of them: a boat sold under one code may be known on the floor
 * by another entirely.
 *
 * So `sheetModel` on any code in the group overrides the lot. Derived codes are
 * the suggestions, not the answer — the same arrangement as the display code,
 * for the same reason.
 *
 * @returns {string} the override, or every derived code joined.
 */
export function modelFor(group, codeMap) {
  for (const c of group.codes) {
    const set = String(codeMap[c]?.sheetModel ?? '').trim();
    if (set) return set;
  }
  return [...new Set(group.codes.flatMap((c) => codeMap[c]?.models ?? []))].join('  ·  ');
}

/** Every derived model code on a boat, as the options to choose between. */
export function modelOptions(group, codeMap) {
  return [...new Set(group.codes.flatMap((c) => codeMap[c]?.models ?? []))];
}

export function existingBoats(codeMap) {
  return aliasGroups(codeMap)
    .map((g) => {
      const display = codeMap[g.codes.find((c) => codeMap[c]?._confirmed) ?? g.codes[0]]?.display
        ?? g.codes[0];
      // Keyed on the display: it is the identity in practice, and keeping the
      // two equal is what stops a row printing one code while grouping under
      // another.
      return { boat: g.boat ?? display, codes: g.codes, display };
    })
    .sort((a, b) => a.display.localeCompare(b.display));
}

/**
 * Merge derived data into the stored map. Seeds `display` only when absent, so
 * a hand-confirmed decision survives every future export.
 *
 * NOTE: this only refreshes codes the map already holds. A code that is new is
 * NOT added here — it goes through the manager first (see detectNewCodes), so
 * nothing reaches the board on a guess.
 *
 * @returns {{map: Object, refreshed: string[]}}
 */
export function syncCodeMap(codeMap, derived) {
  const map = structuredClone(codeMap ?? {});
  const refreshed = [];
  for (const [code, v] of Object.entries(derived)) {
    if (!map[code]) continue;
    map[code].models = v.models;
    map[code].hull_prefix = v.hull_prefix;
    map[code].items = v.items;
    refreshed.push(code);
  }
  return { map, refreshed };
}

/**
 * Accept a new code, as decided by the manager.
 * @param {string} code
 * @param {{mode: 'stella'|'model'|'existing'|'custom', value?: string, boat?: string}} choice
 * @param {Object} derived  the derived entry for this code
 */
export function acceptNewCode(code, choice, derived) {
  const entry = {
    models: derived.models ?? [],
    hull_prefix: derived.hull_prefix ?? [],
    items: derived.items ?? [],
    _confirmed: true,
  };
  switch (choice.mode) {
    case 'stella':
      entry.display = code;
      entry.boat = derived.models?.[0] ?? code;
      break;
    case 'model':
      entry.display = derived.models?.[0] ?? code;
      entry.boat = derived.models?.[0] ?? code;
      break;
    case 'existing':
      // Joins an existing boat; the group's confirmed display carries over, so
      // no display is set here — resolveDisplays takes it from the sibling.
      entry.boat = choice.boat;
      break;
    case 'custom':
      entry.display = choice.value;
      entry.boat = choice.boat || choice.value;
      break;
    default:
      throw new Error(`Unknown choice mode '${choice.mode}'`);
  }
  return entry;
}
