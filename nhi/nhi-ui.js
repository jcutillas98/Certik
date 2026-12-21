/* CERTIK · Dashboard de identidades no humanas (NHI) e identidades agénticas.
 * Vista agregada (nivel 1). Reutiliza los componentes y tokens de la consola CERTIK:
 * pageIntro, .panel, .tabbar, .engine (fondo cósmico), .drawer, cloudTag, icon, esc, toast.
 * Todas las cifras provienen de NhiApi (capa de servicio); el navegador no agrega eventos.
 */
'use strict';
ICONS.bot = '<rect x="4" y="8" width="16" height="12" rx="3"/><path d="M12 4v4M9 13h.01M15 13h.01M9 17h6"/>';
ICONS.fence = '<path d="M5 21V7l2-3 2 3v14M15 21V7l2-3 2 3v14M3 10h18M3 16h18"/>';
ICONS.minus = '<path d="M5 12h14"/>';

const NHI = { store: null, api: null, scenario: 'enterprise', loaded: null, scopeMap: new Map(), ds: null };
const NHI_ORG = 'inkube';
const NF = (() => { try { return new Intl.NumberFormat('es-ES', { useGrouping: 'always' }); } catch (e) { return null; } })();
const fmt = n => { if (n === null || n === undefined) return '—'; const v = Number(n); if (NF && NF.resolvedOptions().useGrouping === 'always') return NF.format(v); return String(Math.round(v)).replace(/\B(?=(\d{3})+(?!\d))/g, '.'); };
const pctOf = (a, b) => b ? Math.round(100 * a / b) : 0;
const nhiCtx = () => ({ org: NHI_ORG, role: session.role });
function nhiState() {
  if (!session.nhi) session.nhi = { tab: 'overview', filters: {}, period: 30, open: null, fsearch: '', stack: [], scrollY: 0 };
  return session.nhi;
}
function nhiEnsure() {
  if (NHI.loaded === NHI.scenario) return;
  const accounts = projectBase.map(p => ({ id: p.id, name: p.name, env: p.env, clouds: p.clouds }));
  NHI.store = NhiEngine.createStore();
  NHI.ds = NhiData.generate(NHI_ORG, NHI.scenario, accounts);
  NHI.store.load(NHI_ORG, NHI.ds, accounts);
  // Segunda organización del entorno de demostración: permite verificar el aislamiento multitenant.
  NHI.store.load('globex', NhiData.generate('globex', 'small', accounts), accounts);
  NHI.api = NhiEngine.createApi(NHI.store);
  NHI.scopeMap = new Map(NHI.ds.scopes.map(s => [s.id, s]));
  NHI.loaded = NHI.scenario;
  const st = nhiState();
  if (NHI.ds.obsDays < st.period) st.period = [90, 30, 7].find(p => p <= NHI.ds.obsDays) || 7;
}

// ---------- Etiquetas ----------------------------------------------------------------------
const LV = { critical: 'Crítico', high: 'Alto', medium: 'Medio', low: 'Bajo' };
const LV_COLOR = { critical: '#b8243f', high: '#ef5870', medium: '#f0ab55', low: '#19c4a6' };
const GOV_LABEL = { governed: 'Gobernada', gaps: 'Carencias confirmadas', incomplete: 'Información incompleta' };
const PERIM_LABEL = { inside: 'Dentro de su perímetro', outside: 'Con desviaciones', learning: 'Aprendizaje en curso', insufficient: 'Histórico insuficiente', no_logs: 'Sin registros de actividad' };
const ORIGIN_LABEL = { own: 'Propias', external: 'Externas (terceros)', unknown: 'Origen sin clasificar' };
const PATTERN_LABEL = { isolated: 'Aislada', emerging: 'Tendencia emergente', recurring: 'Recurrente' };
const PURPOSE_LABEL = { validated: 'Definido y validado', pending: 'Definido, pendiente de validar', undefined: 'Sin definir' };
const TYPE_COLOR = { aws_role: '#c17a00', aws_user: '#e6a63a', az_sp: '#1475c4', az_mi: '#5aa8e6', gcp_sa: '#0e8a60', gcp_wif: '#4cc296' };
const PROV_COLOR = { AWS: '#c17a00', Azure: '#1475c4', GCP: '#0e8a60' };
const ENV_COLOR = { 'Producción': '#2575f5', 'Preproducción': '#7a63f4', 'Desarrollo': '#0e9c80' };
const catLabel = c => (NhiData.DEV_CATS[c] || {}).label || c;
const catShort = c => (NhiData.DEV_CATS[c] || {}).short || c;
const appName = id => (NhiData.APPS.find(a => a.id === id) || {}).name || id;
function nhiLabel(key, v) {
  switch (key) {
    case 'account': return (getProject(v) || {}).name || v;
    case 'scope': { const s = NHI.scopeMap.get(v); return s ? `${s.nativeId}` : v; }
    case 'app': return v === '__none' ? 'Sin aplicación (confirmado)' : v === '__unknown' ? 'Aplicación desconocida' : appName(v);
    case 'type': return (NhiData.NHI_TYPES[v] || {}).label || v;
    case 'risk': return LV[v] || v;
    case 'owner': return v === '__none' ? 'Sin responsable (confirmado)' : v === '__unknown' ? 'Responsable: información no disponible' : v;
    case 'gov': return GOV_LABEL[v] || v;
    case 'perim': return PERIM_LABEL[v] || v;
    default: return v;
  }
}
const FILTERS = [['provider', 'Proveedor'], ['account', 'Cuenta cloud'], ['scope', 'Proyecto / cuenta / suscripción'], ['app', 'Aplicación'], ['env', 'Entorno'], ['type', 'Tipo de identidad'], ['risk', 'Riesgo'], ['owner', 'Responsable'], ['gov', 'Gobierno'], ['perim', 'Perímetro']];
function filterName(k, st) {
  if (k === 'scope') { const p = st.filters.provider || []; return p.length === 1 ? NhiData.SCOPE_LABEL[p[0]] : 'Proyecto / cuenta / suscripción'; }
  if (k === 'owner' && st.tab === 'agents') return 'Responsable técnico';
  if (k === 'type' && st.tab === 'agents') return 'Tipo de identidad de ejecución';
  return (FILTERS.find(f => f[0] === k) || [])[1];
}

