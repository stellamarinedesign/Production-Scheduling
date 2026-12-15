// help.js — the long explanations, in one place, behind a button.
//
// They used to sit in the interface: three paragraphs under the vessel codes
// table, a scope chooser that explained itself at length every time it opened.
// Somebody reading it for the tenth time is not being helped by it, and a
// dialog you have to read past is slower than one you can act on.
//
// So the interface says the short version and this says the rest. Nothing here
// is required to use the board.
//
// ROLES ARE THE ADMIN'S BUSINESS (Pete, 26 Nov 2026): a topic about roles,
// lists or who may do what is marked `admin` and shown to an admin alone, the
// account the code calls a master. Nobody else reads that roles exist.
//
// EACH READER, WHAT THEY CAN DO (Pete, 27 Nov 2026): a section's `who`, or a
// topic's own, names the roles whose pages have what it describes. A topic
// with neither is for everyone. A tester reads as a manager; an admin reads
// every topic. Sales is named only where the topic is about something read:
// a column, a toggle of the view. Never where it is about a control that edits.
//
// NO REAL CODES OR CUSTOMER NAMES. This file ships to anyone who opens the app.

import { closeOnBackdrop } from './dialog.js';

const el = (tag, cls, text) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
};

export const HELP = [
  {
    title: 'Parts',
    topics: [
      {
        q: 'Where does the part list come from?',
        a: [
          'The ERP\'s Stock Items export, loaded on the Import tab. Six '
          + 'things are read from it: the code, the description, the type, the unit, '
          + 'the source and the bin. Prices and everything else are dropped before the '
          + 'file is even parsed into the app, and are never stored.',
          'Only part families are kept — the codes the workshop builds from. Finished '
          + 'products, services and air-con lines are not parts and are left out. On a '
          + 'phone the type, source and unit show once a part is opened; on a desktop '
          + 'they are columns.',
        ],
      },
      {
        q: 'How do I search?',
        a: [
          'Type the description as you remember it. "m12 25 stainless" finds a part '
          + 'labelled "M12 x 25mm SHCS 316 S/S". Every word you type has to be '
          + 'there; "s/s", "ss" and "stainless" are the same word. A word can be '
          + 'typed short, and a typo of a letter or two still finds it.',
          'A bare number is millimetres, with or without "mm". Inches and '
          + 'millimetres are the same size: 1", 1 inch, 1in and 25.4mm all find each '
          + 'other, and so do 1 1/2", 1.5" and 38.1mm. A fraction like 3/8 is inches '
          + 'whether or not it has the mark.',
          'A number finds itself first: 25 lists every 25. Below those come the '
          + 'numbers that begin with it: 25.4, which is every 1" part as well, then '
          + '250, then quantities such as 250kg. Only what follows the digits typed '
          + 'counts, so 114 finds 114.3 and 1140 but never 2114. A single digit '
          + 'carries on after the point and no further: 6 finds 6.35 but not 60.',
          'A number with another unit '
          + 'is a quantity, not a size: 5 finds a 5mm plate before a 5kg spool, 6 '
          + 'never finds a 6m length, and 40 does not find Schedule 40. Ask for the '
          + 'quantity and it is found however it was written: 24V, 24VDC and 24 volt; '
          + 'Sch 40, Schd 40 and Schedule 40.',
          'Sizes typed together count together. "50 x 50 x 3" wants two fifties and '
          + 'a three, and the parts where those sit side by side, in that order, come '
          + 'first. Equal answers are listed in size order. If nothing has all of '
          + 'it, the nearest are listed and the line above the list says so.',
          'Typing a code, or the start of one, lists the codes first. With no '
          + 'search, the list is in code order; "By description" puts it in size '
          + 'order instead.',
          'The same search runs in the material ordering app, so what works in one '
          + 'works in the other.',
        ],
      },
      {
        q: 'How do I copy from the list?',
        a: [
          'Open a part and press Copy as one line: it puts the code and the description on '
          + 'one line, "CODE - description", ready for an email or a drawing note. '
          + 'The description is the one on screen, corrected if it has been.',
          'Copy for sheet copies the two separately, for a spreadsheet: the '
          + 'description first, then the code. Ctrl+V pastes the code into one cell; '
          + 'in the next, Win+V opens the clipboard history, where the description is '
          + 'the entry below the code. It needs clipboard history switched on in '
          + 'Windows, and the button shows on Windows only.',
          'Copy as file name joins the code and description into one word, each '
          + 'word starting with a capital, for naming a file: AB0001-HatchHinge316SS.',
          'Anything else, highlight as usual and copy. A drag that ends with text '
          + 'highlighted is treated as a highlight, not a tap, so it neither opens '
          + 'nor closes the card.',
        ],
      },
      {
        q: 'What is the Materials tab?',
        a: [
          'The raw stock - bar, plate, tube, sheet - laid out the way the material '
          + 'ordering app lays it out: a pill for each material, then one for each '
          + 'form within it, most used first, and the list in that order with sizes '
          + 'ascending. The search box works the same way as Search, with the '
          + 'material and form as words too: "aluminium plate 8" finds the 8mm '
          + 'plate. Every row is a part from the list, so Copy and Correct are the '
          + 'same here as on Search, and a correction made on either tab shows on both.',
          'Which parts are materials, and of what kind, comes from the material '
          + 'ordering app\'s sheet, loaded on the Import tab. A code the '
          + 'sheet has and the last export does not is still listed, marked as '
          + 'missing, with the sheet\'s description standing in.',
        ],
      },
      {
        q: 'How do I load the materials sheet?',
        who: ['manager'],
        a: [
          'Import tab, the second drop zone: materials.csv from the material '
          + 'ordering app, or that app\'s catalogue export. Part Code, Category, '
          + 'Subcategory and Quantity Type are read; retired rows are skipped. The '
          + 'review says how many materials in how many categories and which codes '
          + 'the part list lacks, and nothing changes until it is applied. Loading a '
          + 'sheet replaces the one before. Until the two apps share one manifest, '
          + 'load it again when the material app\'s sheet changes.',
        ],
      },
      {
        q: 'Can I have it as a spreadsheet?',
        a: [
          'Download Excel, above the results, gives the whole list as the old '
          + 'drafting workbook: every part on one tab, then a tab per family, with '
          + 'the ERP\'s column headings. Descriptions and bins are the corrected '
          + 'values, and the Notes column says where a value is a correction and what '
          + 'the ERP has instead. Prices are not in it.',
        ],
      },
      {
        q: 'What does "No bin set" mean?',
        a: [
          'The ERP has no bin location for that part, or has the warehouse default in '
          + 'the bin field, which is not a location. Either way there is nowhere to '
          + 'send someone. Those parts are greyed so the ones with a real bin stand '
          + 'out; "With bin" and "No bin" filter to one or the other.',
        ],
      },
      {
        q: 'What is a correction?',
        who: ['manager', 'engineer'],
        a: [
          'The ERP cannot be edited from here, and the people who notice a wrong '
          + 'description are usually not the people who can fix it. A correction is '
          + 'the value that SHOULD be there, with a reason. The app shows it from then '
          + 'on, and the Corrections tab is the list for the person who can change the '
          + 'ERP — with copy and download.',
          'It is temporary by design. Every new export is checked against every live '
          + 'correction: if the ERP now says the corrected value, it resolves itself; '
          + 'if the ERP still says the old thing, it stays and counts the export; if '
          + 'the ERP says something ELSE, the import review asks whether to keep the '
          + 'correction, accept the ERP or edit it, and keeps it if nobody says. One '
          + 'whose part has gone from the export waits on the Corrections tab for a decision.',
          'One made by mistake can be taken back. Open the part, or find it on the '
          + 'Corrections tab, and press Remove correction; it asks once. The part goes back to '
          + 'showing what the ERP says, and the correction is kept as history rather '
          + 'than counted as something the ERP fixed.',
        ],
      },
      {
        q: 'Who can do what?',
        admin: true,
        a: [
          'Anyone signed in can search. Managers and engineers can make corrections '
          + 'and decide reviews. Managers import the export — they are the people who '
          + 'can also fix the ERP, so the list they see after an import is their own '
          + 'to-do list.',
        ],
      },
    ],
  },
  {
    title: 'Vessel codes',
    who: ['manager', 'engineer'],
    topics: [
      {
        q: 'What is the display code?',
        a: [
          'What the floor reads and what the board prints. It is a decision somebody '
          + 'made, not something derived: the same boat can carry an item code, a '
          + 'manufacturer model code and an office shorthand, and only a person knows '
          + 'which of them the workshop actually uses.',
          'It is the key on this page, the first column, and the thing you edit. Every '
          + 'ERP code that resolves to it sits on the same line.',
        ],
      },
      {
        q: 'Why is grouping manual?',
        a: [
          'Nothing upstream records which codes mean the same boat. A manufacturer may '
          + 'issue two codes for one hull, and an office may have typed a third by hand.',
          'Rename sets what a line reads, and Confirm code accepts what it reads already. Move code '
          + 'takes a code off a line that grouped wrongly. A shared model only ever suggests '
          + 'a group; it never decides one.',
        ],
      },
      {
        q: 'One line per boat, or split by product?',
        a: [
          'A boat usually builds more than one product. One line per boat tags each with '
          + 'the line it is best known by, lifters first. Split by product gives it a row '
          + 'per category, so a lifter and a boarding ladder for the same hull are '
          + 'separate rows.',
        ],
      },
      {
        q: 'What does the Model column print?',
        a: [
          'The manufacturer code, when there is one. A boat often carries several — a '
          + 'plain code, the same code with a voltage, one with a note appended — and the '
          + 'code sheet should show one.',
          'Set it with Set model on any line: pick one of the codes found in the data, or '
          + 'Other to type what the sheet should read. It affects the code sheet only; nothing '
          + 'else changes.',
        ],
      },
      {
        q: 'Where is the code map kept?',
        a: [
          'With the rest of the board\'s data. Download codes writes it out as a file and '
          + 'Load codes reads one back, which is both the backup and how a map reaches '
          + 'another copy of the app.',
          'It is deliberately not in the repository or on the web server: a static site '
          + 'hands its files to anyone who asks for them.',
        ],
      },
    ],
  },
  {
    title: 'Labels',
    who: ['manager'],
    topics: [
      {
        q: 'Which scope should I use?',
        a: [
          'The narrowest one that fixes the problem.',
          'This job only replaces the label on one production order. Use it for a one-off '
          + 'that is not going to repeat.',
          'This item code latches to the product and applies to every future '
          + 'order for it. Use it when the item code itself is the problem — a part whose '
          + 'code names one boat but which is built to the drawings of another.',
          'This boat changes the display code for every product on that hull. '
          + 'Use it when the boat is wrong, not the part.',
        ],
      },
      {
        q: 'Why does an item edit ask for a code and not a label?',
        a: [
          'Because the product wording comes from a template. Setting the code on a '
          + 'boarding ladder still leaves it reading as a boarding ladder, with the new '
          + 'code. An item with no vessel code in it — a davit, a set of chocks — gets the '
          + 'whole label instead.',
        ],
      },
      {
        q: 'What do EDITED and ITEM mean on a row?',
        a: [
          'EDITED: this job carries a label set by hand, on this production order only.',
          'ITEM: the label comes from a decision pinned to the item code, so every order '
          + 'for that product reads the same.',
        ],
      },
    ],
  },
  {
    title: 'The board',
    who: ['manager'],
    topics: [
      {
        q: 'What does the horizon do?',
        a: [
          'It trims the printed sheet, not the board. Everything open stays on Current '
          + 'orders and on the Gantt whatever the horizon says; the horizon decides how '
          + 'far ahead the paper reaches.',
          'Auto-fit pulls it in until the sheet holds one page, and says so when it has.',
        ],
      },
      {
        q: 'How is somebody given access?',
        admin: true,
        a: [
          'In the hub, by an admin: Accounts, Add person, then a role in the '
          + 'production board\'s column - manager, engineer, sales, floor or tester. They sign in '
          + 'with the temporary password shown once and press Change password under the '
          + 'cog to make it theirs. A tester has the manager view, always in test mode. '
          + 'Sales reads the board and the part list, and changes nothing. '
          + 'The list is the one place a role lives, the security rules read it too, and an '
          + 'account nobody listed can sign in and see nothing.',
          'An admin sees, under the cog, the way to the hub\'s Accounts, the role of '
          + 'their own account, and its chip in the header. Everyone else sees no roles '
          + 'anywhere: under the cog just their own account, Change password, Sign out and '
          + 'Test mode, and this topic not at all.',
          'Changes made to the Accounts lists before the hub are in the Activity log, '
          + 'shown to admins only; the hub keeps its own Account log.',
        ],
      },
      {
        q: 'Who changed that?',
        a: [
          'Activity log, beside History on Current orders. Every edit on the board lands there '
          + 'with a name and a time - a status set or let go, Complete and Reopen, Hide '
          + 'and Show, a label, a hull, a part mark, a package, what an import '
          + 'changed and the jobs it added. The newest fifty are shown; Show older brings the next fifty. '
          + 'The row above it narrows the list to edits or to imports. '
          + 'It is a record, not a control: nothing reads it back.',
          'Each line of History says under Last changed who last touched the job and when.',
        ],
      },
      {
        q: 'Where are the row buttons?',
        a: [
          'Hide stays on the row, since it is the one used in passing. The rest - '
          + 'Package, Label, Part order, Order history, the status and Complete - are '
          + 'folded beneath: click the row, '
          + 'or its caret, and they come out under it; click again to put them away. '
          + 'A row stays open through an edit.',
        ],
      },
      {
        q: 'What is a package?',
        a: [
          'The paperwork a job goes to the floor with: its laser checklists and its '
          + 'combined drawing sets. Open a row and press Package.',
          'What goes in it is dragged in from File Explorer, from inside the Stella '
          + 'Systems folder: a vessel folder, or a single document. A folder is '
          + 'searched every time for its current checklist, the '
          + 'one in Build Forms, and its drawing set, the ...Combined.pdf, so a new '
          + 'revision is picked up by itself; Archive folders are skipped. A package is '
          + 'kept for every job on the item code, or for one job only, which is where a '
          + 'custom job starts. Once some packages exist, a new job is offered the '
          + 'folders beside those of its own product line that carry its vessel code, '
          + 'name or model.',
          'Standard items are the folders many products share - a lock mechanism, '
          + 'say. Each goes into the library once, under Manage library, with a name and a '
          + 'group, such as Lock. A board category takes one item of a group by '
          + 'default, also set there, for the open job\'s category. A product, '
          + 'or a single job, can swap it for another item of the same group - a '
          + 'larger lock for a heavier lift - or leave the group out. Default, in the '
          + 'list, is the category\'s choice; for a single job, the product\'s.',
          'Print package puts everything ticked into one PDF and opens the print dialog: the '
          + 'checklists first, from the PDF saved beside each Word file, with the '
          + 'production number and due date written in, then the drawing sets. A '
          + 'checklist with no PDF, or whose Word file was saved after its PDF, says '
          + 'so on its row; Download Word saves those filled in, to print from Word.',
          'Untick what does not need printing - drawings laminated on the floor, say '
          + '- and Save as default makes those the starting ticks for every job on the '
          + 'package. A document changed since it was unticked starts ticked again, '
          + 'since a laminated copy of an old revision is the one to replace.',
          'A checklist that also comes for a batch - the same name with -x5 in it - '
          + 'starts ticked by the job\'s quantity: the batch one for a job of that many '
          + 'or more, the plain one otherwise. The other stays in the list, unticked.',
          'Each PC connects its own Stella Systems folder once, in Edge or Chrome. The '
          + 'browser may ask again for permission now and then; Allow is one click.',
        ],
      },
      {
        q: 'How is a davit\'s plinth recorded?',
        a: [
          'Open a davit\'s row: Plinth is at the left of its controls, a height, a '
          + 'compression post and a gusset, enclosed or open. All three start blank and '
          + 'stay blank until somebody chooses, so a davit nobody has checked never passes '
          + 'for a standard one. Standard sets the model\'s standard height, with no post '
          + 'and enclosed, in one click.',
          'The heights are the plinth folder\'s for the davit\'s own model, as its item '
          + 'code and description say. Where they say wrong, or leave it open, the model '
          + 'is set beside Plinth in the davit\'s Package dialog, for every job on the code '
          + 'or for one job. Custom height takes a height in mm that has not been drawn, '
          + 'and the row says Drawing needed; so does a post and gusset with no drawing at their height. '
          + 'An open gusset has its own laser checklist: a height without one for the '
          + 'gusset chosen says Checklist needed.',
          'The plinth folder is set once, in a davit\'s Package dialog under Manage library, by '
          + 'dropping the Plinth Arrangements folder in. It is read again when a davit\'s '
          + 'package is opened, so new heights and drawings appear by themselves. The '
          + 'plinth\'s checklist and drawing go into the davit\'s package.',
        ],
      },
      {
        q: 'What does the Part orders toggle do?',
        who: ['manager', 'sales', 'floor'],
        a: [
          'Current orders, next to Collapse all. A part order is a production order '
          + 'for a numbered part rather than a unit - a gland, a bung, a rope kit, a '
          + 'head rest - raised against a customer order, so it sits on the board in '
          + 'its family\'s column. The toggle takes them off the board, the Gantt and '
          + 'both printed sheets, and puts them back. Units are never touched: a '
          + 'part is known by the shape of its code, a family prefix and four digits, '
          + 'which no lifter, davit or launcher code has.',
          'It is a view of the moment, remembered on this device only, so a sheet '
          + 'can be printed with them and another without. The button says how many '
          + 'it is showing or holding back.',
          'The shape of the code is the default, not the last word. A kit with a '
          + 'lettered code that is really a part, or a numbered code that is really '
          + 'a unit, is set with the Part order button on the row: it marks every job on '
          + 'that item code, for everyone, and the PART chip on the row says which '
          + 'way it was decided. Pressing it back to what the code says clears the '
          + 'mark.',
        ],
      },
      {
        q: 'What is the Hull column?',
        who: ['manager', 'sales', 'floor'],
        a: [
          'The hull the unit is for, on the page only - never on the printed '
          + 'sheets. It is read from the ERP\'s order text where the admin wrote it '
          + 'in ("Used by 00SY/001", "Parts for 000XX/001"); a boat named without '
          + 'a hull number is not one. Where the ERP has nothing, the hull can be typed '
          + 'into the empty cell (on a phone, Add hull in the opened row): that hull '
          + 'shows in white, for that job '
          + 'only, and survives the next upload. Typing the ERP\'s own hull, or '
          + 'nothing, goes back to the ERP\'s.',
        ],
      },
      {
        q: 'What is the warehouse copy?',
        a: [
          'The printed board for the people picking it. Print tab, Which sheet, '
          + 'Warehouse. Every row starts with tick boxes: Pick started and Pick '
          + 'completed, or for lifters and davits four of them, Lifter and PP '
          + '(power pack) each started and completed. Then the production number, '
          + 'vessel and a short date. It is a size smaller than the board and '
          + 'carries a WAREHOUSE tag so the two sheets are never confused on the wall.',
          'Printing it changes nothing about the regular sheet or the board on '
          + 'screen. It is the one sheet with a paper choice, because its two papers '
          + 'are two different sheets. On A4 it is the board as fitted - same jobs, '
          + 'same horizon - on as many landscape pages as it takes, keeping each '
          + 'category whole on a page; only a category too tall for a page on its '
          + 'own is split, under a banner that says continued. On A3 it is one '
          + 'portrait page with a horizon of its own: from the Horizon setting down, '
          + 'as the board\'s auto-fit goes, until the sheet holds it at the same type '
          + 'size as the A4 copy, and only if four weeks will not fit does the type '
          + 'step down. Second page, Watermakers adds the watermaker page after it, '
          + 'with the two pick boxes. The status line says which, and how many '
          + 'pages. Remembered on this device.',
        ],
      },
      {
        q: 'What paper does it print on?',
        a: [
          'Any. The board, the internal and the T&M sheets are drawn on an A3 page '
          + 'box and the printer scales them down to whatever paper it holds, the '
          + 'way a PDF prints: pick the paper in the print dialog and leave its '
          + 'scale alone. On A3 the sheet is 1:1; on A4 it comes out exactly as the '
          + 'preview, because A3 is A4 scaled by root two. The preview on screen '
          + 'stays A4-proportioned since the layout is the same at every size.',
          'For a sheet that any viewer can fit to any paper, print with the '
          + 'destination set to Save as PDF: that is the same drawing as a PDF, '
          + 'text and lines, not a picture.',
          'The warehouse copy is the exception: Print tab, Paper, A4 or A3, because '
          + 'on A3 it is a different sheet - the whole board on one page. See What '
          + 'is the warehouse copy?',
        ],
      },
      {
        q: 'Why is something on the board but not on the print?',
        a: [
          'Three reasons, all about fitting a page: its category has no column on the '
          + 'sheet, it is past the horizon, or the stock cap already took enough of its '
          + 'category. The count above the preview says how many of each.',
          'Watermakers are the category with no column, and they can have a page of '
          + 'their own after the board or the warehouse copy instead: Print tab, '
          + 'Second page, Watermakers. That page has a horizon of its own, trimmed '
          + 'from the Horizon setting until it holds one page; the board\'s own page '
          + 'does not change for it, and the status line says when it is printing. '
          + 'Remembered on this device.',
        ],
      },
      {
        q: 'Hidden or complete?',
        a: [
          'Hidden means not on this print. Complete means finished, for good: it leaves '
          + 'the board and lands in History, and it stays gone whatever later exports say. '
          + 'Reversible from History.',
        ],
      },
      {
        q: 'What is a stock build?',
        who: ['manager', 'sales', 'floor'],
        a: [
          'Work with no customer behind it. Its dates are set once and never revised, so a '
          + 'passed date says nothing about whether it is done — which is why stock starts '
          + 'unticked in Complete past due, and prints STOCK instead of a date.',
        ],
      },
    ],
  },
  {
    title: 'Importing',
    who: ['manager'],
    topics: [
      {
        q: 'What happens when I drop a file?',
        a: [
          'It is read and built into the board it would produce, and nothing else. The '
          + 'review says what it contains, what will not print and anything it cannot '
          + 'settle on its own. Nothing is shared until it is applied.',
        ],
      },
      {
        q: 'What are items of concern?',
        a: [
          'Things the import cannot answer for itself: a vessel code never seen before, a '
          + 'custom job whose name is not in either column, an item code with no category '
          + 'rule, a job on hold.',
          'Each one can be settled from the review, before the import is applied. Resolve '
          + 'does that row; Resolve all walks the list, and can be stopped or undone '
          + 'partway.',
        ],
      },
      {
        q: 'Does an import replace what is there?',
        a: [
          'Only the ERP rows. Labels, vessel codes, hidden jobs, hand-set statuses and '
          + 'completed work are keyed on the production number and survive it. Completed '
          + 'jobs stay in History even once the ERP stops exporting them.',
          'Closed and cancelled rows are not carried forward — the board can never show '
          + 'them, and an export going back years does not fit in one record.',
        ],
      },
      {
        q: 'Why are there three tabs of jobs?',
        a: [
          'The export holds three kinds of work and two fields separate them: time and '
          + 'materials, internal factory builds with no customer behind them, and '
          + 'production orders.',
          'The first two have no schedule worth the name — the ERP stamps their dates the '
          + 'day the order is raised and never revises them — so those tabs show how long '
          + 'a job has been open instead, and neither appears on the Gantt.',
        ],
      },
    ],
  },
  {
    title: 'Status and history',
    who: ['manager'],
    topics: [
      {
        q: 'Can I change a status?',
        a: [
          'Yes, on any row. The ERP owns it and lags — a job put on hold this morning '
          + 'still reads as in process in tonight’s export.',
          'A hand-set status expires on its own when the ERP moves: it was a correction to '
          + 'one specific value, and once that value changes the correction no longer '
          + 'applies. Hand-set statuses show in red.',
        ],
      },
      {
        q: 'Can I undo a change?',
        a: [
          'Ctrl+Z undoes the last edit made on this device since the page was opened '
          + '— a status, Hide and Show, a label, a hull, a part mark, a plinth, Complete and '
          + 'Reopen — and Ctrl+Y, or Ctrl+Shift+Z, redoes it. On a Mac, Cmd in place of '
          + 'Ctrl. Each reversal is written to the Activity log as the edit it is.',
          'An import cannot be undone this way; the review before Apply is its check. '
          + 'Edits made by somebody else, or before this page was opened, are not in '
          + 'the list.',
        ],
      },
      {
        q: 'Where did a completed job go?',
        a: [
          'History, behind the button beside each list. Each lane keeps its own, because '
          + 'finished production work and a finished workshop job are different questions.',
          'Reopen puts it back on the board.',
        ],
      },
      {
        q: 'What has changed on a job?',
        a: [
          'Open the row and press Order history: every change to the job, newest first. A '
          + 'status set by hand, Complete and Reopen, Hide and Show, a label, a hull and a '
          + 'part mark are the lines the log already keeps. An import adds a line for '
          + 'each job it moved — the start and end dates, the quantity, the description, '
          + 'a status the ERP changed — each field as it was and as it is, with the date '
          + 'of the import and who applied it. The oldest line says when the job came in: '
          + 'Added by import, with who applied it, or On the board since the first import '
          + 'for a job that was already there when the board began.',
          'In the import review, a changed row opens on a click to show the same fields, '
          + 'old and new, before the import is applied.',
        ],
      },
      {
        q: 'Can History be read in the order things happened?',
        a: [
          'Latest first, above the lists: one list across the categories, the most '
          + 'recently changed job at the top, so a job completed by mistake is the '
          + 'first row and Reopen is beside it. Off, History is grouped by category. '
          + 'Remembered on this device.',
          'Show everything on the Gantt draws finished work as well: the jobs in '
          + 'History, in green, from the dates kept when each was completed.',
        ],
      },
    ],
  },
  {
    title: 'Account',
    topics: [
      {
        q: 'How do I change my password?',
        a: [
          'The cog, top right, then Change password. Type the current password and the '
          + 'new one twice. It changes there and then; nothing is emailed and nobody '
          + 'else sees it. Sign out is under the same cog.',
          'Signed in through the hub, both are the hub\'s: the password is the one for '
          + 'every Stella app, and Sign out signs out of all of them on this device.',
          'Forgotten it? Ask the admin: the login is made again in the hub with a '
          + 'temporary password, which you then change here.',
        ],
      },
    ],
  },
];

