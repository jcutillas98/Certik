'use strict';
// NHI engine test suite. Run: node --test /home/user/Certik/tests/
// Only node:test + node:assert. Datasets are generated once per scenario (memoized);
// the 100k "large" scenario is generated exactly once, in its own suite, and released after.
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const D = require(path.join(__dirname, '..', 'nhi', 'nhi-data.js'));
const E = require(path.join(__dirname, '..', 'nhi', 'nhi-engine.js'));

const ACCOUNTS = [
  { id: 'web360', name: 'Web Cliente 360', env: 'Producción', clouds: ['Azure', 'AWS', 'GCP'] },
  { id: 'lake', name: 'Data Lake', env: 'Producción', clouds: ['AWS', 'GCP'] },
  { id: 'commerce', name: 'Ecommerce', env: 'Producción', clouds: ['Azure', 'AWS'] },
  { id: 'factory', name: 'Digital Factory', env: 'Desarrollo', clouds: ['GCP', 'Azure'] }
];
const ORG = 'inkube';
const CTX = { org: ORG, role: 'admin' };
const PERIODS = [7, 30, 90];

const envs = new Map();
function env(scenario) {
  if (envs.has(scenario)) return envs.get(scenario);
  const ds = D.generate(ORG, scenario, ACCOUNTS);
  const store = E.createStore();
  store.load(ORG, ds, ACCOUNTS);
  const e = { ds, store, api: E.createApi(store) };
  envs.set(scenario, e);
  return e;
}

const sum = a => a.reduce((x, y) => x + y, 0);
const FILTERS_NHI = [
  {},
  { provider: ['AWS'] },
  { risk: ['critical', 'high'] },
  { owner: ['__none'] },
  { provider: ['AWS', 'GCP'], risk: ['critical', 'high'], env: ['Producción'] },
  { owner: ['__none'], gov: ['gaps'], perim: ['outside'] },
  { provider: ['Azure'], type: ['az_sp'], app: ['__unknown'] }
];
const FILTERS_AG = [
  {},
  { provider: ['AWS'] },
  { risk: ['critical', 'high'] },
  { owner: ['__none'] },
  { provider: ['AWS', 'GCP'], risk: ['critical', 'high'], env: ['Producción'] },
  { gov: ['gaps'], perim: ['learned', 'outside', 'inside'] }
];
const NO_MATCH = { provider: ['NOPE'] };

// Raw-data oracle (independent of engine internals) for the perimeter/deviation model.
function activeDevs(x, P) { return x.devs.filter(d => d.l < P); }

function checkCoherence(api, scope, period, filters) {
  const label = `${scope} P=${period} f=${JSON.stringify(filters)}`;
  const s = api.summary(CTX, { scope, period, filters });
  const ob = s.observatory;
  assert.equal(sum(Object.values(ob.states)), s.total, `states sum ${label}`);
  assert.equal(sum(ob.cats.map(c => c.primary)), ob.outsideUnique, `cats.primary sum ${label}`);
  assert.equal(ob.outsideUnique, s.kpi.deviating.count, `outsideUnique vs deviating ${label}`);
  assert.equal(s.kpi.all.count, s.total, `kpi.all ${label}`);
  if (scope === 'nhi') assert.equal(sum(s.dist.type.map(t => t.count)), s.total, `dist.type sum ${label}`);
  assert.equal(sum(s.dist.level.map(t => t.count)), s.total, `dist.level sum ${label}`);
  assert.equal(sum(s.dist.provider.map(t => t.count)), s.total, `dist.provider sum ${label}`);
  const keys = scope === 'agents' ? api.AGENT_KPIS : api.NHI_KPIS;
  for (const key of keys) {
    const l = api.list(CTX, { scope, period, filters, drill: key, pageSize: 1 });
    assert.equal(s.kpi[key].count, l.total, `kpi ${key} vs list ${label}`);
    const dd = api.drillDetail(CTX, { scope, period, filters, drill: key });
    assert.equal(dd.count, l.total, `drillDetail ${key} vs list ${label}`);
    assert.equal(sum(Object.values(dd.levels)), dd.count, `drillDetail levels ${key} ${label}`);
  }
  return s;
}

