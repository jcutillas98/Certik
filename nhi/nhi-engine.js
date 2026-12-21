/* CERTIK · Motor de agregación del dashboard NHI (capa de servicio).
 *
 * Contrato equivalente a los endpoints de backend:
 *   GET /orgs/:org/nhi/summary   -> summary(ctx, {scope, filters})
 *   GET /orgs/:org/nhi/facets    -> facets(ctx, {scope, filters})
 *   GET /orgs/:org/nhi/items     -> list(ctx, {scope, filters, drill, page, pageSize, search, sort})
 *   GET /orgs/:org/nhi/drill     -> drillDetail(ctx, {scope, filters, drill})
 *   GET /orgs/:org/nhi/:id       -> identity(ctx, id) | agent(ctx, id)
 *
 * - El navegador nunca recibe eventos ni relaciones en bruto: sólo agregados y páginas de listado.
 * - Cada llamada exige un contexto {org, role}; la organización activa aísla los datos
 *   (multitenant) y sólo el rol con permiso de seguridad puede consultar.
 * - Un ÚNICO registro de predicados define cada indicador: el mismo predicado calcula el KPI,
 *   la agrupación y el listado, de modo que las cifras son coherentes por construcción.
 * - No recalcula riesgo ni aprende perímetros: lee los resultados ya producidos por la plataforma.
 */
