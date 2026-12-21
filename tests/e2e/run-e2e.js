#!/usr/bin/env node
/*
 * E2E suite for the CERTIK static demo (index.html + nhi/*).
 * Plain Playwright, no test runner. Scenarios run sequentially against a single
 * Chromium instance (fresh browser context per scenario => fresh localStorage).
 *
 *   node tests/e2e/run-e2e.js            # all scenarios
 *   node tests/e2e/run-e2e.js C D        # only scenarios whose id starts with C or D
 *
 * Env: E2E_SHOTS=<dir> (screenshots), E2E_HEADED=1.
 * Exit code: 0 if every scenario passes, 1 otherwise.
 */
'use strict';
const path = require('path');
const fs = require('fs');
const os = require('os');
const { chromium } = require('playwright');

const APP = 'file://' + path.resolve(__dirname, '..', '..', 'index.html');
const SHOTS = process.env.E2E_SHOTS || '/tmp/claude-0/s/429263733548/scratchpad/shots';
const ADMIN = { email: 'admin@inkube.solutions', password: 'CertikAdmin2026!' };
const REVIEWER = { email: 'reviewer@inkube.solutions', password: 'CertikReview2026!' };
const VIEWPORT = { width: 1440, height: 900 };

// ---------------------------------------------------------------- helpers
class AssertionError extends Error {}
function assert(cond, msg) { if (!cond) throw new AssertionError(msg); }
function eq(actual, expected, msg) { if (actual !== expected) throw new AssertionError(`${msg}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`); }
/** "25.000" / "1.234" (es-ES) -> number. Takes the first integer in the string. */
function num(s) {
  const m = String(s == null ? '' : s).replace(/\u00a0/g, ' ').match(/\d[\d.]*/);
  return m ? Number(m[0].replace(/\./g, '')) : NaN;
}
const notes = [];   // informational output (timings etc.) printed at the end
function note(s) { notes.push(s); console.log('    · ' + s); }

async function shot(page, name) {
  fs.mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: path.join(SHOTS, `e2e-${name}.png`) });
}

async function login(page, who = 'admin') {
  await page.goto(APP);
  if (who === 'reviewer') await page.click('[data-action="login-type"][data-id="reviewer"]');
  const c = who === 'reviewer' ? REVIEWER : ADMIN;
  await page.fill('#username', c.email);
  await page.fill('#password', c.password);
  await page.click('#loginform [type="submit"]');
  await page.waitForSelector('[data-action="logout"]');
}

async function gotoNhi(page) {
  await page.click('[data-action="nav"][data-id="nhi"]');
  await page.waitForSelector('.nhi-kpi');
}

const drawer = page => page.locator('aside.drawer');
async function drawerOpen(page) { return (await page.locator('aside.drawer').count()) > 0; }
async function drawerLabel(page) { return page.locator('aside.drawer').getAttribute('aria-label'); }

/** First figure of the NHI drill drawer and the pager total ("1–25 de N"). */
async function drawerCounts(page) {
  return page.evaluate(() => {
    const d = document.querySelector('aside.drawer');
    if (!d) return null;
    const fig = d.querySelector('.nhi-figs strong');
    const pager = d.querySelector('.pager');
    const empty = d.querySelector('.nhi-sec .empty');
    let pagerTotal = null;
    if (pager) { const m = pager.textContent.match(/de\s+([\d.]+)/); pagerTotal = m ? Number(m[1].replace(/\./g, '')) : null; }
    else if (empty) pagerTotal = 0;
    return { fig: fig ? Number(fig.textContent.replace(/\./g, '')) : null, pagerTotal, title: d.getAttribute('aria-label') };
  });
}
async function closeNhiDrawer(page) {
  await page.locator('aside.drawer .drawer-header [data-action="nhi-close"]').first().click();
  assert(!(await drawerOpen(page)), 'NHI drawer should be closed after nhi-close');
}

/** Click `loc` (whose count is `expected`), verify drawer figure + pager total, close. */
async function checkDrill(page, loc, expected, label) {
  await loc.click();
  const c = await drawerCounts(page);
  assert(c, `${label}: drawer did not open`);
  eq(c.fig, expected, `${label} [${c.title}] drawer first figure`);
  eq(c.pagerTotal, expected, `${label} [${c.title}] pager total "de N"`);
  await closeNhiDrawer(page);
}

/** Text of the first text node (numbers like "7.313<small>29%</small>"). */
async function leadNumber(loc) {
  return loc.evaluate(e => { const t = [...e.childNodes].find(n => n.nodeType === 3 && n.textContent.trim()); return Number((t ? t.textContent : e.textContent).trim().replace(/\./g, '').match(/^\d+/)[0]); });
}