describe('1. Coherence (summary / list / drillDetail)', () => {
  for (const scenario of ['small', 'partial', 'enterprise']) {
    for (const P of PERIODS) {
      it(`${scenario} nhi P=${P} all filter sets`, () => {
        const { api } = env(scenario);
        FILTERS_NHI.forEach(f => checkCoherence(api, 'nhi', P, f));
      });
      it(`${scenario} agents P=${P} all filter sets`, () => {
        const { api } = env(scenario);
        FILTERS_AG.forEach(f => checkCoherence(api, 'agents', P, f));
      });
    }
  }

  it('observatory cats and primary drills agree with list', () => {
    const { api } = env('enterprise');
    for (const P of PERIODS) {
      const s = api.summary(CTX, { scope: 'nhi', period: P });
      for (const c of s.observatory.cats) {
        assert.equal(c.primary, api.list(CTX, { period: P, drill: 'primary:' + c.cat }).total, `primary:${c.cat}`);
        assert.equal(c.identities, api.list(CTX, { period: P, drill: 'cat:' + c.cat }).total, `cat:${c.cat}`);
        assert.equal(sum(Object.values(c.levels)), c.primary, `levels of ${c.cat}`);
      }
      assert.equal(sum(s.dist.level.map(x => x.count)), s.total);
    }
  });

  it('compound drill (a&b) equals intersection', () => {
    const { api } = env('enterprise');
    const a = api.list(CTX, { drill: 'owner_none', pageSize: 200 });
    const ab = api.list(CTX, { drill: 'owner_none&risk_hc' });
    const hc = api.summary(CTX, { scope: 'nhi', period: 30, filters: { owner: ['__none'], risk: ['critical', 'high'] } });
    assert.equal(ab.total, hc.total);
    assert.ok(ab.total <= a.total);
  });

  for (const scope of ['nhi', 'agents']) {
    it(`filter with no results yields zeros and no exceptions (${scope})`, () => {
      const { api } = env('enterprise');
      for (const P of PERIODS) {
        const s = api.summary(CTX, { scope, period: P, filters: NO_MATCH });
        assert.equal(s.total, 0);
        assert.ok(s.orgTotal > 0);
        for (const [k, v] of Object.entries(s.kpi)) {
          assert.equal(v.count, 0, `kpi ${k}`);
          assert.ok(v.prev === null || v.prev === 0, `prev ${k}`);
        }
        assert.deepEqual(s.observatory.states, { inside: 0, outside: 0, learning: 0, insufficient: 0, no_logs: 0 });
        assert.equal(s.observatory.outsideUnique, 0);
        assert.equal(s.observatory.patterns, 0);
        assert.deepEqual(s.observatory.cats, []);
        s.dist.level.forEach(l => assert.equal(l.count, 0));
        Object.values(s.series.values).forEach(arr => { if (Array.isArray(arr)) arr.forEach(v => assert.ok(v === null || v === 0)); });
        s.coverage.rows.forEach(r => Object.entries(r).forEach(([k, v]) => { if (typeof v === 'number') assert.equal(v, 0, `coverage ${r.key}.${k}`); }));
        if (scope === 'agents') { assert.equal(s.execIdentities, 0); assert.equal(s.relations.agents.length, 0); }
        const keys = scope === 'agents' ? E.createApi(env('enterprise').store).AGENT_KPIS : api.NHI_KPIS;
        for (const key of keys) {
          const l = api.list(CTX, { scope, period: P, filters: NO_MATCH, drill: key });
          assert.equal(l.total, 0); assert.deepEqual(l.rows, []); assert.equal(l.pages, 1); assert.equal(l.page, 0);
          const dd = api.drillDetail(CTX, { scope, period: P, filters: NO_MATCH, drill: key });
          assert.equal(dd.count, 0); assert.equal(dd.patterns, 0); assert.equal(dd.events, 0);
        }
        const f = api.facets(CTX, { scope, period: P, filters: NO_MATCH });
        for (const [k, opts] of Object.entries(f)) {
          if (k === 'period' || k === 'provider') continue; // provider facet ignores its own filter
          assert.deepEqual(opts, [], `facet ${k}`);
        }
        assert.ok(f.provider.length > 0);
      }
    });
  }

  it('unknown drill key throws a plain Error (not silently 0)', () => {
    const { api } = env('small');
    assert.throws(() => api.list(CTX, { drill: 'nope_key' }), /Indicador desconocido/);
    assert.throws(() => api.drillDetail(CTX, { drill: 'all&nope_key' }), /Indicador desconocido/);
  });

  it('invalid period falls back to 30', () => {
    const { api } = env('small');
    assert.equal(api.summary(CTX, { scope: 'nhi', period: 45 }).period, 30);
    assert.equal(api.summary(CTX, { scope: 'nhi', period: '7' }).period, 7);
    assert.equal(api.summary(CTX, {}).period, 30);
  });
});

