# Spreadsheet

## Make a quick total

1. Open **Office → Spreadsheet**. Select A1 and choose **Edit cell** above the grid. Enter `20` and press Enter. Put `4` in B1.
2. Edit C1 and enter `=SUM(A1:B1)`. The grid shows **24**. Select C1 to see the formula in the bar. Use Escape to cancel an edit. The existing double-click and double-tap controls still work.
3. Type `Orchard` into the filename field and choose **Save**. In Files, select **Orchard.codisheet** and choose **Open**. Guests should save and register before leaving the tab to keep the workbook.

The bar uses the grid editor and its regular keyboard controls. It follows the active worksheet. Select a single cell to edit. Ranges and protected long cells disable the shortcut. **Workbook tools** contains an editable measurement example and formula help.

## Keep a guest copy safe

Ctrl+S or Command+S saves the workbook in Files. Use **Export current sheet CSV**
for CSV. If the original is removed, renamed or replaced, the draft stays open.
Enter a different filename and choose **Save**, then download the copy from Files
before leaving the tab. Opening a replacement keeps the older draft separate.

## Confirm a signed-in save

**Saved on this device** means the browser has a local copy. Wait for
**Synced to your account** before opening it on another device. The footer
follows the latest workbook save, CSV export or XLSX export until your next
edit or action. An exported copy has its own sync status.

If you see **Account sync pending**, keep this browser available and check your
connection. A sync error can affect another file. Check Files for conflicts.
A changed copy or an unavailable status cannot confirm this save. The separate
workbook warning stays visible while you review edits or export a copy.

Guest saves stay in this tab. Download a copy in Files before leaving.

## File formats

Jspreadsheet CE supplies the grid. SheetJS CE converts XLSX in the app’s
worker and formats numeric cells for display. Files and account storage
are provided by the host. Native `.codisheet` files keep sheet names,
cell values and formula text. Imported Excel sheets also keep optional
number format and cell type metadata. Older releases may discard it.

XLSX opens as a copy. Date, currency and percentage formats display over
their raw numeric values. Select a cell to inspect or edit its raw value
or formula. Dates use the workbook’s original Excel serial date system.
In a percentage cell, type `15%` or `0.15`. In a currency cell, type `13.50`
or use the matching currency symbol, for example `$13.50`. Dates accept
`YYYY-MM-DD` or an Excel serial. When an entry is ambiguous, such as
`03/04/2026` or `1,234`, correct it or choose **Keep previous value**.
Use a decimal point and omit grouping separators. Prefix intentional text
with an apostrophe to keep it literal. A rejected paste leaves the whole
selection unchanged.

Font styles,
charts, merged cells and other advanced features may be lost.

**Export XLSX** suggests an unused destination such as `Orders-export.xlsx`
or `Orders-export-2.xlsx`. For imported Excel workbooks, review the proposed
name and formatting warning before approving. To deliberately replace a
file, type its full `.xlsx` name and confirm. If the file changes during
confirmation, export stops. Excel exports go to Files. The worker calculates
supported formulas from the current workbook snapshot and writes both the
formula and its numeric result. Unsupported or invalid formulas show
`#ERROR!` with a warning identifying the first affected cell. Correct the
formula or save a native workbook to preserve the full draft.

**Open from My files** also imports UTF-8 comma-separated CSV and tab-separated TSV as a new workbook, leaving the original file unchanged. Imported fields remain text, including leading zeros. Fields beginning with `=` are prefixed with an apostrophe so they do not silently become formulas; remove the apostrophe deliberately if a formula is intended. CSV and TSV import are limited to 8 MiB and a 10,000-cell grid (including the minimum grid size); semicolon-separated files are not supported. Use Open With in Files or Spreadsheet’s Open button to import CSV and TSV files.

