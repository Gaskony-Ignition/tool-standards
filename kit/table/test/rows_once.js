// The gateway sends the table's rows once, and only once, for a page reload and for each change the host makes; the count and the rows
// change together; args that cannot be read show the kit's error.
//   node kit/table/test/rows_once.js <gateway url>      needs playwright, and the project make_project.py builds on the gateway as Kit_Test
// Counts the websocket frames that carry rows for the Table's props.data. Exit 1 if any check fails.
const { chromium } = require('playwright');

const RELOADS = 8;
const SWAPS = 5;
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
    const open = async () => (await browser.newContext({ viewport: { width: 1366, height: 640 } })).newPage();
    const page = await open();
    let sent = [];
    let mixed = 0;   // frames with rows or a count that one source gave for the other's args
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Network.enable');
    cdp.on('Network.webSocketFrameReceived', (e) => {
      const n = rowsIn(e.response.payloadData);
      if (n) sent.push(n);
      if (/Mixed|of 999/.test(e.response.payloadData)) mixed++;
    });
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

    const count = (text) => page.locator('.psc-kit-count', { hasText: text }).first().waitFor({ state: 'visible', timeout: 30000 });
    await once('args with a list and an object in them: the rows are sent once', press('nested'), () => cell('Nested 0'), 50);
    await once('args with a Date: the rows are sent once', press('date'), () => cell('Dated 0'), 50);
    const dated = await count('1–50 of 200').then(() => true, () => false);
    check('a Date argument reaches countSource as a Date', dated, await page.locator('.psc-kit-info').innerText());
    await once('reload with a Date in args: the rows are sent once', () => page.reload({ waitUntil: 'load' }), () => cell('Dated 0'), 50);

    // the fixture holds these args back 5 s; 2 s in, the table must still be wholly the old one
    const seen = async () => ({ count: await page.locator('.psc-kit-info').innerText(), old: await page.locator('.ia_table__body .ia_table__cell', { hasText: 'Dated 0' }).count() });
    await press('held')();
    await page.waitForTimeout(2000);
    const mid = await seen();
    check('held args: the old count stays with the old rows', mid.old === 1 && mid.count.includes('of 200'), JSON.stringify(mid));
    await cell('Held 0');
    const after = await count('1–50 of 300').then(() => true, () => false);
    check('held args: the new count comes with the new rows', after, JSON.stringify(await seen()));

    const error = async (name, on, text = 'Could not read the rows') => {
      const ok = await on.getByText(text).first().waitFor({ state: 'visible', timeout: 15000 }).then(() => true, () => false);
      check(name, ok, (await on.locator('.ia_table').first().innerText()).trim().replace(/\s+/g, ' ').slice(0, 120));
    };
    await press('bad')();
    await error('args that turn bad: the error shows in place of the rows', page);
    await once('good args after bad: the rows are sent once', press('args'), () => cell('Second 0'), 50);
    await press('dataset')();
    await error('args with a dataset in them: the error shows in place of the rows', page);
    await press('args')();
    await cell('Second 0');
    await press('java')();
    await error('a source that raises a Java exception: the error shows in place of the rows', page, 'the query failed');
    await press('args')();
    await cell('Second 0');
    await press('badcolumns')();
    await error('columns that turn bad: the error shows in place of the rows', page);
    await once('good columns after bad: the rows are sent once', press('columns'), () => cell('Second 0'), 50);

    // the sources and the args changed by one script
    await page.goto(`${process.argv[2]}/data/perspective/client/Kit_Test/sources`);
    await cell('First 0');
    await page.waitForTimeout(QUIET);
    for (let i = 1; i <= SWAPS; i++) {
      await once(`other source and args ${i}: the rows are sent once`, press('other'), () => cell('Other 0'), 100);
      check(`other source and args ${i}: the count is the other source's`, await count('1–100 of 150').then(() => true, () => false), await page.locator('.psc-kit-info').innerText());
      await once(`first source and args ${i}: the rows are sent once`, press('first'), () => cell('First 0'), 100);
    }
    await press('other')();
    await cell('Other 0');
    await page.waitForTimeout(QUIET);
    await once('reload after a new source: the rows are sent once', () => page.reload({ waitUntil: 'load' }), () => cell('Other 0'), 100);
    check("no source is read with the other's args", mixed === 0, `frames with such rows or counts: ${mixed}`);

    // a session each, so the table starts with them
    const startWith = async (path) => {
      const fresh = await open();
      await fresh.goto(`${process.argv[2]}/data/perspective/client/Kit_Test/${path}`);
      return fresh;
    };
    await error('a table opened with bad args: the error shows, not Loading', await startWith('bad'));
    await error('a table opened with a source that raises a Java exception: the error shows, not Loading', await startWith('java'), 'the query failed');
    const late = await startWith('badcolumns');
    await error('a table opened with bad columns: the error shows, not Loading', late);
    await late.locator('.psc-t-columns').click();
    const drawn = await late.locator('.ia_table__body .ia_table__cell', { hasText: 'First 0' }).first().waitFor({ state: 'visible', timeout: 15000 }).then(() => true, () => false);
    const heads = (await late.locator('.psc-kit-hl:visible').allInnerTexts()).join(', ');
    check('good columns after opening with bad ones: the rows and headings show', drawn && heads === 'Name, State', `headings: ${heads}`);
  } finally {
    await browser.close();
  }
  console.log(failed ? `${failed} failed` : 'all passed');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(String(e.message).split('\n')[0]); process.exit(1); });