let built = null;               // who it was drawn for ('manager:false'); null until drawn
let isAdmin = () => false;
let roleNow = () => null;

/** May this reader see this topic? See `who` above. With no role given, every role's topics. */
function readable(topic, section, { admin, role }) {
  if (admin) return true;
  if (topic.admin) return false;
  const who = topic.who ?? section.who;
  return !role || !who || who.includes(role === 'tester' ? 'manager' : role);
}

/**
 * The sections, the page's own first: a question is asked about what is on
 * screen. Only the topics this reader can use (`role`, `admin`); a section left
 * with none goes.
 */
export function helpSections(page, { admin = false, role = null } = {}) {
  const own = page === 'parts' ? ['Parts'] : page === 'codes' ? ['Vessel codes', 'Labels']
    : ['The board', 'Importing', 'Status and history', 'Labels'];
  const first = own.map((t) => HELP.find((s) => s.title === t)).filter(Boolean);
  return [...first, ...HELP.filter((s) => !first.includes(s))]
    .map((s) => ({ ...s, topics: s.topics.filter((t) => readable(t, s, { admin, role })) }))
    .filter((s) => s.topics.length);
}

const pageHere = () => (document.body.classList.contains('parts-page') ? 'parts'
  : document.getElementById('davitSection') ? 'codes' : 'board');