// ---------- Indicadores: definición, criterio y evidencias ----------------------------------
// Texto mostrado en la vista de detalle: qué se cuenta, con qué criterio y de qué fuente.
const IND = {
  all: ['Identidades no humanas', 'Inventario actual de principales técnicos cloud descubiertos.', 'Inventario CERTIK (IAM de cada proveedor)'],
  agentic: ['Identidades técnicas de ejecución de agentes', 'Principales cloud usados como identidad de ejecución por al menos un agente. No duplica principales: un agente referencia identidades existentes.', 'Inventario + plataformas agénticas'],
  risk_hc: ['Riesgo alto y crítico', 'Puntuación del motor de riesgo de CERTIK ≥ 75 (crítico ≥ 90).', 'Motor de riesgo CERTIK'],
  'level:critical': ['Riesgo crítico', 'Puntuación del motor de riesgo ≥ 90.', 'Motor de riesgo CERTIK'],
  owner_none: ['Sin responsable (ausencia confirmada)', 'La fuente de gobierno registra la identidad sin responsable. No incluye identidades sin información.', 'Etiquetas cloud, CMDB y campañas'],
  owner_unknown: ['Responsable: información no disponible', 'No existe fuente que declare responsable ni su ausencia. No se considera incumplimiento.', 'Etiquetas cloud, CMDB y campañas'],
  owner_assigned: ['Con responsable asignado', 'Responsable declarado en etiquetas, CMDB o campañas.', 'Declarado'],
  evaluable: ['Con perímetro de comportamiento evaluable', 'Perímetro aprendido por el motor de comportamiento (ventana de 90 días, mínimo 14 días de histórico).', 'Motor de perímetros CERTIK'],
  deviating: ['Con desviaciones respecto a su comportamiento habitual', 'Al menos una desviación de su propio perímetro observada en el periodo. Desviación histórica ≠ operación no autorizada.', 'Motor de perímetros CERTIK'],
  unused: ['Sin uso observado en el periodo', 'Registros completos que cubren todo el periodo y ninguna actividad atribuida. Las identidades con cobertura parcial, histórico más corto que el periodo o sin registros no se incluyen.', 'Registros de actividad cloud'],
  unused_unknown: ['Uso en el periodo: no evaluable', 'Sin actividad en los registros disponibles, pero la cobertura es parcial o el histórico es más corto que el periodo: no se puede afirmar ausencia de uso.', '—'],
  started: ['Comienzan a desviarse en el periodo', 'Su primera desviación respecto a su perímetro se detectó dentro del periodo.', 'Motor de perímetros CERTIK'],
  stopped: ['Desviaciones que han dejado de observarse', 'Observadas en el periodo, sin repetición en los últimos 7 días, mientras la identidad seguía generando registros completos. La ausencia de registros no se interpreta como resolución.', 'Motor de perímetros + registros'],
  activity_unknown: ['Actividad desconocida (sin registros)', 'No hay fuentes de registros que cubran la identidad: no se puede afirmar uso ni ausencia de uso.', '—'],
  persistent: ['Con credenciales persistentes', 'Claves de acceso, secretos o certificados de larga duración (no temporales ni gestionados).', 'Inventario IAM'],
  old_creds: ['Credenciales antiguas sin rotación observada', 'Credencial persistente con más de 90 días y sin rotación observada en el histórico disponible.', 'Inventario IAM + histórico de cambios'],
  cred_age_unknown: ['Antigüedad de credencial desconocida', 'El proveedor no expone fecha de creación de la credencial.', '—'],
  shared: ['Compartidas por varias cargas de trabajo', 'La misma identidad se usa desde más de una carga de trabajo distinta.', 'Registros de actividad (origen de ejecución)'],
  unknown_consumers: ['Consumidores de credenciales desconocidos', 'Uso de la credencial desde orígenes no asociados a cargas de trabajo inventariadas.', 'CloudTrail sourceIP/userAgent, Audit Logs callerIp, sign-in logs'],
  consumers_unavailable: ['Consumidores de credenciales: no evaluable', 'Faltan registros con origen de la llamada (IP / agente de usuario) para esta identidad.', '—'],
  elevated: ['Con privilegios elevados', 'Roles administrativos o con capacidad de modificar IAM, según la clasificación de permisos de CERTIK.', 'Análisis CIEM'],
  unused_perms: ['Accesos aparentemente sin uso', '≥ 60 % de los permisos concedidos sin uso observado en 30+ días de registros completos.', 'CIEM + registros de actividad'],
  unused_perms_unknown: ['Uso de permisos: no evaluable', 'Sin registros completos de 30+ días (Data Access) para estimar uso de permisos.', '—'],
  risky_auth: ['Mecanismo de autenticación de riesgo', 'Criterio CERTIK: clave de acceso o secreto estático (no certificado, federado, gestionado ni temporal).', 'Inventario IAM'],
  sensitive: ['Acceso a secretos o recursos sensibles', 'Permiso efectivo sobre almacenes de secretos o recursos clasificados como sensibles.', 'CIEM + clasificación de datos'],
  app_none: ['Sin aplicación de negocio (confirmado)', 'Registrada explícitamente sin aplicación asociada.', 'CMDB'],
  app_unknown: ['Aplicación de negocio desconocida', 'No hay información que la vincule o desvincule de una aplicación.', '—'],
  cert_pending: ['Pendientes de certificación', 'Incluidas en una campaña de certificación abierta, sin decisión.', 'Campañas CERTIK'],
  cert_expired: ['Certificación vencida', 'Su última certificación superó el vencimiento definido en la campaña.', 'Campañas CERTIK'],
  cert_none: ['Sin certificación definida', 'Nunca incluidas en una campaña con vencimiento: no se puede calcular vencimiento.', 'Campañas CERTIK'],
  risky_pending: ['Permisos de riesgo pendientes de revisión', 'Privilegio elevado con revisión pendiente.', 'CIEM + campañas'],
  justif_missing: ['Sin justificación de uso documentada', 'La ficha de gobierno exige justificación y no está informada.', 'Gobierno CERTIK'],
  justif_unknown: ['Justificación: información no disponible', 'No se ha solicitado ni registrado justificación.', '—'],
  hist_sufficient: ['Con histórico suficiente', 'Al menos 14 días de registros atribuibles.', 'Registros de actividad'],
  unattributable: ['Sin actividad atribuible', 'Sin registros que permitan atribuir actividad a la identidad.', '—'],
  logs_partial: ['Cobertura parcial de registros', 'Sólo parte de sus servicios o eventos están cubiertos por las fuentes conectadas.', 'Fuentes conectadas'],
  new_period: ['Nuevas en el periodo', 'Descubiertas por CERTIK dentro del periodo seleccionado (excluye el inventario inicial).', 'Inventario CERTIK'],
  perm_growth: ['Incrementos de permisos o alcance', 'Cambios de configuración IAM que amplían permisos o ámbito en el periodo (no es actividad ejecutada).', 'Histórico de cambios IAM'],
  // Agentes
  active: ['Agentes activos', 'Agentes con actividad observada en el periodo.', 'Telemetría de plataformas agénticas + registros cloud'],
  tech_none: ['Agentes sin responsable técnico', 'Ausencia de responsable técnico confirmada en el registro del agente.', 'Registro de agentes'],
  tech_unknown: ['Responsable técnico: información no disponible', 'La plataforma no expone responsable técnico.', '—'],
  sponsor_none: ['Agentes sin responsable funcional (sponsor)', 'Ausencia de sponsor confirmada.', 'Registro de agentes'],
  sponsor_unknown: ['Sponsor: información no disponible', 'No existe información sobre el sponsor.', '—'],
  'purpose:validated': ['Propósito definido y validado', 'Propósito declarado y validado por su sponsor.', 'Declarado y validado'],
  'purpose:pending': ['Propósito pendiente de validación', 'Propósito declarado sin validar.', 'Declarado'],
  'purpose:undefined': ['Agentes sin propósito definido', 'Sin propósito declarado: no se puede contrastar su actividad.', '—'],
  out_purpose: ['Actividad fuera de su propósito validado', 'Actividad observada no justificada por el propósito validado (habitual o nueva).', 'Telemetría + propósito validado'],
  out_purpose_habitual: ['Habitual, pero no justificado por su propósito', 'Forma parte de su comportamiento aprendido (dentro de la valla) y no está cubierto por el propósito validado.', 'Perímetro + propósito validado'],
  out_purpose_new: ['Nueva actividad fuera de su propósito', 'Actividad reciente fuera del propósito validado.', 'Telemetría + propósito validado'],
  shared_exec: ['Agentes con identidad de ejecución compartida', 'Su identidad de ejecución la usan otros agentes u otras cargas de trabajo.', 'Inventario + registros'],
  attribution_low: ['Atribución insuficiente de su actividad', 'Atribución parcial o nula: no siempre se distingue la actividad del agente de la de su identidad de ejecución.', 'Telemetría de plataformas agénticas'],
  delegation: ['Delegación o suplantación de identidades', 'El agente actúa en nombre de otra identidad (delegación) o asume otra identidad (suplantación).', 'Telemetría + registros cloud'],
  external: ['Con integraciones externas', 'Usa herramientas o APIs de terceros.', 'Registro de herramientas'],
  invokes_agents: ['Agentes que invocan a otros agentes', 'Relaciones agente → agente observadas o deducidas.', 'Telemetría de plataformas agénticas']
};
function indTitle(key, scope) { try { return indTitleRaw(key, scope); } catch (e) { return String(key); } }
function indTitleRaw(key, scope) {
  const parts = String(key).split('&');
  return parts.map(k => { const [a, ...rest] = k.split(':'); const v = decodeURIComponent(rest.join(':')); if (IND[k]) return IND[k][0];
    if (a === 'catpattern') { const [c, p] = v.split(':'); return `${catLabel(c)} · ${PATTERN_LABEL[p].toLowerCase()}`; }
    switch (a) {
      case 'perim': return PERIM_LABEL[v]; case 'primary': return `Motivo principal: ${catLabel(v)}`; case 'cat': return catLabel(v);
      case 'inside_type': return `Dentro de su perímetro · ${nhiLabel('type', v)}`; case 'pattern': return `Desviaciones: ${PATTERN_LABEL[v].toLowerCase()}`;
      case 'type': return nhiLabel('type', v); case 'level': return `Riesgo ${LV[v].toLowerCase()}`; case 'provider': return v; case 'env': return v; case 'origin': return ORIGIN_LABEL[v];
      case 'account': return nhiLabel('account', v); case 'app': return appName(v); case 'scope': return nhiLabel('scope', v); case 'gov': return GOV_LABEL[v];
      case 'purpose': return PURPOSE_LABEL[v]; case 'tech': return `Responsable técnico: ${({ assigned: 'asignado', none: 'sin asignar', unknown: 'sin información' })[v]}`;
      case 'sponsor': return `Sponsor: ${({ assigned: 'asignado', none: 'sin asignar', unknown: 'sin información' })[v]}`;
      case 'inside_purpose': return 'Habitual no justificado por su propósito (dentro de la valla)';
      case 'invoker_kind': return `Invocados por ${NhiData.INVOKER_KINDS[v].toLowerCase()}`; case 'tool': return `Usan ${v}`; case 'platform': return v;
      case 'attribution': return `Atribución ${({ full: 'completa', partial: 'parcial', none: 'nula' })[v]}`;
      default: return k; } }).join(' · ');
}

// ---------- Componentes base ----------------------------------------------------------------
const lvl = l => `<span class="lvl ${l}"><i></i>${LV[l]}</span>`;
function deltaHtml(k, invert) {
  if (!k || k.prev === null || k.prev === undefined) return '';
  const d = k.count - k.prev;
  if (d === 0) return `<span class="delta flat">= sin cambios vs periodo anterior</span>`;
  const worse = invert ? d < 0 : d > 0;
  return `<span class="delta ${worse ? 'up' : 'down'}">${d > 0 ? '▲ +' : '▼ '}${fmt(d)} vs periodo anterior</span>`;
}
function kpiStrip(items) {
  return `<section class="panel nhi-kpis" aria-label="Indicadores principales">${items.map(k => `<button class="nhi-kpi" data-action="nhi-drill" data-id="${esc(k.drill)}" data-scope="${k.scope}"><div class="k-label">${icon(k.icon, 'tiny')}${esc(k.label)}</div><div class="k-val">${k.na ? '<span style="font-size:17px;color:#8a99b0;letter-spacing:-.01em">No evaluable</span>' : fmt(k.value)}</div><div class="k-sub">${k.sub || ''}</div>${k.delta ? `<div>${k.delta}</div>` : ''}<div class="k-scope">${k.when}</div></button>`).join('')}</section>`;
}
function legendRows(rows, total, scope) {
  return `<div class="legend-rows">${rows.map(r => `<button class="lrow" data-action="nhi-drill" data-id="${esc(r.drill)}" data-scope="${scope}" ${r.tip ? `data-tip="${esc(r.tip)}"` : ''}><span class="sw" style="background:${r.color}"></span><span class="nm">${esc(r.label)}</span><span class="v">${fmt(r.count)}<small>${pctOf(r.count, total)}%</small></span></button>`).join('')}</div>`;
}
function stackBar(rows, total, scope, label) {
  if (!total) return `<div class="stackbar" style="background:#eef2f8" aria-label="${esc(label)} sin datos"></div>`;
  return `<div class="stackbar" role="group" aria-label="${esc(label)}">${rows.filter(r => r.count > 0).map(r => r.drill ? `<button style="flex:${r.count};background:${r.color}" data-action="nhi-drill" data-id="${esc(r.drill)}" data-scope="${scope}" data-tip="${esc(`<b>${esc(r.label)}</b><br>${fmt(r.count)} · ${pctOf(r.count, total)}%`)}" aria-label="${esc(r.label)}: ${r.count}"></button>` : `<span style="flex:${r.count};background:${r.color}" data-tip="${esc(`<b>${esc(r.label)}</b><br>${fmt(r.count)} · ${pctOf(r.count, total)}%`)}"></span>`).join('')}</div>`;
}
function indRow(r, total, scope) {
  if (r.na) return `<div class="ind na" data-tip="${esc('Datos necesarios: ' + r.na)}"><div class="t">${esc(r.label)}<small>Información no disponible · ${esc(r.na)}</small></div><div></div><div class="n">No disp.</div><span></span></div>`;
  return `<button class="ind" data-action="nhi-drill" data-id="${esc(r.drill)}" data-scope="${scope}"><div class="t">${esc(r.label)}${r.sub ? `<small>${r.sub}</small>` : ''}</div><div class="bar"><b style="width:${Math.max(r.count ? 2 : 0, pctOf(r.count, total))}%;background:${r.color || '#4f7fd9'}"></b></div><div class="n">${fmt(r.count)}<small>${pctOf(r.count, total)}%</small></div>${icon('chevron', 'tiny')}</button>`;
}