describe('2. Unique counting', () => {
  for (const P of PERIODS) {
    it(`outsideUnique counts identities once, byCat once per category (P=${P})`, () => {
      const { api, ds } = env('enterprise');
      const s = api.summary(CTX, { scope: 'nhi', period: P });
      const ob = s.observatory;
      // independent oracle from raw data
      const outside = ds.identities.filter(x => x.perim === 'learned' && activeDevs(x, P).length > 0);
      assert.equal(ob.outsideUnique, outside.length);
      const perCat = {};
      let patterns = 0;
      outside.forEach(x => { const cs = new Set(activeDevs(x, P).map(d => d.c)); cs.forEach(c => { perCat[c] = (perCat[c] || 0) + 1; }); patterns += activeDevs(x, P).length; });
      const multi = outside.filter(x => new Set(activeDevs(x, P).map(d => d.c)).size >= 2);
      assert.ok(multi.length > 0, 'dataset should contain multi-category identities');
      for (const c of ob.cats) {
        assert.equal(c.identities, perCat[c.cat], `byCat ${c.cat}`);
        assert.ok(c.patterns >= c.identities, `patterns >= identities in ${c.cat}`);
      }
      assert.equal(ob.patterns, patterns);
      assert.ok(ob.patterns >= ob.outsideUnique);
      assert.ok(sum(ob.cats.map(c => c.identities)) > ob.outsideUnique, 'sum of per-category identities exceeds unique count');
      // A concrete multi-category identity: found once per category, counted once overall.
      const x = multi[0];
      const cats = [...new Set(activeDevs(x, P).map(d => d.c))];
      for (const c of cats) assert.equal(api.list(CTX, { period: P, drill: 'cat:' + c, search: x.id }).total, 1, `${x.id} in cat:${c}`);
      assert.equal(api.list(CTX, { period: P, drill: 'deviating', search: x.id }).total, 1);
      const nPrimary = ob.cats.filter(c => api.list(CTX, { period: P, drill: 'primary:' + c.cat, search: x.id }).total === 1).length;
      assert.equal(nPrimary, 1, 'exactly one primary category');
    });
  }
});

describe('3. Agents vs execution identities', () => {
  for (const scenario of ['small', 'partial', 'enterprise']) {
    it(`execIdentities === unique execIds === nhi kpi agentic (${scenario})`, () => {
      const { api, ds } = env(scenario);
      for (const P of PERIODS) {
        const a = api.summary(CTX, { scope: 'agents', period: P });
        const n = api.summary(CTX, { scope: 'nhi', period: P });
        const uniq = new Set(); ds.agents.forEach(ag => ag.execIds.forEach(id => uniq.add(id)));
        assert.equal(a.total, ds.agents.length);
        assert.equal(a.execIdentities, uniq.size);
        assert.equal(n.kpi.agentic.count, uniq.size);
        assert.equal(n.dist.agentic.exec, uniq.size);
        assert.ok(a.execIdentities <= a.total * 2);
      }
    });
  }
  it('agent record execs belong to the same org and reference the agent', () => {
    const { api, ds } = env('small');
    for (const ag of ds.agents) {
      const r = api.agent(CTX, ag.id);
      assert.equal(r.org, ORG);
      for (const ex of r.exec) assert.ok(api.identity(CTX, ex.id).agents.some(z => z.id === ag.id));
    }
  });
});