async function coherence(page, tag) {
  // KPIs
  const kpis = page.locator('.nhi-kpi');
  const nK = await kpis.count();
  assert(nK >= 4, `expected >=4 KPIs, got ${nK}`);
  for (let i = 0; i < nK; i++) {
    const k = kpis.nth(i);
    const v = num(await k.locator('.k-val').textContent());
    await checkDrill(page, k, v, `${tag} KPI#${i} (${await k.getAttribute('data-id')})`);
  }
  // Observatory items: first 3 + last
  const obs = page.locator('.obs-item');
  const nO = await obs.count();
  assert(nO > 0, 'no .obs-item found');
  for (const i of [...new Set([0, 1, 2, nO - 1])].filter(i => i < nO)) {
    const o = obs.nth(i);
    const v = num(await o.locator('.num').textContent());
    await checkDrill(page, o, v, `${tag} obs-item#${i} (${await o.getAttribute('data-id')})`);
  }
  // Exposure rows
  const inds = page.locator('button.ind');
  const nI = await inds.count();
  assert(nI > 0, 'no button.ind found');
  for (const i of [0, 3, 7, nI - 1].filter(i => i < nI)) {
    const r = inds.nth(i);
    const v = await leadNumber(r.locator('.n'));
    await checkDrill(page, r, v, `${tag} ind#${i} (${await r.getAttribute('data-id')})`);
  }
}

async function openFilter(page, key) {
  if (!(await page.locator(`.nhi-pop`).count()) || (await page.locator(`[data-action="nhi-fopen"][data-id="${key}"]`).getAttribute('aria-expanded')) !== 'true')
    await page.click(`[data-action="nhi-fopen"][data-id="${key}"]`);
  await page.waitForSelector('.nhi-pop');
}
async function closeFilter(page) { if (await page.locator('.nhi-pop').count()) await page.keyboard.press('Escape'); }
async function chips(page) { return page.$$eval('main .nhi-chip', els => els.map(e => e.textContent.trim())); }
async function noResultsShown(page) { return (await page.getByText('Ningún elemento cumple los filtros activos').count()) > 0; }

// ---------------------------------------------------------------- scenarios
const scenarios = [];
const scenario = (id, name, fn) => scenarios.push({ id, name, fn });

scenario('A1', 'Admin dashboard renders (KPIs, provider bars, findings, project cards)', async page => {
  await login(page, 'admin');
  eq(await page.locator('.panel.kpi').count(), 4, 'KPI cards');
  eq(await page.locator('.riskrow[data-action="provider-nav"]').count(), 3, 'provider bars');
  assert(await page.locator('.finding[data-action="finding"]').count() >= 3, 'findings list');
  assert(await page.locator('.project-card[data-action="project"]').count() >= 3, 'project cards');
  for (const t of await page.$$eval('.panel.kpi .kval', e => e.map(x => x.textContent))) assert(!isNaN(num(t)), `KPI value numeric: ${t}`);
  await shot(page, 'dashboard');
});

scenario('A2', 'Inventory "Cloud accounts" tab: provider filter and search', async page => {
  await login(page, 'admin');
  await page.click('[data-action="nav"][data-id="inventory"]');
  await page.waitForSelector('.inventory-card');
  const tab = page.locator('[data-action="nhi-invtab"][data-id="accounts"]');
  if (await tab.count()) assert((await tab.getAttribute('class')).includes('active'), 'Cloud accounts tab active by default');
  const all = await page.locator('.inventory-card').count();
  eq(all, 4, 'all cards');
  await page.click('.provider-item[data-id="GCP"]');
  assert((await page.locator('.provider-item[data-id="GCP"]').getAttribute('class')).includes('selected'), 'GCP selected');
  const gcp = await page.locator('.inventory-card').count();
  eq(gcp, num(await page.locator('.provider-item[data-id="GCP"]').textContent().then(t => t.replace(/^GCP/, ''))), 'GCP card count = provider item "N proyectos"');
  for (const t of await page.$$eval('.inventory-card', e => e.map(x => x.textContent))) assert(/GCP/.test(t), 'card shows GCP');
  await page.click('[data-action="inventory-reset"]');
  eq(await page.locator('.inventory-card').count(), all, 'cards after reset');
  await page.fill('#inv-search', 'lake');
  await page.waitForTimeout(100);
  const s = await page.$$eval('.inventory-card', e => e.map(x => x.textContent));
  eq(s.length, 1, 'search "lake" result count');
  assert(/Data Lake/.test(s[0]), 'search result is Data Lake');
  await page.fill('#inv-search', 'zzzz-nothing');
  await page.waitForTimeout(100);
  eq(await page.locator('.inventory-card').count(), 0, 'search with no match');
});