// ---------- Página -----------------------------------------------------------------------------
function nhiPage() {
  nhiEnsure();
  const st = nhiState();
  const scope = st.tab === 'agents' ? 'agents' : 'nhi';
  let s, other;
  try {
    s = NHI.api.summary(nhiCtx(), { scope, filters: st.filters, period: st.period });
    other = NHI.api.summary(nhiCtx(), { scope: scope === 'agents' ? 'nhi' : 'agents', filters: st.filters, period: st.period });
  } catch (e) {
    return `${pageIntro('NON-HUMAN IDENTITY POSTURE', 'Identidades no humanas', '')}<div class="panel empty">${icon('lock', 'xl')}<h3 style="margin-top:10px">Acceso no autorizado</h3><p>${esc(e.message)}</p></div>`;
  }
  const scen = Object.entries(NhiData.SCENARIOS).map(([k, v]) => `<option value="${k}" ${k === NHI.scenario ? 'selected' : ''}>${esc(v.label)}</option>`).join('');
  const intro = pageIntro('NON-HUMAN IDENTITY POSTURE', 'Identidades no humanas',
    'Inventario, gobierno, exposición y comportamiento de cuentas de servicio, roles, service principals, workload identities y agentes.',
    `<label class="nhi-demo" title="Conjuntos de datos ficticios del entorno de demostración. No son datos reales de ningún cliente.">${icon('zap', 'tiny')} DATOS DE DEMOSTRACIÓN <select data-nhi-input="scenario" aria-label="Escenario de demostración">${scen}</select></label>`);
  const tabs = `<div class="tabbar nhi-tabs" role="tablist"><button role="tab" class="${scope === 'nhi' ? 'active' : ''}" data-action="nhi-tab" data-id="overview">Visión general NHI<span class="tag-count">${fmt(scope === 'nhi' ? s.total : other.total)}</span></button><button role="tab" class="${scope === 'agents' ? 'active' : ''}" data-action="nhi-tab" data-id="agents">Identidades agénticas<span class="tag-count">${fmt(scope === 'agents' ? s.total : other.total)}</span></button></div>`;
  const empty = s.orgTotal === 0;
  const body = empty ? emptyOrg(scope) : s.total === 0 ? noResults() : scope === 'agents' ? agentsBody(s, other) : nhiBody(s, other);
  return `${intro}${tabs}${filterBar(st, scope, s)}${body}<div class="screen-foot space"><span>CERTIK · Dashboard NHI · ${esc(s.scenarioLabel)} · datos de demostración claramente ficticios</span><span>Organización activa: inKube Solutions</span></div>`;
}
function emptyOrg(scope) {
  return `<div class="panel empty"><div class="mini-iconbox" style="margin:0 auto 12px">${icon('cloud')}</div><h3>Aún no hay ${scope === 'agents' ? 'agentes' : 'identidades no humanas'} en esta organización</h3><p style="max-width:520px;margin:6px auto 0">Conecta al menos una cuenta cloud y sus fuentes de registros para descubrir principales técnicos. Mientras no existan datos, CERTIK no muestra estados favorables ni desfavorables.</p></div>`;
}
function noResults() {
  return `<div class="panel empty"><h3>Ningún elemento cumple los filtros activos</h3><p style="margin:6px 0 14px">Los indicadores muestran 0 porque el conjunto filtrado está vacío, no porque no existan riesgos.</p><button class="btn outline sm" data-action="nhi-freset">${icon('refresh', 'sm')} Restaurar vista general</button></div>`;
}

// ---------- Filtros globales ---------------------------------------------------------------
function filterBar(st, scope, s) {
  const f = st.filters;
  const btns = FILTERS.map(([k]) => {
    const n = (f[k] || []).length;
    return `<span style="position:relative"><button class="nhi-fbtn ${n ? 'on' : ''}" data-action="nhi-fopen" data-id="${k}" aria-expanded="${st.open === k}">${esc(filterName(k, st))}${n ? `<b>${n}</b>` : ''}${icon('chevdown', 'tiny')}</button>${st.open === k ? filterPop(st, scope, k) : ''}</span>`;
  }).join('');
  const per = NhiEngine.createApi ? [7, 30, 90].map(p => `<button class="${st.period === p ? 'on' : ''}" data-action="nhi-period" data-id="${p}" ${NHI.ds.obsDays < p ? 'disabled title="Sin histórico suficiente para este periodo"' : ''}>${p} d</button>`).join('') : '';
  const chips = Object.entries(f).flatMap(([k, vals]) => (vals || []).map(v => `<span class="nhi-chip">${esc(filterName(k, st))}: ${esc(nhiLabel(k, v))}<button data-action="nhi-fremove" data-field="${k}" data-id="${esc(v)}" aria-label="Quitar filtro">${icon('x', 'tiny')}</button></span>`));
  return `<div class="nhi-filters"><span class="lbl">${icon('filter', 'tiny')} Filtros</span>${btns}<span class="nhi-period" role="group" aria-label="Periodo de actividad"><span class="lbl" style="padding:6px 4px 0 8px">Periodo</span>${per}</span></div>
  <div class="nhi-chips">${chips.join('')}${chips.length ? `<button class="btn flat sm" data-action="nhi-freset">${icon('refresh', 'sm')} Restaurar vista general</button>` : ''}
  <span class="nhi-context" style="margin-left:auto"><span>Periodo de actividad: <b>últimos ${st.period} días</b></span><span>Aprendizaje de perímetros: <b>ventana de ${s.learningWindow} días</b> (independiente del periodo)</span><span>Histórico observado: <b>${s.obsDays} días</b></span></span></div>`;
}
function filterPop(st, scope, k) {
  let opts = [];
  try { opts = NHI.api.facets(nhiCtx(), { scope, filters: st.filters, period: st.period })[k] || []; } catch (e) { opts = []; }
  const q = st.fsearch.trim().toLowerCase();
  const sel = new Set(st.filters[k] || []);
  const shown = opts.filter(o => !q || o.label.toLowerCase().includes(q) || (o.hint || '').toLowerCase().includes(q));
  const many = opts.length > 8;
  const countNote = scope === 'agents' ? 'agentes' : 'identidades';
  return `<div class="nhi-pop" role="dialog" aria-label="Filtro ${esc(filterName(k, st))}">
    ${many ? `<div class="searchbox" style="max-width:none">${icon('search', 'sm')}<input id="nhi-fsearch" class="input" data-nhi-input="fsearch" placeholder="Buscar entre ${fmt(opts.length)} valores" value="${esc(st.fsearch)}" autocomplete="off"></div>` : ''}
    <div class="nhi-opts">${shown.slice(0, 80).map(o => `<button class="nhi-opt ${sel.has(String(o.value)) ? 'on' : ''}" data-action="nhi-fopt" data-field="${k}" data-id="${esc(o.value)}"><span class="box">${sel.has(String(o.value)) ? icon('check', 'tiny') : ''}</span><span>${esc(o.label)}${o.hint ? `<small>${esc(o.hint)}</small>` : ''}</span><span class="cnt">${fmt(o.count)}</span></button>`).join('') || '<div class="small muted" style="padding:8px">Sin valores disponibles con los filtros actuales.</div>'}
    ${shown.length > 80 ? `<div class="small muted" style="padding:6px">${fmt(shown.length - 80)} valores más: refina la búsqueda.</div>` : ''}</div>
    <div class="space" style="margin-top:8px;border-top:1px solid #eef2f8;padding-top:8px"><span class="micro muted">Recuento de ${countNote} con el resto de filtros</span>${sel.size ? `<button class="btn flat sm" data-action="nhi-fclear" data-id="${k}">Limpiar</button>` : ''}</div></div>`;
}

// ---------- Visión general NHI -------------------------------------------------------------
function nhiBody(s, ag) {
  const K = s.kpi, P = s.period;
  const head = kpiStrip([
    { label: 'Identidades no humanas', icon: 'boxes', value: K.all.count, sub: `${s.total !== s.orgTotal ? `de <b>${fmt(s.orgTotal)}</b> en la organización · ` : ''}<b>${fmt(K.new_period.count)}</b> descubiertas en ${P} días${K.new_period.prev !== null ? ` (${fmt(K.new_period.prev)} en el anterior)` : ''}`, when: 'Inventario actual', drill: 'all', scope: 'nhi' },
    { label: 'Identidades agénticas', icon: 'bot', value: K.agentic.count, sub: `identidades de ejecución de <b>${fmt(ag.total)}</b> agentes`, when: 'Inventario actual', drill: 'agentic', scope: 'nhi' },
    { label: 'Riesgo alto y crítico', icon: 'shield', value: K.risk_hc.count, sub: `<b>${fmt(K['level:critical'].count)}</b> críticas · ${pctOf(K.risk_hc.count, s.total)}% del total`, when: 'Inventario actual', drill: 'risk_hc', scope: 'nhi' },
    { label: 'Sin responsable', icon: 'user', value: K.owner_none.count, sub: `ausencia confirmada · <b>${fmt(K.owner_unknown.count)}</b> sin información`, when: 'Inventario actual', drill: 'owner_none', scope: 'nhi' },
    { label: 'Con desviaciones', icon: 'activity', value: K.deviating.count, na: !K.evaluable.count, sub: K.evaluable.count ? `de <b>${fmt(K.evaluable.count)}</b> con perímetro evaluable` : 'ninguna identidad tiene aún perímetro aprendido', delta: !K.evaluable.count ? '' : deltaHtml(K.deviating) || (s.priorAvailable ? '' : '<span class="delta flat">Sin histórico comparable</span>'), when: `Últimos ${P} días`, drill: 'deviating', scope: 'nhi' }
  ]);
  return `${head}${distModule(s)}${obsModule(s, 'nhi')}${evolutionModule(s, 'nhi')}
  <div class="nhi-grid c2">${exposureModule(s)}${governanceModule(s)}</div>${coverageModule(s, 'nhi')}`;
}

function distModule(s) {
  const D = s.dist, T = s.total;
  const types = D.type.map(t => ({ label: nhiLabel('type', t.key), count: t.count, color: TYPE_COLOR[t.key], drill: `type:${t.key}`, tip: `${t.provider} · ${nhiLabel('type', t.key)}` }));
  const prov = D.provider.sort((a, b) => b.count - a.count).map(p => ({ label: clouds[p.key].name, count: p.count, color: PROV_COLOR[p.key], drill: `provider:${p.key}` }));
  const env = NhiData.ENVS.map(e => ({ label: e, count: (D.env.find(x => x.key === e) || { count: 0 }).count, color: ENV_COLOR[e], drill: `env:${e}` }));
  const org = D.origin.map(o => ({ label: ORIGIN_LABEL[o.key], count: o.count, color: o.key === 'own' ? '#2575f5' : o.key === 'external' ? '#c26a1a' : '#c7d0de', drill: `origin:${o.key}` }));
  return `<section class="panel nhi-mod" style="margin-bottom:16px"><div class="space top-align"><div><h3>Distribución del inventario</h3><p class="sub">Cada identidad se cuenta una sola vez en cada dimensión: los totales suman ${fmt(T)}. Pulsa cualquier valor para ver el listado.</p></div></div>
  <div class="nhi-dist">
    <div><div class="eyebrow" style="margin-bottom:7px">Tipología nativa</div>${stackBar(types, T, 'nhi', 'Tipología')}${legendRows(types, T, 'nhi')}</div>
    <div><div class="eyebrow" style="margin-bottom:7px">Proveedor cloud</div>${stackBar(prov, T, 'nhi', 'Proveedor')}${legendRows(prov, T, 'nhi')}</div>
    <div><div class="eyebrow" style="margin-bottom:7px">Entorno</div>${stackBar(env, T, 'nhi', 'Entorno')}${legendRows(env, T, 'nhi')}</div>
    <div><div class="eyebrow" style="margin-bottom:7px">Propiedad</div>${stackBar(org, T, 'nhi', 'Origen')}${legendRows(org, T, 'nhi')}
      <div class="nhi-note" style="border-top:1px solid #eef2f8;padding-top:9px"><b>Dimensión superpuesta · agénticas.</b> <button class="linkish" style="border:0;background:none;padding:0;font-size:11px" data-action="nhi-drill" data-id="agentic" data-scope="nhi">${fmt(D.agentic.exec)} identidades</button> son identidad de ejecución de algún agente. Ya están incluidas en la tipología: no se suman al total.</div></div>
  </div></section>`;
}