**Export current sheet CSV** writes the selected worksheet’s calculated values to a separate UTF-8 CSV in My files. CSV does not preserve formulas, formatting or other sheets; unsupported or invalid formulas stop the export. Trailing empty rows and columns are omitted, formula-like text is prefixed with an apostrophe for spreadsheet safety, and output is limited to 8 MiB. The default export chooses a free filename. For example, importing `Orders.csv` and exporting the sheet produces `Orders-export.csv` or `Orders-export-2.csv` if the first name is taken. To replace an existing file, enter its full `.csv` filename and confirm replacement. A competing edit cancels replacement.

Under **CSV text safety**, protection is on by default for each window. It
prefixes potentially formula-like text with an apostrophe; export reports how
many cells were changed. Turn it off to preserve the current cell text, with
the risk that another spreadsheet app may interpret that text as a formula.
Export reports how many cells were left unprotected. In both modes formula
cells export their calculated values, not formula text; CSV import's earlier
escaping of leading `=` is not undone. The choice does not alter the workbook
and returns to protected mode in a new window. Local registered-account
desktop and emulated-phone tests cover CSV import, calculation, both export
options, server bytes and fresh-session workbook reopening. Physical touch and
how every third-party spreadsheet interprets CSV remain unverified.
Choose **Open from My files** to open a workbook, and **Choose save folder**
to select where a native workbook is saved. Enter a filename to save in the
current folder, or enter a path such as `Documents/Measurements`. Save adds
`.codisheet` to a name with no extension. The CSV and XLSX export buttons can
use the workbook name or an explicit name with that export's extension. On
phones, open **Workbook tools** for the example, row movement, formula help,
and CSV settings. A file that cannot be opened leaves
the current workbook and its unsaved edits available. If a cell is still being edited while a file opens, the editor commits that cell before checking for changes and asks before replacing it. Saves capture the current filename and workbook when started, write to the browser first and synchronize with the server. If edits occur during the save, the newer edits remain unsaved. Saving over a different existing workbook asks in a desktop-styled confirmation dialog; the target version is checked again after the answer so a file changed while the dialog was open is preserved. Opening over unsaved edits uses the same themed dialog. Cancel keeps the current workbook and its edits open.

Typing in a cell marks the workbook as unsaved immediately, even before that
cell is committed. Closing the window therefore asks before discarding the
active edit. Local desktop and emulated-phone tests cover cancelling close,
saving, server synchronization and reopening in a fresh browser session.

Moving rows or columns, sorting, undo and redo mark a workbook unsaved. Local
desktop and emulated-phone account tests exercise these grid operations and
cover the close warning, saving a row reorder, server sync and reopening.
These tests use the grid's operation API; physical drag gestures remain untested.

After importing CSV or XLSX, save the new `.codisheet` before reloading. The
imported copy has no saved workbook to restore until then; it does not reopen a
previously loaded workbook as though it were the imported copy.
XLSX import requires a ZIP-based workbook; empty files, plain text with an
`.xlsx` name, and the tested truncated ZIP input are rejected
without replacing the current workbook. Other malformed or unusual workbooks
have not been comprehensively tested.

XLSX text cells beginning with `=` gain a visible leading apostrophe on import,
matching CSV's text safety rule. Actual XLSX formula cells remain formulas.
The apostrophe is part of the stored cell text; remove it deliberately to turn
that text into a formula. A single `=` is an incomplete formula. Prefix it with an apostrophe to enter literal text.

Run `npm ci --prefix apps/spreadsheet --ignore-scripts` before building.
SheetJS is pinned from its official distribution, not the outdated npm registry.

Formulas can reference other worksheets by name, for example
`=E2*Rates!B2` or `=SUM('Unit Prices'!$A$1:B4)`. Only worksheets in this
workbook are available. Inserting rows or columns is disabled while
cross-sheet or absolute references could be misdirected. Existing numeric
formats follow cells through permitted insertions and moves.