describe('4. Unknown is never favourable (partial scenario)', () => {
  it('no learned perimeter => inside === 0 for every period and scope', () => {
    const { api, ds } = env('partial');
    assert.equal(ds.obsDays, 21);
    assert.equal(ds.identities.filter(x => x.perim === 'learned').length, 0);
    for (const P of PERIODS) for (const scope of ['nhi', 'agents']) {
      const s = api.summary(CTX, { scope, period: P });
      assert.equal(s.observatory.states.inside, 0, `${scope} P=${P}`);
      assert.equal(s.observatory.states.outside, 0);
      assert.equal(s.kpi.evaluable.count, 0);
      assert.equal(s.observatory.evaluable, 0);
      assert.deepEqual(s.observatory.insideByType, []);
    }
  });
  it('consumers_unavailable is counted (null is not 0)', () => {
    const { api, ds } = env('partial');
    const s = api.summary(CTX, { scope: 'nhi', period: 30 });
    const expected = ds.identities.filter(x => x.unknownConsumers === null).length;
    assert.ok(expected > 0);
    assert.equal(s.kpi.consumers_unavailable.count, expected);
    assert.equal(s.kpi.unknown_consumers.count, ds.identities.filter(x => x.unknownConsumers > 0).length);
    assert.equal(s.kpi.unused_perms_unknown.count, ds.identities.filter(x => x.unusedPerms === null).length);
    const consumers = s.coverage.rows.find(r => r.key === 'consumers');
    assert.equal(consumers.unknown, expected);
  });
  it('identities without logs are activity_unknown, not unused', () => {
    const { api, ds } = env('partial');
    const s = api.summary(CTX, { scope: 'nhi', period: 30 });
    const noLogs = ds.identities.filter(x => x.logs === 'none').length;
    assert.equal(s.kpi.activity_unknown.count, noLogs);
    const unused = api.list(CTX, { drill: 'unused&activity_unknown' });
    assert.equal(unused.total, 0);
  });
  it('prev comparison is null when obsDays < 2*period', () => {
    const { api } = env('partial');
    for (const P of PERIODS) for (const scope of ['nhi', 'agents']) {
      const s = api.summary(CTX, { scope, period: P });
      const avail = 21 >= 2 * P;
      assert.equal(s.priorAvailable, avail, `${scope} P=${P}`);
      for (const [k, v] of Object.entries(s.kpi)) {
        if (!avail) assert.equal(v.prev, null, `${scope} P=${P} ${k}`);
      }
      if (avail) { assert.equal(typeof s.kpi.new_period.prev, 'number'); assert.equal(typeof s.kpi.deviating.prev, 'number'); }
    }
  });
  it('series buckets outside the observation window are null, not 0', () => {
    const { api } = env('partial');
    const s = api.summary(CTX, { scope: 'nhi', period: 90 });
    s.series.buckets.forEach((b, j) => {
      if (!b.available) assert.equal(s.series.values.discovered[j], null);
      assert.equal(b.available, b.b <= 21);
    });
    assert.ok(s.series.buckets.some(b => !b.available));
  });
});