// ---------- Observatorio de comportamiento (valla cósmica) --------------------------------
const SIDE = { cred_change: 'left', exec_origin: 'left', delegation: 'left', exec_change: 'left', new_invoker: 'top', new_relation: 'top', new_agent: 'top', new_tool: 'top', new_project: 'right', new_service: 'right', new_operation: 'right', new_resource: 'right', schedule_volume: 'right' };
function obsModel(s, scope) {
  const O = s.observatory;
  const inside = scope === 'agents'
    ? [{ key: 'inside', label: 'Agentes en su perímetro', count: O.states.inside, drill: 'perim:inside' }]
    : O.insideByType.slice(0, 6).map(t => ({ key: t.key, label: NhiData.NHI_TYPES[t.key].short, count: t.count, drill: `inside_type:${t.key}` }));
  const cats = O.cats.filter(c => c.primary > 0).sort((a, b) => b.primary - a.primary);
  const visible = cats.slice(0, 10);
  const outside = visible.map(c => {
    const hc = c.primary ? (c.levels.critical + c.levels.high) / c.primary : 0;
    const tot = c.mix.isolated + c.mix.emerging + c.mix.recurring || 1;
    const pattern = c.mix.recurring / tot >= .45 ? 'recurring' : c.mix.emerging / tot >= .45 ? 'emerging' : 'isolated';
    return { key: c.cat, label: catShort(c.cat), count: c.primary, any: c.identities, patterns: c.patterns, events: c.events, mix: c.mix, hc, pattern, side: SIDE[c.cat] || 'right', drill: `primary:${c.cat}` };
  });
  const noteval = [['learning', 'Aprendizaje en curso'], ['insufficient', 'Histórico insuficiente'], ['no_logs', 'Sin registros']].map(([k, l]) => ({ key: k, label: l, count: O.states[k], drill: `perim:${k}` }));
  const purpose = scope === 'agents' && O.purpose ? { count: O.purpose.inside, drill: 'inside_purpose', total: O.purpose.inside + O.purpose.outside + O.purpose.notEvaluable } : null;
  return { inside, outside, noteval, purpose, hidden: cats.length - visible.length };
}
const outColor = hc => hc >= .5 ? '#ef5870' : hc >= .2 ? '#f3935a' : '#f2c063';
function nodeSize(c, max, min = 11, span = 20) { return max ? min + span * Math.sqrt(c / max) : min; }
function fenceSvg(m, opt = {}) {
  const W = 760, H = opt.single ? 340 : 490, cx = 380, cy = opt.single ? 172 : 214, rx = opt.single ? 172 : 196, ry = opt.single ? 92 : 106;
  const muted = !!opt.muted;
  let g = '';
  // Fondo: órbitas suaves (mismo lenguaje que la cabecera del dashboard general).
  g += `<ellipse cx="${cx}" cy="${cy}" rx="${rx + 120}" ry="${ry + 80}" fill="none" stroke="#6ea4ff" stroke-opacity=".08" stroke-width="1" class="soft-orbit"/>`;
  g += `<ellipse cx="${cx}" cy="${cy}" rx="${rx * .62}" ry="${ry * .62}" fill="#2fd3b1" fill-opacity=".045"/>`;
  g += `<ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}" fill="#3988ff" fill-opacity=".07"/>`;
  // Valla: dos travesaños y postes verticales.
  const fc = muted ? '#8ea0bd' : '#7cd8ff';
  g += `<g opacity="${muted ? .45 : 1}" filter="url(#fglow)"><ellipse cx="${cx}" cy="${cy - 5}" rx="${rx}" ry="${ry}" fill="none" stroke="${fc}" stroke-opacity=".55" stroke-width="1.6" ${muted ? 'stroke-dasharray="5 6"' : ''}/><ellipse cx="${cx}" cy="${cy + 4}" rx="${rx}" ry="${ry}" fill="none" stroke="${fc}" stroke-opacity=".3" stroke-width="1.2"/>`;
  const posts = opt.single ? 30 : 38;
  for (let i = 0; i < posts; i++) { const a = i / posts * Math.PI * 2; const x = cx + rx * Math.cos(a), y = cy + ry * Math.sin(a); g += `<line x1="${x.toFixed(1)}" y1="${(y - 11).toFixed(1)}" x2="${x.toFixed(1)}" y2="${(y + 8).toFixed(1)}" stroke="${fc}" stroke-opacity="${(.45 + .4 * (Math.sin(a) + 1) / 2).toFixed(2)}" stroke-width="3" stroke-linecap="round"/>`; }
  g += `</g>`;
  const node = (n, x, y, r, kind) => {
    const fill = kind === 'in' ? '#2fd3b1' : kind === 'violet' ? '#9b87ff' : kind === 'unk' ? 'none' : outColor(n.hc || 0);
    const stroke = kind === 'unk' ? '#8ea0bd' : kind === 'violet' ? '#c9bdff' : 'none';
    const ring = kind === 'out' && n.pattern === 'recurring' ? `<circle cx="${x}" cy="${y}" r="${r + 5}" fill="none" stroke="${fill}" stroke-opacity=".9" stroke-width="1.6"/>` : kind === 'out' && n.pattern === 'emerging' ? `<circle cx="${x}" cy="${y}" r="${r + 5}" fill="none" stroke="${fill}" stroke-opacity=".9" stroke-width="1.6" stroke-dasharray="3 3"/>` : kind === 'violet' ? `<circle cx="${x}" cy="${y}" r="${r + 5}" fill="none" stroke="#9b87ff" stroke-opacity=".8" stroke-width="1.4" stroke-dasharray="2 3"/>` : '';
    const lblY = y + r + 15;
    const tip = n.tip || `<b>${esc(n.label)}</b><br>${fmt(n.count)} ${opt.unit || 'identidades'}`;
    const interactive = n.drill && !opt.static;
    return `<g class="obs-node ${interactive ? '' : 'static'} ${opt.sel === n.drill ? 'sel' : ''}" ${interactive ? `data-action="${opt.action || 'nhi-drill'}" data-id="${esc(n.drill)}" data-scope="${opt.scope || 'nhi'}" tabindex="0" role="button" aria-label="${esc(n.label)}: ${n.count === undefined ? '' : n.count}"` : ''} data-tip="${esc(tip)}">
      <circle class="halo" cx="${x}" cy="${y}" r="${r + 9}" fill="${kind === 'unk' ? '#8ea0bd' : fill}" opacity=".18"/>${ring}
      <circle class="core" cx="${x}" cy="${y}" r="${r}" fill="${fill}" fill-opacity="${kind === 'unk' ? 0 : .9}" stroke="${stroke}" stroke-width="${kind === 'unk' ? 1.6 : 1.2}" ${kind === 'unk' ? 'stroke-dasharray="3 3"' : ''}/>
      ${n.count !== undefined && n.count !== null ? `<text x="${x}" y="${y + 3.6}" text-anchor="middle" font-size="${r > 17 ? 11 : 9.5}" font-weight="800" fill="${kind === 'unk' ? '#cfdcf0' : '#071b45'}">${n.count >= 10000 ? Math.round(n.count / 1000) + 'k' : fmt(n.count)}</text>` : ''}
      <text x="${x}" y="${lblY}" text-anchor="middle" font-size="10" font-weight="700" fill="${kind === 'unk' ? '#a9b9d2' : '#d6e6fb'}">${esc(n.label)}</text></g>`;
  };
  // Interior: grupos dentro de su perímetro.
  const inMax = Math.max(1, ...m.inside.map(n => n.count || 0));
  const ins = m.inside, k = ins.length;
  ins.forEach((n, i) => {
    let x = cx, y = cy - 6;
    if (k > 1) { // Rejilla de hasta 2 filas x 3 columnas: etiquetas legibles sin solapes.
      const cols = Math.min(3, Math.ceil(k / (k > 3 ? 2 : 1))), row = Math.floor(i / cols), col = i % cols, inRow = Math.min(cols, k - row * cols);
      x = cx + (col - (inRow - 1) / 2) * (rx * .58); y = k > cols ? cy - 34 + row * 62 : cy - 8; }
    g += node(n, +x.toFixed(1), +y.toFixed(1), opt.single ? 12 : k === 1 ? 24 : nodeSize(n.count, inMax, 11, 11), 'in');
  });
  if (m.purpose && (m.purpose.count || opt.single)) g += node({ label: opt.single ? 'Habitual sin propósito' : 'Habitual sin propósito', count: opt.single ? undefined : m.purpose.count, drill: m.purpose.drill, tip: m.purpose.tip || `<b>Habitual, no justificado por su propósito</b><br>${fmt(m.purpose.count)} agentes dentro de su valla histórica cuya actividad habitual no cubre el propósito validado.` }, cx + rx * .62, cy + ry * .5, 12, 'violet');
  // Exterior: desviaciones agrupadas por motivo principal.
  const outMax = Math.max(1, ...m.outside.map(n => n.count || 0));
  const bySide = { left: [], top: [], right: [] };
  m.outside.forEach(n => (bySide[n.side] || bySide.right).push(n));
  // Equilibrio visual: si un lado se satura, desplaza nodos al lado con menos carga.
  const capOf = { left: 3, right: 3, top: 5 };
  ['right', 'left', 'top'].forEach(sd => { while (bySide[sd].length > capOf[sd]) { const tgt = ['top', 'left', 'right'].filter(o => o !== sd && bySide[o].length < capOf[o]).sort((a, b) => bySide[a].length - bySide[b].length)[0]; if (!tgt) break; bySide[tgt].push(bySide[sd].pop()); } });
  const place = (arr, side) => arr.forEach((n, i) => {
    // Los grupos se reparten sobre un arco exterior, a distancia constante de la valla.
    const t = (i + 1) / (arr.length + 1);
    const RX = rx + (opt.single ? 105 : 128), RY = ry + (opt.single ? 62 : 84);
    const range = { left: [226, 134], right: [-46, 46], top: [222, 318] }[side];
    const a = (range[0] + t * (range[1] - range[0])) * Math.PI / 180;
    const x = cx + RX * Math.cos(a), y = cy + RY * Math.sin(a) + (side === 'top' ? 6 : 0);
    const r = opt.single ? 12 : nodeSize(n.count, outMax, 10, 13);
    // Conexión con el punto de la valla más próximo.
    const ang = Math.atan2((y - cy) / ry, (x - cx) / rx);
    const fx = cx + rx * Math.cos(ang), fy = cy + ry * Math.sin(ang);
    g += `<line x1="${fx.toFixed(1)}" y1="${fy.toFixed(1)}" x2="${x.toFixed(1)}" y2="${y.toFixed(1)}" stroke="${outColor(n.hc || 0)}" stroke-opacity=".55" stroke-width="1.4" class="signal"/>`;
    g += node({ ...n, side }, +x.toFixed(1), +y.toFixed(1), r, n.violet ? 'violet' : 'out');
  });
  place(bySide.left, 'left'); place(bySide.right, 'right'); place(bySide.top, 'top');
  if (!opt.single) {
    // Zona independiente: sin perímetro evaluable (ni normal ni anómalo).
    const by = H - 40;
    g += `<line x1="70" y1="${by - 34}" x2="${W - 70}" y2="${by - 34}" stroke="#8ea0bd" stroke-opacity=".35" stroke-dasharray="4 6"/>`;
    g += `<text x="74" y="${by - 41}" font-size="9" letter-spacing="1.6" font-weight="800" fill="#8ea0bd">SIN PERÍMETRO EVALUABLE · NI NORMAL NI ANÓMALO</text>`;
    const nMax = Math.max(1, ...m.noteval.map(n => n.count));
    m.noteval.forEach((n, i) => { g += node(n, 250 + i * 130, by - 2, nodeSize(n.count, nMax, 9, 9), 'unk'); });
    if (m.hidden > 0) g += `<text x="${W - 74}" y="${by - 41}" text-anchor="end" font-size="9.5" font-weight="700" fill="#a9c3e6">+${m.hidden} categorías en el listado lateral</text>`;
  }
  if (opt.single && !opt.center) g += `<text x="${cx}" y="${cy - ry + 26}" text-anchor="middle" font-size="8.5" letter-spacing="1.6" font-weight="800" fill="#7fa9d8">COMPORTAMIENTO HABITUAL APRENDIDO</text>`;
  if (opt.center) g += `<text x="${cx}" y="${cy + 2}" text-anchor="middle" font-size="12" font-weight="700" fill="#cfdcf0">${esc(opt.center)}</text>`;
  return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(opt.aria || 'Valla de comportamiento')}"><defs><filter id="fglow" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="1.6" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter></defs>${g}</svg>`;
}
function obsModule(s, scope) {
  const O = s.observatory, m = obsModel(s, scope), isA = scope === 'agents';
  const unit = isA ? 'agentes' : 'identidades';
  if (!s.total) return '';
  const cats = O.cats.filter(c => c.primary > 0).sort((a, b) => b.primary - a.primary);
  const notEval = O.states.learning + O.states.insufficient + O.states.no_logs;
  const side = `<div class="obs-side"><div class="eyebrow">Agrupaciones · motivo principal</div>
    ${cats.length ? cats.map(c => `<button class="obs-item" data-action="nhi-drill" data-id="primary:${c.cat}" data-scope="${scope}" data-tip="${esc(`<b>${catLabel(c.cat)}</b><br>${fmt(c.primary)} ${unit} (motivo principal)<br>${fmt(c.identities)} presentan esta desviación por cualquier motivo<br>${fmt(c.patterns)} patrones · ${fmt(c.events)} eventos`)}"><span class="glyph" style="color:${outColor((c.levels.critical + c.levels.high) / Math.max(1, c.primary))}">${icon(NhiData.DEV_CATS[c.cat].icon, 'tiny')}</span><span>${esc(catShort(c.cat))}<small>${fmt(c.patterns)} patrones · ${c.mix.recurring} recurrentes</small></span><span class="num">${fmt(c.primary)}</span></button>`).join('') : `<div class="small" style="color:#a9c3e6;padding:6px 0">${O.evaluable ? `Sin desviaciones en el periodo entre los ${unit} evaluables.` : 'Sin perímetros aprendidos: no se puede afirmar comportamiento normal ni anómalo.'}</div>`}
    ${!O.evaluable ? '' : `<button class="obs-item" data-action="nhi-drill" data-id="perim:inside" data-scope="${scope}"><span class="glyph" style="color:#2fd3b1">${icon('fence', 'tiny')}</span><span>Dentro de su perímetro<small>comportamiento coherente con su histórico</small></span><span class="num">${fmt(O.states.inside)}</span></button>`}
    ${isA && O.purpose ? `<button class="obs-item" data-action="nhi-drill" data-id="out_purpose_habitual" data-scope="agents" style="border-color:#9b87ff55"><span class="glyph" style="color:#b9abff">${icon('target', 'tiny')}</span><span>Habitual sin propósito<small>${fmt(O.purpose.inside)} dentro de la valla · ${fmt(O.purpose.outside)} además con desviaciones</small></span><span class="num">${fmt(O.purpose.inside + O.purpose.outside)}</span></button>` : ''}
    <div class="obs-legend"><span><i style="background:#2fd3b1"></i>Dentro de su valla</span><span><i style="background:#f2c063"></i><i style="background:#ef5870;margin-left:-4px"></i>Fuera · color = % riesgo alto/crítico</span><span><i style="border:1.5px dashed #8ea0bd"></i>Sin perímetro</span>${isA ? '<span><i style="background:#9b87ff"></i>No justificado por propósito</span>' : ''}<span><i style="border:1.5px solid #f3935a"></i>Anillo: recurrente · discontinuo: emergente</span></div></div>`;
  return `<section class="obs" aria-label="Observatorio de comportamiento">
    <div class="obs-copy"><div class="engine-live"><span class="dot pulse"></span> OBSERVATORIO DE COMPORTAMIENTO</div>
      <h2>Cada ${isA ? 'agente' : 'identidad'} frente a <em>su propio perímetro.</em></h2>
      <p>Resultado agregado de los perímetros individuales aprendidos. No existe un perímetro común: cada ${isA ? 'agente' : 'identidad'} sólo se compara con su histórico. Una desviación no implica una operación no autorizada.</p>
      <div class="obs-figs">
        <div><strong>${fmt(O.evaluable)}</strong><small>con perímetro evaluable</small></div>
        <div><strong>${fmt(O.outsideUnique)}</strong><small>${isA ? "agentes únicos" : "identidades únicas"} fuera de la valla</small></div>
        <div><strong>${fmt(O.patterns)}</strong><small>patrones de desviación</small></div>
        <div><strong>${fmt(O.events)}</strong><small>eventos asociados</small></div>
        <div><strong>${fmt(notEval)}</strong><small>sin perímetro evaluable</small></div>
        <div><strong>${fmt(O.patternTotals.recurring)}</strong><small>patrones recurrentes · ${fmt(O.patternTotals.emerging)} emergentes</small></div>
      </div>
      <p class="micro" style="color:#89a6cf" data-tip="${esc('Cada identidad con varias desviaciones se agrupa una sola vez por su motivo principal, en este orden: credenciales, origen de ejecución, delegación, identidad de ejecución, invocadores, relaciones, agentes invocados, herramientas, proyectos, servicios, operaciones, recursos y horario/volumen. El panel de cada agrupación indica también cuántas identidades presentan esa desviación por cualquier motivo.')}">${icon('info', 'tiny')} Criterio de motivo principal: cada ${isA ? 'agente' : 'identidad'} se cuenta una vez.</p>
    </div>
    <div class="obs-visual">${fenceSvg(m, { scope, unit, muted: !O.evaluable, center: O.evaluable ? '' : `Aún no hay perímetros aprendidos · ${fmt(notEval)} ${unit} en aprendizaje o sin histórico`, aria: `Valla de comportamiento: ${O.states.inside} dentro, ${O.outsideUnique} fuera, ${notEval} sin perímetro` })}</div>
    ${side}</section>`;
}