scenario('A3', 'Project drawer and its tabs', async page => {
  await login(page, 'admin');
  await page.locator('.project-card[data-id="web360"]').click();
  assert(/Cloud account/i.test(await drawerLabel(page)), 'project drawer opened');
  for (const t of ['identities', 'resources', 'risks', 'overview']) {
    await page.click(`aside.drawer [data-action="project-tab"][data-id="${t}"]`);
    const active = await page.getAttribute('aside.drawer [data-action="project-tab"].active', 'data-id');
    eq(active, t, 'active project tab');
    const body = await page.locator('aside.drawer').innerText();
    assert(body.length > 200, `tab ${t} has content`);
  }
  await page.click('aside.drawer [data-action="project-tab"][data-id="risks"]');
  await shot(page, 'project-drawer');
  await page.click('aside.drawer .drawer-header [data-action="close-drawer"]');
  assert(!(await drawerOpen(page)), 'drawer closed');
});

scenario('A4', 'Campaigns list + create-campaign wizard (3 steps + launch)', async page => {
  await login(page, 'admin');
  await page.click('[data-action="nav"][data-id="campaigns"]');
  const before = await page.locator('tr[data-action="campaign"]').count();
  assert(before >= 2, 'campaign rows listed');
  await page.click('[data-action="new-wizard"]');
  await page.waitForSelector('.modal');
  await page.click('.modal [data-action="wizard-set"][data-field="template"][data-id="risky"]');
  assert((await page.getAttribute('.modal [data-id="risky"]', 'class')).includes('active'), 'template selected');
  await page.click('.modal [data-action="wizard-next"]');
  await page.click('.modal [data-action="wizard-set"][data-field="granularity"][data-id="role"]');
  await page.click('.modal [data-action="wizard-next"]');
  await page.click('.modal [data-action="wizard-set"][data-field="mode"][data-id="technical"]');
  await page.fill('#wizard-name', 'E2E campaign');
  await page.click('.modal [data-action="wizard-launch"]');
  assert(/Campaña lanzada/.test(await page.textContent('#toast')), 'launch toast');
  eq(await page.locator('.modal').count(), 0, 'modal closed after launch');
  assert((await page.locator('main').innerText()).includes('E2E campaign'), 'campaign detail shows the new campaign');
  await page.click('[data-action="campaign-back"]');
  eq(await page.locator('tr[data-action="campaign"]').count(), before + 1, 'campaign list grew by one');
});

scenario('A5', 'Reviewer: My campaigns -> campaign -> decision -> confirm modal', async page => {
  await login(page, 'reviewer');
  await page.click('[data-action="nav"][data-id="myCampaigns"]');
  const card = page.locator('[data-action="campaign"]').first();
  await card.click();
  await page.waitForSelector('[data-action="review-decision"]');
  const dec = page.locator('[data-action="review-decision"][data-decision="revocar"]').first();
  const gid = await dec.getAttribute('data-id');
  await dec.click();
  await page.waitForSelector('.modal[aria-label="Confirmar decisión"]');
  // Revoke requires a justification: empty comment must be rejected
  await page.click('.modal [data-action="confirm-decision"]');
  assert((await page.textContent('#comment-error')).length > 0, 'justification error shown');
  await page.fill('#comment-field', 'E2E: acceso sin uso, revocar');
  await page.click('.modal [data-action="confirm-decision"]');
  eq(await page.locator('.modal').count(), 0, 'modal closed');
  assert(/Decisión registrada: Revocar/.test(await page.textContent('#toast')), 'decision toast');
  await shot(page, 'reviewer-campaign');
  assert(gid, 'grant id');
});

scenario('A6', 'Logout and "Reiniciar demo"', async page => {
  await login(page, 'admin');
  // create some state, then reset
  await page.click('[data-action="nav"][data-id="campaigns"]');
  const before = await page.locator('tr[data-action="campaign"]').count();
  await page.click('[data-action="new-wizard"]');
  await page.click('.modal [data-action="wizard-next"]');
  await page.click('.modal [data-action="wizard-next"]');
  await page.click('.modal [data-action="wizard-launch"]');
  await page.click('[data-action="campaign-back"]');
  eq(await page.locator('tr[data-action="campaign"]').count(), before + 1, 'extra campaign created');
  await page.click('[data-action="reset-prompt"]');
  await page.waitForSelector('.modal');
  await page.click('.modal [data-action="reset-confirm"]');
  assert(/restaurados/.test(await page.textContent('#toast')), 'reset toast');
  await page.click('[data-action="nav"][data-id="campaigns"]');
  eq(await page.locator('tr[data-action="campaign"]').count(), before, 'campaigns restored after reset');
  await page.click('[data-action="logout"]');
  await page.waitForSelector('#loginform');
  eq(await page.locator('[data-action="logout"]').count(), 0, 'logged out');
});

