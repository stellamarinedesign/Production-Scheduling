// hub-job.js - the board opened for one job from the hub's front page.
//
// The board's card on the hub (hub-card.js) has two buttons for a manager:
// Import and Print board. Each opens the board in a panel over the hub's
// front page, at that job: `?do=import` the import page, `?do=print` the
// print view. In the panel the board's header and sidebar are left out
// (style.css), so the print view is the whole page. A browser opens no file
// picker and no print dialog by itself, so the person still presses once on
// arrival.
//
// AN IMPORT SAVED TELLS THE HUB (Hub.done): it closes the panel, says what
// the board said, and reads the card again. Not before the questions the
// import asks (vessel codes, names) are answered or put off: they come up in
// dialogs after it, and the panel closing would take them away. Printing
// tells it nothing: the print dialog's Cancel looks like its Print, and
// whoever cancels to change a setting keeps the panel. Close, in the panel's
// own bar, leaves at any time. (The Hubinator session's
// PRODUCTION_BOARD_CARD_JOBS brief, Pete, 30 Nov 2026.)
//
// Outside the panel nothing here does anything but open the page at the job.

/** The job the address asks for: 'import', 'print', or null for anything else. */
export function jobFrom(search = location.search) {
  const job = new URLSearchParams(search).get('do');
  return job === 'import' || job === 'print' ? job : null;
}

let waiting = null;

/**
 * An import has been saved: tell the hub, in the panel only, now or once the
 * last dialog has closed.
 * @param {string} say  the board's own words for it
 * @param {object} opts  `hub` is the Hub (Auth.hub); `open` whether a dialog is up
 * @returns {boolean} whether the hub was told now
 */
export function importDone(say, { hub = null, open = () => false } = {}) {
  if (typeof hub?.done !== 'function' || hub.inPanel?.() !== true) return false;
  if (open()) { waiting = () => hub.done({ say }); return false; }
  waiting = null;
  hub.done({ say });
  return true;
}

/** The last dialog on the page has closed (dialog.js, whenClosed): a waiting word goes now. */
export function dialogsClosed() {
  const tell = waiting;
  waiting = null;
  tell?.();
}
