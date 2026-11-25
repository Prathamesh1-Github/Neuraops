// D8 browser walkthrough: the production run entry screen (slice 3) and authorised corrections (slice 4), end to
// end, 60 checks.
//
// Do not run this file directly. `run.cjs` (via `run.sh`) creates a throwaway database, loads the demo
// environment into it, starts its own backend and frontend, and then calls runWalkthrough() with that
// database and those servers. Every `psql` call here is a read on that database.
'use strict';

const { chromium } = require('playwright-core');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const EXPECTED_CHECKS = 60;

/**
 * @param {object} o
 * @param {string} o.appUrl       frontend started by run.cjs, e.g. http://localhost:5179
 * @param {string} o.apiUrl       backend started by run.cjs, e.g. http://localhost:3100/api/v1
 * @param {string} o.dbUrl        the throwaway database (psql URL, no query string)
 * @param {string} o.userPassword password of every demo company user
 * @param {string} o.saPassword   password of the demo Super Admin
 * @param {string} o.artifactsDir where screenshots, failure captures and the browser console log go
 * @param {object} o.launch       options for chromium.launch()
 */
async function runWalkthrough({ appUrl: APP, apiUrl: API, dbUrl: DB, userPassword, saPassword, artifactsDir, launch }) {
  const SHOTS = path.join(artifactsDir, 'screenshots');
  const FAILURES = path.join(artifactsDir, 'failure');
  fs.mkdirSync(SHOTS, { recursive: true });
  const consoleLog = fs.createWriteStream(path.join(artifactsDir, 'browser-console.log'));
  const pending = [];
  let activePage = null;
  let failureNo = 0;

  const sql = (q) => execFileSync('psql', [DB, '-X', '-tAc', q]).toString().trim();
  const SHIVNERI = sql("select id from companies where name like 'Shivneri%'");
  const RAJHANS = sql("select id from companies where name like 'Rajhans%'");
  const SACHIN = sql("select id from users where email='sachin@shivneripolypack.example'");
  const GANESH = sql("select id from users where email='ganesh@shivneripolypack.example'");

  const capture = (page, label) => {
    if (!page || page.isClosed()) return;
    failureNo += 1;
    const base = path.join(FAILURES, `${String(failureNo).padStart(2, '0')}-${label.replace(/[^a-z0-9]+/gi, '-').slice(0, 60)}`);
    fs.mkdirSync(FAILURES, { recursive: true });
    pending.push(
      page.screenshot({ path: `${base}.png`, fullPage: true }).catch(() => {}),
      page
        .content()
        .then((html) => fs.writeFileSync(`${base}.html`, `<!-- ${page.url()} -->\n${html}`))
        .catch(() => {}),
    );
  };
  const results = [];
  const check = (name, cond, detail = '') => {
    results.push({ name, ok: !!cond, detail: String(detail) });
    console.log(`${cond ? 'PASS' : 'FAIL'} ${name}${detail !== '' ? ` — ${detail}` : ''}`);
    if (!cond) capture(activePage, name);
  };
  const shot = (page, name) => page.screenshot({ path: path.join(SHOTS, `${name}.png`), fullPage: true });
  const today = () => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  };
  const DAY = today();

  async function apiLogin(email) {
    const r = await fetch(`${API}/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password: userPassword }) });
    return (await r.json()).accessToken;
  }
  async function login(browser, email, { portal = 'company', viewport = { width: 1366, height: 900 } } = {}) {
    const ctx = await browser.newContext({ viewport });
    const page = await ctx.newPage();
    activePage = page;
    page.on('console', (m) => consoleLog.write(`[${email}] ${m.type()}: ${m.text()}\n`));
    page.on('pageerror', (e) => consoleLog.write(`[${email}] pageerror: ${e.stack || e.message}\n`));
    await page.goto(APP + (portal === 'platform' ? '/super-admin/login' : '/login'));
    await page.fill('input[type=email]', email);
    await page.fill('input[autocomplete="current-password"]', portal === 'platform' ? saPassword : userPassword);
    await page.click('button[type=submit]');
    await page.waitForURL((u) => !u.pathname.includes('login'), { timeout: 20000 });
    return { ctx, page };
  }
  const navText = (page) => page.locator('nav[aria-label=Main]').innerText();
  const runCards = (page) => page.locator('[data-run]');
  async function fillRun(card, values) {
    for (const [label, v] of Object.entries(values)) {
      const input = card.locator(`input[aria-label="${label}"]`).first();
      await input.fill(String(v));
      await input.blur();
    }
  }
  const countRuns = (date, shift = 'Day') =>
    Number(sql(`select count(*) from productions where company_id='${SHIVNERI}' and recorded_via='run_entry' and (production_date at time zone 'Asia/Kolkata')::date='${date}' and shift='${shift}'`));
  const submissions = () => Number(sql(`select count(*) from production_run_submissions where company_id='${SHIVNERI}'`));

  const browser = await chromium.launch(launch);
  try {
    // 1. Legacy company (Rajhans): nothing changes.
    {
      const { ctx, page } = await login(browser, 'hitesh@rajhansclosures.example');
      await page.goto(`${APP}/production-entry`);
      await page.waitForSelector('text=Machine daily entry');
      const nav = await navText(page);
      check('legacy: menu has the daily entries', nav.includes('Machine daily entry') && nav.includes('Product daily entry'));
      check('legacy: menu has no production run entry', !nav.includes('Production run entry'));
      await shot(page, '01-legacy-rajhans-machine-entry');
      await page.goto(`${APP}/production-runs`);
      await page.waitForSelector('text=Not enabled for this company');
      check('legacy: run entry page says not enabled', true);
      await shot(page, '02-legacy-rajhans-run-entry-not-enabled');
      await ctx.close();
    }

    // 2. Super Admin moves Shivneri (only) to pilot through the new screen — in the throwaway database.
    {
      const { ctx, page } = await login(browser, 'superadmin@neuraops.example', { portal: 'platform' });
      await page.goto(`${APP}/super-admin/companies/${SHIVNERI}`);
      await page.getByRole('tab', { name: 'Production recording' }).click();
      await page.waitForSelector('#production-mode-panel');
      await shot(page, '03-superadmin-mode-legacy');
      await page.click('#mode-to-pilot');
      await page.click('#mode-confirm');
      check('super admin: reason required', await page.locator('text=Give the reason for the change').isVisible());
      await page.fill('#mode-reason', 'D8 slice 3 browser check on the throwaway demo DB');
      await page.click('#mode-confirm');
      await page.waitForSelector('#mode-to-legacy');
      const panel = await page.locator('main').innerText();
      check('super admin: history shows legacy → pilot with reason', panel.includes('Legacy → Pilot') && panel.includes('D8 slice 3 browser check'));
      await shot(page, '04-superadmin-mode-pilot');
      check('db: Shivneri pilot, Rajhans legacy', sql(`select string_agg(name || '=' || production_recording_mode, '; ' order by name) from companies`).includes('Rajhans Closures & Containers LLP=legacy; Shivneri Polypack Pvt Ltd=pilot'));
      const audit = sql(`select actor_email || '|' || (metadata->>'from') || '|' || (metadata->>'to') from audit_logs where action='company.production_recording_mode_changed' and company_id='${SHIVNERI}'`);
      check('audit: mode change actor/from/to', audit === 'superadmin@neuraops.example|legacy|pilot', audit);
      await ctx.close();
    }

    // 3. Production Manager records a shift: 2 machines, one with 2 products.
    const { ctx, page } = await login(browser, 'sachin@shivneripolypack.example');
    await page.goto(`${APP}/production-runs`);
    await page.waitForSelector('text=Date & shift');
    check('pilot: menu shows the production run entry', (await navText(page)).includes('Production run entry'));
    await page.click('button[aria-label="Add a run on Preform Injection Line 1"]');
    await page.click('button[aria-label="Add a run on Closure Injection Machine"]');
    await page.click('button[aria-label="Add a run on Closure Injection Machine"]');
    check('3 run cards', (await runCards(page).count()) === 3);
    await fillRun(runCards(page).nth(0), { 'Breakdown / stops': 25, 'Total produced': 6000, 'Scrap / rejects': 60, Reworked: 15 });
    await fillRun(runCards(page).nth(1), { 'Planned production': 400, 'Breakdown / stops': 20, 'Mould / colour change': 30, 'Total produced': 9000, 'Scrap / rejects': 90 });
    await fillRun(runCards(page).nth(2), { 'Planned production': 280, 'Breakdown / stops': 10, 'Total produced': 5000, 'Scrap / rejects': 25 });
    const cardText = await runCards(page).nth(1).innerText();
    check('run card shows run time, downtime, changeover and OEE', /Run time/.test(cardText) && /Downtime/.test(cardText) && /changeover 30 min/.test(cardText) && /OEE/.test(cardText));
    await page.click('#review-runs');
    await page.waitForSelector('#review-panel');
    const review = await page.locator('#review-panel').innerText();
    check('review: materials and finished goods shown, ready to save', review.includes('Raw materials used') && review.includes('Finished goods and components') && review.includes('Ready to save'));
    await shot(page, '05-pilot-shift-reviewed');

    // 4. Lost response: the server saves, the browser never hears. Double click sends once.
    const posts = [];
    let firstStatus = 0;
    await page.route('**/api/v1/production/runs', async (route) => {
      posts.push(route.request().postData());
      const resp = await route.fetch();
      firstStatus = resp.status();
      await route.abort('failed');
    });
    await page.dblclick('#save-runs');
    await page.waitForSelector('text=Saving not confirmed');
    check('double click sent exactly one request', posts.length === 1, posts.length);
    check('server committed the lost request', firstStatus === 201, firstStatus);
    check('db after lost response: 3 runs, 1 submission', countRuns(DAY) === 3 && submissions() === 1, `${countRuns(DAY)} runs, ${submissions()} submissions`);
    check('form locked while outcome unknown', await page.evaluate(() => document.querySelector('fieldset').disabled));
    const stored = await page.evaluate(() => {
      const k = Object.keys(localStorage).find((x) => x.startsWith('neuraops:pending:'));
      return k ? { k, v: JSON.parse(localStorage.getItem(k)) } : null;
    });
    check('pending stored for this user with the exact sent body', stored && stored.k === `neuraops:pending:${SACHIN}:production-runs` && stored.v.body === posts[0]);
    await shot(page, '06-pilot-saving-not-confirmed');
    await page.unroute('**/api/v1/production/runs');

    // 5. Reload: the same pending submission is still there, form still locked.
    await page.reload();
    await page.waitForSelector('text=Saving not confirmed');
    const afterReload = await page.evaluate((k) => JSON.parse(localStorage.getItem(k)), `neuraops:pending:${SACHIN}:production-runs`);
    check('reload keeps the same key and body', afterReload.idempotencyKey === stored.v.idempotencyKey && afterReload.body === stored.v.body);
    await shot(page, '07-pilot-after-reload-pending');

    // 6. Retry sends the identical body; the server replays; nothing is saved twice.
    const retries = [];
    await page.route('**/api/v1/production/runs', (route) => {
      retries.push(route.request().postData());
      route.continue();
    });
    await page.click('#retry-pending');
    await page.waitForSelector('#save-result');
    const res = await page.locator('#save-result').innerText();
    check('retry body byte-identical to the first send', retries.length === 1 && retries[0] === posts[0]);
    check('retry replayed: nothing saved twice', res.includes('Already saved — nothing was saved twice'));
    check('db after retry: still 3 runs, 1 submission', countRuns(DAY) === 3 && submissions() === 1, `${countRuns(DAY)} runs, ${submissions()} submissions`);
    check('pending cleared after the answer', await page.evaluate(() => !Object.keys(localStorage).some((k) => k.startsWith('neuraops:pending:'))));
    const pairs = sql(`select count(*) from productions p join product_productions pp on pp.production_id=p.id where p.company_id='${SHIVNERI}' and p.recorded_via='run_entry' and pp.total_units_produced=p.total_units_produced and pp.scrap_units=p.scrap_units and pp.rework_units=p.rework_units`);
    check('each run is a linked pair with equal quantities', pairs === '3', pairs);
    await page.waitForSelector('#saved-runs');
    check('saved runs listed (3)', (await page.locator('#saved-runs tbody tr').count()) === 3);
    await page.unroute('**/api/v1/production/runs');
    await shot(page, '08-pilot-saved-replayed');

    // 7. Shortage: shown in the review, save disabled.
    await page.click('button[aria-label="Add a run on Preform Injection Line 2"]');
    await fillRun(runCards(page).nth(0), { 'Breakdown / stops': 10, 'Total produced': 90000000, 'Scrap / rejects': 0 });
    await page.click('#review-runs');
    await page.waitForSelector('#review-panel');
    check('shortage shown in review', (await page.locator('#review-panel').innerText()).includes('Not enough stock'));
    check('save disabled on shortage', await page.locator('#save-runs').isDisabled());
    await shot(page, '09-pilot-shortage');
    await page.click('button[aria-label="Remove this run on Preform Injection Line 2"]');

    // 8. Duplicate of a saved run: warned, save disabled.
    await page.click('button[aria-label="Add a run on Preform Injection Line 1"]');
    await fillRun(runCards(page).nth(0), { 'Breakdown / stops': 10, 'Total produced': 100, 'Scrap / rejects': 0 });
    await page.click('#review-runs');
    await page.waitForSelector('#review-panel');
    check('duplicate warned in review', (await page.locator('#review-panel').innerText()).includes('a machine entry for this product already exists'));
    check('save disabled on duplicate', await page.locator('#save-runs').isDisabled());
    await shot(page, '10-pilot-duplicate-warning');
    await page.click('button[aria-label="Remove this run on Preform Injection Line 1"]');

    // 9. A definitive refusal after review (stock posted meanwhile through the old product entry): shown on the
    //    run, form unlocked; after an edit the next save uses a new key.
    await page.click('button[aria-label="Add a run on Stretch Blow Moulder"]');
    await fillRun(runCards(page).nth(0), { 'Breakdown / stops': 15, 'Total produced': 1200, 'Scrap / rejects': 12 });
    await page.click('#review-runs');
    await page.waitForSelector('text=Ready to save');
    const token = await apiLogin('sachin@shivneripolypack.example');
    const products = await (await fetch(`${API}/product`, { headers: { authorization: `Bearer ${token}` } })).json();
    const bottle = products.products.find((p) => p.productId === 'BTL-1000-CLR');
    const legacy = await fetch(`${API}/productproduction`, {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ productId: bottle._id, machineId: 'SBM-01', productionDate: DAY, shift: 'Day', totalUnitsProduced: 10, scrapUnits: 0 }),
    });
    check('meanwhile: legacy product entry for the same run saved', legacy.status === 201, legacy.status);
    const sent = [];
    await page.route('**/api/v1/production/runs', (route) => {
      sent.push(JSON.parse(route.request().postData()).idempotencyKey);
      route.continue();
    });
    await page.click('#save-runs');
    await page.waitForSelector('#run-refusal');
    const refusal = await page.locator('#run-refusal').innerText();
    check('refusal shown', refusal.includes('already recorded with the product daily entry'), refusal.replace(/\s+/g, ' '));
    check('refusal also shown on the run', (await runCards(page).nth(0).innerText()).includes('already recorded with the product daily entry'));
    check('form unlocked after a definitive refusal', !(await page.evaluate(() => document.querySelector('fieldset').disabled)));
    await shot(page, '11-pilot-refused-on-save');
    // Edit: move to the Night shift, review, save → a new key.
    await page.locator('section').first().getByRole('combobox').click();
    await page.getByRole('option', { name: /Night shift/ }).click();
    await page.click('#review-runs');
    await page.waitForSelector('text=Ready to save');
    // #save-result is still on screen from the replayed save in step 6, so wait for this save's own answer
    // before reading the database (otherwise the Night-shift check races the commit).
    const nightSaved = page.waitForResponse((r) => r.url().endsWith('/production/runs') && r.request().method() === 'POST');
    await page.click('#save-runs');
    await nightSaved;
    await page.waitForSelector('#save-result');
    check('after an edit the new save used a new key', sent.length === 2 && sent[0] !== sent[1], sent.join(' vs '));
    check('db: Night shift run saved', countRuns(DAY, 'Night') === 1);
    await page.unroute('**/api/v1/production/runs');

    // 10. Edit times of a saved run (Day shift): reason required, audited.
    await page.locator('section').first().getByRole('combobox').click();
    await page.getByRole('option', { name: /Day shift/ }).click();
    await page.waitForSelector('#saved-runs');
    await page.locator('#saved-runs').getByRole('button', { name: /Edit times/ }).first().click();
    await page.fill('#edit-totalDowntime', '40');
    await page.click('#edit-save');
    check('edit: reason required', await page.locator('text=Give the reason for the change').isVisible());
    await page.fill('#edit-reason', 'Stop log read wrongly at shift end');
    await shot(page, '12-pilot-edit-times-dialog');
    await page.click('#edit-save');
    await page.waitForSelector('#edit-save', { state: 'detached' });
    const editAudit = sql(`select actor_email || '|' || (metadata->>'reason') || '|' || (metadata->'before'->>'totalDowntime') || '→' || (metadata->'after'->>'totalDowntime') from audit_logs where action='production.run_times_edited' and company_id='${SHIVNERI}'`);
    check('edit audited with actor, reason, before/after', /^sachin@shivneripolypack\.example\|Stop log read wrongly at shift end\|\d+→40$/.test(editAudit), editAudit);

    // 11. Production records: unified runs can't be deleted (UI lock + API 409).
    await page.goto(`${APP}/production`);
    await page.waitForSelector('[aria-label="Production run: cannot be deleted"]');
    check('records page locks unified runs', (await page.locator('[aria-label="Production run: cannot be deleted"]').count()) >= 4);
    await shot(page, '13-records-locked-runs');
    const runId = sql(`select id from productions where company_id='${SHIVNERI}' and recorded_via='run_entry' limit 1`);
    const del = await fetch(`${API}/production/${runId}`, { method: 'DELETE', headers: { authorization: `Bearer ${token}` } });
    check('API refuses to delete a unified run (409)', del.status === 409, del.status);
    const peId = sql(`select pp.id from product_productions pp join productions p on p.id=pp.production_id where p.id='${runId}'`);
    const delP = await fetch(`${API}/productproduction/${peId}`, { method: 'DELETE', headers: { authorization: `Bearer ${token}` } });
    check('API refuses to delete its stock record (409)', delP.status === 409, delP.status);
    // Rajhans cannot see or touch Shivneri's run.
    const rajToken = await apiLogin('hitesh@rajhansclosures.example');
    const cross = await fetch(`${API}/production/${runId}`, { method: 'PUT', headers: { authorization: `Bearer ${rajToken}`, 'content-type': 'application/json' }, body: JSON.stringify({ totalDowntime: 1, reason: 'x' }) });
    check('another company gets 404 for the run', cross.status === 404, cross.status);
    const rajPreview = await fetch(`${API}/production/runs/preview`, { method: 'POST', headers: { authorization: `Bearer ${rajToken}`, 'content-type': 'application/json' }, body: JSON.stringify({ entries: [] }) });
    check('legacy company: preview refused (409)', rajPreview.status === 409, rajPreview.status);

    // 12. D8 slice 4: authorised correction from the run entry screen. The Day-shift run on IMM-01 counted 100
    //     units too many: review first (server preview), then save; the original is kept as history.
    const imm = sql(`select p.id || '|' || p.product_id || '|' || pr.product_id || '|' || p.total_units_produced from productions p join products pr on pr.id=p.product_id where p.company_id='${SHIVNERI}' and p.recorded_via='run_entry' and p.machine_code='IMM-01' and p.shift='Day' and p.superseded_at is null and (p.production_date at time zone 'Asia/Kolkata')::date='${DAY}'`).split('|');
    const [immRunId, immProductId, immProductCode] = imm;
    const immTotal = Number(imm[3]);
    const productStock = () => Number(sql(`select current_stock from products where id='${immProductId}'`));
    const stockBefore = productStock();
    const reason1 = 'Counter read twice at shift end';
    await page.goto(`${APP}/production-runs`);
    await page.waitForSelector('text=Date & shift');
    await page.locator('section').first().getByRole('combobox').click();
    await page.getByRole('option', { name: /Day shift/ }).click();
    await page.waitForSelector('#saved-runs');
    await page.locator('#saved-runs button[aria-label^="Correct IMM-01 "]').click();
    await page.waitForSelector('#correct-total');
    await page.fill('#correct-total', String(immTotal - 100));
    await page.fill('#correct-reason', reason1);
    check('correction: Save disabled before a review', await page.locator('#correct-save').isDisabled());
    await page.click('#correct-review');
    await page.waitForSelector('#correction-review');
    const changedRows = await page.locator('#correction-compare tr[data-changed="true"] td:first-child').allInnerTexts();
    check('correction: comparison highlights the changed total', changedRows.includes('Total units') && changedRows.includes('Good units to stock'), changedRows.join(', '));
    const stockCell = (await page.locator(`#correction-stock tr[data-code="${immProductCode}"] td`).nth(2).innerText()).trim();
    check('correction: net stock impact −100 on the product', stockCell === '-100', stockCell);
    await shot(page, '15-correction-reviewed');
    // Changing anything after the review (here the reason) needs a new review before saving.
    await page.fill('#correct-reason', `${reason1} (operator confirmed)`);
    const staleBlocked = (await page.locator('#correct-save').isDisabled()) && (await page.locator('text=review it again before saving').isVisible());
    await page.click('#correct-review');
    await page.waitForSelector('#correct-save:not([disabled])');
    check('correction: Save disabled after an edit until reviewed again', staleBlocked);
    const corrected = page.waitForResponse((r) => r.url().endsWith(`/production/${immRunId}/corrections`) && r.request().method() === 'POST');
    await page.click('#correct-save');
    const correctedStatus = (await corrected).status();
    await page.waitForSelector('#correct-save', { state: 'detached' });
    const row1 = sql(`select count(*) || '|' || bool_and(o.superseded_at is not null and op.superseded_at is not null) || '|' || string_agg(r.recorded_via::text || ':' || r.total_units_produced, ',') from production_corrections c join productions o on o.id=c.original_production_id join product_productions op on op.id=c.original_product_entry_id join productions r on r.id=c.replacement_production_id where c.company_id='${SHIVNERI}'`);
    check('db: one correction, original pair superseded, run_entry replacement', correctedStatus === 201 && row1 === `1|true|run_entry:${immTotal - 100}`, `${correctedStatus} ${row1}`);
    check('db: product stock changed by exactly −100', productStock() - stockBefore === -100, `${stockBefore} → ${productStock()}`);
    await page.waitForSelector('#saved-runs button[aria-label^="Correction history of IMM-01 "]');
    const immRow = await page.locator('#saved-runs tr', { has: page.locator('button[aria-label^="Correct IMM-01 "]') }).innerText();
    check('saved runs: the replacement carries the Corrected badge', immRow.includes('Corrected') && immRow.includes((immTotal - 100).toLocaleString('en-IN')), immRow.replace(/\s+/g, ' '));
    await page.click('#saved-runs button[aria-label^="Correction history of IMM-01 "]');
    await page.waitForSelector('#correction-history [data-correction]');
    const history1 = await page.locator('#correction-history').innerText();
    check('history shows the correction and its reason', history1.includes(`${reason1} (operator confirmed)`) && history1.includes('sachin@shivneripolypack.example'), history1.replace(/\s+/g, ' ').slice(0, 200));
    await shot(page, '16-correction-history');
    await page.keyboard.press('Escape');
    await page.waitForSelector('#correction-history', { state: 'detached' });
    const corrAudit = sql(`select count(*) || '|' || string_agg(actor_email || '|' || entity_id || '|' || (metadata->>'reason'), ',') from audit_logs where action='production.run_corrected' and company_id='${SHIVNERI}'`);
    check('audit: production.run_corrected by sachin with the reason', corrAudit === `1|sachin@shivneripolypack.example|${immRunId}|${reason1} (operator confirmed)`, corrAudit);

    // 13. Correct the replacement again, moving it to a free day of the previous month: the warning names both
    //     periods and the save waits for the explicit confirmation (slice 4 decision 5).
    const p2 = (n) => String(n).padStart(2, '0');
    const now = new Date();
    const prev = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    const prevPeriod = `${prev.getFullYear()}-${p2(prev.getMonth() + 1)}`;
    const curPeriod = `${now.getFullYear()}-${p2(now.getMonth() + 1)}`;
    const lastOfPrev = new Date(now.getFullYear(), now.getMonth(), 0).getDate();
    const onDay = (table) => `select 1 from ${table} x where x.company_id='${SHIVNERI}' and x.machine_code='IMM-01' and (x.production_date at time zone 'Asia/Kolkata')::date=d::date`;
    const freeDay = sql(`select to_char(d, 'YYYY-MM-DD') from generate_series('${prevPeriod}-01'::date, '${prevPeriod}-${p2(lastOfPrev)}'::date, interval '1 day') d where not exists (${onDay('productions')}) and not exists (${onDay('product_productions')}) order by d desc limit 1`);
    const reason2 = 'Run belongs to the last shift of the previous month';
    await page.click('#saved-runs button[aria-label^="Correct IMM-01 "]');
    await page.waitForSelector('#correct-date');
    await page.fill('#correct-date', freeDay);
    await page.fill('#correct-reason', reason2);
    await page.click('#correct-review');
    await page.waitForSelector('#correction-review');
    const periodText = (await page.locator('#correction-period').count()) ? await page.locator('#correction-period').innerText() : '';
    check('previous period: warning names both periods', periodText.includes(`Original run: ${curPeriod}`) && periodText.includes(`Corrected run: ${prevPeriod}`) && periodText.includes(`I confirm the correction of ${prevPeriod}`), `${freeDay}: ${periodText.replace(/\s+/g, ' ')}`);
    const blocked = await page.locator('#correct-save').isDisabled();
    await page.check('#correct-confirm-period');
    check('previous period: Save blocked until confirmed', blocked && (await page.locator('#correct-save').isEnabled()));
    await shot(page, '17-correction-previous-period');
    const moved = page.waitForResponse((r) => /\/production\/[0-9a-f]{24}\/corrections$/.test(r.url()) && r.request().method() === 'POST');
    await page.click('#correct-save');
    const movedStatus = (await moved).status();
    await page.waitForSelector('#correct-save', { state: 'detached' });
    const row2 = sql(`select previous_period_confirmed || '|' || original_period || '|' || replacement_period from production_corrections where company_id='${SHIVNERI}' and reason='${reason2}'`);
    check('db: previous-period correction saved with the confirmation', movedStatus === 201 && row2 === `true|${curPeriod}|${prevPeriod}`, `${movedStatus} ${row2}`);

    // 14. Production records: originals hidden by default, shown with the toggle; the history lists both corrections.
    await page.goto(`${APP}/production`);
    await page.waitForSelector('[aria-label="Production run: cannot be deleted"]');
    check('records: corrected originals hidden by default', (await page.locator('[data-badge="corrected-original"]').count()) === 0);
    await page.check('#show-corrected');
    await page.waitForSelector('[data-badge="corrected-original"]');
    const originals = await page.locator('[data-badge="corrected-original"]').count();
    check('records: the toggle shows the corrected originals (≥ 2)', originals >= 2, originals);
    await shot(page, '18-records-corrected-originals');
    await page.locator('button[aria-label^="Correction history of IMM-01 run on "]').first().click();
    await page.waitForSelector('#correction-history [data-correction]');
    const steps = await page.locator('#correction-history [data-correction]').allInnerTexts();
    check('records: history lists both corrections in order', steps.length === 2 && steps[0].includes(reason1) && steps[1].includes(reason2), steps.map((s) => s.split('\n')[0]).join(' / '));
    await page.keyboard.press('Escape');
    await ctx.close();

    // 15. Operator on a tablet: can record, cannot edit times or correct; sign-out clears only their own pending submission.
    {
      const { ctx: c2, page: op } = await login(browser, 'ganesh@shivneripolypack.example', { viewport: { width: 820, height: 1180 } });
      await op.goto(`${APP}/production-runs`);
      await op.waitForSelector('#saved-runs');
      check('operator: no Edit times button', (await op.locator('#saved-runs').getByRole('button', { name: /Edit times/ }).count()) === 0);
      check('operator: no Correct button (production.correct)', (await op.locator('#saved-runs button[aria-label^="Correct "]').count()) === 0);
      await op.click('button[aria-label="Add a run on Preform Injection Line 2"]');
      await shot(op, '14-operator-tablet');
      const scroll = await op.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
      check('tablet: no horizontal page scroll', scroll);
      await op.evaluate((mine) => {
        localStorage.setItem(mine, JSON.stringify({ body: '{}', idempotencyKey: 'x' }));
        localStorage.setItem('neuraops:pending:someone-else:production-runs', JSON.stringify({ body: '{}', idempotencyKey: 'y' }));
      }, `neuraops:pending:${GANESH}:production-runs`);
      await op.click('button[aria-label="Account menu"]');
      await op.getByRole('menuitem', { name: 'Sign out' }).click();
      await op.waitForURL(/login/);
      const left = await op.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('neuraops:pending:')));
      check('sign-out cleared only this user’s pending submission', left.length === 1 && left[0] === 'neuraops:pending:someone-else:production-runs', left.join(','));
      await c2.close();
    }

    check('db: Rajhans still legacy with no run entries', sql(`select production_recording_mode || '|' || (select count(*) from productions where company_id='${RAJHANS}' and recorded_via='run_entry') from companies where id='${RAJHANS}'`) === 'legacy|0');
  } catch (e) {
    // Capture every page still open (screenshot + HTML) before the browser closes.
    for (const c of browser.contexts()) for (const p of c.pages()) capture(p, 'exception');
    activePage = null;
    check('walkthrough completed without an exception', false, e.stack);
  } finally {
    await Promise.all(pending);
    await browser.close();
    await new Promise((r) => consoleLog.end(r));
  }
  return results;
}

module.exports = { runWalkthrough, EXPECTED_CHECKS };