scenario('B', 'Sidebar: Dashboard group with "Dashboard general" and "NHI" entries', async page => {
  await login(page, 'admin');
  const grp = page.locator('[data-action="nhi-navgroup"]');
  eq(await grp.count(), 1, 'Dashboard group button');
  eq(await grp.getAttribute('aria-expanded'), 'true', 'group expanded by default');
  const gen = page.locator('[data-action="nav"][data-id="dashboard"]');
  const nhi = page.locator('[data-action="nav"][data-id="nhi"]');
  assert(/Dashboard general/.test(await gen.textContent()), 'Dashboard general label');
  assert(/Identidades no humanas \(NHI\)/.test(await nhi.textContent()), 'NHI label');
  await nhi.click();
  await page.waitForSelector('.nhi-kpi');
  assert((await nhi.getAttribute('class')).includes('active'), 'NHI entry active');
  await gen.click();
  await page.waitForSelector('.panel.kpi');
  assert((await gen.getAttribute('class')).includes('active'), 'general entry active');
  // collapse / expand
  await grp.click();
  eq(await page.getAttribute('[data-action="nhi-navgroup"]', 'aria-expanded'), 'false', 'group collapsed');
  assert(!(await page.locator('[data-action="nav"][data-id="nhi"]').isVisible()), 'NHI entry hidden when collapsed');
  await page.click('[data-action="nhi-navgroup"]');
  eq(await page.getAttribute('[data-action="nhi-navgroup"]', 'aria-expanded'), 'true', 'group re-expanded');
  assert(await page.locator('[data-action="nav"][data-id="nhi"]').isVisible(), 'NHI entry visible again');
});

scenario('C', 'NHI dashboard: tabs and scenarios (small/enterprise/large/partial/empty)', async page => {
  await login(page, 'admin');
  const t0 = Date.now();
  await gotoNhi(page);
  note(`first NHI render (enterprise, incl. data generation): ${Date.now() - t0} ms`);
  for (const t of ['agents', 'overview']) {
    await page.click(`[data-action="nhi-tab"][data-id="${t}"]`);
    eq(await page.getAttribute('[data-action="nhi-tab"].active', 'data-id'), t, 'active tab');
    assert(await page.locator('.nhi-kpi').count() >= 4, `${t}: KPIs rendered`);
  }
  const sel = 'select[data-nhi-input="scenario"]';
  const opts = await page.$$eval(`${sel} option`, e => e.map(o => o.value));
  for (const v of ['small', 'enterprise', 'large', 'partial', 'empty']) assert(opts.includes(v), `scenario option ${v}`);
  for (const v of ['small', 'enterprise', 'large', 'partial', 'empty']) {
    if (v === 'large') note('free memory before 100k: ' + Math.round(os.freemem() / 1048576) + ' MiB');
    // change handler is synchronous: time it from inside the page
    const ms = await page.evaluate(s => {
      const el = document.querySelector(s.sel); el.value = s.v;
      const a = performance.now(); el.dispatchEvent(new Event('change', { bubbles: true })); return Math.round(performance.now() - a);
    }, { sel, v });
    eq(await page.inputValue(sel), v, 'scenario select value after render');
    if (v === 'empty') {
      assert(await page.getByText('Aún no hay identidades no humanas en esta organización').count() > 0, 'empty state (overview)');
      eq(await page.locator('.nhi-kpi').count(), 0, 'no KPIs in empty org');
      await page.click('[data-action="nhi-tab"][data-id="agents"]');
      assert(await page.getByText('Aún no hay agentes en esta organización').count() > 0, 'empty state (agents)');
      await shot(page, 'nhi-empty');
      await page.click('[data-action="nhi-tab"][data-id="overview"]');
    } else {
      const total = num(await page.locator('.nhi-kpi').first().locator('.k-val').textContent());
      note(`scenario ${v}: ${total} NHI, render on change ${ms} ms`);
      if (v === 'large') {
        eq(total, 100000, 'large scenario identities');
        const a = Date.now();
        await page.click('[data-action="nhi-tab"][data-id="agents"]');
        note(`large: agents tab render ${Date.now() - a} ms`);
        const b = Date.now();
        await page.click('[data-action="nhi-tab"][data-id="overview"]');
        note(`large: overview tab re-render ${Date.now() - b} ms`);
        const c = Date.now();
        await page.locator('.nhi-kpi').first().click();
        note(`large: open "all" drill drawer ${Date.now() - c} ms`);
        eq((await drawerCounts(page)).fig, 100000, 'large drill figure');
        await closeNhiDrawer(page);
        await shot(page, 'nhi-large');
      }
      if (v === 'partial') {
        for (const p of ['30', '90']) assert(await page.locator(`[data-action="nhi-period"][data-id="${p}"]`).isDisabled(), `partial: ${p} d disabled`);
        assert(await page.locator('[data-action="nhi-period"][data-id="7"]').isEnabled(), 'partial: 7 d enabled');
      } else {
        assert(await page.locator('[data-action="nhi-period"][data-id="30"]').isEnabled(), `${v}: 30 d enabled`);
      }
      await page.click('[data-action="nhi-tab"][data-id="agents"]');
      assert(await page.locator('.nhi-kpi').count() >= 4, `${v}: agents KPIs`);
      await page.click('[data-action="nhi-tab"][data-id="overview"]');
    }
  }
});