Basic arithmetic, cell references, PI(), ABS, SQRT, SIN, COS, TAN, SUM, AVERAGE, MIN, MAX and COUNT are calculated with an app-local bounded parser. Trigonometric functions take radians; for degrees use, for example, `=SIN(30*PI()/180)`. Calculations use floating-point numbers and may have rounding error. Invalid domains such as `=SQRT(-1)` report `#ERROR!`. The collapsed Formula help panel lists supported functions and examples. In SUM, AVERAGE, MIN, MAX and COUNT, referenced blank cells and nonnumeric text labels are ignored; decimal numeric input from the grid is counted as numeric. Explicit Excel text cells are ignored in aggregates. AVERAGE with no numeric values reports an error; MIN and MAX return zero. This correction may change results produced by older versions for ranges containing blank cells. Other formulas remain in the file
but show `#ERROR!`; the vendor's dynamic JavaScript formula evaluator is
intentionally disabled. Division by zero, non-real results and arithmetic overflow at any intermediate step report `#ERROR!` and block CSV or XLSX result export.

Powers use conventional mathematical precedence: `=-2^2` is `-4`,
`=(-2)^2` is `4`, and `=2^-2` is `0.25`. Powers associate right to left.
This changes results for some formulas saved by earlier versions and differs
from Excel's treatment of a leading minus; use parentheses when sharing files.

TAN also reports `#ERROR!` at exactly represented odd multiples of `PI()/2`,
where tangent is undefined; nearby valid angles remain supported but can be
very sensitive to floating-point rounding. CSV export rejects such errors.

Local desktop and emulated-phone account tests and live desktop and emulated-phone tests cover CSV open, edit, save as a separate workbook, invalid CSV recovery, sync and fresh-session reopening. One live phone-sized run timed out waiting for sync; a later fresh run passed. Physical touch and larger or non-UTF-8 CSV files remain unverified.

Local desktop and emulated-phone and live emulated-phone account tests also cover CSV export, cancelled replacement, selected-sheet values, invalid formulas and opening the result in Data Explorer.

If the local workbook conflicts with the server while saving, the status directs you to resolve the copies in Files. Further edits remain marked unsaved; a local conflicting copy is not described as syncing.

The app asks before closing during a workbook save or CSV/XLSX
export, even when the workbook was clean when the operation began. Cancelling
or failing an operation restores the earlier unsaved state unless newer edits
were made. A file write already sent to storage may still finish after close.

If a conflict reaches the browser while a CSV or XLSX export is being written,
the export reports that the local copy needs resolution in Files. If the
workbook was edited after export began, it also reports that the newer edits are
not in that export. Local desktop, emulated-phone and 4K and live emulated-phone
account tests use competing server writes to check both formats, retained copies
and fresh-session workbook recovery.

A separate notice stays visible if the saved workbook changes, conflicts or
cannot be checked; the current grid remains open. Save a copy or reopen after
resolving the issue. The app rechecks the workbook when an export or open
finishes, including changes detected while the operation was running. Local
desktop, emulated-phone and 4K and live emulated-phone tests cover a server
change during CSV export, retained export status, saving a copy and reopening.

Saving or exporting commits the active cell first, so the snapshot includes
what the user is typing. Desktop and emulated-phone tests cover saving and
CSV/XLSX export; physical touch remains unverified.

If a workbook opened directly from Files is temporarily unavailable, the app
keeps its restore reference and offers **Retry saved spreadsheet**. A blank
scratch workbook is available in the meantime; if the original is named
`Untitled.codisheet`, the scratch default uses `Untitled-recovery.codisheet`.
Retry asks before discarding scratch edits, and saving a scratch copy switches
to that file and clears the old retry target. Invalid or confirmed missing
files open a blank workbook without a retry. Local registered-account desktop
and emulated-phone tests covered injected read failure, retry cancellation,
separate scratch save and sync, unchanged server original and successful retry.
Physical touch and a conflict during CSV/XLSX import remain unverified.

Only one Open from My files chooser can be active per window. Repeated clicks
while it is open do not create competing choices; cancelling leaves the
current workbook in place.

