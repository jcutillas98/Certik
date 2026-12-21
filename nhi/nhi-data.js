/* CERTIK · Modelo de datos NHI y agentes + generador del ENTORNO DE DEMOSTRACIÓN.
 *
 * Este fichero define el CONTRATO de datos que consume el motor de agregación (nhi-engine.js).
 * En producción estos registros los produce la plataforma (inventario, motor de riesgo,
 * motor de aprendizaje de perímetros, clasificación, certificación y gobierno). Aquí se
 * generan de forma determinista (semilla fija) y se marcan SIEMPRE como datos de demostración.
 *
 * Reglas del modelo:
 *  - Una identidad no humana (NHI) es un principal técnico cloud. Un agente NO es un principal:
 *    referencia por id a sus identidades de ejecución (execIds). Nunca se duplica el principal.
 *  - Los valores "desconocido" se modelan explícitamente (null / 'unknown'); jamás se rellenan
 *    con un valor favorable por defecto.
 *  - Los días se expresan como "días atrás" respecto a hoy (0 = hoy).
 */
(function (root) {
  'use strict';

  const PROVIDERS = ['AWS', 'Azure', 'GCP'];

  // Tipos nativos por proveedor (los filtros se adaptan a cada proveedor).
  const NHI_TYPES = {
    aws_role: { provider: 'AWS', label: 'IAM Role', short: 'Role' },
    aws_user: { provider: 'AWS', label: 'IAM User programático', short: 'IAM User' },
    az_sp: { provider: 'Azure', label: 'Service Principal', short: 'Service Principal' },
    az_mi: { provider: 'Azure', label: 'Managed Identity', short: 'Managed Identity' },
    gcp_sa: { provider: 'GCP', label: 'Service Account', short: 'Service Account' },
    gcp_wif: { provider: 'GCP', label: 'Workload Identity Federation', short: 'Workload Identity' }
  };

  // Nombre de la unidad nativa por proveedor.
  const SCOPE_LABEL = { AWS: 'Cuenta AWS', Azure: 'Suscripción', GCP: 'Proyecto GCP' };

  // Categorías de desviación de comportamiento (comunes NHI).
  const DEV_CATS = {
    cred_change: { label: 'Cambio en las credenciales utilizadas', short: 'Credenciales', icon: 'key' },
    exec_origin: { label: 'Cambio en el origen de ejecución', short: 'Origen de ejecución', icon: 'globe' },
    new_invoker: { label: 'Nuevos invocadores', short: 'Invocadores', icon: 'users' },
    new_relation: { label: 'Nuevas relaciones con identidades o agentes', short: 'Relaciones', icon: 'link' },
    new_project: { label: 'Nuevos proyectos', short: 'Proyectos', icon: 'layers' },
    new_service: { label: 'Nuevos servicios cloud', short: 'Servicios cloud', icon: 'cloud' },
    new_operation: { label: 'Nuevas operaciones', short: 'Operaciones', icon: 'zap' },
    new_resource: { label: 'Acceso a nuevos recursos', short: 'Recursos', icon: 'database' },
    schedule_volume: { label: 'Cambio de horario y volumen de actividad', short: 'Horario y volumen', icon: 'clock' },
    // Específicas de agentes (telemetría de la plataforma agéntica).
    delegation: { label: 'Delegación o suplantación de identidades', short: 'Delegación', icon: 'users', agent: true },
    exec_change: { label: 'Cambio de identidad de ejecución', short: 'Identidad de ejecución', icon: 'refresh', agent: true },
    new_tool: { label: 'Nuevas herramientas', short: 'Herramientas', icon: 'settings', agent: true },
    new_agent: { label: 'Nuevos agentes invocados', short: 'Agentes invocados', icon: 'spark', agent: true }
  };

  // Criterio de MOTIVO PRINCIPAL (agrupación excluyente en el observatorio).
  // Orden documentado: primero lo que cambia "quién/cómo" actúa la identidad (credencial, origen,
  // delegación, identidad de ejecución), después "quién la usa" (invocadores, relaciones, agentes,
  // herramientas) y por último "qué/dónde/cuándo" hace (proyectos, servicios, operaciones, recursos, horario).
  const PRIMARY_ORDER = ['cred_change', 'exec_origin', 'delegation', 'exec_change', 'new_invoker', 'new_relation',
    'new_agent', 'new_tool', 'new_project', 'new_service', 'new_operation', 'new_resource', 'schedule_volume'];

  const ENVS = ['Producción', 'Preproducción', 'Desarrollo'];

  const PEOPLE = ['Ana Torres', 'David Romero', 'Lucía Martín', 'Jorge Prieto', 'Paula Jiménez', 'Sergio Vela', 'Carla Ibáñez',
    'Nicolás Ruiz', 'Sofía Núñez', 'Iván Morales', 'Daniela Rey', 'Andrés Ruiz', 'Marcos Gil', 'Diego Santos', 'Marta Campos',
    'Raúl García', 'María López', 'Carlos Medina', 'Laura Pérez', 'Elena Pastor'];

  const APPS = [
    { id: 'app-portal', name: 'Portal Clientes', account: 'web360' },
    { id: 'app-api', name: 'API Pública', account: 'web360' },
    { id: 'app-crm', name: 'CRM Relacional', account: 'web360' },
    { id: 'app-bi', name: 'Analítica Corporativa', account: 'lake' },
    { id: 'app-etl', name: 'Ingesta de Datos', account: 'lake' },
    { id: 'app-ml', name: 'Modelos Predictivos', account: 'lake' },
    { id: 'app-checkout', name: 'Checkout', account: 'commerce' },
    { id: 'app-catalog', name: 'Catálogo', account: 'commerce' },
    { id: 'app-pay', name: 'Pasarela de Pagos', account: 'commerce' },
    { id: 'app-cicd', name: 'CI/CD Plataforma', account: 'factory' },
    { id: 'app-qa', name: 'Automatización QA', account: 'factory' }
  ];

  const AGENT_PLATFORMS = {
    AWS: ['Amazon Bedrock Agents', 'Bedrock AgentCore'],
    Azure: ['Azure AI Foundry Agent Service', 'Copilot Studio'],
    GCP: ['Vertex AI Agent Engine', 'Agentspace']
  };
  const AGENT_NAMES = ['Conciliación de facturas', 'Copiloto de soporte L1', 'Triage de incidencias', 'Orquestador de pedidos',
    'Clasificación documental', 'Asistente de analítica', 'Optimización FinOps', 'Revisor de código', 'Asistente de onboarding',
    'Detección de fraude', 'Respuesta a clientes', 'Generador de informes', 'Gestor de catálogo', 'Asistente de compras',
    'Auditor de configuración', 'Planificador de despliegues'];
  const TOOLS = [
    { name: 'API de facturación', kind: 'api', ext: false, sensitive: true },
    { name: 'Búsqueda vectorial', kind: 'tool', ext: false, sensitive: false },
    { name: 'Salesforce API', kind: 'api', ext: true, sensitive: true },
    { name: 'ServiceNow', kind: 'api', ext: true, sensitive: false },
    { name: 'Slack Webhook', kind: 'api', ext: true, sensitive: false },
    { name: 'Intérprete de código', kind: 'tool', ext: false, sensitive: false },
    { name: 'Key Vault / Secret Manager', kind: 'resource', ext: false, sensitive: true },
    { name: 'Base de datos de clientes', kind: 'resource', ext: false, sensitive: true },
    { name: 'Bucket de documentos', kind: 'resource', ext: false, sensitive: false },
    { name: 'GitHub API', kind: 'api', ext: true, sensitive: false },
    { name: 'Pasarela SMTP', kind: 'tool', ext: false, sensitive: false }
  ];
  const INVOKER_KINDS = { person: 'Personas', app: 'Aplicaciones', workload: 'Cargas de trabajo', identity: 'Identidades técnicas' };

  // Escenarios del entorno de demostración. Ninguno representa datos reales.
  const SCENARIOS = {
    small: { label: 'Organización pequeña · 120 NHI', n: 120, agents: 9, scopes: 8, obsDays: 180, seed: 11 },
    enterprise: { label: 'Empresa · 25.000 NHI', n: 25000, agents: 380, scopes: 640, obsDays: 180, seed: 7 },
    large: { label: 'Gran empresa · 100.000 NHI', n: 100000, agents: 1400, scopes: 2400, obsDays: 180, seed: 5 },
    partial: { label: 'Cobertura parcial · aprendizaje en curso', n: 2400, agents: 40, scopes: 60, obsDays: 21, seed: 3, partial: true },
    empty: { label: 'Organización sin datos', n: 0, agents: 0, scopes: 0, obsDays: 0, seed: 1 }
  };

  function rng(seed) { // mulberry32
    let a = seed >>> 0;
    return function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  }

  /**
   * Genera el dataset de una organización.
   * @param {string} org  identificador de organización (aislamiento multitenant)
   * @param {string} scenarioKey clave de SCENARIOS
   * @param {Array} accounts cloud accounts de CERTIK [{id,name,env,clouds:[...]}]
   */
  function generate(org, scenarioKey, accounts) {
    const sc = SCENARIOS[scenarioKey] || SCENARIOS.enterprise;
    let h = 2166136261; for (let k = 0; k < org.length; k++) { h ^= org.charCodeAt(k); h = Math.imul(h, 16777619); }
    const r = rng(sc.seed * 7919 + (h >>> 0));
    const pick = a => a[Math.floor(r() * a.length)];
    const chance = p => r() < p;
    const int = (a, b) => a + Math.floor(r() * (b - a + 1));
    const obsDays = sc.obsDays;
    const partial = !!sc.partial;

    // --- Unidades nativas (cuentas AWS / suscripciones / proyectos GCP) ---------------------
    const scopes = [];
    const pools = { AWS: 'acc', Azure: 'sub', GCP: 'prj' };
    for (let i = 0; i < sc.scopes; i++) {
      const acc = accounts[i % accounts.length];
      const provider = acc.clouds[Math.floor(i / accounts.length) % acc.clouds.length];
      const env = acc.env === 'Desarrollo' ? (i % 3 === 0 ? 'Preproducción' : 'Desarrollo') : (i % 5 === 0 ? 'Preproducción' : i % 7 === 0 ? 'Desarrollo' : 'Producción');
      const envTag = env === 'Producción' ? 'prd' : env === 'Preproducción' ? 'pre' : 'dev';
      const nativeId = provider === 'AWS' ? `${pools.AWS}-${String(4100 + i * 37).padStart(6, '0').slice(-6)}` : `${pools[provider]}-${acc.id}-${envTag}-${String(i).padStart(3, '0')}`;
      scopes.push({ id: `sc-${i}`, nativeId, provider, account: acc.id, env });
    }
    const scopesBy = {};
    scopes.forEach(s => { (scopesBy[s.provider] = scopesBy[s.provider] || []).push(s); });
    const appsBy = {};
    APPS.forEach(a => { (appsBy[a.account] = appsBy[a.account] || []).push(a); });
    const typesBy = {};
    Object.entries(NHI_TYPES).forEach(([k, t]) => { (typesBy[t.provider] = typesBy[t.provider] || []).push(k); });
    const typeWeights = { aws_role: 5, aws_user: 1.4, az_sp: 3, az_mi: 2.6, gcp_sa: 4, gcp_wif: 1 };

    const devCatsNhi = PRIMARY_ORDER.filter(c => !DEV_CATS[c].agent);
    const devWeights = { cred_change: .5, exec_origin: .8, new_invoker: .9, new_relation: .6, new_project: .5, new_service: 1, new_operation: 1.6, new_resource: 1.8, schedule_volume: 1.3 };
    const wpick = (keys, w) => { const tot = keys.reduce((s, k) => s + w[k], 0); let x = r() * tot; for (const k of keys) { x -= w[k]; if (x <= 0) return k; } return keys[keys.length - 1]; };

    function makeDevs(hist, catPool, weights, rate) {
      const devs = [];
      if (!chance(rate)) return devs;
      const k = chance(.72) ? 1 : chance(.7) ? 2 : 3;
      const used = new Set();
      for (let j = 0; j < k; j++) {
        const c = wpick(catPool, weights);
        if (used.has(c)) continue; used.add(c);
        const pat = chance(.45) ? 'isolated' : chance(.5) ? 'emerging' : 'recurring';
        let f, l, n;
        if (pat === 'isolated') { f = int(0, Math.min(hist - 1, 85)); l = Math.max(0, f - int(0, 1)); n = int(1, 2); }
        else if (pat === 'emerging') { f = int(1, Math.min(13, hist - 1)); l = int(0, Math.min(2, f)); n = int(3, 14); }
        else { f = int(22, Math.max(23, Math.min(hist - 1, 160))); l = chance(.75) ? int(0, 6) : int(8, 40); n = int(8, 120); }
        if (f >= hist) f = hist - 1;
        if (l > f) l = f;
        devs.push({ c, f, l, n, p: pat });
      }
      return devs;
    }

    // --- Identidades no humanas ----------------------------------------------------------
    const identities = new Array(sc.n);
    for (let i = 0; i < sc.n; i++) {
      const provider = PROVIDERS.filter(p => scopesBy[p]).length ? pick(PROVIDERS.filter(p => scopesBy[p])) : 'AWS';
      const scope = pick(scopesBy[provider]);
      const type = wpick(typesBy[provider], typeWeights);
      const acc = scope.account;
      const accApps = appsBy[acc] || [];
      const appState = chance(.74) ? 'linked' : chance(.55) ? 'none' : 'unknown';
      const app = appState === 'linked' ? pick(accApps).id : null;
      const origin = chance(.86) ? 'own' : chance(.7) ? 'external' : 'unknown';
      const ownerState = chance(partial ? .45 : .66) ? 'assigned' : chance(.6) ? 'none' : 'unknown';
      const owner = ownerState === 'assigned' ? pick(PEOPLE) : null;
      // Edad en el inventario (días desde que CERTIK la descubrió; acotado al periodo de observación).
      const discovered = Math.min(obsDays, chance(.12) ? int(0, 30) : int(0, Math.max(0, obsDays)));
      // Cobertura de registros de actividad.
      const logs = partial ? (chance(.35) ? 'full' : chance(.55) ? 'partial' : 'none') : (chance(.8) ? 'full' : chance(.6) ? 'partial' : 'none');
      const hist = logs === 'none' ? 0 : Math.min(discovered, obsDays);
      // Actividad observada (null = sin uso observado en los registros disponibles).
      let lastSeen = null;
      if (logs !== 'none') lastSeen = chance(.16) ? null : chance(.75) ? int(0, 3) : int(4, Math.max(4, hist));
      if (lastSeen !== null && lastSeen > hist) lastSeen = hist;
      // Estado del perímetro aprendido (lo produce el motor de aprendizaje; ventana 90 días, mínimo 14 días).
      let perim;
      if (logs === 'none') perim = 'no_logs';
      else if (hist < 14 || lastSeen === null) perim = 'insufficient';
      else if (hist < 30 || (logs === 'partial' && chance(.35))) perim = 'learning';
      else perim = 'learned';
      const perimDay = perim === 'learned' ? Math.max(0, Math.min(hist, discovered) - 30) : null; // día en que quedó aprendido
      const devs = perim === 'learned' ? makeDevs(hist, devCatsNhi, devWeights, .19) : [];
      // Una desviación observada implica actividad en esa fecha: la última actividad no puede ser anterior.
      if (devs.length) lastSeen = Math.min(lastSeen === null ? Infinity : lastSeen, ...devs.map(d => d.l));
      const persistentTypes = { aws_user: 1, az_sp: .72, gcp_sa: .34, aws_role: 0, az_mi: 0, gcp_wif: 0 };
      const persist = chance(persistentTypes[type]);
      const auth = persist ? (type === 'az_sp' ? (chance(.6) ? 'secret' : 'cert') : 'key') : (type === 'az_mi' ? 'managed' : type === 'gcp_wif' ? 'federated' : 'sts');
      const credAge = persist ? (chance(.12) ? null : int(5, 900)) : null;
      const rotated = persist && credAge !== null ? (chance(.42) ? int(1, Math.min(credAge, 400)) : null) : null;
      const workloads = chance(.11) ? int(2, 9) : 1;
      const consumersAvail = logs === 'full' && provider !== 'Azure' || (provider === 'Azure' && logs === 'full' && chance(.5));
      const unknownConsumers = consumersAvail ? (chance(.06) ? int(1, 4) : 0) : null;
      const priv = chance(.17) ? 'elevated' : 'standard';
      const unusedPerms = logs === 'full' && hist >= 30 ? int(0, 95) : null; // % de permisos concedidos sin uso observado
      const sensitive = chance(.13);
      // Incrementos de permisos/alcance (cambios de configuración IAM, no actividad ejecutada).
      const permGrowth = [];
      if (chance(.1)) { const k = int(1, 3); for (let j = 0; j < k; j++) permGrowth.push({ d: int(0, Math.max(0, discovered)), k: chance(.6) ? 'perm' : 'scope' }); }
      // Gobierno.
      const certRoll = r();
      const cert = certRoll < .38 ? 'certified' : certRoll < .62 ? 'pending' : certRoll < .72 ? 'expired' : 'none';
      const certDue = cert === 'pending' ? int(1, 60) : cert === 'expired' ? -int(1, 120) : cert === 'certified' ? int(30, 330) : null;
      const justif = chance(.52) ? 'documented' : chance(.55) ? 'missing' : 'unknown';
      const riskyPending = priv === 'elevated' && chance(.45);
      // Riesgo: resultados del motor de riesgo existente (componentes y total). Este generador
      // emula su salida; el dashboard SOLO lee estos valores, no recalcula riesgo.
      const rId = Math.min(100, (persist ? 28 : 6) + (credAge > 365 && rotated === null ? 26 : credAge > 90 && rotated === null ? 14 : 0) + (workloads > 1 ? 12 : 0) + (unknownConsumers > 0 ? 22 : 0) + int(0, 14));
      const rAcc = Math.min(100, (priv === 'elevated' ? 46 : 10) + (sensitive ? 26 : 0) + (unusedPerms > 70 ? 12 : 0) + int(0, 16));
      const rBeh = devs.length ? Math.min(100, 30 + devs.length * 14 + (devs.some(d => d.p === 'recurring') ? 10 : 0) + (devs.some(d => d.c === 'cred_change' || d.c === 'exec_origin') ? 18 : 0)) : 0;
      const risk = Math.min(100, Math.round(Math.max(rId, rAcc, rBeh) * .78 + (rId + rAcc + rBeh) / 3 * .32));
      const name = nhiName(type, i, acc, app, r);
      identities[i] = {
        id: `nhi-${String(i).padStart(6, '0')}`, org, name, provider, type, account: acc, scope: scope.id, env: scope.env,
        app, appState, origin, owner, ownerState, discovered, logs, hist, lastSeen, perim, perimDay, devs,
        persist, auth, credAge, rotated, workloads, unknownConsumers, priv, unusedPerms, sensitive, permGrowth,
        cert, certDue, justif, riskyPending, rId, rAcc, rBeh, risk, agentIds: []
      };
    }

    // --- Agentes (referencian identidades de ejecución existentes) -------------------------
    const execCandidates = identities.filter(x => x.type !== 'aws_user' && x.type !== 'gcp_wif');
    const agents = [];
    const agentDevPool = ['new_invoker', 'new_tool', 'new_agent', 'new_resource', 'new_operation', 'delegation', 'exec_change', 'exec_origin', 'schedule_volume'];
    const agentDevW = { new_invoker: 1.2, new_tool: 1.3, new_agent: .8, new_resource: 1.1, new_operation: 1, delegation: .5, exec_change: .5, exec_origin: .4, schedule_volume: .6 };
    for (let i = 0; i < sc.agents && execCandidates.length; i++) {
      const primary = execCandidates[Math.floor(r() * execCandidates.length)];
      const execIds = [primary.id];
      // Identidad de ejecución compartida entre agentes (reutiliza una ya asignada).
      if (agents.length && chance(.14)) { const other = agents[Math.floor(r() * agents.length)]; execIds[0] = other.execIds[0]; }
      if (chance(.12)) { const extra = execCandidates[Math.floor(r() * execCandidates.length)]; if (!execIds.includes(extra.id)) execIds.push(extra.id); }
      const ex = identities[Number(execIds[0].slice(4))];
      const techState = chance(.7) ? 'assigned' : chance(.6) ? 'none' : 'unknown';
      const sponsorState = chance(.55) ? 'assigned' : chance(.6) ? 'none' : 'unknown';
      const pRoll = r();
      const purpose = pRoll < .46 ? 'validated' : pRoll < .74 ? 'pending' : 'undefined';
      const baseName = AGENT_NAMES[i % AGENT_NAMES.length];
      const hist = ex.hist;
      const perim = ex.logs === 'none' ? 'no_logs' : hist < 14 ? 'insufficient' : hist < 30 ? 'learning' : 'learned';
      const devs = perim === 'learned' ? makeDevs(hist, agentDevPool, agentDevW, .3) : [];
      let agentLast = ex.lastSeen;
      if (devs.length) { agentLast = Math.min(agentLast === null ? Infinity : agentLast, ...devs.map(d => d.l)); if (ex.lastSeen === null || agentLast < ex.lastSeen) ex.lastSeen = agentLast; }
      // Actividad habitual (dentro de su perímetro) no justificada por su propósito validado.
      const outPurpose = [];
      if (purpose === 'validated' && chance(.24)) {
        const k = chance(.7) ? 1 : 2;
        for (let j = 0; j < k; j++) {
          // habitual = forma parte de su comportamiento aprendido; sólo es posible con perímetro aprendido.
          const habitual = perim === 'learned' && hist >= 36 && chance(.65);
          outPurpose.push({ c: pick(['new_operation', 'new_resource', 'new_tool', 'new_service']), habitual, since: habitual ? int(35, hist) : int(0, Math.min(20, Math.max(0, hist))) });
        }
      }
      const invokers = [];
      const nInv = int(1, 3);
      for (let j = 0; j < nInv; j++) {
        const kind = pick(['person', 'person', 'app', 'workload', 'identity']);
        const iname = kind === 'person' ? pick(PEOPLE) : kind === 'app' ? pick(APPS).name : kind === 'workload' ? pick(['Lambda ingest-orders', 'AKS pod support-bot', 'Cloud Run doc-intake', 'Batch nightly-close']) : pick(execCandidates).name;
        invokers.push({ kind, name: iname, evidence: kind === 'person' && chance(.4) ? 'deduced' : 'observed' });
      }
      const tools = [];
      const nT = int(1, 4);
      for (let j = 0; j < nT; j++) { const t = pick(TOOLS); if (!tools.some(x => x.name === t.name)) tools.push({ ...t, evidence: chance(.8) ? 'observed' : 'declared' }); }
      const delegation = chance(.08) ? { mode: chance(.5) ? 'delegation' : 'impersonation', target: pick(execCandidates).name, evidence: chance(.7) ? 'observed' : 'deduced' } : { mode: 'none' };
      const attribution = ex.logs === 'none' ? 'none' : chance(.68) ? 'full' : chance(.6) ? 'partial' : 'none';
      const agent = {
        id: `agt-${String(i).padStart(5, '0')}`, org, name: `${baseName}${i >= AGENT_NAMES.length ? ' · ' + (Math.floor(i / AGENT_NAMES.length) + 1) : ''}`,
        platform: pick(AGENT_PLATFORMS[ex.provider]), provider: ex.provider, account: ex.account, scope: ex.scope, env: ex.env, app: ex.app, appState: ex.appState,
        execIds, techOwner: techState === 'assigned' ? pick(PEOPLE) : null, techState, sponsor: sponsorState === 'assigned' ? pick(PEOPLE) : null, sponsorState,
        purpose, purposeText: purpose === 'undefined' ? null : `${baseName}: operaciones acotadas a ${pick(['facturación', 'soporte', 'catálogo', 'analítica', 'operaciones de plataforma'])}.`,
        outPurpose, invokers, tools, invokedAgents: [], delegation, attribution, perim, hist, lastSeen: agentLast, logs: ex.logs, devs,
        sensitive: tools.some(t => t.sensitive) || ex.sensitive, discovered: Math.min(ex.discovered, int(0, Math.max(0, ex.discovered)))
      };
      agents.push(agent);
      execIds.forEach(id => identities[Number(id.slice(4))].agentIds.push(agent.id));
    }
    // Agentes que invocan a otros agentes (relación observada en la telemetría de la plataforma).
    agents.forEach(a => { if (agents.length > 3 && chance(.18)) { const b = agents[Math.floor(r() * agents.length)]; if (b.id !== a.id) a.invokedAgents.push({ id: b.id, name: b.name, evidence: chance(.75) ? 'observed' : 'deduced' }); } });

    // Fuentes de registros de la organización.
    const sources = scopes.length ? [
      { id: 'cloudtrail', provider: 'AWS', name: 'AWS CloudTrail (management + data events)', from: obsDays, coverage: partial ? .55 : .93 },
      { id: 'entra', provider: 'Azure', name: 'Entra ID sign-in logs (service principals)', from: Math.min(obsDays, partial ? 21 : 90), coverage: partial ? .4 : .78 },
      { id: 'azmon', provider: 'Azure', name: 'Azure Activity Log', from: obsDays, coverage: partial ? .5 : .9 },
      { id: 'gcpaudit', provider: 'GCP', name: 'Cloud Audit Logs (Admin + Data Access)', from: obsDays, coverage: partial ? .45 : .86 },
      { id: 'agentops', provider: 'Multi', name: 'Telemetría de plataformas agénticas', from: Math.min(obsDays, partial ? 14 : 60), coverage: partial ? .3 : .62 }
    ].filter(s => s.provider === 'Multi' || scopesBy[s.provider]) : [];

    return { org, scenario: scenarioKey, scenarioLabel: sc.label, demo: true, obsDays, learningWindow: 90, minHistory: 14, generatedAt: Date.now(), scopes, identities, agents, sources };
  }

  function nhiName(type, i, acc, app, r) {
    const svc = ['orders', 'billing', 'ingest', 'catalog', 'reporting', 'backup', 'deploy', 'sync', 'etl', 'notifier', 'scanner', 'gateway', 'payments', 'search', 'ml-train'];
    const s = svc[Math.floor(r() * svc.length)];
    const n = String(i % 997).padStart(3, '0');
    switch (type) {
      case 'aws_role': return `role/${acc}-${s}-exec-${n}`;
      case 'aws_user': return `user/svc-${s}-${n}`;
      case 'az_sp': return `sp-${acc}-${s}-${n}`;
      case 'az_mi': return `mi-${s}-${acc}-${n}`;
      case 'gcp_sa': return `${s}-${n}@${acc}.iam.gserviceaccount.com`;
      default: return `wif-pool/${acc}/${s}-${n}`;
    }
  }

  const api = { PROVIDERS, NHI_TYPES, SCOPE_LABEL, DEV_CATS, PRIMARY_ORDER, ENVS, PEOPLE, APPS, TOOLS, INVOKER_KINDS, SCENARIOS, generate };
  root.NhiData = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