/** Drawn when first opened, and again when the reader turns out to be someone else: another role, an admin or no longer one. */
function build() {
  const host = document.getElementById('helpBody');
  const admin = Boolean(isAdmin());
  const role = roleNow() || null;
  const key = `${role}:${admin}`;
  if (!host || built === key) return;
  built = key;
  host.textContent = '';
  for (const section of helpSections(pageHere(), { admin, role })) {
    host.append(el('h3', 'help-section', section.title));
    for (const t of section.topics) {
      const d = document.createElement('details');
      d.className = 'help-topic';
      const sum = document.createElement('summary');
      sum.textContent = t.q;
      d.append(sum);
      for (const para of t.a) d.append(el('p', null, para));
      host.append(d);
    }
  }
}

export function openHelp() {
  build();
  document.getElementById('helpOverlay')?.classList.add('show');
}

/**
 * @param {{admin?: () => boolean, role?: () => string|null}} [opts]  whether the account is an admin,
 *        and its role, asked each time Help opens
 */
export function wireHelp({ admin, role } = {}) {
  if (admin) isAdmin = admin;
  if (role) roleNow = role;
  const close = () => document.getElementById('helpOverlay')?.classList.remove('show');
  document.getElementById('helpBtn')?.addEventListener('click', openHelp);
  document.getElementById('helpClose')?.addEventListener('click', close);
  closeOnBackdrop(document.getElementById('helpOverlay'), close);
}