// ---------- Evolución --------------------------------------------------------------------------
function lineChart(cfg) {
  const W = 300, H = 92, pad = 4, B = cfg.buckets, n = B.length;
  const vals = cfg.series.flatMap(sr => sr.values.filter(v => v !== null));
  const max = Math.max(1, ...vals);
  const x = i => n === 1 ? W / 2 : pad + i * (W - pad * 2) / (n - 1);
  const y = v => H - 14 - (H - 26) * v / max;
  let g = `<line x1="0" y1="${H - 14}" x2="${W}" y2="${H - 14}" stroke="#e3e9f3"/><line x1="0" y1="${y(max)}" x2="${W}" y2="${y(max)}" stroke="#f0f3f8" stroke-dasharray="2 3"/><text x="0" y="${y(max) - 3}" font-size="9" fill="#9aa8bd">${fmt(max)}</text>`;
  const firstAvail = cfg.na ? -1 : B.findIndex(b => b.available);
  if (firstAvail !== 0) {
    const xe = firstAvail === -1 ? W : x(firstAvail) - 4;
    g += `<rect x="0" y="6" width="${Math.max(0, xe)}" height="${H - 20}" fill="url(#nohist)"/><text x="${Math.max(0, xe) / 2}" y="${H / 2 - 2}" text-anchor="middle" font-size="9" font-weight="700" fill="#8a99b0">${cfg.na ? 'No evaluable · sin perímetros aprendidos' : 'Sin histórico'}</text>`;
  }
  cfg.series.forEach(sr => {
    let d = '', pen = false;
    sr.values.forEach((v, i) => { if (v === null) { pen = false; return; } d += `${pen ? 'L' : 'M'}${x(i).toFixed(1)} ${y(v).toFixed(1)} `; pen = true; });
    g += `<path d="${d}" fill="none" stroke="${sr.color}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" ${sr.dash ? 'stroke-dasharray="4 3"' : ''}/>`;
    const li = sr.values.length - 1;
    if (sr.values[li] !== null) g += `<circle cx="${x(li)}" cy="${y(sr.values[li])}" r="3" fill="${sr.color}" stroke="#fff" stroke-width="2"/>`;
  });
  B.forEach((b, i) => {
    const tip = b.available ? `<b>Hace ${b.a}–${b.b} días</b><br>${cfg.series.map(sr => `${esc(sr.name)}: ${fmt(sr.values[i])}`).join('<br>')}` : `<b>Hace ${b.a}–${b.b} días</b><br>Sin histórico: no hay registros de este periodo.`;
    const w = (W - pad * 2) / Math.max(1, n - 1);
    g += `<rect x="${(x(i) - w / 2).toFixed(1)}" y="0" width="${w.toFixed(1)}" height="${H}" fill="transparent" data-tip="${esc(tip)}"/>`;
  });
  g += `<text x="0" y="${H}" font-size="9" fill="#9aa8bd">hace ${B[0] ? B[0].b : 0} d</text><text x="${W}" y="${H}" text-anchor="end" font-size="9" fill="#9aa8bd">hoy</text>`;
  return `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true"><defs><pattern id="nohist" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2="6" stroke="#e3e9f3" stroke-width="2"/></pattern></defs>${g}</svg>`;
}
const lastVal = v => { for (let i = v.length - 1; i >= 0; i--) if (v[i] !== null) return v[i]; return null; };
function chartBox(c, scope) {
  const last = c.series.map(sr => { const v = sr.values.filter(x => x !== null); return v.length ? v.reduce((a, b) => a + b, 0) : null; });
  return `<button class="chart" data-action="nhi-drill" data-id="${esc(c.drill)}" data-scope="${scope}" aria-label="${esc(c.title)}: ver listado"><h4>${esc(c.title)}<span>${c.total || ''}</span></h4><div class="cap">${c.cap}</div>${lineChart(c)}<div class="clegend">${c.series.map((sr, i) => `<span><i class="${sr.dash ? 'dash' : ''}" style="background:${sr.color};color:${sr.color}"></i>${esc(sr.name)} · ${c.cumulative || sr.state ? `${fmt(lastVal(sr.values))} al cierre` : `${fmt(sr.unique !== undefined ? sr.unique : last[i])} en el periodo`}</span>`).join('')}</div></button>`;
}
function evolutionModule(s, scope) {
  const V = s.series.values, B = s.series.buckets, isA = scope === 'agents', u = isA ? 'agentes' : 'identidades';
  const step = s.period === 7 ? 'día' : s.period === 30 ? '3 días' : 'semana';
  const noEval = !s.kpi.evaluable.count, nil = arr => arr.map(() => null);
  const charts = [
    { title: isA ? 'Nuevos agentes identificados' : 'Nuevas identidades descubiertas', cap: `${u} por ${step}`, drill: 'new_period', series: [{ name: 'Descubiertas', values: V.discovered, color: '#2575f5' }] },
    { title: 'Comienzan a desviarse y recurrentes', cap: `${u} con su primera desviación vs con desviaciones recurrentes activas`, drill: 'started', na: noEval, series: [{ name: 'Primera desviación', values: noEval ? nil(V.startDeviating) : V.startDeviating, color: '#2575f5' }, { name: 'Recurrentes activas', values: noEval ? nil(V.recurring) : V.recurring, color: '#c26a1a', state: true }] },
    { title: 'Desviaciones que dejan de observarse', cap: isA ? 'La telemetría agéntica no confirma continuidad: no se dan por resueltas' : 'Sólo cuenta si la identidad siguió generando registros completos', drill: isA ? 'deviating' : 'stopped', na: noEval, series: [...(isA ? [] : [{ name: 'Dejan de observarse', values: noEval ? nil(V.stopped) : V.stopped, color: '#0e9c80', unique: s.kpi.stopped.count }]), { name: 'Sin registros posteriores', values: noEval ? nil(V.noRecords) : V.noRecords, color: '#8ea0bd', dash: true }] },
    { title: 'Perímetros aprendidos e histórico suficiente', cap: `${u} acumuladas al final de cada ${step}`, drill: 'evaluable', cumulative: true, series: [{ name: 'Perímetro aprendido', values: V.perimLearned, color: '#2575f5' }, { name: 'Histórico ≥ 14 días', values: V.histSufficient, color: '#0e9c80' }] }
  ];
  if (!isA) charts.push({ title: 'Alcance concedido vs actividad ejecutada', cap: 'Cambios de configuración IAM frente a nuevas operaciones realmente ejecutadas', drill: 'perm_growth', series: [{ name: 'Más permisos', values: V.permGrowth, color: '#2575f5' }, { name: 'Más alcance', values: V.scopeGrowth, color: '#7a63f4' }, { name: 'Nuevas operaciones ejecutadas', values: V.newOps, color: '#c26a1a', dash: true }] });
  return `<section class="panel nhi-mod" style="margin-bottom:16px"><div class="space top-align"><div><h3>Evolución del comportamiento</h3><p class="sub">Últimos ${s.period} días en tramos de ${step}. Los tramos sin registros se muestran como «sin histórico», nunca como cero. Pulsa una gráfica para ver el listado.</p></div></div>
  <div class="spark-grid">${charts.map(c => chartBox({ ...c, buckets: B }, scope)).join('')}${!isA ? '' : `<div class="nhi-note" style="padding:10px 8px">${esc(V.stoppedNote || '')}</div>`}</div></section>`;
}

