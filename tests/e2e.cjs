const { chromium } = require('playwright-core');
const path = require('path');
const assert = require('assert');
const URL = process.argv[2] || 'http://localhost:8788/';
const TOK = require(require('path').join(__dirname, 'tokens.json'));
const pad = n => String(n).padStart(2, '0');
const ymd = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
let pass = 0;
const ok = (c, m) => { assert(c, m); pass++; console.log('  ok -', m); };
(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 3, extraHTTPHeaders: { 'Cf-Access-Jwt-Assertion': TOK.a } });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  await page.goto(URL);
  const yesterday = ymd(new Date(Date.now() - 86400000));
  const synced = () => page.waitForFunction(() => /^Saved to /.test(document.getElementById('sync').textContent), null, { timeout: 5000 });
  const state = async () => { await synced(); return page.evaluate(() => JSON.parse(localStorage.getItem('stint.v1'))); };
  const server = () => page.evaluate(() => fetch('/api/state').then(r => r.json()).then(j => j.state));
  // mutate state on the server (D1) and locally, then reload so bootCloud picks it up
  const mutate = async (fn) => {
    await synced();
    await page.evaluate(async (src) => {
      const o = JSON.parse(localStorage.getItem('stint.v1')); (0, eval)('(' + src + ')')(o);
      localStorage.setItem('stint.v1', JSON.stringify(o));
      const r = await fetch('/api/state', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(o) });
      if (!r.ok) throw new Error('put failed ' + r.status);
    }, fn.toString());
    await page.reload(); await synced();
  };
  await page.evaluate(() => fetch('/api/state', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ v: 1, tasks: [{ id: 'p1', name: 'Project work', c: 0 }, { id: 'e1', name: 'Email & admin', c: 1 }], sessions: [] }) }));
  await page.evaluate(() => localStorage.clear()); await page.reload(); await synced();
  const form = async (o) => {
    if (o.mode) await page.click(`#fModeSeg [data-v="${o.mode}"]`);
    if (o.task) await page.selectOption('#fTask', { label: o.task });
    if (o.date) await page.fill('#fDate', o.date);
    if (o.start != null) await page.fill('#fStart', o.start);
    if (o.end != null) await page.fill('#fEnd', o.end);
    if (o.h != null) await page.fill('#fH', o.h);
    if (o.m != null) await page.fill('#fM', o.m);
    if (o.note != null) await page.fill('#fNote', o.note);
  };
  const err = async () => (await page.isVisible('#fErr')) ? (await page.textContent('#fErr')) : null;
  const trySave = async () => { await page.click('#fSave'); };

  console.log('add via task button');
  await page.click('[aria-label="Add time to Project work"]');
  ok(await page.isVisible('#sheet'), 'sheet opens');
  ok((await page.inputValue('#fTask')) !== '' && (await page.$eval('#fTask', e => e.selectedOptions[0].textContent)) === 'Project work', 'task preselected from the row');
  // font-size / tap targets / viewport fit
  for (const id of ['fTask', 'fDate', 'fStart', 'fEnd', 'fNote']) {
    const fs = await page.$eval('#' + id, e => parseFloat(getComputedStyle(e).fontSize));
    ok(fs >= 16, `#${id} font-size ${fs}px >= 16 (no iOS zoom)`);
  }
  const box = await page.$eval('#sheet', e => { const r = e.getBoundingClientRect(); return { l: r.left, r: r.right, b: r.bottom, w: innerWidth, h: innerHeight }; });
  ok(box.l >= 0 && box.r <= box.w + 0.5 && box.b <= box.h + 0.5, 'sheet fits 390x844 viewport');
  const heights = await page.$$eval('#sheet input:not([hidden]), #sheet select, #fSave', els => els.filter(e => e.offsetParent).map(e => e.getBoundingClientRect().height));
  ok(heights.every(h => h >= 44), 'inputs and Save are >= 44px tall');

  await form({ date: yesterday, start: '09:00', end: '10:30', note: 'Forgot to track =cmd' });
  await trySave();
  ok(!(await page.isVisible('#sheet')), 'sheet closes on save');
  let st = await state();
  ok(st.sessions.length === 1 && st.sessions[0].end - st.sessions[0].start === 90 * 60000, 'session saved with 90m duration');
  ok(st.sessions[0].note === 'Forgot to track =cmd', 'note persisted');
  ok(st.sessions[0].taskId === st.tasks[0].id && st.sessions[0].name === 'Project work', 'assigned to the chosen task');
  ok((await page.textContent('#logList')).includes('1h 30m') && (await page.textContent('#logList')).includes('Forgot to track'), 'log row shows duration and note');
  ok((await page.textContent('#by')).includes('1h 30m'), 'per-task 7-day total updated');
  ok((await page.textContent('#statWeek')).trim() === '1h 30m', 'last-7-days stat is 1h 30m');

  console.log('duration mode');
  await page.click('[aria-label="Add time to Email & admin"]');
  await form({ mode: 'dur', date: yesterday, start: '23:30', h: '1', m: '15' });
  ok((await page.textContent('#fPreview')).includes('1h 15m'), 'live preview shows 1h 15m');
  await trySave();
  st = await state();
  const dur = st.sessions.find(s => s.name === 'Email & admin');
  ok(dur && dur.end - dur.start === 75 * 60000 && new Date(dur.end).getDate() !== new Date(dur.start).getDate(), 'duration mode creates a 75m entry that crosses midnight');
  ok((await page.textContent('#statWeek')).trim() === '2h 45m', 'week total now 2h 45m');

  console.log('validation');
  await page.click('#addEntryBtn');
  ok((await page.$eval('#fTask', e => e.options.length)) === 2, 'Add entry (log header) lists all tasks');
  await form({ date: yesterday, start: '10:00', end: '10:00' }); await trySave();
  ok(/after the start/.test(await err()), 'end == start rejected');
  await form({ start: '10:00', end: '09:00' }); await trySave();
  ok(/after the start/.test(await err()), 'end before start rejected');
  await form({ mode: 'dur', h: '0', m: '0' }); await trySave();
  ok(/longer than zero/.test(await err()), 'zero duration rejected');
  await form({ h: '-1', m: '5' }); await trySave();
  ok(/negative/.test(await err()), 'negative duration rejected');
  await form({ h: '25', m: '0' }); await trySave();
  ok(/24 hours/.test(await err()), '>24h rejected');
  await form({ h: '1', m: '0.5' }); await trySave();
  ok(/whole/.test(await err()), 'fractional minutes rejected');
  await form({ mode: 'dur', h: '1', m: '0', date: ymd(new Date(Date.now() + 86400000 * 2)) }); await trySave();
  ok(/future/.test(await err()) || !(await page.$eval('#fDate', e => e.validity.valid)) || (await err()), 'future date rejected');
  const nowd = new Date();
  await form({ mode: 'range', date: ymd(nowd), start: '00:00', end: '23:59' });
  if (nowd.getHours() < 23 || nowd.getMinutes() < 59) { await trySave(); ok(/future/.test(await err()), "future end time today rejected"); }
  await form({ date: yesterday, start: '', end: '10:00' }); await trySave();
  ok(/start time/.test(await err()), 'empty start rejected');
  st = await state();
  ok(st.sessions.length === 2, 'no invalid entries were saved');
  await page.keyboard.press('Escape');
  ok(!(await page.isVisible('#sheet')), 'Escape closes sheet');

  console.log('overlap with running timer');
  const hm = ms => { const d = new Date(ms); return pad(d.getHours()) + ':' + pad(d.getMinutes()); };
  // timer started 3 days ago so every overlap case is on a past date
  const base = new Date(); base.setDate(base.getDate() - 3); base.setHours(12, 0, 0, 0);
  await mutate(new Function('o', 'o.tasks[0].startedAt = ' + base.getTime() + ';'));
  await page.click('#addEntryBtn');
  await form({ mode: 'range', date: ymd(base), start: '13:00', end: '14:00' }); await trySave();
  ok(/running since/.test(await err()) && /Project work/.test(await err()), 'entry inside a running task span is rejected: ' + await err());
  await form({ date: ymd(new Date(base.getTime() - 86400000)), start: '09:00', end: '10:00' }); await trySave();
  ok(!(await page.isVisible('#sheet')), 'entry that ends before the running timer started is allowed');
  await page.click('#addEntryBtn');
  await form({ date: ymd(new Date(base.getTime() - 86400000)), start: '23:00', mode: 'dur', h: '14', m: '0' }); await trySave();
  ok(/running since/.test(await err()), 'entry that spills into the running timer is rejected');
  await page.keyboard.press('Escape');
  await mutate(function (o) { o.tasks.forEach(function (t) { t.startedAt = null; }); o.sessions = o.sessions.filter(function (s) { return s.end - s.start !== 3600000; }); });
  st = await state();
  ok(st.sessions.length === 2, 'state survives reload from localStorage (' + st.sessions.length + ' sessions)');

  console.log('edit');
  const srv = await server();
  ok(srv.sessions.length === 2 && srv.sessions.some(s => s.note === 'Forgot to track =cmd'), 'entries and note synced to D1 via /api/state');
  const row = page.locator('.lrow', { hasText: 'Forgot to track' });
  await row.locator('[data-act="edit-session"]').click();
  ok((await page.textContent('#sheetTitle')) === 'Edit entry', 'edit sheet opens');
  ok((await page.inputValue('#fStart')) === '09:00' && (await page.inputValue('#fEnd')) === '10:30' && (await page.inputValue('#fNote')) === 'Forgot to track =cmd', 'edit form prefilled');
  await form({ task: 'Email & admin', end: '11:00', note: '' });
  await trySave();
  st = await state();
  const ed = st.sessions.find(s => s.name === 'Email & admin' && s.end - s.start === 120 * 60000);
  ok(ed && !ed.note, 'edited entry: new task, 2h, note cleared');
  ok((await page.textContent('#statWeek')).trim() === '3h 15m', 'week total updated to 3h 15m after edit');
  // invalid edit leaves data untouched
  await page.locator('.lrow').filter({ hasText: '2h 00m' }).locator('[data-act="edit-session"]').click();
  await form({ end: '08:00' }); await trySave();
  ok(/after the start/.test(await err()), 'invalid edit rejected');
  await page.click('#sheetCancel');
  st = await state();
  ok(st.sessions.some(s => s.end - s.start === 120 * 60000), 'cancel keeps the original');
  // unchanged edit preserves exact ms
  await mutate(function (o) { o.sessions[0].start += 17000; o.sessions[0].end += 29000; });
  const orig = await page.evaluate(() => { const o = JSON.parse(localStorage.getItem('stint.v1')); return [o.sessions[0].id, o.sessions[0].start, o.sessions[0].end, o.sessions[0].end - o.sessions[0].start]; });
  await page.locator(`[data-sid="${orig[0]}"] [data-act="edit-session"]`).click();
  await page.fill('#fNote', 'x'); await trySave();
  const after = (await state()).sessions.find(s => s.id === orig[0]);
  ok(after.start === orig[1] && after.end === orig[2] && after.note === 'x', 'editing only the note keeps original second-level times');

  console.log('delete and CSV');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#exportBtn')]);
  const csv = require('fs').readFileSync(await dl.path(), 'utf8');
  const [dj] = await Promise.all([page.waitForEvent('download'), page.click('#exportJsonBtn')]);
  const js = JSON.parse(require('fs').readFileSync(await dj.path(), 'utf8'));
  ok(js.sessions.some(s => s.note === 'x'), 'JSON export includes notes');
  ok(csv.split(/\r?\n/)[0].endsWith('Minutes,Note'), 'CSV header has Note column');
  ok(/,x\r?\n/.test(csv), 'CSV rows contain the note');
  const cnt = (await state()).sessions.length;
  const del = page.locator(`[data-sid="${orig[0]}"] [data-act="del-session"]`);
  await del.click();
  ok((await state()).sessions.length === cnt, 'first tap asks for confirmation');
  await page.locator(`[data-sid="${orig[0]}"] .confirm`).click();
  ok((await state()).sessions.length === cnt - 1, 'second tap deletes');

  console.log('sync to a fresh device and stopwatches');
  const fresh = await (await browser.newContext({ extraHTTPHeaders: { 'Cf-Access-Jwt-Assertion': TOK.a } })).newPage();
  fresh.on('pageerror', e => errors.push('pageerror: ' + e.message));
  await fresh.goto(URL); await fresh.waitForFunction(() => /^Saved to /.test(document.getElementById('sync').textContent));
  const freshRows = await fresh.$$eval('.lrow', r => r.length);
  ok(freshRows === cnt - 1 && freshRows === (await server()).sessions.length, 'a fresh browser loads the same entries from D1, delete included (' + freshRows + ' rows)');
  await page.click('[aria-label="Start Project work"]'); await page.waitForTimeout(1300);
  await page.click('[aria-label="Pause Project work"]');
  st = await state();
  ok(st.sessions.length === cnt, 'per-task stopwatch start/pause still logs a session');
  ok(!(await page.isDisabled('#resetBtn')), 'Reset still available');
  console.log('layout');
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth);
  ok(!overflow, 'no horizontal overflow at 390px');
  await page.click('#addEntryBtn');
  await page.screenshot({ path: __dirname + '/sheet-mobile.png' });
  await page.keyboard.press('Escape');
  await page.screenshot({ path: __dirname + '/main-mobile.png', fullPage: true });

  // wide + dark
  const p2 = await (await browser.newContext({ viewport: { width: 1200, height: 800 }, colorScheme: 'dark', extraHTTPHeaders: { 'Cf-Access-Jwt-Assertion': TOK.a } })).newPage();
  p2.on('pageerror', e => errors.push('pageerror: ' + e.message));
  await p2.goto(URL); await p2.click('[aria-label="Add time to Project work"]');
  await p2.screenshot({ path: __dirname + '/sheet-desktop-dark.png' });

  // legacy data without note loads
  const p3 = await (await browser.newContext({ extraHTTPHeaders: { 'Cf-Access-Jwt-Assertion': TOK.b } })).newPage();
  p3.on('pageerror', e => errors.push('pageerror: ' + e.message));
  await p3.goto(URL);
  await p3.evaluate(() => fetch('/api/state', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ v: 1, tasks: [{ id: 'a', name: 'Old', c: 0, startedAt: null, accumulatedMs: 5000 }], sessions: [{ id: 's1', taskId: 'a', name: 'Old', start: Date.now() - 7200000, end: Date.now() - 3600000, mode: 'stopwatch' }] }) }));
  await p3.reload();
  await p3.waitForFunction(() => /^Saved to /.test(document.getElementById('sync').textContent));
  const p3s = await p3.evaluate(() => JSON.parse(localStorage.getItem('stint.v1')));
  ok(p3s.sessions[0].mode === 'stopwatch' && !('note' in p3s.sessions[0]), 'legacy session keeps mode and gets no note');
  ok((await p3.textContent('#logList')).includes('1h 00m'), 'legacy sessions without note still load');

  ok(errors.length === 0, 'no console errors / page errors ' + JSON.stringify(errors));
  console.log(`\n${pass} checks passed`);
  await browser.close();
})().catch(e => { console.error('FAIL', e.message); process.exit(1); });