scenario('D', 'Coherence: KPI / obs-item / exposure counts == drawer figure == pager total', async page => {
  await login(page, 'admin');
  await gotoNhi(page);
  await coherence(page, 'overview, no filter');
  await openFilter(page, 'provider');
  const opt = page.locator('.nhi-opt').first();
  const optCount = num(await opt.locator('.cnt').textContent());
  await opt.click();
  await closeFilter(page);
  eq((await chips(page)).length, 1, 'one provider chip');
  eq(num(await page.locator('.nhi-kpi').first().locator('.k-val').textContent()), optCount, 'KPI total == provider option count');
  await coherence(page, 'overview, provider filter');
  await page.click('[data-action="nhi-tab"][data-id="agents"]');
  await coherence(page, 'agents, provider filter');
});

scenario('E', 'Filters: multi-select, chip removal, reset, scope search, no-results', async page => {
  await login(page, 'admin');
  await gotoNhi(page);
  const total0 = num(await page.locator('.nhi-kpi .k-val').first().textContent());
  await openFilter(page, 'env');
  const o = page.locator('.nhi-opt');
  const c1 = num(await o.nth(0).locator('.cnt').textContent()), c2 = num(await o.nth(1).locator('.cnt').textContent());
  const v2 = await o.nth(1).getAttribute('data-id');
  await o.nth(0).click();
  assert(await page.locator('.nhi-pop').count(), 'popover stays open after selecting an option');
  await page.locator('.nhi-opt').nth(1).click();
  await closeFilter(page);
  eq((await chips(page)).length, 2, 'two chips');
  eq(await page.textContent('[data-action="nhi-fopen"][data-id="env"] b'), '2', 'filter button badge');
  eq(num(await page.locator('.nhi-kpi .k-val').first().textContent()), c1 + c2, 'total == sum of the two selected values');
  await page.locator('[data-action="nhi-fremove"]').first().click();
  const left = await chips(page);
  eq(left.length, 1, 'one chip after remove');
  assert(left[0].includes(v2), `remaining chip is the 2nd value (${v2}): ${left[0]}`);
  eq(num(await page.locator('.nhi-kpi .k-val').first().textContent()), c2, 'total == remaining value count');
  await page.click('main .nhi-chips [data-action="nhi-freset"]');
  eq((await chips(page)).length, 0, 'no chips after reset');
  eq(num(await page.locator('.nhi-kpi .k-val').first().textContent()), total0, 'total restored');

  // filter search in "scope"
  await openFilter(page, 'scope');
  assert(await page.locator('#nhi-fsearch').count(), 'scope filter has a search box');
  const nAll = await page.locator('.nhi-opt').count();
  // query = a distinctive fragment of the 3rd option's label (e.g. "lake-prd-21")
  const lab = (await page.locator('.nhi-opt').nth(2).locator('span').nth(1).evaluate(e => e.firstChild.textContent)).trim().toLowerCase();
  const q = lab.slice(0, Math.max(4, lab.length - 1));
  await page.locator('#nhi-fsearch').pressSequentially(q, { delay: 20 });
  eq(await page.inputValue('#nhi-fsearch'), q, 'search input keeps focus/value across re-renders');
  const shown = await page.$$eval('.nhi-opt', e => e.map(x => x.textContent.toLowerCase()));
  assert(shown.length > 0 && shown.length < nAll, `search narrows options (${nAll} -> ${shown.length})`);
  for (const s of shown) assert(s.includes(q), `option matches query: ${s}`);
  const sc = num(await page.locator('.nhi-opt .cnt').first().textContent());
  await page.locator('.nhi-opt').first().click();
  await closeFilter(page);
  eq((await chips(page)).length, 1, 'scope chip');
  eq(num(await page.locator('.nhi-kpi .k-val').first().textContent()), sc, 'total == scope option count');

  // no-results: a cloud scope that holds identities but no agent execution identity.
  // Facets only offer values present under the other active filters, so an empty set is
  // reached by carrying a scope filter from the overview tab into the agents tab.
  await closeFilter(page).catch(() => {});
  await page.click('.nhi-chips [data-action="nhi-freset"]');
  await openFilter(page, 'scope');
  const scopes = (await page.$$eval('.nhi-opt', e => e.map(x => x.dataset.id))).slice(0, 60);
  await closeFilter(page);
  let found = false;
  for (const sid of scopes) {
    await page.click('[data-action="nhi-tab"][data-id="overview"]');
    if ((await chips(page)).length) await page.click('.nhi-chips [data-action="nhi-freset"]');
    await openFilter(page, 'scope');
    await page.click(`.nhi-opt[data-id="${sid}"]`);
    await closeFilter(page);
    await page.click('[data-action="nhi-tab"][data-id="agents"]');
    if (await noResultsShown(page)) { found = true; break; }
  }
  assert(found, 'could reach an empty filtered set through the UI');
  eq(await page.locator('.nhi-kpi').count(), 0, 'no KPIs in no-results state');
  await shot(page, 'nhi-noresults');
  await page.locator('main .panel.empty [data-action="nhi-freset"]').click();
  eq((await chips(page)).length, 0, 'reset from no-results clears filters');
  assert(await page.locator('.nhi-kpi').count() >= 4, 'KPIs back after reset');
});