Only one file or folder chooser can run at a time. If the destination path is
edited or the saved workbook changes while a folder choice is pending, that
choice is ignored and the user can choose again. Local desktop and
emulated-phone tests cover overlapping choices, saving during a choice,
native and CSV server saves, and reopening. Physical touch is unverified.

Native workbook validation counts the rectangular grid Jspreadsheet will
create, including its minimum 10 columns by 20 rows, across all sheets. A
workbook whose expanded grids exceed 10,000 cells is rejected before it can
replace the current workbook; exactly 10,000 cells is accepted. If edits in an
open workbook exceed the limit, saving reports an error. Local desktop and
emulated-phone account tests cover sparse, wide and multi-sheet limits,
preserving and syncing the prior workbook, fresh-session reopening and the
exact boundary. Very large input parsing and physical touch remain unverified.

Choose **Try measurement example** to start with three measured lengths and an
`AVERAGE` formula. Change a length to see the average update, then save the
workbook to My files if you want to keep it. Replacing unsaved work asks first;
cancelling keeps the current workbook. The example is a separate unsaved
workbook and never writes over a saved workbook without confirmation. Local
registered-account desktop and emulated-phone tests cover recalculation,
cancel, server sync and opening the saved workbook in a fresh browser session.
Physical touch remains unverified. Results use floating-point arithmetic, so
some decimals show small rounding differences.

Imported number formats take precedence for formatted cells. Other formula
cells display up to 12 significant digits by default, avoiding common
floating-point display artifacts. **Formula help · display → Show
full floating-point precision** shows the complete JavaScript numeric result;
the choice is stored per account in this browser and is not part of a workbook.
Calculations, CSV exports and XLSX formula caches use the full precision
result. Saved workbooks retain the original formula text. As with any floating-point calculation,
validate engineering-critical results independently.

When a formula cell is changed to a literal, its old formula tooltip and
accessibility label are removed; other formula labels remain available. Local
registered-account desktop and emulated-phone tests cover the correction,
CSV import/export, server sync and reopening the workbook in a fresh browser.
The test inspects accessibility labels but does not verify a physical screen
reader or touch device.

In aggregate functions, text that has numeric syntax but overflows the browser's
floating-point range (for example `1e309`) is an error rather than a label to
ignore. The formula displays `#ERROR!` and CSV export stops, so an overflowing
measurement cannot silently disappear from an average or total. Ordinary
nonnumeric labels remain ignored. Local registered-account desktop and
emulated-phone tests covered a failed CSV export retaining the old file,
correcting the measurement, server sync and fresh-session reopening.

Direct cell references accept decimal and scientific-notation numeric text;
nonnumeric text, including `0x10` and whitespace-only text, gives `#ERROR!`
instead of silently using JavaScript's number conversion. Aggregate ranges
continue to ignore text labels. This can change results for previously saved
workbooks that relied on hexadecimal-style text being treated as a number.
An isolated local registered-account desktop and emulated-phone test opened
a measurement workbook, confirmed an invalid reference blocked CSV export,
corrected the measurement through the grid API, saved and synchronized the
workbook, and reopened the result in a fresh browser session. Physical touch
editing is not verified by that test.

As a temporary safeguard, sorting and dragging rows or columns is blocked
while any sheet contains a formula. **Move row up/down** is available when the
active sheet has at most 128 supported, currently valid formulas, each referring
only to its own row, and the other sheets contain no formulas. Select a cell in
the row first. Cross-row references, unsupported syntax, scientific notation,
formula errors and formulas on another sheet keep those row moves blocked. Deleting rows is permitted only below every
formula cell and understood reference in the workbook; deleting columns is
permitted only to their right. Unknown or ambiguous formula syntax keeps
deletion blocked. Undo/redo is blocked when its next action would change the
sheet structure; ordinary cell undo/redo remains available. Row and column
insertion remain available. This protects against an
observed range-reference error: moving rows 1 and 2 changed `SUM(A1:A3)` to
`SUM(A2:A3)`, dropping a value. Some permutations can produce disjoint reference
ranges that the current formula language cannot express, so this is a guard,
not full spreadsheet reference semantics. Remove formulas first only if doing so
is appropriate for your workbook; keep a copy before restructuring.