describe('5. Isolation / authorization', () => {
  let api, inkube, globex, store;
  const G = { org: 'globex', role: 'admin' };
  const I = { org: 'inkube', role: 'admin' };
  before(() => {
    store = E.createStore();
    inkube = D.generate('inkube', 'partial', ACCOUNTS); // 2400 ids
    globex = D.generate('globex', 'small', ACCOUNTS);   // 120 ids
    store.load('inkube', inkube, ACCOUNTS);
    store.load('globex', globex, ACCOUNTS);
    api = E.createApi(store);
  });

  it('identity id existing only in the other org returns null', () => {
    const onlyInkube = inkube.identities.map(x => x.id).find(id => !globex.identities.some(y => y.id === id));
    assert.ok(onlyInkube);
    assert.equal(api.identity(G, onlyInkube), null);
    assert.equal(api.identity(I, onlyInkube).org, 'inkube');
    const onlyAgent = inkube.agents.map(x => x.id).find(id => !globex.agents.some(y => y.id === id));
    assert.equal(api.agent(G, onlyAgent), null);
  });
  it('shared id resolves to the caller org record only', () => {
    const r = api.identity(G, 'nhi-000001');
    assert.ok(r);
    assert.equal(r.org, 'globex');
    assert.deepEqual(r.name, globex.identities[1].name);
    assert.equal(api.identity(I, 'nhi-000001').org, 'inkube');
  });
  it('every list row (nhi + agents) resolves within ctx.org', () => {
    for (const ctx of [G, I]) {
      const own = ctx.org === 'globex' ? globex : inkube;
      const l = api.list(ctx, { pageSize: 200, page: 0 });
      assert.equal(l.total, own.identities.length);
      for (const row of l.rows) assert.equal(api.identity(ctx, row.id).org, ctx.org);
      const la = api.list(ctx, { scope: 'agents', pageSize: 200 });
      assert.equal(la.total, own.agents.length);
      for (const row of la.rows) { const a = api.agent(ctx, row.id); assert.equal(a.org, ctx.org); a.exec.forEach(ex => assert.equal(api.identity(ctx, ex.id).org, ctx.org)); }
    }
  });
  it('summaries are per org', () => {
    assert.equal(api.summary(G, { scope: 'nhi' }).orgTotal, globex.identities.length);
    assert.equal(api.summary(I, { scope: 'nhi' }).orgTotal, inkube.identities.length);
    assert.equal(api.summary(G, { scope: 'nhi' }).obsDays, 180);
    assert.equal(api.summary(I, { scope: 'nhi' }).obsDays, 21);
  });
  it('non-admin role, missing role, missing org, null ctx => AccessError', () => {
    const bad = [{ org: 'globex', role: 'viewer' }, { org: 'globex' }, { role: 'admin' }, { org: '', role: 'admin' }, null, undefined, { org: 'globex', role: 'ADMIN' }];
    const calls = [
      c => api.summary(c, { scope: 'nhi' }), c => api.facets(c, {}), c => api.list(c, {}),
      c => api.drillDetail(c, {}), c => api.identity(c, 'nhi-000001'), c => api.agent(c, 'agt-00001')
    ];
    for (const c of bad) for (const fn of calls) assert.throws(() => fn(c), err => err instanceof E.AccessError && err.name === 'AccessError', JSON.stringify(c));
  });
  it('unknown org throws AccessError', () => {
    assert.throws(() => api.summary({ org: 'acme', role: 'admin' }, {}), E.AccessError);
    assert.throws(() => api.identity({ org: 'acme', role: 'admin' }, 'nhi-000001'), E.AccessError);
  });
  it('store.load rejects a dataset of another org', () => {
    assert.throws(() => E.createStore().load('globex', inkube, ACCOUNTS), /no pertenece/);
  });
  it('cleared org is no longer queryable', () => {
    const s = E.createStore(); s.load('globex', globex, ACCOUNTS);
    const a = E.createApi(s); a.summary(G, {});
    s.clear('globex');
    assert.throws(() => a.summary(G, {}), E.AccessError);
  });
});