scenario('E2', 'Filters: agents-tab "type" facet counts respect the other active filters', async page => {
  await login(page, 'admin');
  await gotoNhi(page);
  await openFilter(page, 'scope');
  const sc = page.locator('.nhi-opt').last();
  const scopeCount = num(await sc.locator('.cnt').textContent());
  await sc.click();
  await closeFilter(page);
  await page.click('[data-action="nhi-tab"][data-id="agents"]');
  await openFilter(page, 'type');
  const foot = await page.locator('.nhi-pop').innerText();
  const counts = await page.$$eval('.nhi-opt .cnt', e => e.map(x => Number(x.textContent.replace(/\./g, ''))));
  const sum = counts.reduce((a, b) => a + b, 0);
  // footer says "Recuento de identidades de ejecución con el resto de filtros"
  assert(/con el resto de filtros/.test(foot), 'popover footer text');
  assert(sum <= scopeCount, `type facet counts (${counts.join(', ')}; sum ${sum}) must be bounded by the ${scopeCount} identities of the selected scope`);
});

scenario('F', 'Navigation levels: KPI -> drill -> ficha -> Cloud Account -> back; inventory round-trip', async page => {
  await login(page, 'admin');
  await gotoNhi(page);
  // filter: provider = first option
  await openFilter(page, 'provider');
  await page.locator('.nhi-opt').first().click();
  await closeFilter(page);
  const chips0 = await chips(page);
  eq(chips0.length, 1, 'provider chip');
  // scroll the window a bit so the restore has something to restore
  await page.evaluate(() => window.scrollTo(0, 180));
  const winY = await page.evaluate(() => window.scrollY);
  const kpi = page.locator('.nhi-kpi[data-id="risk_hc"]');
  const kv = num(await kpi.locator('.k-val').textContent());
  await kpi.click();
  const lvl2 = await drawerCounts(page);
  eq(lvl2.fig, kv, 'level 2 count');
  // scroll the drawer down to the table
  const row = page.locator('aside.drawer tr[data-action="nhi-open-nhi"]').nth(5);
  await row.scrollIntoViewIfNeeded();
  const dTop = await page.evaluate(() => document.querySelector('aside.drawer').scrollTop);
  assert(dTop > 100, `drawer scrolled (scrollTop=${dTop})`);
  const rowName = (await row.locator('td.nm').innerText()).split('\n')[0];
  await row.click();
  assert((await page.locator('aside.drawer').innerText()).includes('NON-HUMAN IDENTITY · FICHA'), 'level 3 ficha');
  eq(await drawerLabel(page), rowName, 'ficha is the clicked identity');
  await shot(page, 'nhi-ficha');
  await page.click('aside.drawer [data-action="nhi-project"]');
  assert(/Cloud account/i.test(await drawerLabel(page)), 'project drawer opened from ficha');
  await page.click('aside.drawer .drawer-header [data-action="close-drawer"]');
  assert(await drawerOpen(page), 'a drawer is still open after closing project');
  eq(await drawerLabel(page), rowName, 'back on the NHI ficha after closing the project drawer');
  await page.locator('aside.drawer [data-action="nhi-back"]').first().click();
  const back = await drawerCounts(page);
  eq(back.title, lvl2.title, 'back on the list (level 2)');
  eq(back.fig, kv, 'level 2 count unchanged');
  const dTop2 = await page.evaluate(() => document.querySelector('aside.drawer').scrollTop);
  assert(Math.abs(dTop2 - dTop) <= 5, `drawer scrollTop preserved: before ${dTop}, after ${dTop2}`);
  eq(JSON.stringify(await chips(page)), JSON.stringify(chips0), 'filters still applied');

  // inventory round trip
  const winBefore = await page.evaluate(() => window.scrollY);
  await page.click('aside.drawer [data-action="nhi-inventory"]');
  await page.waitForSelector('[data-action="nhi-back-dashboard"]');
  eq(await page.getAttribute('[data-action="nhi-invtab"].active', 'data-id'), 'nhi', 'inventory shows the NHI tab');
  const invTotal = await page.evaluate(() => { const m = document.querySelector('main .pager')?.textContent.match(/de\s+([\d.]+)/); return m ? Number(m[1].replace(/\./g, '')) : null; });
  eq(invTotal, kv, 'inventory total == drill total');
  const intro = await page.locator('main').innerText();
  assert(intro.includes(kv.toLocaleString('es-ES')) || intro.includes(String(kv)), 'inventory header shows the same total');
  assert((await page.locator('main .nhi-chip').count()) >= 2, 'inventory shows indicator + filter chips');
  await page.waitForTimeout(700); // let fade-in / smooth scroll settle for the screenshot
  await shot(page, 'nhi-inventory');
  await page.click('[data-action="nhi-back-dashboard"]');
  await page.waitForSelector('.nhi-kpi');
  // html{scroll-behavior:smooth}: allow the smooth scroll to settle
  let winAfter = 0;
  for (let i = 0; i < 20; i++) { await page.waitForTimeout(100); winAfter = await page.evaluate(() => window.scrollY); if (Math.abs(winAfter - winBefore) <= 50) break; }
  assert(Math.abs(winAfter - winBefore) <= 50, `window scroll restored: before ${winBefore} (initial ${winY}), after ${winAfter}`);
  assert(await drawerOpen(page), 'panel reopened');
  eq((await drawerCounts(page)).title, lvl2.title, 'same panel reopened');
  eq(JSON.stringify(await chips(page)), JSON.stringify(chips0), 'filters still applied after inventory');
});