Local registered-account desktop and emulated-phone tests checked the guard,
including a formula still being typed, ordinary cell undo, row insertion, server
sync and fresh-session reopening. A separate formula-free reorder/sort test
passed. Tests exercise the grid's operations API; physical drag gestures and all
formula reference cases are not verified.

Local registered-account desktop and emulated-phone tests also removed an
unrelated trailing row and column from a two-sheet workbook, preserved formula
text and results, blocked deletion through a referenced area, synced and reopened.
This is a conservative subset, not a general formula-reference rewrite.

Local desktop and emulated-phone account tests used the row controls on rows
with local arithmetic and ranges using mouse/touch emulation and keyboard Enter,
then checked adjusted references and results after sync and fresh-session reopen. An automated mouse drag reordered
a formula-free control but did not reorder the guarded formula workbook. A
touch-drag attempt also left formulas unchanged, but the same gesture did not
move the formula-free control, so touch-drag support remains unverified.

Local registered-account desktop and emulated-phone tests imported TSV through
My files, including quoted tabs and multiline text, preserved leading zeros and
escaped leading equals, calculated a formula, saved a separate workbook, exported
CSV, and synced and reopened. An invalid TSV left the saved workbook open. The
original TSV stayed unchanged. Physical touch and other TSV dialects remain
unverified.

SUM and AVERAGE use compensated floating-point summation to better preserve
small measurements when large positive and negative values cancel. For
example, summing `10000000000000000`, `1`, and `-10000000000000000` returns
`1`. Floating-point rounding remains possible, and an overflowing intermediate
still reports `#ERROR!`; this is not arbitrary-precision arithmetic. Workbooks
may show a different, more accurate result than older versions. An isolated
registered-account desktop and emulated-phone test checked the displayed and
exported sum and average, an edit, server sync, closing and fresh-session
reopening. It used the grid API to edit rather than physical touch input.

Delimited import now processes contiguous text spans instead of building a
string one character at a time, and quote-heavy import/export uses bounded
UTF-16 buffers rather than a long chain of temporary strings. CSV export checks
its UTF-8 byte budget while assembling rows, before constructing the complete
output. The 8 MiB CSV/TSV limit and 10,000-cell grid limit remain: the requested
128 MiB application limit is **not** yet supported by Spreadsheet. In one local
Node measurement, importing a 6 MiB plain field used about 62 MiB RSS with the
new parser versus 331 MiB before; individual device and browser usage varies.
Before long-cell previews were added, a local browser test of a 4.2 MiB
quoted emoji-heavy cell did not finish loading within 60 seconds. Instrumentation
showed file read, worker parsing and grid construction completed; the page then
stalled during browser rendering. The preview below resolved that fixture, but
supporting the larger limit safely needs
bounded worker/storage transfers and a grid that can abbreviate or virtualize
long cell presentation while keeping the complete value for editing, copying,
formulas and export; it also needs memory and responsiveness tests on real
phones. Local registered-account desktop and emulated-phone tests cover a
140 KB quote-heavy Unicode CSV, edits, exact export, over-limit rejection,
server sync and fresh-session reopen. They do not establish 128 MiB support or
physical-device performance.

To keep a large cell from blocking rendering, values longer than 4,096 UTF-16
code units are displayed as a labeled, read-only 256-character preview. The
complete value stays in the workbook; formulas and CSV export use the full
value. Copy, cut, paste and clear are blocked for selections containing such a
cell, including mixed selections, to avoid copying a partial value or changing
only part of a selection. The app explains this in a visible notice and the
cell's accessible label. To access the full value, export the sheet to CSV and
open the CSV in Text; if CSV export is unavailable, the saved `.codisheet` is
also readable in Text as JSON. Editing that JSON directly is an advanced
workaround, not a dedicated large-cell editor. Row and column deletion remain
intentional structural operations and can delete a long value.