// ---------- Exposición -------------------------------------------------------------------------
function exposureModule(s) {
  const K = s.kpi, T = s.total;
  const naConsumers = K.consumers_unavailable.count === T ? 'registros con origen de la llamada (CloudTrail sourceIP, Audit Logs callerIp o sign-in logs de service principals)' : null;
  const naUsage = K.unused_perms_unknown.count === T ? 'al menos 30 días de registros completos, incluidos los Data Access logs' : null;
  const groups = [
    ['Riesgo de la propia identidad', [
      { label: 'Credenciales persistentes', sub: 'claves, secretos o certificados de larga duración', count: K.persistent.count, drill: 'persistent', color: '#c26a1a' },
      { label: 'Credenciales antiguas sin rotación observada', sub: `más de 90 días · ${fmt(K.cred_age_unknown.count)} con antigüedad desconocida`, count: K.old_creds.count, drill: 'old_creds', color: '#ef5870' },
      { label: 'Autenticación de riesgo', sub: 'clave o secreto estático (criterio CERTIK)', count: K.risky_auth.count, drill: 'risky_auth', color: '#c26a1a' },
      { label: 'Compartidas por varias cargas de trabajo', sub: 'misma identidad, varios orígenes de ejecución', count: K.shared.count, drill: 'shared', color: '#c26a1a' },
      naConsumers ? { label: 'Consumidores de credenciales desconocidos', na: naConsumers } : { label: 'Consumidores de credenciales desconocidos', sub: `${fmt(K.consumers_unavailable.count)} identidades sin registros de origen: no evaluables`, count: K.unknown_consumers.count, drill: 'unknown_consumers', color: '#ef5870' }
    ]],
    ['Riesgo de sus accesos', [
      { label: 'Privilegios elevados', sub: 'administración o modificación de IAM', count: K.elevated.count, drill: 'elevated', color: '#ef5870' },
      { label: 'Acceso a secretos o recursos sensibles', sub: 'almacenes de secretos y datos clasificados', count: K.sensitive.count, drill: 'sensitive', color: '#ef5870' },
      naUsage ? { label: 'Accesos aparentemente sin uso', na: naUsage } : { label: 'Accesos aparentemente sin uso', sub: `≥ 60 % de permisos sin uso · ${fmt(K.unused_perms_unknown.count)} no evaluables`, count: K.unused_perms.count, drill: 'unused_perms', color: '#4f7fd9' },
      { label: 'Sin uso observado en el periodo', sub: `registros completos que cubren el periodo · ${fmt(K.unused_unknown.count + K.activity_unknown.count)} no evaluables (cobertura parcial, histórico corto o sin registros)`, count: K.unused.count, drill: 'unused', color: '#4f7fd9' }
    ]],
    ['Riesgo asociado al comportamiento', !K.evaluable.count ? [{ label: 'Comportamiento', na: 'perímetros aprendidos (al menos 14 días de histórico atribuible y aprendizaje completado)' }] : [
      { label: 'Con desviaciones en el periodo', sub: 'respecto a su propio perímetro', count: K.deviating.count, drill: 'deviating', color: '#f3935a' },
      { label: 'Desviaciones recurrentes', sub: 'patrones que se repiten durante semanas', count: countDrill('pattern:recurring', 'nhi'), drill: 'pattern:recurring', color: '#f3935a' },
      { label: 'Cambio en las credenciales utilizadas', sub: 'por cualquier motivo, no sólo el principal', count: countDrill('cat:cred_change', 'nhi'), drill: 'cat:cred_change', color: '#ef5870' }
    ]]
  ];
  return `<section class="panel nhi-mod"><h3>${icon('key', 'sm')} Exposición de credenciales e identidades</h3><p class="sub">Indicadores accionables sobre el inventario actual. Cada fila abre el listado con la evidencia y el criterio aplicados.</p>
  ${groups.map(([t, rows]) => `<div class="ind-group"><div class="eyebrow">${t}</div>${rows.map(r => indRow(r, T, 'nhi')).join('')}</div>`).join('')}</section>`;
}
function countDrill(drill, scope) {
  const st = nhiState();
  try { return NHI.api.list(nhiCtx(), { scope, filters: st.filters, period: st.period, drill, pageSize: 1 }).total; } catch (e) { return 0; }
}
function governanceModule(s) {
  const K = s.kpi, T = s.total;
  const gs = s.govStates.map(g => ({ label: GOV_LABEL[g.key], count: g.count, color: g.key === 'governed' ? '#0e9c80' : g.key === 'gaps' ? '#ef5870' : '#c7d0de', drill: `gov:${g.key}` }));
  const certNote = K.cert_none.count ? ` · ${fmt(K.cert_none.count)} sin certificación definida (vencimiento no calculable)` : '';
  return `<section class="panel nhi-mod"><h3>${icon('clipboard', 'sm')} Gobierno y responsabilidades</h3><p class="sub">Se distingue la ausencia confirmada de la información no disponible. La falta de datos no se interpreta como incumplimiento.</p>
  <div class="eyebrow" style="margin-bottom:6px">Estado de gobierno</div>${stackBar(gs, T, 'nhi', 'Estado de gobierno')}${legendRows(gs, T, 'nhi')}
  <div class="ind-group" style="margin-top:12px"><div class="eyebrow">Responsabilidad</div>
    ${indRow({ label: 'Con responsable asignado', sub: 'declarado en etiquetas, CMDB o campañas', count: K.owner_assigned.count, drill: 'owner_assigned', color: '#0e9c80' }, T, 'nhi')}
    ${indRow({ label: 'Sin responsable · ausencia confirmada', count: K.owner_none.count, drill: 'owner_none', color: '#ef5870' }, T, 'nhi')}
    ${indRow({ label: 'Responsable · información no disponible', sub: 'no es incumplimiento confirmado', count: K.owner_unknown.count, drill: 'owner_unknown', color: '#c7d0de' }, T, 'nhi')}
    ${indRow({ label: 'Sin aplicación de negocio asociada', sub: `ausencia confirmada · ${fmt(K.app_unknown.count)} con aplicación desconocida`, count: K.app_none.count, drill: 'app_none', color: '#ef5870' }, T, 'nhi')}</div>
  <div class="ind-group"><div class="eyebrow">Certificación y revisión</div>
    ${indRow({ label: 'Pendientes de certificación', sub: 'en campañas abiertas', count: K.cert_pending.count, drill: 'cert_pending', color: '#c26a1a' }, T, 'nhi')}
    ${indRow({ label: 'Certificación vencida', sub: `sólo con vencimiento definido${certNote}`, count: K.cert_expired.count, drill: 'cert_expired', color: '#ef5870' }, T, 'nhi')}
    ${indRow({ label: 'Permisos de riesgo pendientes de revisión', count: K.risky_pending.count, drill: 'risky_pending', color: '#ef5870' }, T, 'nhi')}
    ${indRow({ label: 'Sin justificación de uso documentada', sub: `${fmt(K.justif_unknown.count)} sin información`, count: K.justif_missing.count, drill: 'justif_missing', color: '#c26a1a' }, T, 'nhi')}</div>
  <div class="actions" style="margin-top:12px"><button class="btn outline sm" data-action="nav" data-id="campaigns">${icon('clipboard', 'sm')} Ir a campañas de certificación</button></div></section>`;
}