scenario('F2', 'Identity ficha risk label matches the list row level (critical >= 90)', async page => {
  await login(page, 'admin');
  await gotoNhi(page);
  await page.locator('.nhi-kpi[data-id="risk_hc"]').click();
  const rows = page.locator('aside.drawer tr[data-action="nhi-open-nhi"]');
  const n = Math.min(3, await rows.count());
  const bad = [];
  for (let i = 0; i < n; i++) {
    const r = rows.nth(i);
    const lvl = (await r.locator('.lvl').innerText()).trim();
    await r.click();
    const pill = (await page.locator('aside.drawer .drawer-header .pill', { hasText: '/100' }).first().innerText()).trim();
    if (!pill.toLowerCase().includes(lvl.toLowerCase())) bad.push(`row level "${lvl}" vs ficha pill "${pill}" (${await drawerLabel(page)})`);
    await page.locator('aside.drawer [data-action="nhi-back"]').first().click();
  }
  assert(!bad.length, 'risk label mismatch: ' + bad.join('; '));
});

scenario('G', 'Agents tab: relation map nodes, owner matrix cells, agent ficha -> execution NHI', async page => {
  await login(page, 'admin');
  await gotoNhi(page);
  await page.click('[data-action="nhi-tab"][data-id="agents"]');
  const nodes = page.locator('g.rel-node');
  assert(await nodes.count() > 5, 'relation map nodes');
  // drill node (invoker kind): count in aria-label
  const inv = page.locator('g.rel-node[data-action="nhi-drill"]').first();
  const invN = num((await inv.getAttribute('aria-label')).split('·').pop());
  await inv.click();
  const c = await drawerCounts(page);
  assert(c, 'drill opened from rel-node');
  eq(c.fig, invN, `rel-node "${await inv.getAttribute('aria-label')}" drill count`);
  await closeNhiDrawer(page);
  // tool node
  const tool = page.locator('g.rel-node[data-id^="tool:"]').first();
  if (await tool.count()) { await tool.click(); assert(await drawerCounts(page), 'tool node opens drill'); await closeNhiDrawer(page); }
  // agent node -> agent ficha
  const ag = page.locator('g.rel-node[data-action="nhi-open-agent"]').first();
  await ag.click();
  assert(await drawerOpen(page), 'agent ficha opened');
  const agentText = await page.locator('aside.drawer').innerText();
  assert(/Identidades técnicas de ejecución/.test(agentText), 'agent ficha shows execution identities');
  await shot(page, 'nhi-agent');
  const exec = page.locator('aside.drawer [data-action="nhi-open-nhi"]').first();
  const execId = await exec.getAttribute('data-id');
  await exec.click();
  assert((await page.locator('aside.drawer').innerText()).includes('NON-HUMAN IDENTITY · FICHA'), `execution identity ${execId} opens NHI ficha`);
  await page.locator('aside.drawer [data-action="nhi-back"]').first().click();
  assert((await page.locator('aside.drawer').innerText()).includes('Identidades técnicas de ejecución'), 'Volver returns to agent ficha');
  await closeNhiDrawer(page);
  // owner matrix: every cell
  const cells = page.locator('.owner-matrix button[data-action="nhi-drill"]');
  eq(await cells.count(), 9, 'owner matrix cells');
  for (let i = 0; i < 9; i++) {
    const cell = cells.nth(i);
    const v = await leadNumber(cell);
    if (v === 0) continue;
    await checkDrill(page, cell, v, `owner cell ${await cell.getAttribute('data-id')}`);
  }
});