describe('6. Facets', () => {
  it('provider:[Azure] -> type and scope options are Azure only', () => {
    const { api, ds } = env('enterprise');
    const f = api.facets(CTX, { scope: 'nhi', period: 30, filters: { provider: ['Azure'] } });
    assert.ok(f.type.length > 0 && f.scope.length > 0);
    f.type.forEach(o => { assert.equal(o.provider, 'Azure'); assert.equal(D.NHI_TYPES[o.value].provider, 'Azure'); });
    f.scope.forEach(o => { assert.equal(o.provider, 'Azure'); assert.equal(ds.scopes.find(s => s.id === o.value).provider, 'Azure'); });
  });
  it('a dimension\'s facet counts ignore its own filter but honour the others', () => {
    const { api } = env('enterprise');
    const filters = { provider: ['Azure'], risk: ['critical', 'high'] };
    const f = api.facets(CTX, { scope: 'nhi', period: 30, filters });
    const provs = new Set(f.provider.map(o => o.value));
    assert.ok(provs.has('AWS') && provs.has('GCP') && provs.has('Azure'));
    for (const o of f.provider) assert.equal(o.count, api.summary(CTX, { scope: 'nhi', period: 30, filters: { provider: [o.value], risk: ['critical', 'high'] } }).total, `provider ${o.value}`);
    for (const o of f.risk) assert.equal(o.count, api.summary(CTX, { scope: 'nhi', period: 30, filters: { provider: ['Azure'], risk: [o.value] } }).total, `risk ${o.value}`);
    assert.equal(f.risk.length, 4);
    // a non-filtered dimension sums to the filtered total
    const total = api.summary(CTX, { scope: 'nhi', period: 30, filters }).total;
    assert.equal(sum(f.env.map(o => o.count)), total);
    assert.equal(sum(f.owner.map(o => o.count)), total);
  });
  it('agents facets: type = execution identity types of filtered agents; provider ignores own filter', () => {
    const { api } = env('enterprise');
    const f = api.facets(CTX, { scope: 'agents', period: 30, filters: { provider: ['GCP'] } });
    assert.ok(Array.isArray(f.type) && f.type.length > 0);
    // Sólo tipos que son realmente identidad de ejecución, del proveedor filtrado y con recuento > 0.
    for (const op of f.type) {
      assert.equal(op.provider, 'GCP'); assert.ok(op.count > 0);
      const n = api.list(CTX, { scope: 'agents', period: 30, filters: { provider: ['GCP'], type: [op.value] }, pageSize: 1 }).total;
      assert.equal(op.count, n, `type facet ${op.value} count must match filtered agents`);
    }
    assert.ok(!f.type.some(op => op.value === 'gcp_wif'), 'WIF is never an execution identity in the model');
    assert.equal(sum(f.provider.map(o => o.count)), api.summary(CTX, { scope: 'agents', period: 30 }).total);
    assert.equal(sum(f.env.map(o => o.count)), api.summary(CTX, { scope: 'agents', period: 30, filters: { provider: ['GCP'] } }).total);
  });
  it('period options flag availability by obsDays', () => {
    const f = env('partial').api.facets(CTX, {});
    assert.deepEqual(f.period.map(p => p.available), [false, false, false].map((_, j) => 21 >= PERIODS[j]));
  });
});

describe('7. Pagination', () => {
  it('pages cover all rows exactly once (small)', () => {
    const { api, ds } = env('small');
    for (const [scope, n] of [['nhi', ds.identities.length], ['agents', ds.agents.length]]) {
      for (const pageSize of [1, 7, 25, 50, 200]) {
        const first = api.list(CTX, { scope, pageSize });
        const seen = [];
        for (let p = 0; p < first.pages; p++) {
          const l = api.list(CTX, { scope, pageSize, page: p });
          assert.equal(l.page, p);
          assert.ok(l.rows.length <= pageSize);
          seen.push(...l.rows.map(r => r.id));
        }
        assert.equal(seen.length, n, `${scope} ps=${pageSize}`);
        assert.equal(new Set(seen).size, n);
        assert.equal(first.pages, Math.max(1, Math.ceil(n / pageSize)));
      }
    }
  });
  it('pageSize capped at 200, floored at 1, out-of-range page clamped', () => {
    const { api } = env('enterprise');
    const big = api.list(CTX, { pageSize: 10000 });
    assert.equal(big.pageSize, 200); assert.equal(big.rows.length, 200);
    assert.equal(api.list(CTX, { pageSize: -5 }).pageSize, 1);
    assert.equal(api.list(CTX, {}).pageSize, 25);
    const last = api.list(CTX, { pageSize: 200, page: 1e9 });
    assert.equal(last.page, last.pages - 1);
    assert.equal(api.list(CTX, { page: -3 }).page, 0);
  });
  it('risk sort is descending and stable across pages', () => {
    const { api } = env('small');
    const rows = [0, 1, 2, 3, 4].flatMap(p => api.list(CTX, { pageSize: 25, page: p }).rows);
    for (let j = 1; j < rows.length; j++) assert.ok(rows[j - 1].risk >= rows[j].risk);
  });
});