Isolated registered-account desktop and phone-sized tests used a 4.2 MiB
quote-heavy Unicode field that previously timed out loading. They checked the
preview, notice, protected grid interactions, a formula referencing the value,
ordinary-cell control, row/column delete and undo, exact CSV export, server
sync and fresh-session reopen. A desktop test also opened the exported CSV in
Text. Physical touch, actual operating-system clipboard integration, all grid
shortcuts and a 128 MiB workbook are not covered; the 8 MiB CSV/TSV limit
remains in force.

## Browser commands

The signed-in desktop's in-page command registry exposes `inspect`,
`read-cell`, and `set-cell` for this window. Sheet, row and column indexes are
zero-based. `read-cell` returns the raw cell text or formula, bounded to 4,096
UTF-16 code units, as `value`. It reports the worksheet name, A1 address,
current `display`, formula `error` or null, and workbook revision. Supply the
inspected revision to reject a read if another edit has since changed the workbook.
`set-cell` requires the current inspected revision, uses the same edit and dirty
tracking as the grid, and refuses to overwrite a protected long cell or an
active cell edit. Use the normal Save control to save the workbook. These
commands do not provide a remote agent connection.

## Workbook checks in WebOS

Local Chromium 141 tests passed on Intel UHD 620 at 390 and 1366 CSS pixels and SwiftShader at 390, 820 and 1366. The smaller sizes used touch emulation. Both renderers supported entry, formula recalculation, guest save, registration, reopening from Files and export. No dedicated GPU was required.

A disposable account retained the guest workbook. A signed-in command changed A1 to 40, and the same grid showed 44 in C1. The test refused commands during an edit and after the revision changed. A fresh sign-in verified the native formula, CSV values and XLSX formula from Files. A second workbook checked protected long cells and switching sheets. Desktop runs also tested range selection and keyboard activation. These checks used loopback SQLite and a development viewer. They do not cover production storage, physical keyboards on phones, other browsers or an external Excel client.

To repeat, install Playwright and Chromium in a local Python environment. Use a WebOS development viewer containing the built Spreadsheet and Files packages, and a Python interpreter able to run the WebOS backend. Run from this repository with `WEBOS` pointing to the parent checkout, `VIEWER` pointing to the viewer and `QA` pointing to a private output directory outside the checkout and web roots. Add `--python` to select a separate backend interpreter or wrapper.

```sh
npm run test:reference
python3 tests/workbook_browser.py --server "$WEBOS/scripts/run_development.py" --viewer "$VIEWER" --output "$QA" --renderer software --widths 390 820 1366
python3 tests/workbook_browser.py --server "$WEBOS/scripts/run_development.py" --viewer "$VIEWER" --output "$QA" --renderer gpu --widths 390 1366
```

The script starts and stops a private development server on loopback, blocks external browser requests and removes its temporary account state. It writes a report and masked screenshots. The optional `--overlay` directory must contain the matching viewer registry and both browser packages.

## WebOS desktop checks on December 13, 2026

The test entered a formula, saved a workbook and reopened it from Files.
An isolated upload delay kept the new name pending until the server replied.
Files then showed the confirmed revision. A later upload or conflicting copy
still needs its own confirmation.

These workflows passed in Chromium 141 with Intel UHD 620 graphics and with
SwiftShader software rendering. Tests used 1366 px desktop and emulated
390 px touch layouts on both renderers, plus an 820 px software layout.
Physical phone testing and broader compatibility remain open.


## Isolated XLSX checks

Run `node --test tests/reference/*.test.mjs` after installing the locked
dependencies. With Chromium and Python Playwright installed, pass the built
desktop directory and the host’s browser storage source directory to
`python3 tests/xlsx_browser.py`. The test intercepts requests, creates a
synthetic two-sheet workbook with intentionally stale formula results,
edits it at desktop and phone widths, verifies the exported OOXML with
Python’s XML reader and reopens the native and exported copies.