// ---------- Cobertura y calidad de la información -----------------------------------------
const EVC = { observed: ['Observado', '#0e9c80'], deduced: ['Deducido', '#c26a1a'], declared: ['Declarado o validado', '#2575f5'], pending: ['Declarado, sin validar', '#9cc0fa'], absent: ['Ausencia confirmada', '#ef5870'], unknown: ['Desconocido', '#c7d0de'] };
const COV_DRILL = {
  nhi: { activity: { observed: null, deduced: 'logs_partial', unknown: 'activity_unknown' }, owner: { declared: 'owner_assigned', absent: 'owner_none', unknown: 'owner_unknown' }, app: { absent: 'app_none', unknown: 'app_unknown' }, consumers: { unknown: 'consumers_unavailable' }, usage: { unknown: 'unused_perms_unknown' } },
  agents: { activity: { deduced: 'logs_partial', unknown: 'activity_unknown' }, tech: { declared: 'tech:assigned', absent: 'tech_none', unknown: 'tech_unknown' }, sponsor: { declared: 'sponsor:assigned', absent: 'sponsor_none', unknown: 'sponsor_unknown' }, purpose: { declared: 'purpose:validated', pending: 'purpose:pending', absent: 'purpose:undefined' }, attribution: { observed: 'attribution:full', deduced: 'attribution:partial', unknown: 'attribution:none' } }
};
function coverageModule(s, scope) {
  const C = s.coverage, T = C.total, K = s.kpi, isA = scope === 'agents';
  const rows = C.rows.map(r => {
    const segs = Object.keys(EVC).filter(k => r[k]).map(k => ({ label: `${r.label}: ${EVC[k][0]}`, count: r[k], color: EVC[k][1], drill: (COV_DRILL[scope][r.key] || {})[k] || null }));
    return `<div class="cov-row"><span class="nm">${esc(r.label)}</span>${stackBar(segs, T, scope, r.label)}<span class="t">${pctOf(T - (r.unknown || 0), T)}% conocido</span></div>`;
  }).join('');
  const src = s.sources.length ? `<table class="src-table"><thead><tr><th>Fuente</th><th>Proveedor</th><th>Periodo observado</th><th>Cobertura estimada</th></tr></thead><tbody>${s.sources.map(x => `<tr><td>${esc(x.name)}</td><td>${x.provider === 'Multi' ? 'Multicloud' : cloudTag(x.provider)}</td><td>últimos ${x.from} días</td><td>${Math.round(x.coverage * 100)}%</td></tr>`).join('')}</tbody></table>` : '<div class="small muted">No hay fuentes de registros conectadas.</div>';
  const na = [];
  if (!isA && K.consumers_unavailable.count) na.push(`<b>Consumidores de credenciales</b> no evaluables en ${fmt(K.consumers_unavailable.count)} identidades: requiere registros con origen de la llamada (IP y agente de usuario); en Azure, sign-in logs de service principals.`);
  if (!isA && K.unused_perms_unknown.count) na.push(`<b>Uso de permisos concedidos</b> no evaluable en ${fmt(K.unused_perms_unknown.count)} identidades: requiere 30+ días de registros completos, incluidos los Data Access logs.`);
  if (!isA && K.cert_none.count) na.push(`<b>Certificación vencida</b> sólo se calcula donde la campaña define vencimiento (${fmt(K.cert_none.count)} identidades sin él).`);
  if (isA) na.push('<b>Delegación y herramientas</b> sólo se conocen para agentes de plataformas con telemetría conectada. Las relaciones de agentes sin telemetría no se infieren.');
  if (!s.priorAvailable) na.push(`<b>Comparativa con el periodo anterior</b> no disponible: se necesitan ${s.period * 2} días de histórico y hay ${s.obsDays}.`);
  return `<section class="panel nhi-mod" style="margin-bottom:6px"><div class="space top-align"><div><h3>${icon('eye', 'sm')} Cobertura y calidad de la información</h3><p class="sub">Grado de visibilidad de CERTIK sobre ${isA ? 'los agentes' : 'las identidades'} filtradas. Sin información suficiente no se muestra un estado favorable.</p></div></div>
  <div class="nhi-grid c21" style="margin-bottom:0"><div><div class="cov-key">${Object.values(EVC).map(([l, c]) => `<span><i style="background:${c}"></i>${l}</span>`).join('')}</div>${rows}
    <div class="ind-group" style="margin-top:12px">${indRow({ label: 'Con histórico suficiente', sub: `≥ ${s.minHistory} días de registros atribuibles`, count: K.hist_sufficient.count, drill: 'hist_sufficient', color: '#0e9c80' }, T, scope)}${indRow({ label: 'Con perímetro aprendido', count: K.evaluable.count, drill: 'evaluable', color: '#2575f5' }, T, scope)}${indRow({ label: 'Sin actividad atribuible', count: K.unattributable.count, drill: 'unattributable', color: '#c7d0de' }, T, scope)}${indRow({ label: 'Cobertura parcial de registros', count: K.logs_partial.count, drill: 'logs_partial', color: '#c26a1a' }, T, scope)}</div></div>
    <div><div class="eyebrow" style="margin-bottom:6px">Fuentes disponibles y periodos observados</div>${src}${na.length ? `<div class="na-box">${icon('info', 'tiny')} <b>Información no disponible con las fuentes actuales</b><ul style="margin:6px 0 0;padding-left:17px">${na.map(x => `<li>${x}</li>`).join('')}</ul></div>` : ''}</div></div></section>`;
}