describe('9. Stopped deviations', () => {
  for (const scenario of ['small', 'enterprise', 'partial']) {
    it(`every stopped identity has logs === full (${scenario})`, () => {
      const { api } = env(scenario);
      for (const P of PERIODS) {
        const k = api.summary(CTX, { scope: 'nhi', period: P }).kpi.stopped.count;
        const all = [];
        const first = api.list(CTX, { period: P, drill: 'stopped', pageSize: 200 });
        for (let p = 0; p < first.pages; p++) all.push(...api.list(CTX, { period: P, drill: 'stopped', pageSize: 200, page: p }).rows);
        assert.equal(all.length, k);
        all.forEach(r => assert.equal(r.logs, 'full', r.id));
        if (all.length) {
          const rec = api.identity(CTX, all[0].id, P);
          assert.ok(rec.devs.some(d => d.state === 'stopped'));
        }
      }
    });
  }
  it('deviations of identities without full logs are never "stopped"', () => {
    const { api, ds } = env('enterprise');
    const cand = ds.identities.filter(x => x.logs !== 'full' && x.devs.some(d => d.l >= 7)).slice(0, 50);
    cand.forEach(x => api.identity(CTX, x.id).devs.forEach(d => assert.notEqual(d.state, 'stopped')));
  });
});

describe('10. Empty scenario', () => {
  it('everything is 0 and nothing throws', () => {
    const { api, ds } = env('empty');
    assert.equal(ds.identities.length, 0);
    for (const P of PERIODS) for (const scope of ['nhi', 'agents']) {
      const s = api.summary(CTX, { scope, period: P });
      assert.equal(s.total, 0); assert.equal(s.orgTotal, 0);
      Object.values(s.kpi).forEach(v => { assert.equal(v.count, 0); assert.equal(v.prev, null); });
      assert.equal(sum(Object.values(s.observatory.states)), 0);
      assert.deepEqual(s.observatory.cats, []);
      Object.values(s.series.values).forEach(arr => { if (Array.isArray(arr)) arr.forEach(v => assert.ok(v === null || v === 0)); });
      if (scope === 'agents') assert.equal(s.execIdentities, 0);
      const l = api.list(CTX, { scope, period: P });
      assert.equal(l.total, 0); assert.deepEqual(l.rows, []); assert.equal(l.pages, 1);
      const keys = scope === 'agents' ? api.AGENT_KPIS : api.NHI_KPIS;
      keys.forEach(k => { assert.equal(api.drillDetail(CTX, { scope, period: P, drill: k }).count, 0); });
      const f = api.facets(CTX, { scope, period: P });
      Object.entries(f).forEach(([k, v]) => { if (k !== 'period') assert.deepEqual(v, []); });
    }
    assert.equal(api.identity(CTX, 'nhi-000000'), null);
    assert.equal(api.agent(CTX, 'agt-00000'), null);
  });
});

describe('8. Performance budget (large, 100k)', () => {
  let api, ds;
  before(() => {
    ds = D.generate(ORG, 'large', ACCOUNTS); // generated once in this file
    const store = E.createStore(); store.load(ORG, ds, ACCOUNTS);
    api = E.createApi(store);
  });
  after(() => { api = null; ds = null; });

  it('summary nhi < 2500ms (cold) and list < 500ms', () => {
    assert.equal(ds.identities.length, 100000);
    let t = performance.now();
    const s = api.summary(CTX, { scope: 'nhi', period: 30 });
    const ts = performance.now() - t;
    assert.equal(s.total, 100000);
    assert.ok(ts < 2500, `summary took ${ts.toFixed(0)}ms`);
    t = performance.now();
    const l = api.list(CTX, { period: 30, pageSize: 50 });
    const tl = performance.now() - t;
    assert.equal(l.total, 100000);
    assert.ok(tl < 500, `list took ${tl.toFixed(0)}ms`);
    t = performance.now();
    api.list(CTX, { period: 30, drill: 'deviating', filters: { provider: ['AWS'] } });
    assert.ok(performance.now() - t < 500);
  });
  it('large coherence spot-check', () => {
    const s = api.summary(CTX, { scope: 'nhi', period: 30 });
    assert.equal(sum(Object.values(s.observatory.states)), s.total);
    assert.equal(s.observatory.outsideUnique, s.kpi.deviating.count);
    assert.equal(api.list(CTX, { period: 30, drill: 'deviating' }).total, s.kpi.deviating.count);
  });
});