(function (root) {
  'use strict';
  const D = root.NhiData || (typeof require !== 'undefined' ? require('./nhi-data.js') : null);

  const PERIODS = [7, 30, 90];
  const levelOf = r => r >= 90 ? 'critical' : r >= 75 ? 'high' : r >= 45 ? 'medium' : 'low';
  const LEVELS = ['critical', 'high', 'medium', 'low'];
  const LEVEL_LABEL = { critical: 'Crítico', high: 'Alto', medium: 'Medio', low: 'Bajo' };
  const ALLOWED_ROLES = { admin: true };

  class AccessError extends Error { constructor(msg) { super(msg); this.name = 'AccessError'; } }

  function createStore() {
    const orgs = new Map();
    return {
      load(org, dataset, accounts) {
        if (dataset.org !== org) throw new Error('El dataset no pertenece a la organización indicada');
        const idIdx = new Map(); dataset.identities.forEach((x, i) => idIdx.set(x.id, i));
        const agIdx = new Map(); dataset.agents.forEach((x, i) => agIdx.set(x.id, i));
        const scopeIdx = new Map(dataset.scopes.map(s => [s.id, s]));
        // Nº de agentes por identidad de ejecución (identidad de ejecución compartida).
        const execShare = new Map();
        dataset.agents.forEach(a => a.execIds.forEach(id => execShare.set(id, (execShare.get(id) || 0) + 1)));
        orgs.set(org, { ds: dataset, idIdx, agIdx, scopeIdx, execShare, accounts: accounts || [], cache: new Map(), derived: new Map() });
      },
      has(org) { return orgs.has(org); },
      _get(org) { return orgs.get(org); },
      clear(org) { orgs.delete(org); }
    };
  }

  function createApi(store) {
    function guard(ctx) {
      if (!ctx || !ctx.org) throw new AccessError('Sin organización activa');
      if (!ALLOWED_ROLES[ctx.role]) throw new AccessError('El perfil activo no tiene permiso para consultar identidades no humanas');
      const o = store._get(ctx.org);
      if (!o) throw new AccessError('Organización no disponible');
      return o;
    }
    const normP = p => PERIODS.includes(Number(p)) ? Number(p) : 30;

    // ---- Derivados por periodo (cacheados) ------------------------------------------------
    function derived(o, P) {
      if (o.derived.has(P)) return o.derived.get(P);
      const ids = o.ds.identities;
      const n = ids.length;
      const perimState = new Array(n), primary = new Array(n), active = new Array(n), gov = new Array(n), level = new Array(n);
      for (let i = 0; i < n; i++) {
        const x = ids[i];
        level[i] = levelOf(x.risk);
        const act = x.devs.filter(d => d.l < P);
        active[i] = act;
        primary[i] = act.length ? primaryOf(act) : null;
        perimState[i] = x.perim === 'learned' ? (act.length ? 'outside' : 'inside') : x.perim;
        gov[i] = govOf(x);
      }
      const ags = o.ds.agents, m = ags.length;
      const aPerim = new Array(m), aPrimary = new Array(m), aActive = new Array(m), aGov = new Array(m), aLevel = new Array(m), aRisk = new Array(m), aShared = new Array(m);
      for (let i = 0; i < m; i++) {
        const a = ags[i];
        const act = a.devs.filter(d => d.l < P);
        aActive[i] = act; aPrimary[i] = act.length ? primaryOf(act) : null;
        aPerim[i] = a.perim === 'learned' ? (act.length ? 'outside' : 'inside') : a.perim;
        // Riesgo del agente = máximo del riesgo (ya calculado) de sus identidades de ejecución.
        aRisk[i] = Math.max(...a.execIds.map(id => ids[o.idIdx.get(id)].risk));
        aLevel[i] = levelOf(aRisk[i]);
        aGov[i] = agentGovOf(a);
        aShared[i] = a.execIds.some(id => (o.execShare.get(id) || 0) > 1 || ids[o.idIdx.get(id)].workloads > 1);
      }
      const d = { P, perimState, primary, active, gov, level, aPerim, aPrimary, aActive, aGov, aLevel, aRisk, aShared };
      o.derived.set(P, d);
      return d;
    }
    function primaryOf(devs) { let best = null, bi = 99; for (const d of devs) { const k = D.PRIMARY_ORDER.indexOf(d.c); if (k < bi) { bi = k; best = d.c; } } return best; }
    function govOf(x) {
      const gaps = x.ownerState === 'none' || x.appState === 'none' || x.cert === 'expired' || x.cert === 'pending' || x.justif === 'missing' || x.riskyPending;
      if (gaps) return 'gaps';
      const unknown = x.ownerState === 'unknown' || x.appState === 'unknown' || x.justif === 'unknown' || x.cert === 'none';
      return unknown ? 'incomplete' : 'governed';
    }
    function agentGovOf(a) {
      if (a.techState === 'none' || a.sponsorState === 'none' || a.purpose === 'undefined') return 'gaps';
      if (a.techState === 'unknown' || a.sponsorState === 'unknown' || a.purpose === 'pending') return 'incomplete';
      return 'governed';
    }

    // ---- Filtros globales -------------------------------------------------------------------
    const FKEYS = ['provider', 'account', 'scope', 'app', 'env', 'type', 'risk', 'owner', 'gov', 'perim'];
    function cleanFilters(f) { const out = {}; FKEYS.forEach(k => { if (f && Array.isArray(f[k]) && f[k].length) out[k] = new Set(f[k]); }); return out; }
    function matchIdentity(o, d, i, F, skip) {
      const x = o.ds.identities[i];
      if (F.provider && skip !== 'provider' && !F.provider.has(x.provider)) return false;
      if (F.account && skip !== 'account' && !F.account.has(x.account)) return false;
      if (F.scope && skip !== 'scope' && !F.scope.has(x.scope)) return false;
      if (F.app && skip !== 'app' && !F.app.has(x.app || (x.appState === 'none' ? '__none' : '__unknown'))) return false;
      if (F.env && skip !== 'env' && !F.env.has(x.env)) return false;
      if (F.type && skip !== 'type' && !F.type.has(x.type)) return false;
      if (F.risk && skip !== 'risk' && !F.risk.has(d.level[i])) return false;
      if (F.owner && skip !== 'owner' && !F.owner.has(x.owner || (x.ownerState === 'none' ? '__none' : '__unknown'))) return false;
      if (F.gov && skip !== 'gov' && !F.gov.has(d.gov[i])) return false;
      if (F.perim && skip !== 'perim' && !F.perim.has(d.perimState[i])) return false;
      return true;
    }
    function matchAgent(o, d, i, F, skip) {
      const a = o.ds.agents[i];
      if (F.provider && skip !== 'provider' && !F.provider.has(a.provider)) return false;
      if (F.account && skip !== 'account' && !F.account.has(a.account)) return false;
      if (F.scope && skip !== 'scope' && !F.scope.has(a.scope)) return false;
      if (F.app && skip !== 'app' && !F.app.has(a.app || (a.appState === 'none' ? '__none' : '__unknown'))) return false;
      if (F.env && skip !== 'env' && !F.env.has(a.env)) return false;
      if (F.type && skip !== 'type' && !a.execIds.some(id => F.type.has(o.ds.identities[o.idIdx.get(id)].type))) return false;
      if (F.risk && skip !== 'risk' && !F.risk.has(d.aLevel[i])) return false;
      if (F.owner && skip !== 'owner' && !F.owner.has(a.techOwner || (a.techState === 'none' ? '__none' : '__unknown'))) return false;
      if (F.gov && skip !== 'gov' && !F.gov.has(d.aGov[i])) return false;
      if (F.perim && skip !== 'perim' && !F.perim.has(d.aPerim[i])) return false;
      return true;
    }
    function baseIdx(o, d, scope, F, skip) {
      const out = [];
      if (scope === 'agents') { const m = o.ds.agents.length; for (let i = 0; i < m; i++) if (matchAgent(o, d, i, F, skip)) out.push(i); }
      else { const n = o.ds.identities.length; for (let i = 0; i < n; i++) if (matchIdentity(o, d, i, F, skip)) out.push(i); }
      return out;
    }

    // ---- Registro único de predicados -----------------------------------------------------
    // Cada clave = un indicador. Se usa para KPI, agrupación, listado y "Ver en inventario".
    function nhiPred(key, o, d) {
      const P = d.P, X = o.ds.identities;
      const [k, ...rest] = String(key).split(':'); const v = decodeURIComponent(rest.join(':'));
      switch (k) {
        case 'all': return () => true;
        case 'agentic': return i => X[i].agentIds.length > 0;
        case 'risk_hc': return i => d.level[i] === 'critical' || d.level[i] === 'high';
        case 'level': return i => d.level[i] === v;
        case 'owner_none': return i => X[i].ownerState === 'none';
        case 'owner_unknown': return i => X[i].ownerState === 'unknown';
        case 'owner_assigned': return i => X[i].ownerState === 'assigned';
        case 'evaluable': return i => X[i].perim === 'learned';
        case 'deviating': return i => d.active[i].length > 0;
        case 'unused': return i => X[i].logs === 'full' && X[i].hist >= P && (X[i].lastSeen === null || X[i].lastSeen >= P);
        case 'unused_unknown': return i => X[i].logs !== 'none' && !(X[i].logs === 'full' && X[i].hist >= P) && (X[i].lastSeen === null || X[i].lastSeen >= P);
        case 'activity_unknown': return i => X[i].logs === 'none';
        case 'persistent': return i => X[i].persist;
        case 'old_creds': return i => X[i].persist && X[i].credAge !== null && X[i].credAge > 90 && X[i].rotated === null;
        case 'cred_age_unknown': return i => X[i].persist && X[i].credAge === null;
        case 'shared': return i => X[i].workloads > 1;
        case 'unknown_consumers': return i => X[i].unknownConsumers > 0;
        case 'consumers_unavailable': return i => X[i].unknownConsumers === null;
        case 'elevated': return i => X[i].priv === 'elevated';
        case 'unused_perms': return i => X[i].unusedPerms !== null && X[i].unusedPerms >= 60;
        case 'unused_perms_unknown': return i => X[i].unusedPerms === null;
        case 'risky_auth': return i => X[i].auth === 'key' || X[i].auth === 'secret';
        case 'sensitive': return i => X[i].sensitive;
        case 'app_none': return i => X[i].appState === 'none';
        case 'app_unknown': return i => X[i].appState === 'unknown';
        case 'cert_pending': return i => X[i].cert === 'pending';
        case 'cert_expired': return i => X[i].cert === 'expired';
        case 'cert_none': return i => X[i].cert === 'none';
        case 'risky_pending': return i => X[i].riskyPending;
        case 'justif_missing': return i => X[i].justif === 'missing';
        case 'justif_unknown': return i => X[i].justif === 'unknown';
        case 'hist_sufficient': return i => X[i].logs !== 'none' && X[i].hist >= o.ds.minHistory;
        case 'unattributable': return i => X[i].logs === 'none';
        case 'logs_partial': return i => X[i].logs === 'partial';
        case 'new_period': return i => X[i].discovered < P && X[i].discovered < o.ds.obsDays;
        case 'perim': return i => d.perimState[i] === v;
        case 'inside_type': return i => d.perimState[i] === 'inside' && X[i].type === v;
        case 'primary': return i => d.primary[i] === v;
        case 'cat': return i => d.active[i].some(x => x.c === v);
        case 'pattern': return i => d.active[i].some(x => x.p === v);
        case 'stopped': return i => X[i].devs.some(x => x.l >= 7 && x.l < P && stoppedState(X[i], x) === 'stopped');
        case 'started': return i => X[i].devs.length > 0 && Math.max(...X[i].devs.map(x => x.f)) < P;
        case 'catpattern': { const [c, p] = v.split(':'); return i => d.active[i].some(x => x.c === c && x.p === p); }
        case 'perm_growth': return i => X[i].permGrowth.some(g => g.d < P);
        case 'gov': return i => d.gov[i] === v;
        case 'type': return i => X[i].type === v;
        case 'provider': return i => X[i].provider === v;
        case 'env': return i => X[i].env === v;
        case 'origin': return i => X[i].origin === v;
        case 'account': return i => X[i].account === v;
        case 'app': return i => X[i].app === v;
        case 'scope': return i => X[i].scope === v;
        default: return null;
      }
    }
    function agentPred(key, o, d) {
      const P = d.P, A = o.ds.agents;
      const [k, ...rest] = String(key).split(':'); const v = decodeURIComponent(rest.join(':'));
      switch (k) {
        case 'all': return () => true;
        case 'active': return i => A[i].lastSeen !== null && A[i].lastSeen < P;
        case 'activity_unknown': return i => A[i].logs === 'none';
        case 'risk_hc': return i => d.aLevel[i] === 'critical' || d.aLevel[i] === 'high';
        case 'level': return i => d.aLevel[i] === v;
        case 'tech_none': return i => A[i].techState === 'none';
        case 'tech_unknown': return i => A[i].techState === 'unknown';
        case 'sponsor_none': return i => A[i].sponsorState === 'none';
        case 'sponsor_unknown': return i => A[i].sponsorState === 'unknown';
        case 'purpose': return i => A[i].purpose === v;
        case 'out_purpose': return i => A[i].outPurpose.length > 0;
        case 'out_purpose_habitual': return i => A[i].perim === 'learned' && A[i].outPurpose.some(x => x.habitual);
        case 'out_purpose_new': return i => A[i].outPurpose.some(x => !x.habitual);
        case 'deviating': return i => d.aActive[i].length > 0;
        case 'shared_exec': return i => d.aShared[i];
        case 'attribution_low': return i => A[i].attribution !== 'full';
        case 'attribution': return i => A[i].attribution === v;
        case 'sensitive': return i => A[i].sensitive;
        case 'delegation': return i => A[i].delegation.mode !== 'none';
        case 'external': return i => A[i].tools.some(t => t.ext);
        case 'invokes_agents': return i => A[i].invokedAgents.length > 0;
        case 'evaluable': return i => A[i].perim === 'learned';
        case 'hist_sufficient': return i => A[i].logs !== 'none' && A[i].hist >= o.ds.minHistory;
        case 'unattributable': return i => A[i].attribution === 'none';
        case 'logs_partial': return i => A[i].logs === 'partial';
        case 'new_period': return i => A[i].discovered < P && A[i].discovered < o.ds.obsDays;
        case 'perim': return i => d.aPerim[i] === v;
        case 'inside_purpose': return i => d.aPerim[i] === 'inside' && A[i].outPurpose.some(x => x.habitual);
        case 'primary': return i => d.aPrimary[i] === v;
        case 'cat': return i => d.aActive[i].some(x => x.c === v);
        case 'pattern': return i => d.aActive[i].some(x => x.p === v);
        case 'catpattern': { const [c, p] = v.split(':'); return i => d.aActive[i].some(x => x.c === c && x.p === p); }
        case 'started': return i => A[i].devs.length > 0 && Math.max(...A[i].devs.map(x => x.f)) < P;
        case 'platform': return i => A[i].platform === v;
        case 'provider': return i => A[i].provider === v;
        case 'env': return i => A[i].env === v;
        case 'account': return i => A[i].account === v;
        case 'app': return i => A[i].app === v;
        case 'invoker_kind': return i => A[i].invokers.some(x => x.kind === v);
        case 'tool': return i => A[i].tools.some(t => t.name === v);
        case 'agent': return i => A[i].id === v;
        case 'tech': return i => A[i].techState === v;
        case 'sponsor': return i => A[i].sponsorState === v;
        case 'gov': return i => d.aGov[i] === v;
        default: return null;
      }
    }
    function predFor(scope, key, o, d) {
      const p = scope === 'agents' ? agentPred(key, o, d) : nhiPred(key, o, d);
      if (!p) throw new Error(`Indicador desconocido: ${key}`);
      return p;
    }
    function count(idx, p) { let c = 0; for (let j = 0; j < idx.length; j++) if (p(idx[j])) c++; return c; }

    // Estado de una desviación pasada: "dejó de observarse" sólo si la identidad siguió
    // generando registros completos después; si no hay registros, NO se interpreta como resuelta.
    function stoppedState(x, dv) {
      if (dv.l < 7) return 'active';
      if (x.logs === 'full' && x.lastSeen !== null && x.lastSeen < dv.l) return 'stopped';
      return 'no_records';
    }

    // ---- Resumen ------------------------------------------------------------------------------
    const NHI_KPIS = ['all', 'agentic', 'risk_hc', 'level:critical', 'owner_none', 'owner_unknown', 'owner_assigned', 'evaluable', 'deviating', 'unused', 'unused_unknown', 'activity_unknown', 'started', 'perm_growth',
      'persistent', 'old_creds', 'cred_age_unknown', 'shared', 'unknown_consumers', 'consumers_unavailable', 'elevated', 'unused_perms', 'unused_perms_unknown', 'risky_auth', 'sensitive',
      'app_none', 'app_unknown', 'cert_pending', 'cert_expired', 'cert_none', 'risky_pending', 'justif_missing', 'justif_unknown', 'hist_sufficient', 'unattributable', 'logs_partial', 'new_period', 'stopped'];
    const AGENT_KPIS = ['all', 'active', 'activity_unknown', 'risk_hc', 'level:critical', 'tech_none', 'tech_unknown', 'sponsor_none', 'sponsor_unknown', 'purpose:validated', 'purpose:pending', 'purpose:undefined',
      'out_purpose', 'out_purpose_habitual', 'out_purpose_new', 'deviating', 'shared_exec', 'attribution_low', 'attribution:none', 'attribution:partial', 'sensitive', 'delegation', 'external', 'invokes_agents', 'evaluable', 'hist_sufficient', 'unattributable', 'logs_partial', 'new_period', 'started'];
    // Indicadores de periodo con comparativa calculable a partir del histórico real.
    const PREV = {
      new_period: (o, P) => { const X = o.ds.identities; return i => X[i].discovered >= P && X[i].discovered < 2 * P && X[i].discovered < o.ds.obsDays; },
      deviating: (o, P) => { const X = o.ds.identities; return i => X[i].devs.some(x => x.l < 2 * P && x.f >= P); }
    };
    const PREV_AG = {
      new_period: (o, P) => { const A = o.ds.agents; return i => A[i].discovered >= P && A[i].discovered < 2 * P && A[i].discovered < o.ds.obsDays; },
      deviating: (o, P) => { const A = o.ds.agents; return i => A[i].devs.some(x => x.l < 2 * P && x.f >= P); }
    };

    function summary(ctx, q) {
      const o = guard(ctx);
      const scope = q && q.scope === 'agents' ? 'agents' : 'nhi';
      const P = normP(q && q.period);
      const ck = 'sum|' + scope + '|' + P + '|' + JSON.stringify(q && q.filters || {});
      if (o.cache.has(ck)) return o.cache.get(ck);
      const d = derived(o, P);
      const F = cleanFilters(q && q.filters);
      const idx = baseIdx(o, d, scope, F);
      const priorAvailable = o.ds.obsDays >= 2 * P;
      const keys = scope === 'agents' ? AGENT_KPIS : NHI_KPIS;
      const kpi = {};
      keys.forEach(k => { kpi[k] = { count: count(idx, predFor(scope, k, o, d)), prev: null }; });
      const prevMap = scope === 'agents' ? PREV_AG : PREV;
      if (priorAvailable) Object.keys(prevMap).forEach(k => { kpi[k].prev = count(idx, prevMap[k](o, P)); });
      const res = {
        scope, period: P, demo: o.ds.demo, scenarioLabel: o.ds.scenarioLabel, obsDays: o.ds.obsDays, learningWindow: o.ds.learningWindow, minHistory: o.ds.minHistory,
        priorAvailable, total: idx.length, orgTotal: scope === 'agents' ? o.ds.agents.length : o.ds.identities.length,
        kpi, dist: distribution(o, d, scope, idx), observatory: observatory(o, d, scope, idx), series: series(o, d, scope, idx),
        coverage: coverage(o, d, scope, idx), sources: o.ds.sources.map(s => ({ ...s }))
      };
      if (scope === 'agents') {
        res.execIdentities = uniqueExec(o, idx); res.relations = relations(o, d, idx);
        const A = o.ds.agents, st = ['assigned', 'none', 'unknown'];
        res.ownerMatrix = st.map(t => st.map(sp => count(idx, i => A[i].techState === t && A[i].sponsorState === sp)));
        res.platforms = distribution(o, d, scope, idx).platform;
      }
      res.govStates = ['governed', 'gaps', 'incomplete'].map(g => ({ key: g, count: count(idx, i => (scope === 'agents' ? d.aGov[i] : d.gov[i]) === g) }));
      o.cache.set(ck, res);
      return res;
    }
    function uniqueExec(o, idx) { const s = new Set(); idx.forEach(i => o.ds.agents[i].execIds.forEach(id => s.add(id))); return s.size; }

    function tally(idx, fn) { const m = new Map(); idx.forEach(i => { const k = fn(i); m.set(k, (m.get(k) || 0) + 1); }); return m; }
    function distribution(o, d, scope, idx) {
      if (scope === 'agents') {
        const A = o.ds.agents;
        return {
          provider: [...tally(idx, i => A[i].provider)].map(([key, count]) => ({ key, count })),
          platform: [...tally(idx, i => A[i].platform)].map(([key, count]) => ({ key, count })).sort((a, b) => b.count - a.count),
          env: [...tally(idx, i => A[i].env)].map(([key, count]) => ({ key, count })),
          level: LEVELS.map(l => ({ key: l, count: count(idx, i => d.aLevel[i] === l) }))
        };
      }
      const X = o.ds.identities;
      return {
        type: [...tally(idx, i => X[i].type)].map(([key, count]) => ({ key, count, provider: D.NHI_TYPES[key].provider })).sort((a, b) => b.count - a.count),
        provider: [...tally(idx, i => X[i].provider)].map(([key, count]) => ({ key, count })),
        env: [...tally(idx, i => X[i].env)].map(([key, count]) => ({ key, count })),
        origin: ['own', 'external', 'unknown'].map(k => ({ key: k, count: count(idx, i => X[i].origin === k) })),
        agentic: { exec: count(idx, i => X[i].agentIds.length > 0) },
        level: LEVELS.map(l => ({ key: l, count: count(idx, i => d.level[i] === l) }))
      };
    }

    function observatory(o, d, scope, idx) {
      const isA = scope === 'agents';
      const items = isA ? o.ds.agents : o.ds.identities;
      const perimArr = isA ? d.aPerim : d.perimState, prim = isA ? d.aPrimary : d.primary, act = isA ? d.aActive : d.active;
      const states = { inside: 0, outside: 0, learning: 0, insufficient: 0, no_logs: 0 };
      const byPrimary = {}, byCat = {}, insideType = {};
      let patterns = 0, events = 0, purposeInside = 0, purposeOutside = 0, purposeNotEval = 0;
      const patTotals = { isolated: 0, emerging: 0, recurring: 0 };
      for (const i of idx) {
        const st = perimArr[i]; states[st]++;
        if (st === 'inside') { const t = isA ? 'agent' : items[i].type; insideType[t] = (insideType[t] || 0) + 1; }
        if (st === 'outside') {
          const p = prim[i];
          byPrimary[p] = byPrimary[p] || { identities: 0, levels: { critical: 0, high: 0, medium: 0, low: 0 } };
          byPrimary[p].identities++; byPrimary[p].levels[isA ? d.aLevel[i] : d.level[i]]++;
          const seen = new Set();
          for (const dv of act[i]) {
            const c = byCat[dv.c] = byCat[dv.c] || { identities: 0, patterns: 0, events: 0, mix: { isolated: 0, emerging: 0, recurring: 0 } };
            if (!seen.has(dv.c)) { c.identities++; seen.add(dv.c); }
            c.patterns++; c.events += dv.n; c.mix[dv.p]++; patterns++; events += dv.n; patTotals[dv.p]++;
          }
        }
        if (isA && items[i].perim === 'learned' && items[i].outPurpose.some(x => x.habitual)) { if (st === 'inside') purposeInside++; else if (st === 'outside') purposeOutside++; else purposeNotEval++; }
      }
      const cats = Object.keys(byCat).sort((a, b) => D.PRIMARY_ORDER.indexOf(a) - D.PRIMARY_ORDER.indexOf(b)).map(c => ({
        cat: c, primary: byPrimary[c] ? byPrimary[c].identities : 0, levels: byPrimary[c] ? byPrimary[c].levels : { critical: 0, high: 0, medium: 0, low: 0 }, ...byCat[c]
      }));
      return {
        states, evaluable: states.inside + states.outside, outsideUnique: states.outside, patterns, events, patternTotals: patTotals,
        insideByType: Object.entries(insideType).map(([key, count]) => ({ key, count })).sort((a, b) => b.count - a.count),
        cats, purpose: isA ? { inside: purposeInside, outside: purposeOutside, notEvaluable: purposeNotEval } : null
      };
    }

    function buckets(P, obsDays) {
      const size = P === 7 ? 1 : P === 30 ? 3 : 7;
      const n = Math.ceil(P / size);
      const out = [];
      for (let j = n - 1; j >= 0; j--) { const a = j * size, b = Math.min(P, (j + 1) * size); out.push({ a, b, available: b <= obsDays }); }
      return out;
    }
    function series(o, d, scope, idx) {
      const P = d.P, B = buckets(P, o.ds.obsDays);
      const isA = scope === 'agents';
      const items = isA ? o.ds.agents : o.ds.identities;
      const S = { discovered: [], startDeviating: [], recurring: [], stopped: [], noRecords: [], perimLearned: [], histSufficient: [], permGrowth: [], scopeGrowth: [], newOps: [] };
      const minH = o.ds.minHistory;
      B.forEach(bk => {
        if (!bk.available) { Object.keys(S).forEach(k => S[k].push(null)); return; }
        let disc = 0, start = 0, rec = 0, stop = 0, nore = 0, learned = 0, hist = 0, pg = 0, sg = 0, ops = 0;
        for (const i of idx) {
          const x = items[i];
          if (x.discovered >= bk.a && x.discovered < bk.b && x.discovered < o.ds.obsDays) disc++;
          if (x.devs.length) {
            let mf = -1; for (const dv of x.devs) if (dv.f > mf) mf = dv.f;
            if (mf >= bk.a && mf < bk.b) start++;
            if (x.devs.some(dv => dv.p === 'recurring' && dv.l < bk.b && dv.f >= bk.a)) rec++;
            let s1 = false, s2 = false;
            for (const dv of x.devs) if (dv.l >= bk.a && dv.l < bk.b && dv.l >= 7) { if (!isA && stoppedState(x, dv) === 'stopped') s1 = true; else s2 = true; }
            if (s1) stop++; if (s2) nore++;
            if (!isA && x.devs.some(dv => dv.c === 'new_operation' && dv.f >= bk.a && dv.f < bk.b)) ops++;
          }
          const pd = isA ? (x.perim === 'learned' ? Math.max(0, x.hist - 30) : null) : x.perimDay;
          if (pd !== null && pd >= bk.a) learned++;
          if (x.logs !== 'none' && x.hist >= minH && Math.min(x.hist, x.discovered) - minH >= bk.a) hist++;
          if (!isA && x.permGrowth.length) { if (x.permGrowth.some(g => g.k === 'perm' && g.d >= bk.a && g.d < bk.b)) pg++; if (x.permGrowth.some(g => g.k === 'scope' && g.d >= bk.a && g.d < bk.b)) sg++; }
        }
        S.discovered.push(disc); S.startDeviating.push(start); S.recurring.push(rec); S.stopped.push(stop); S.noRecords.push(nore);
        S.perimLearned.push(learned); S.histSufficient.push(hist); S.permGrowth.push(pg); S.scopeGrowth.push(sg); S.newOps.push(ops);
      });
      if (isA) { S.permGrowth = null; S.scopeGrowth = null; S.newOps = null; S.stoppedNote = 'La telemetría agéntica no permite confirmar continuidad de registros: las desviaciones no observadas se muestran como «sin registros posteriores».'; }
      return { buckets: B, values: S };
    }

    function coverage(o, d, scope, idx) {
      const isA = scope === 'agents';
      const items = isA ? o.ds.agents : o.ds.identities;
      const c = (fn) => count(idx, fn);
      const rows = [];
      rows.push({ key: 'activity', label: 'Actividad', observed: c(i => items[i].logs === 'full'), deduced: c(i => items[i].logs === 'partial'), declared: 0, unknown: c(i => items[i].logs === 'none') });
      if (isA) {
        const A = items;
        rows.push({ key: 'tech', label: 'Responsable técnico', observed: 0, deduced: 0, declared: c(i => A[i].techState === 'assigned'), absent: c(i => A[i].techState === 'none'), unknown: c(i => A[i].techState === 'unknown') });
        rows.push({ key: 'sponsor', label: 'Responsable funcional', observed: 0, deduced: 0, declared: c(i => A[i].sponsorState === 'assigned'), absent: c(i => A[i].sponsorState === 'none'), unknown: c(i => A[i].sponsorState === 'unknown') });
        rows.push({ key: 'purpose', label: 'Propósito', observed: 0, deduced: 0, declared: c(i => A[i].purpose === 'validated'), pending: c(i => A[i].purpose === 'pending'), absent: c(i => A[i].purpose === 'undefined'), unknown: 0 });
        rows.push({ key: 'attribution', label: 'Atribución de actividad', observed: c(i => A[i].attribution === 'full'), deduced: c(i => A[i].attribution === 'partial'), declared: 0, unknown: c(i => A[i].attribution === 'none') });
      } else {
        const X = items;
        rows.push({ key: 'owner', label: 'Responsable', observed: 0, deduced: 0, declared: c(i => X[i].ownerState === 'assigned'), absent: c(i => X[i].ownerState === 'none'), unknown: c(i => X[i].ownerState === 'unknown') });
        rows.push({ key: 'app', label: 'Aplicación de negocio', observed: 0, deduced: 0, declared: c(i => X[i].appState === 'linked'), absent: c(i => X[i].appState === 'none'), unknown: c(i => X[i].appState === 'unknown') });
        rows.push({ key: 'consumers', label: 'Consumidores de credenciales', observed: c(i => X[i].unknownConsumers !== null), deduced: 0, declared: 0, unknown: c(i => X[i].unknownConsumers === null) });
        rows.push({ key: 'usage', label: 'Uso de permisos concedidos', observed: c(i => X[i].unusedPerms !== null), deduced: 0, declared: 0, unknown: c(i => X[i].unusedPerms === null) });
      }
      return { rows, total: idx.length };
    }

    // Relaciones agénticas agregadas (sin enviar relaciones en bruto): top agentes por riesgo.
    function relations(o, d, idx) {
      const A = o.ds.agents;
      const top = [...idx].sort((a, b) => d.aRisk[b] - d.aRisk[a] || (A[b].invokers.length + A[b].tools.length) - (A[a].invokers.length + A[a].tools.length)).slice(0, 8);
      const inv = new Map(), tgt = new Map(), edges = [];
      top.forEach(i => {
        const a = A[i];
        a.invokers.forEach(x => { const k = 'inv:' + x.kind; inv.set(k, { key: k, kind: x.kind, label: D.INVOKER_KINDS[x.kind] }); edges.push({ from: k, to: a.id, evidence: x.evidence, kind: 'invoke' }); });
        a.tools.forEach(t => { const k = 'tgt:' + t.name; tgt.set(k, { key: k, kind: t.kind, label: t.name, ext: t.ext, sensitive: t.sensitive }); edges.push({ from: a.id, to: k, evidence: t.evidence === 'declared' ? 'declared' : 'observed', kind: t.sensitive ? 'sensitive' : 'use' }); });
        a.invokedAgents.forEach(b => edges.push({ from: a.id, to: b.id, evidence: b.evidence, kind: 'agent' }));
        if (a.delegation.mode !== 'none') { const k = 'tgt:deleg:' + a.delegation.target; tgt.set(k, { key: k, kind: 'identity', label: a.delegation.target, delegation: a.delegation.mode }); edges.push({ from: a.id, to: k, evidence: a.delegation.evidence, kind: a.delegation.mode }); }
      });
      // Conteos totales (todo el conjunto filtrado) para que el mapa compacto no oculte volumetría.
      const invTotals = {}; Object.keys(D.INVOKER_KINDS).forEach(k => { invTotals[k] = count(idx, i => A[i].invokers.some(x => x.kind === k)); });
      const agents = top.map(i => ({ id: A[i].id, name: A[i].name, level: d.aLevel[i], risk: d.aRisk[i], shared: d.aShared[i], platform: A[i].platform, execCount: A[i].execIds.length }));
      // Asegura que los agentes invocados aparecen como nodos (aunque no estén en el top).
      edges.filter(e => e.kind === 'agent').forEach(e => { if (!agents.some(a => a.id === e.to)) { const j = o.agIdx.get(e.to); agents.push({ id: e.to, name: A[j].name, level: d.aLevel[j], risk: d.aRisk[j], shared: d.aShared[j], platform: A[j].platform, execCount: A[j].execIds.length, invokedOnly: true }); } });
      return {
        invokers: [...inv.values()], agents, targets: [...tgt.values()].slice(0, 12), edges, shownAgents: top.length, totalAgents: idx.length, invTotals,
        totals: { invokes_agents: count(idx, i => A[i].invokedAgents.length > 0), shared_exec: count(idx, i => d.aShared[i]), external: count(idx, i => A[i].tools.some(t => t.ext)), delegation: count(idx, i => A[i].delegation.mode !== 'none'), sensitive: count(idx, i => A[i].tools.some(t => t.sensitive)) }
      };
    }

    // ---- Facetas (valores disponibles en el modelo, adaptados por proveedor) ----------------
    function facets(ctx, q) {
      const o = guard(ctx);
      const scope = q && q.scope === 'agents' ? 'agents' : 'nhi';
      const P = normP(q && q.period);
      const ck = 'fac|' + scope + '|' + P + '|' + JSON.stringify(q && q.filters || {});
      if (o.cache.has(ck)) return o.cache.get(ck);
      const d = derived(o, P), F = cleanFilters(q && q.filters);
      const items = scope === 'agents' ? o.ds.agents : o.ds.identities;
      const out = {};
      const accName = id => (o.accounts.find(a => a.id === id) || {}).name || id;
      const appName = id => id === '__none' ? 'Sin aplicación (confirmado)' : id === '__unknown' ? 'Aplicación desconocida' : (D.APPS.find(a => a.id === id) || {}).name || id;
      const ownerName = v => v === '__none' ? 'Sin responsable (confirmado)' : v === '__unknown' ? 'Información no disponible' : v;
      const val = {
        provider: i => items[i].provider,
        account: i => items[i].account,
        scope: i => items[i].scope,
        app: i => items[i].app || (items[i].appState === 'none' ? '__none' : '__unknown'),
        env: i => items[i].env,
        type: scope === 'agents' ? null : i => items[i].type,
        risk: i => scope === 'agents' ? d.aLevel[i] : d.level[i],
        owner: i => scope === 'agents' ? (items[i].techOwner || (items[i].techState === 'none' ? '__none' : '__unknown')) : (items[i].owner || (items[i].ownerState === 'none' ? '__none' : '__unknown')),
        gov: i => scope === 'agents' ? d.aGov[i] : d.gov[i],
        perim: i => scope === 'agents' ? d.aPerim[i] : d.perimState[i]
      };
      const labels = {
        provider: v => v, account: accName, scope: v => { const s = o.scopeIdx.get(v); return s ? `${s.nativeId}` : v; }, app: appName, env: v => v,
        type: v => `${D.NHI_TYPES[v].label}`, risk: v => LEVEL_LABEL[v], owner: ownerName,
        gov: v => ({ governed: 'Gobernada', gaps: 'Carencias confirmadas', incomplete: 'Información incompleta' })[v],
        perim: v => ({ inside: 'Dentro de su perímetro', outside: 'Con desviaciones', learning: 'Aprendizaje en curso', insufficient: 'Histórico insuficiente', no_logs: 'Sin registros' })[v]
      };
      Object.keys(val).forEach(k => {
        if (!val[k]) return;
        const idx = baseIdx(o, d, scope, F, k);
        const m = tally(idx, val[k]);
        let opts = [...m].map(([v, c]) => ({ value: v, label: labels[k](v), count: c }));
        if (k === 'risk') opts.sort((a, b) => LEVELS.indexOf(a.value) - LEVELS.indexOf(b.value));
        else if (k === 'perim') opts.sort((a, b) => ['inside', 'outside', 'learning', 'insufficient', 'no_logs'].indexOf(a.value) - ['inside', 'outside', 'learning', 'insufficient', 'no_logs'].indexOf(b.value));
        else opts.sort((a, b) => b.count - a.count);
        if (k === 'scope') opts.forEach(op => { const s = o.scopeIdx.get(op.value); op.provider = s && s.provider; op.hint = s ? `${D.SCOPE_LABEL[s.provider]} · ${accName(s.account)}` : ''; });
        if (k === 'type') opts.forEach(op => { op.provider = D.NHI_TYPES[op.value].provider; });
        // Cuando hay filtro de proveedor, sólo se ofrecen los valores de ese proveedor (tipos y unidades nativas).
        if (F.provider && (k === 'type' || k === 'scope')) opts = opts.filter(op => F.provider.has(op.provider));
        out[k] = opts;
      });
      if (scope === 'agents') {
        const idx = baseIdx(o, d, scope, F, 'type'), m = new Map();
        idx.forEach(i => { const ts = new Set(items[i].execIds.map(id => o.ds.identities[o.idIdx.get(id)].type)); ts.forEach(t => m.set(t, (m.get(t) || 0) + 1)); });
        out.type = [...m].map(([v, c]) => ({ value: v, label: D.NHI_TYPES[v].label, count: c, provider: D.NHI_TYPES[v].provider })).sort((a, b) => b.count - a.count).filter(op => !F.provider || F.provider.has(op.provider));
      }
      out.period = PERIODS.map(p => ({ value: p, label: `Últimos ${p} días`, available: o.ds.obsDays >= p }));
      o.cache.set(ck, out);
      return out;
    }

    // ---- Listado paginado + detalle de agrupación ----------------------------------------
    function resolveIdx(o, d, scope, F, drill) {
      const base = baseIdx(o, d, scope, F);
      if (!drill || drill === 'all') return base;
      const parts = String(drill).split('&');
      const preds = parts.map(k => predFor(scope, k, o, d));
      return base.filter(i => preds.every(p => p(i)));
    }
    function rowNhi(o, d, i) {
      const x = o.ds.identities[i], s = o.scopeIdx.get(x.scope);
      return {
        id: x.id, kind: 'nhi', name: x.name, type: x.type, typeLabel: D.NHI_TYPES[x.type].label, provider: x.provider, account: x.account, scope: x.scope, scopeNative: s && s.nativeId,
        app: x.app, env: x.env, risk: x.risk, level: d.level[i], owner: x.owner, ownerState: x.ownerState, perimState: d.perimState[i], primary: d.primary[i],
        devCount: d.active[i].length, lastSeen: x.lastSeen, logs: x.logs, agentic: x.agentIds.length > 0, persist: x.persist
      };
    }
    function rowAgent(o, d, i) {
      const a = o.ds.agents[i];
      return {
        id: a.id, kind: 'agent', name: a.name, platform: a.platform, provider: a.provider, account: a.account, app: a.app, env: a.env, risk: d.aRisk[i], level: d.aLevel[i],
        techOwner: a.techOwner, techState: a.techState, sponsor: a.sponsor, sponsorState: a.sponsorState, purpose: a.purpose, perimState: d.aPerim[i], primary: d.aPrimary[i],
        devCount: d.aActive[i].length, outPurpose: a.outPurpose.length, execCount: a.execIds.length, shared: d.aShared[i], lastSeen: a.lastSeen
      };
    }
    function list(ctx, q) {
      const o = guard(ctx);
      const scope = q && q.scope === 'agents' ? 'agents' : 'nhi';
      const P = normP(q && q.period), d = derived(o, P), F = cleanFilters(q && q.filters);
      let idx = resolveIdx(o, d, scope, F, q && q.drill);
      const items = scope === 'agents' ? o.ds.agents : o.ds.identities;
      const search = (q && q.search || '').trim().toLowerCase();
      if (search) idx = idx.filter(i => items[i].name.toLowerCase().includes(search) || items[i].id.includes(search));
      const risk = scope === 'agents' ? d.aRisk : null;
      const sort = q && q.sort || 'risk';
      const rk = i => risk ? risk[i] : items[i].risk;
      if (sort === 'risk') idx.sort((a, b) => rk(b) - rk(a) || a - b);
      else if (sort === 'name') idx.sort((a, b) => items[a].name.localeCompare(items[b].name));
      else if (sort === 'lastSeen') idx.sort((a, b) => (items[a].lastSeen ?? 1e9) - (items[b].lastSeen ?? 1e9));
      const pageSize = Math.min(200, Math.max(1, (q && q.pageSize) || 25));
      const pages = Math.max(1, Math.ceil(idx.length / pageSize));
      const page = Math.min(pages - 1, Math.max(0, (q && q.page) || 0));
      const rows = idx.slice(page * pageSize, page * pageSize + pageSize).map(i => scope === 'agents' ? rowAgent(o, d, i) : rowNhi(o, d, i));
      return { scope, total: idx.length, page, pages, pageSize, rows };
    }
    function drillDetail(ctx, q) {
      const o = guard(ctx);
      const scope = q && q.scope === 'agents' ? 'agents' : 'nhi';
      const P = normP(q && q.period), d = derived(o, P), F = cleanFilters(q && q.filters);
      const idx = resolveIdx(o, d, scope, F, q && q.drill);
      const isA = scope === 'agents';
      const items = isA ? o.ds.agents : o.ds.identities;
      const lv = isA ? d.aLevel : d.level, act = isA ? d.aActive : d.active;
      const levels = { critical: 0, high: 0, medium: 0, low: 0 };
      const mix = { isolated: 0, emerging: 0, recurring: 0 }, detect = { d7: 0, d30: 0, older: 0 }, cats = {};
      let patterns = 0, events = 0;
      const catFilter = (String(q && q.drill || '').match(/(?:cat|primary):([a-z_]+)/) || [])[1];
      const acc = new Map(), apps = new Map(), scopes = new Map();
      idx.forEach(i => {
        levels[lv[i]]++;
        const x = items[i];
        acc.set(x.account, (acc.get(x.account) || 0) + 1);
        if (x.app) apps.set(x.app, (apps.get(x.app) || 0) + 1);
        scopes.set(x.scope, (scopes.get(x.scope) || 0) + 1);
        act[i].forEach(dv => {
          if (catFilter && dv.c !== catFilter && !String(q.drill).startsWith('primary')) return;
          patterns++; events += dv.n; mix[dv.p]++; cats[dv.c] = (cats[dv.c] || 0) + 1;
          if (dv.f <= 7) detect.d7++; else if (dv.f <= 30) detect.d30++; else detect.older++;
        });
      });
      const top = m => [...m].sort((a, b) => b[1] - a[1]).slice(0, 6);
      const accName = id => (o.accounts.find(a => a.id === id) || {}).name || id;
      return {
        scope, drill: q && q.drill || 'all', count: idx.length, levels, patterns, events, mix, detect,
        cats: Object.entries(cats).map(([c, n]) => ({ cat: c, patterns: n })).sort((a, b) => b.patterns - a.patterns),
        accounts: top(acc).map(([id, n]) => ({ id, name: accName(id), count: n })),
        apps: top(apps).map(([id, n]) => ({ id, name: (D.APPS.find(a => a.id === id) || {}).name || id, count: n })),
        scopes: top(scopes).map(([id, n]) => { const s = o.scopeIdx.get(id); return { id, name: s ? s.nativeId : id, provider: s && s.provider, count: n }; })
      };
    }

    // ---- Fichas -------------------------------------------------------------------------
    function identity(ctx, id, period) {
      const o = guard(ctx);
      const i = o.idIdx.get(id); if (i === undefined) return null; // nunca resuelve ids de otra organización
      const d = derived(o, normP(period)), x = o.ds.identities[i];
      return {
        ...x, devs: x.devs.map(dv => ({ ...dv, state: stoppedState(x, dv), active: dv.l < d.P })), level: d.level[i], gov: d.gov[i], perimState: d.perimState[i], primary: d.primary[i],
        typeLabel: D.NHI_TYPES[x.type].label, scopeObj: o.scopeIdx.get(x.scope), appObj: D.APPS.find(a => a.id === x.app) || null,
        agents: x.agentIds.map(aid => { const j = o.agIdx.get(aid); const a = o.ds.agents[j]; return { id: a.id, name: a.name, platform: a.platform, purpose: a.purpose }; }),
        obsDays: o.ds.obsDays, learningWindow: o.ds.learningWindow, minHistory: o.ds.minHistory, demo: o.ds.demo
      };
    }
    function agent(ctx, id, period) {
      const o = guard(ctx);
      const i = o.agIdx.get(id); if (i === undefined) return null;
      const d = derived(o, normP(period)), a = o.ds.agents[i];
      return {
        ...a, devs: a.devs.map(dv => ({ ...dv, active: dv.l < d.P })), risk: d.aRisk[i], level: d.aLevel[i], gov: d.aGov[i], perimState: d.aPerim[i], primary: d.aPrimary[i], shared: d.aShared[i],
        exec: a.execIds.map(eid => { const j = o.idIdx.get(eid), x = o.ds.identities[j]; return { id: x.id, name: x.name, type: x.type, typeLabel: D.NHI_TYPES[x.type].label, risk: x.risk, level: d.level[j], persist: x.persist, sharedAgents: o.execShare.get(eid) || 0, workloads: x.workloads }; }),
        scopeObj: o.scopeIdx.get(a.scope), appObj: D.APPS.find(p => p.id === a.app) || null, obsDays: o.ds.obsDays, learningWindow: o.ds.learningWindow, demo: o.ds.demo
      };
    }

    return { summary, facets, list, drillDetail, identity, agent, PERIODS, LEVELS, LEVEL_LABEL, levelOf, NHI_KPIS, AGENT_KPIS };
  }

  const api = { createStore, createApi, AccessError, levelOf, LEVELS, LEVEL_LABEL };
  root.NhiEngine = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