// ---------- Identidades agénticas ----------------------------------------------------------
function agentsBody(s, nhi) {
  const K = s.kpi, P = s.period, T = s.total;
  const head = kpiStrip([
    { label: 'Agentes identificados', icon: 'bot', value: K.all.count, sub: `ejecutados por <b>${fmt(s.execIdentities)}</b> identidades técnicas`, when: 'Inventario actual', drill: 'all', scope: 'agents' },
    { label: 'Agentes activos', icon: 'activity', value: K.active.count, sub: `con actividad observada · <b>${fmt(K.activity_unknown.count)}</b> sin telemetría`, when: `Últimos ${P} días`, drill: 'active', scope: 'agents' },
    { label: 'Riesgo alto y crítico', icon: 'shield', value: K.risk_hc.count, sub: `<b>${fmt(K['level:critical'].count)}</b> críticos · riesgo de su identidad de ejecución`, when: 'Inventario actual', drill: 'risk_hc', scope: 'agents' },
    { label: 'Sin responsable técnico', icon: 'user', value: K.tech_none.count, sub: `ausencia confirmada · <b>${fmt(K.tech_unknown.count)}</b> sin información`, when: 'Inventario actual', drill: 'tech_none', scope: 'agents' },
    { label: 'Sin sponsor funcional', icon: 'users', value: K.sponsor_none.count, sub: `ausencia confirmada · <b>${fmt(K.sponsor_unknown.count)}</b> sin información`, when: 'Inventario actual', drill: 'sponsor_none', scope: 'agents' }
  ]);
  return `${head}<div class="nhi-grid c21">${purposeModule(s)}${ownerModule(s)}</div>${obsModule(s, 'agents')}
  <div class="nhi-sec-title"><div><h2>Relaciones y dependencias agénticas</h2><p>Quién invoca a los agentes y con qué interactúan. Sólo se representan relaciones observadas, deducidas o declaradas, diferenciadas por trazo.</p></div></div>
  <div class="nhi-grid c21">${relationsModule(s)}${agentExposureModule(s)}</div>${evolutionModule(s, 'agents')}${coverageModule(s, 'agents')}`;
}
function purposeModule(s) {
  const K = s.kpi, T = s.total;
  const parts = [['validated', '#0e9c80'], ['pending', '#c26a1a'], ['undefined', '#8ea0bd']].map(([k, c]) => ({ k, c, n: K[`purpose:${k}`].count }));
  return `<section class="panel nhi-mod"><h3>${icon('target', 'sm')} Gobierno del propósito</h3><p class="sub">Para qué existe cada agente. El comportamiento habitual y el propósito autorizado son conceptos distintos: una operación puede ser habitual desde hace meses y no estar justificada.</p>
  <div class="purpose-bar">${parts.filter(p => p.n).map(p => `<button style="flex:${p.n};background:${p.c}" data-action="nhi-drill" data-id="purpose:${p.k}" data-scope="agents" data-tip="${esc(`<b>${PURPOSE_LABEL[p.k]}</b><br>${fmt(p.n)} agentes · ${pctOf(p.n, T)}%`)}">${pctOf(p.n, T) >= 12 ? `${fmt(p.n)}` : ''}</button>`).join('')}</div>
  ${legendRows(parts.map(p => ({ label: PURPOSE_LABEL[p.k], count: p.n, color: p.c, drill: `purpose:${p.k}` })), T, 'agents')}
  <div class="eyebrow" style="margin:14px 0 2px">Actividad no justificada por el propósito validado</div>
  <button class="violet-row" data-action="nhi-drill" data-id="out_purpose_habitual" data-scope="agents"><span>Habitual, pero fuera de su propósito<small>Dentro de su valla histórica: el comportamiento es estable, no está autorizado por su propósito.</small></span><strong>${fmt(K.out_purpose_habitual.count)}</strong></button>
  <button class="violet-row" data-action="nhi-drill" data-id="out_purpose_new" data-scope="agents"><span>Nueva actividad fuera de su propósito<small>Actividad reciente no cubierta por el propósito validado.</small></span><strong>${fmt(K.out_purpose_new.count)}</strong></button>
  <p class="nhi-note">Sólo se evalúa en los ${fmt(K['purpose:validated'].count)} agentes con propósito validado. Los ${fmt(K['purpose:pending'].count + K['purpose:undefined'].count)} restantes no pueden contrastarse.</p></section>`;
}
function ownerModule(s) {
  const M = s.ownerMatrix, T = s.total, st = ['assigned', 'none', 'unknown'], lab = { assigned: 'Asignado', none: 'Sin asignar', unknown: 'Sin información' };
  const bg = (t, sp) => t === 'assigned' && sp === 'assigned' ? '#e3f7f1' : t === 'none' || sp === 'none' ? '#fdecef' : '#f0f3f8';
  return `<section class="panel nhi-mod"><h3>${icon('users', 'sm')} Quién responde por el agente</h3><p class="sub">Responsable técnico frente a responsable funcional (sponsor). Pulsa una celda para ver los agentes.</p>
  <div class="owner-matrix"><div class="h">Técnico ↓ · Sponsor →</div>${st.map(x => `<div class="h">${lab[x]}</div>`).join('')}
  ${st.map((t, i) => `<div class="r">${lab[t]}</div>${st.map((sp, j) => `<button style="background:${bg(t, sp)}" data-action="nhi-drill" data-id="tech:${t}&sponsor:${sp}" data-scope="agents" aria-label="Técnico ${lab[t]}, sponsor ${lab[sp]}: ${M[i][j]}">${fmt(M[i][j])}<small>${pctOf(M[i][j], T)}%</small></button>`).join('')}`).join('')}</div>
  <p class="nhi-note">Celda verde: ambos responsables declarados. Rojo: falta alguno de forma confirmada. Gris: información no disponible, no se considera incumplimiento.</p>
  <div class="eyebrow" style="margin:12px 0 2px">Plataformas</div>${legendRows((s.platforms || []).slice(0, 6).map((p, i) => ({ label: p.key, count: p.count, color: ['#2575f5', '#0e9c80', '#7a63f4', '#c26a1a', '#5aa8e6', '#8ea0bd'][i], drill: `platform:${encodeURIComponent(p.key)}` })), T, 'agents')}</section>`;
}
function agentExposureModule(s) {
  const K = s.kpi, T = s.total, R = s.relations.totals;
  return `<section class="panel nhi-mod"><h3>${icon('link', 'sm')} Exposición y atribución agéntica</h3><p class="sub">Señales de riesgo propias de los agentes sobre el conjunto filtrado (${fmt(T)} agentes).</p>
  ${indRow({ label: 'Identidad de ejecución compartida', sub: 'con otros agentes o cargas de trabajo', count: K.shared_exec.count, drill: 'shared_exec', color: '#ef5870' }, T, 'agents')}
  ${indRow({ label: 'Atribución insuficiente de su actividad', sub: `${fmt(K['attribution:none'].count)} sin atribución · ${fmt(K['attribution:partial'].count)} parcial`, count: K.attribution_low.count, drill: 'attribution_low', color: '#c26a1a' }, T, 'agents')}
  ${indRow({ label: 'Acceso a recursos sensibles', count: K.sensitive.count, drill: 'sensitive', color: '#ef5870' }, T, 'agents')}
  ${indRow({ label: 'Delegación o suplantación de identidades', count: K.delegation.count, drill: 'delegation', color: '#f3935a' }, T, 'agents')}
  ${indRow({ label: 'Invocan a otros agentes', count: K.invokes_agents.count, drill: 'invokes_agents', color: '#4f7fd9' }, T, 'agents')}
  ${indRow({ label: 'Integraciones externas', sub: 'herramientas o APIs de terceros', count: K.external.count, drill: 'external', color: '#4f7fd9' }, T, 'agents')}
  ${indRow(K.evaluable.count ? { label: 'Con desviaciones en el periodo', count: K.deviating.count, drill: 'deviating', color: '#f3935a' } : { label: 'Con desviaciones en el periodo', na: 'perímetros aprendidos de los agentes (30+ días de telemetría)' }, T, 'agents')}</section>`;
}
function relationsModule(s) {
  const R = s.relations;
  if (!R.agents.length) return `<section class="panel nhi-mod"><h3>Mapa de relaciones</h3><p class="sub">No hay agentes con relaciones observadas en el conjunto filtrado.</p></section>`;
  const W = 760, rowH = 34;
  const cols = { inv: R.invokers, ag: R.agents, tg: R.targets };
  const H = Math.max(cols.inv.length, cols.ag.length, cols.tg.length) * rowH + 56;
  const pos = new Map();
  const colY = (arr, i) => 40 + i * ((H - 56) / Math.max(1, arr.length)) + ((H - 56) / Math.max(1, arr.length)) / 2 - rowH / 2 + 4;
  cols.inv.forEach((n, i) => pos.set(n.key, { x: 18, y: colY(cols.inv, i), w: 150 }));
  cols.ag.forEach((n, i) => pos.set(n.id, { x: 300, y: colY(cols.ag, i), w: 170 }));
  cols.tg.forEach((n, i) => pos.set(n.key, { x: 586, y: colY(cols.tg, i), w: 160 }));
  const EC = { invoke: '#7cd8ff', use: '#8ea0bd', sensitive: '#ef5870', agent: '#2fd3b1', delegation: '#f2a84b', impersonation: '#f2a84b' };
  const dash = { observed: '', deduced: 'stroke-dasharray="5 4"', declared: 'stroke-dasharray="1.5 4"' };
  let g = `<text x="18" y="22" font-size="9" letter-spacing="1.6" font-weight="800" fill="#8ea0bd">INVOCADORES</text><text x="300" y="22" font-size="9" letter-spacing="1.6" font-weight="800" fill="#8ea0bd">AGENTES · ${R.shownAgents} DE ${fmt(R.totalAgents)}</text><text x="586" y="22" font-size="9" letter-spacing="1.2" font-weight="800" fill="#8ea0bd">HERRAMIENTAS · APIs · RECURSOS</text>`;
  R.edges.forEach(e => {
    const a = pos.get(e.from), b = pos.get(e.to); if (!a || !b) return;
    if (e.kind === 'agent') { const x1 = a.x + a.w, y1 = a.y + 13, x2 = b.x + b.w, y2 = b.y + 13; g += `<path d="M${x1} ${y1} C${x1 + 60} ${y1}, ${x2 + 60} ${y2}, ${x2 + 2} ${y2}" fill="none" stroke="${EC.agent}" stroke-opacity=".8" stroke-width="1.6" ${dash[e.evidence] || ''} marker-end="url(#arr)"/>`; return; }
    const x1 = a.x + a.w, y1 = a.y + 13, x2 = b.x, y2 = b.y + 13, mx = (x1 + x2) / 2;
    g += `<path d="M${x1} ${y1} C${mx} ${y1}, ${mx} ${y2}, ${x2} ${y2}" fill="none" stroke="${EC[e.kind]}" stroke-opacity="${e.kind === 'use' ? .45 : .75}" stroke-width="${e.kind === 'use' ? 1.2 : 1.6}" ${dash[e.evidence] || ''}/>`;
  });
  const box = (p, label, opts) => `<g class="rel-node" data-action="${opts.action}" data-id="${esc(opts.id)}" data-scope="agents" tabindex="0" role="button" aria-label="${esc(label)}" data-tip="${esc(opts.tip)}"><rect x="${p.x}" y="${p.y}" width="${p.w}" height="26" rx="8" fill="${opts.fill || '#102e60'}" stroke="${opts.stroke || '#6b9ef455'}" stroke-width="1.2"/>${opts.dot ? `<circle cx="${p.x + 13}" cy="${p.y + 13}" r="4" fill="${opts.dot}"/>` : ''}<text x="${p.x + (opts.dot ? 24 : 10)}" y="${p.y + 17}" font-size="10.5" font-weight="700" fill="#e3eefc">${esc(trunc(label, opts.tag ? 17 : 24))}</text>${opts.tag ? `<text x="${p.x + p.w - 8}" y="${p.y + 17}" text-anchor="end" font-size="8" font-weight="800" fill="${opts.tagColor || '#f2c063'}">${opts.tag}</text>` : ''}</g>`;
  const trunc = (t, n) => t.length > n ? t.slice(0, n - 1) + '…' : t;
  cols.inv.forEach(n => { g += box(pos.get(n.key), `${n.label} · ${fmt(R.invTotals[n.kind])}`, { action: 'nhi-drill', id: `invoker_kind:${n.kind}`, tip: `<b>${esc(n.label)}</b><br>${fmt(R.invTotals[n.kind])} agentes del conjunto filtrado reciben invocaciones de este tipo` }); });
  cols.ag.forEach(n => { g += box(pos.get(n.id), n.name, { action: 'nhi-open-agent', id: n.id, dot: LV_COLOR[n.level], tag: n.shared ? 'COMP.' : '', tagColor: '#ff9aab', tip: `<b>${esc(n.name)}</b><br>${esc(n.platform)} · riesgo ${LV[n.level].toLowerCase()}${n.shared ? '<br>Identidad de ejecución compartida' : ''}${n.invokedOnly ? '<br>Mostrado porque lo invoca otro agente' : ''}<br>Abrir ficha` }); });
  cols.tg.forEach(n => { g += box(pos.get(n.key), n.label, { action: 'nhi-drill', id: n.delegation ? 'delegation' : `tool:${encodeURIComponent(n.label)}`, stroke: n.sensitive ? '#ef587099' : n.delegation ? '#f2a84b99' : undefined, tag: n.delegation ? (n.delegation === 'impersonation' ? 'SUPLANTA' : 'DELEGA') : n.ext ? 'EXTERNA' : '', tagColor: n.delegation ? '#f2c063' : '#9fd4ff', tip: `<b>${esc(n.label)}</b><br>${n.delegation ? 'Identidad en cuyo nombre actúa el agente' : ({ api: 'API', tool: 'Herramienta', resource: 'Recurso', identity: 'Identidad' })[n.kind] || ''}${n.ext ? ' externa' : ''}${n.sensitive ? '<br>Operaciones sensibles' : ''}<br>Ver agentes que la usan` }); });
  return `<section class="panel nhi-mod"><div class="space top-align"><div><h3>Mapa de relaciones</h3><p class="sub">Vista compacta de los ${R.shownAgents} agentes de mayor riesgo del conjunto filtrado. El resto se consulta en el listado.</p></div><button class="btn outline sm" data-action="nhi-drill" data-id="all" data-scope="agents">Ver los ${fmt(R.totalAgents)} agentes</button></div>
  <div class="relmap"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Mapa de relaciones agénticas"><defs><marker id="arr" markerWidth="7" markerHeight="7" refX="6" refY="3.5" orient="auto"><path d="M0 0 7 3.5 0 7Z" fill="#2fd3b1"/></marker></defs>${g}</svg></div>
  <div class="rel-legend"><span><i style="border-color:#7cd8ff"></i>Invoca</span><span><i style="border-color:#8ea0bd"></i>Usa</span><span><i style="border-color:#ef5870"></i>Operación sensible</span><span><i style="border-color:#2fd3b1"></i>Agente → agente</span><span><i style="border-color:#f2a84b"></i>Delegación / suplantación</span><span><i style="border-color:#5d7090"></i>Observada</span><span><i style="border-color:#5d7090;border-top-style:dashed"></i>Deducida</span><span><i style="border-color:#5d7090;border-top-style:dotted"></i>Declarada</span></div></section>`;
}
