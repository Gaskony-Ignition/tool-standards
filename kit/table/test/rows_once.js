// The gateway sends the table's rows once, and only once, for a page reload and for each change the host makes.
//   node kit/table/test/rows_once.js <gateway url>      needs playwright, and the project make_project.py builds on the gateway as Kit_Test
// Counts the websocket frames that carry rows for the Table's props.data. Exit 1 if any check fails.
const { chromium } = require('playwright');

const RELOADS = 8;
const QUIET = 4000;   // longer than every run of the data binding held back in turn (at most five, 0.4 s each)
let failed = 0;
const check = (name, ok, detail) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}  - ${detail}`); if (!ok) failed++; };

// How many rows a frame carries for the table's data, 0 for none.
function rowsIn(frame) {
  if (!frame.startsWith('client-value-update:')) return 0;
  const views = JSON.parse(frame.slice(frame.indexOf(':') + 1)).values.views || {};
  for (const [view, comps] of Object.entries(views)) {
    const data = view.startsWith('Kit/Table@') && ((comps['0:3:0'] || {}).props || {}).data;
    if (data) return (data.$a || []).length;
  }
  return 0;
}

(async () => {
  const browser = await chromium.launch();
  try {
    const page = await (await browser.newContext({ viewport: { width: 1366, height: 640 } })).newPage();
    let sent = [];
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Network.enable');
    cdp.on('Network.webSocketFrameReceived', (e) => { const n = rowsIn(e.response.payloadData); if (n) sent.push(n); });
    const cell = (text) => page.locator('.ia_table__body .ia_table__cell', { hasText: text }).first().waitFor({ state: 'visible', timeout: 30000 });
    const once = async (name, act, shown, rows) => {
      sent = [];
      await act();
      await shown();
      await page.waitForTimeout(QUIET);
      check(name, sent.length === 1 && sent[0] === rows, `frames with rows: ${sent.length} (${sent.join(', ')})`);
    };
    const press = (name) => () => page.locator(`.psc-t-${name}`).click();

    await once('open: the rows are sent once', () => page.goto(`${process.argv[2]}/data/perspective/client/Kit_Test/`), () => cell('First 0'), 100);
    for (let i = 1; i <= RELOADS; i++) await once(`reload ${i}: the rows are sent once`, () => page.reload({ waitUntil: 'load' }), () => cell('First 0'), 100);
    await once('new tick: the rows are sent once', press('tick'), () => cell('First 0'), 100);
    await once('new args: the new rows are sent once', press('args'), () => cell('Second 0'), 100);
    await once('new columns: the rows are sent once, a chip in the State column', press('columns'), () => page.locator('.psc-kit-tone-ok').first().waitFor({ state: 'visible', timeout: 30000 }), 100);
    await once('new page size: the shorter page is sent once', press('size'), () => page.locator('.psc-kit-count', { hasText: '1–50 of 200' }).waitFor({ timeout: 30000 }), 50);
    await once('reload after the changes: the changed rows are sent once', () => page.reload({ waitUntil: 'load' }), () => cell('Second 0'), 50);
  } finally {
    await browser.close();
  }
  console.log(failed ? `${failed} failed` : 'all passed');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(String(e.message).split('\n')[0]); process.exit(1); });