scenario('H', 'Keyboard: Enter on focused g.obs-node opens drill; Escape closes drawer', async page => {
  await login(page, 'admin');
  await gotoNhi(page);
  const node = page.locator('g.obs-node[data-action]').first();
  await node.focus();
  eq(await page.evaluate(() => document.activeElement && document.activeElement.getAttribute('class')), await node.getAttribute('class'), 'node focused');
  await page.keyboard.press('Enter');
  assert(await drawerOpen(page), 'Enter opened the drill');
  const n = num((await node.getAttribute('aria-label')).split(':').pop());
  eq((await drawerCounts(page)).fig, n, 'drill count == node count');
  await page.keyboard.press('Escape');
  assert(!(await drawerOpen(page)), 'Escape closed the drawer');
  // Escape on a level-3 ficha also closes everything; table row Enter opens it
  await page.locator('.nhi-kpi').first().click();
  const tr = page.locator('aside.drawer tr[data-action="nhi-open-nhi"]').first();
  await tr.focus();
  await page.keyboard.press('Enter');
  assert((await page.locator('aside.drawer').innerText()).includes('NON-HUMAN IDENTITY · FICHA'), 'Enter on a table row opens the ficha');
  await page.keyboard.press('Escape');
  assert(!(await drawerOpen(page)), 'Escape closed the ficha');
  // Escape closes an open filter popover first
  await openFilter(page, 'provider');
  await page.keyboard.press('Escape');
  eq(await page.locator('.nhi-pop').count(), 0, 'Escape closed the filter popover');
});

scenario('I', 'Authorization / tenant isolation via NHI.api', async page => {
  await login(page, 'admin');
  await gotoNhi(page);
  const r = await page.evaluate(() => {
    const g = NHI.api.summary({ org: 'globex', role: 'admin' }, { scope: 'nhi' });
    const i = NHI.api.summary({ org: 'inkube', role: 'admin' }, { scope: 'nhi' });
    let err = null;
    try { NHI.api.summary({ org: 'inkube', role: 'reviewer' }, {}); } catch (e) { err = { name: e.name, msg: e.message, isAccess: e instanceof NhiEngine.AccessError }; }
    let err2 = null;
    try { NHI.api.summary({ org: 'acme-unknown', role: 'admin' }, {}); } catch (e) { err2 = e.name; }
    let err3 = null;
    try { NHI.api.summary(null, {}); } catch (e) { err3 = e.name; }
    return { g: g.total, i: i.total, err, err2, err3 };
  });
  assert(r.g > 0 && r.i > 0, `both orgs have data (${r.g}, ${r.i})`);
  assert(r.g !== r.i, `globex total (${r.g}) differs from inkube total (${r.i})`);
  assert(r.err, 'reviewer role must throw');
  eq(r.err.name, 'AccessError', 'reviewer error name');
  assert(r.err.isAccess, 'error is instanceof NhiEngine.AccessError');
  eq(r.err2, 'AccessError', 'unknown org error');
  eq(r.err3, 'AccessError', 'missing ctx error');
  note(`isolation: globex=${r.g}, inkube=${r.i}; reviewer -> ${r.err.name}: ${r.err.msg}`);
  // Reviewer UI must not expose the NHI dashboard
  await page.click('[data-action="logout"]');
  await login(page, 'reviewer');
  eq(await page.locator('[data-action="nav"][data-id="nhi"]').count(), 0, 'reviewer has no NHI nav entry');
});

// ---------------------------------------------------------------- runner
(async () => {
  const only = process.argv.slice(2);
  const list = only.length ? scenarios.filter(s => only.some(o => s.id.startsWith(o))) : scenarios;
  const browser = await chromium.launch({ headless: !process.env.E2E_HEADED });
  const results = [];
  for (const s of list) {
    const ctx = await browser.newContext({ viewport: VIEWPORT, deviceScaleFactor: 1 });
    const page = await ctx.newPage();
    page.setDefaultTimeout(15000);
    const errors = [];
    page.on('pageerror', e => errors.push('pageerror: ' + e.message));
    page.on('console', m => { if (m.type() === 'error') errors.push('console.error: ' + m.text()); });
    const t = Date.now();
    let err = null;
    console.log(`\n▶ ${s.id} ${s.name}`);
    try { await s.fn(page); } catch (e) { err = e; }
    if (!err && errors.length) err = new AssertionError('page errors:\n      ' + errors.join('\n      '));
    else if (err && errors.length) err.message += '\n      page errors: ' + errors.join(' | ');
    if (err) { try { await shot(page, `fail-${s.id}`); } catch (e) { /* ignore */ } }
    results.push({ s, err, ms: Date.now() - t });
    console.log(`${err ? 'FAIL' : 'PASS'} ${s.id} ${s.name} (${Date.now() - t} ms)${err ? '\n    ' + (err instanceof AssertionError ? err.message : err.stack.split('\n').slice(0, 3).join('\n    ')) : ''}`);
    await ctx.close();
  }
  await browser.close();
  const failed = results.filter(r => r.err);
  console.log('\n================ SUMMARY ================');
  for (const r of results) console.log(`${r.err ? 'FAIL' : 'PASS'}  ${r.s.id.padEnd(3)} ${r.s.name}`);
  if (notes.length) { console.log('\nNotes:'); notes.forEach(n => console.log('  - ' + n)); }
  console.log(`\n${results.length - failed.length}/${results.length} passed`);
  process.exit(failed.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
