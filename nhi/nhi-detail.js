/* CERTIK · Dashboard NHI · niveles 2 y 3 de navegación, inventario filtrado e interacción.
 * Nivel 1: vista agregada (nhi-ui.js) · Nivel 2: panel de detalle con el listado del indicador ·
 * Nivel 3: ficha individual (identidad, agente) o ficha existente de Cloud Account.
 * El contexto (filtros, periodo, pila de paneles y desplazamiento) se conserva al volver.
 */
'use strict';
// Misma escala que el motor (incluye «Crítico» ≥ 90); el riskPill general sólo conoce Alto/Medio/Bajo.
const nhiRiskPill = r => { const l = NhiEngine.levelOf(r); return pill(`${r}/100 · ${LV[l]}`, l === 'critical' || l === 'high' ? 'red' : l === 'medium' ? 'amber' : 'green'); };
const jumpTo = y => window.scrollTo({ top: y, left: 0, behavior: 'instant' });
const nhiTop = () => { const st = nhiState(); return st.stack[st.stack.length - 1]; };
const saveDrawerScroll = () => { const t = nhiTop(), el = document.querySelector('.drawer'); if (t && el) t.scroll = el.scrollTop; };
const restoreDrawerScroll = () => { const t = nhiTop(), el = document.querySelector('.drawer'); if (t && el) el.scrollTop = t.scroll || 0; };
function nhiPush(entry) { const st = nhiState(); saveDrawerScroll(); st.stack.push({ page: 0, search: '', scroll: 0, ...entry }); session.drawer = 'nhi'; st.open = null; render(); restoreDrawerScroll(); }
function nhiBack() { const st = nhiState(); st.stack.pop(); session.drawer = st.stack.length ? 'nhi' : null; render(); restoreDrawerScroll(); }
function entryTitle(e) {
  if (e.type === 'drill') return indTitle(e.drill, e.scope); // indTitle nunca lanza
  if (e.type === 'nhi') { try { const x = NHI.api.identity(nhiCtx(), e.id); return x ? x.name : e.id; } catch (er) { return e.id; } }
  try { const a = NHI.api.agent(nhiCtx(), e.id); return a ? a.name : e.id; } catch (er) { return e.id; }
}
const lastSeenTxt = v => v === null || v === undefined ? 'Sin uso observado' : v === 0 ? 'Hoy' : `Hace ${v} d`;
const stateTxt = s => `<span class="st ${s === 'inside' ? 'inside' : s === 'outside' ? 'outside' : 'unk'}">${PERIM_LABEL[s]}</span>`;
const ownerTxt = (name, state) => state === 'assigned' ? esc(name) : state === 'none' ? '<span class="ev absent">Sin asignar</span>' : '<span class="ev unknown">Sin información</span>';
const evTag = k => `<span class="ev ${k}">${({ observed: 'Observado', deduced: 'Deducido', declared: 'Declarado', unknown: 'Desconocido', absent: 'Ausencia confirmada', validated: 'Validado' })[k] || k}</span>`;

function nhiDrawerUI() {
  const st = nhiState(), e = nhiTop();
  if (!e) return '';
  let body;
  try { body = e.type === 'drill' ? drillDrawer(e) : e.type === 'nhi' ? identityDrawer(e) : agentDrawer(e); }
  catch (er) { body = `<div class="drawer-body"><div class="empty">${icon('lock', 'xl')}<h3>No disponible</h3><p>${esc(er.message)}</p></div></div>`; }
  const crumbs = `<div class="nhi-crumbs"><button data-action="nhi-close">Dashboard NHI · ${st.tab === 'agents' ? 'Identidades agénticas' : 'Visión general'}</button>${st.stack.map((x, i) => `<span>/</span>${i === st.stack.length - 1 ? `<span>${esc(entryTitle(x))}</span>` : `<button data-action="nhi-crumb" data-id="${i}">${esc(entryTitle(x))}</button>`}`).join('')}</div>`;
  return `<div class="drawer-backdrop" data-action="close-drawer"><aside class="drawer nhi-drawer" role="dialog" aria-label="${esc(entryTitle(e))}">${body.replace('<!--crumbs-->', crumbs)}</aside></div>`;
}
function drawerHead(eyebrow, title, desc, right) {
  const st = nhiState();
  return `<div class="drawer-header"><!--crumbs--><div class="space top-align"><div class="grow"><div class="eyebrow">${eyebrow}</div><h2 style="overflow-wrap:anywhere">${title}</h2>${desc ? `<p style="margin-top:4px">${desc}</p>` : ''}</div><div class="actions">${st.stack.length > 1 ? `<button class="btn outline sm" data-action="nhi-back">${icon('arrow', 'sm')} Volver</button>` : ''}<button class="btn square outline" data-action="nhi-close" aria-label="Cerrar">${icon('x')}</button></div></div>${right || ''}</div>`;
}

// ---------- Nivel 2: detalle de un indicador o agrupación ----------------------------------
function drillDrawer(e) {
  const st = nhiState(), ctx = nhiCtx(), q = { scope: e.scope, filters: st.filters, period: st.period, drill: e.drill };
  const D = NHI.api.drillDetail(ctx, q);
  const L = NHI.api.list(ctx, { ...q, page: e.page, pageSize: 25, search: e.search });
  const isA = e.scope === 'agents', unit = isA ? 'agentes' : 'identidades';
  const key = e.drill.split('&')[0];
  const doc = IND[e.drill] || IND[key];
  const cat = (e.drill.match(/(?:cat|primary):([a-z_]+)/) || [])[1];
  const evid = doc ? `<div class="finding-explanation" style="background:#f6f9ff;border-color:#dfe8f8"><div class="flex">${icon('info', 'sm')}<b class="small">Criterio y evidencia</b></div><p class="small" style="margin-top:6px">${esc(doc[1])}</p><p class="small" style="margin-top:4px"><b>Fuente:</b> ${esc(doc[2])}</p></div>`
    : cat ? `<div class="finding-explanation" style="background:#fffaf2"><div class="flex">${icon('activity', 'sm')}<b class="small">${esc(catLabel(cat))}</b></div><p class="small" style="margin-top:6px">Comportamiento no presente en el perímetro aprendido de cada ${isA ? 'agente' : 'identidad'} (ventana de 90 días). Una desviación histórica no equivale a una operación no autorizada: puede estar permitida por IAM.${e.drill.startsWith('primary') ? ' Agrupación por motivo principal: cada elemento aparece en una sola agrupación.' : ' Incluye todos los elementos con esta desviación, sea o no su motivo principal.'}</p><p class="small" style="margin-top:4px"><b>Fuente:</b> motor de perímetros CERTIK sobre ${isA ? 'telemetría agéntica y ' : ''}registros cloud.</p></div>` : '';
  const anyCat = e.drill.startsWith('primary:') ? NHI.api.list(ctx, { ...q, drill: `cat:${cat}`, pageSize: 1 }).total : null;
  const levelRows = NhiEngine.LEVELS.map(l => ({ l, label: `Riesgo ${LV[l].toLowerCase()}`, count: D.levels[l], color: LV_COLOR[l], drill: e.drill === 'all' ? `level:${l}` : `${e.drill}&level:${l}` }));
  const figs = `<div class="nhi-figs"><div><strong>${fmt(D.count)}</strong><small>${isA ? "agentes únicos" : "identidades únicas"}</small></div><div><strong>${fmt(D.levels.critical + D.levels.high)}</strong><small>riesgo alto o crítico</small></div><div><strong>${fmt(D.patterns)}</strong><small>patrones de desviación${cat && e.drill.startsWith('cat') ? ' de esta categoría' : ''}</small></div><div><strong>${fmt(D.events)}</strong><small>eventos asociados</small></div></div>`;
  const behav = D.patterns ? `<div class="nhi-grid c3" style="margin:14px 0 0">
    <div><div class="eyebrow" style="margin-bottom:6px">Recurrencia</div>${['isolated', 'emerging', 'recurring'].map(p => `<button class="lrow" data-action="nhi-push-drill" data-scope="${e.scope}" data-id="${esc(cat ? `${e.drill.startsWith('cat:') ? '' : e.drill + '&'}catpattern:${cat}:${p}` : `${e.drill === 'all' ? '' : e.drill + '&'}pattern:${p}`)}"><span class="sw" style="background:${p === 'recurring' ? '#c26a1a' : p === 'emerging' ? '#f2a84b' : '#f2d29a'}"></span><span class="nm">${PATTERN_LABEL[p]}</span><span class="v">${fmt(D.mix[p])}</span></button>`).join('')}</div>
    <div><div class="eyebrow" style="margin-bottom:6px">Momento de detección</div>${[['d7', 'Últimos 7 días'], ['d30', 'Hace 8–30 días'], ['older', 'Hace más de 30 días']].map(([k, l]) => `<div class="lrow static"><span class="sw" style="background:#4f7fd9;opacity:${k === 'd7' ? 1 : k === 'd30' ? .6 : .3}"></span><span class="nm">${l}</span><span class="v">${fmt(D.detect[k])}</span></div>`).join('')}<p class="micro muted" style="padding:2px 6px">Primera detección de cada patrón</p></div>
    <div><div class="eyebrow" style="margin-bottom:6px">Tipo de desviación</div>${D.cats.slice(0, 6).map(c => `<button class="lrow" data-action="nhi-push-drill" data-scope="${e.scope}" data-id="${esc(`${e.drill === 'all' || e.drill === 'cat:' + c.cat ? '' : e.drill + '&'}cat:${c.cat}`)}"><span class="sw" style="background:#f3935a"></span><span class="nm">${esc(catShort(c.cat))}</span><span class="v">${fmt(c.patterns)}</span></button>`).join('')}</div></div>` : '';
  const affected = `<div class="nhi-grid c3" style="margin:14px 0 0">
    <div><div class="eyebrow" style="margin-bottom:6px">Cloud accounts afectadas</div>${D.accounts.map(a => `<button class="lrow" data-action="nhi-project" data-id="${esc(a.id)}" data-tip="Abrir la ficha de la Cloud Account"><span class="sw" style="background:#2575f5"></span><span class="nm">${esc(a.name)}</span><span class="v">${fmt(a.count)}</span></button>`).join('') || '<p class="micro muted">—</p>'}</div>
    <div><div class="eyebrow" style="margin-bottom:6px">Aplicaciones de negocio</div>${D.apps.map(a => `<button class="lrow" data-action="nhi-apply" data-field="app" data-id="${esc(a.id)}" data-tip="Filtrar el dashboard por esta aplicación (sin ficha propia en CERTIK)"><span class="sw" style="background:#7a63f4"></span><span class="nm">${esc(a.name)}</span><span class="v">${fmt(a.count)}</span></button>`).join('') || '<p class="micro muted">Sin aplicación asociada</p>'}</div>
    <div><div class="eyebrow" style="margin-bottom:6px">Proyectos · cuentas · suscripciones</div>${D.scopes.map(a => `<button class="lrow" data-action="nhi-apply" data-field="scope" data-id="${esc(a.id)}" data-tip="Filtrar el dashboard por esta unidad nativa"><span class="sw" style="background:${PROV_COLOR[a.provider]}"></span><span class="nm">${esc(a.name)}</span><span class="v">${fmt(a.count)}</span></button>`).join('')}</div></div>`;
  const table = listTable(L, e.scope, 'nhi-page');
  const desc = `${fmt(D.count)} ${unit} con los filtros activos del dashboard · periodo de ${st.period} días`;
  return `${drawerHead(isA ? 'AGENTIC IDENTITIES · DETALLE' : 'NON-HUMAN IDENTITIES · DETALLE', esc(indTitle(e.drill, e.scope)), desc, `<div class="actions" style="margin-top:12px"><button class="btn primary sm" data-action="nhi-inventory">${icon('boxes', 'sm')} Ver en inventario</button>${anyCat !== null ? `<button class="btn outline sm" data-action="nhi-push-drill" data-scope="${e.scope}" data-id="cat:${cat}">${fmt(anyCat)} presentan esta desviación por cualquier motivo</button>` : ''}</div>`)}
  <div class="drawer-body">${figs}<div class="eyebrow" style="margin-bottom:6px">Distribución por riesgo</div>${stackBar(levelRows, D.count, e.scope, 'Riesgo')}<div class="legend-rows" style="display:grid;grid-template-columns:repeat(4,1fr)">${levelRows.map(r => `<button class="lrow" data-action="nhi-push-drill" data-scope="${e.scope}" data-id="${esc(r.drill)}"><span class="sw" style="background:${r.color}"></span><span class="nm">${LV[r.l]}</span><span class="v">${fmt(r.count)}</span></button>`).join('')}</div>
  ${evid}${behav}${affected}
  <div class="nhi-sec"><div class="space"><h3>${isA ? 'Agentes' : 'Identidades'} afectad${isA ? 'os' : 'as'}</h3><div class="searchbox" style="width:280px">${icon('search', 'sm')}<input id="nhi-dsearch" class="input" data-nhi-input="dsearch" placeholder="Buscar por nombre o id" value="${esc(e.search)}" autocomplete="off"></div></div>${table}</div></div>`;
}
function listTable(L, scope, pageAction) {
  if (!L.total) return `<div class="empty" style="padding:26px">Ningún elemento con estos criterios.</div>`;
  const rows = scope === 'agents'
    ? L.rows.map(r => `<tr class="click" data-action="nhi-open-agent" data-id="${esc(r.id)}" tabindex="0"><td class="nm">${esc(r.name)}<small>${esc(r.platform)} · ${r.execCount} identidad${r.execCount > 1 ? 'es' : ''} de ejecución${r.shared ? ' · compartida' : ''}</small></td><td>${cloudTag(r.provider)}</td><td>${ownerTxt(r.techOwner, r.techState)}</td><td>${ownerTxt(r.sponsor, r.sponsorState)}</td><td><span class="st ${r.purpose === 'validated' ? 'inside' : r.purpose === 'pending' ? 'outside' : 'unk'}">${PURPOSE_LABEL[r.purpose]}</span>${r.outPurpose ? '<br><span class="st violet">Fuera de propósito</span>' : ''}</td><td>${lvl(r.level)}</td><td>${stateTxt(r.perimState)}${r.primary ? `<br><span class="micro muted">${esc(catShort(r.primary))}</span>` : ''}</td></tr>`).join('')
    : L.rows.map(r => `<tr class="click" data-action="nhi-open-nhi" data-id="${esc(r.id)}" tabindex="0"><td class="nm">${esc(r.name)}<small>${esc(r.typeLabel)}${r.agentic ? ' · identidad agéntica' : ''}</small></td><td>${cloudTag(r.provider)}<div class="micro muted" style="margin-top:3px">${esc(r.scopeNative)}</div></td><td>${r.app ? esc(appName(r.app)) : '<span class="ev unknown">—</span>'}<div class="micro muted">${esc(r.env)}</div></td><td>${ownerTxt(r.owner, r.ownerState)}</td><td>${lvl(r.level)}</td><td>${stateTxt(r.perimState)}${r.primary ? `<br><span class="micro muted">${esc(catShort(r.primary))}${r.devCount > 1 ? ` +${r.devCount - 1}` : ''}</span>` : ''}</td><td class="small">${r.logs === 'none' ? '<span class="ev unknown">Sin registros</span>' : lastSeenTxt(r.lastSeen)}</td></tr>`).join('');
  const head = scope === 'agents' ? '<th>Agente</th><th>Cloud</th><th>Resp. técnico</th><th>Sponsor</th><th>Propósito</th><th>Riesgo</th><th>Comportamiento</th>' : '<th>Identidad</th><th>Cloud · ámbito</th><th>Aplicación</th><th>Responsable</th><th>Riesgo</th><th>Comportamiento</th><th>Última actividad</th>';
  return `<div class="panel" style="overflow:auto;margin-top:10px"><table class="nhi-table"><thead><tr>${head}</tr></thead><tbody>${rows}</tbody></table></div>
  <div class="pager"><span>${fmt(L.page * L.pageSize + 1)}–${fmt(Math.min(L.total, (L.page + 1) * L.pageSize))} de ${fmt(L.total)} · ordenado por riesgo</span><span class="actions"><button class="btn outline sm" data-action="${pageAction}" data-id="${L.page - 1}" ${L.page === 0 ? 'disabled' : ''}>Anterior</button><span>Página ${L.page + 1} / ${fmt(L.pages)}</span><button class="btn outline sm" data-action="${pageAction}" data-id="${L.page + 1}" ${L.page >= L.pages - 1 ? 'disabled' : ''}>Siguiente</button></span></div>`;
}

// ---------- Nivel 3: ficha de identidad no humana -------------------------------------------
const HABITUAL = [{ label: 'Servicios', tip: '<b>Servicios cloud habituales</b><br>Parte de su perímetro aprendido' }, { label: 'Operaciones', tip: '<b>Operaciones habituales</b><br>Parte de su perímetro aprendido' }, { label: 'Invocadores', tip: '<b>Invocadores habituales</b><br>Parte de su perímetro aprendido' }, { label: 'Origen', tip: '<b>Origen de ejecución habitual</b><br>Parte de su perímetro aprendido' }];
function identityDrawer(e) {
  const x = NHI.api.identity(nhiCtx(), e.id, nhiState().period);
  if (!x) return `${drawerHead('NON-HUMAN IDENTITY', 'Identidad no disponible', 'No existe en la organización activa.')}<div class="drawer-body"></div>`;
  const acc = getProject(x.account);
  const activeDevs = x.devs.filter(d => d.active);
  const model = { inside: HABITUAL, outside: activeDevs.map(d => ({ key: d.c, label: catShort(d.c), count: d.n, side: SIDE[d.c] || 'right', hc: x.level === 'critical' || x.level === 'high' ? .6 : .1, pattern: d.p, tip: `<b>${esc(catLabel(d.c))}</b><br>${PATTERN_LABEL[d.p]} · ${fmt(d.n)} eventos<br>Primera: hace ${d.f} d · última: hace ${d.l} d` })), noteval: [], purpose: null };
  const learned = x.perim === 'learned';
  const fence = `<div class="fence-mini">${fenceSvg(model, { single: true, static: true, muted: !learned, center: learned ? '' : PERIM_LABEL[x.perim], aria: 'Perímetro individual' })}</div>`;
  const devRows = x.devs.length ? `<div class="panel" style="overflow:auto"><table class="nhi-table"><thead><tr><th>Desviación</th><th>Patrón</th><th>Primera / última</th><th>Eventos</th><th>Estado</th></tr></thead><tbody>${x.devs.map(d => `<tr><td class="nm">${esc(catLabel(d.c))}<small>Evidencia: ${x.provider === 'AWS' ? 'CloudTrail' : x.provider === 'Azure' ? 'Azure Activity Log / Entra ID' : 'Cloud Audit Logs'}</small></td><td>${PATTERN_LABEL[d.p]}</td><td class="small">hace ${d.f} d · hace ${d.l} d</td><td class="num">${fmt(d.n)}</td><td>${d.active ? '<span class="st outside">Activa en el periodo</span>' : d.state === 'stopped' ? '<span class="st inside">Dejó de observarse</span>' : '<span class="st unk">Sin registros posteriores</span>'}</td></tr>`).join('')}</tbody></table></div>` : `<p class="small muted">${learned ? 'Sin desviaciones respecto a su perímetro en el histórico disponible.' : 'No evaluable: sin perímetro aprendido.'}</p>`;
  const credTxt = x.persist ? `${({ key: 'Clave de acceso', secret: 'Secreto de cliente', cert: 'Certificado' })[x.auth]} · ${x.credAge === null ? 'antigüedad desconocida' : `${x.credAge} días`}` : ({ managed: 'Gestionada por la plataforma', federated: 'Federada (sin secreto)', sts: 'Credenciales temporales (STS)' })[x.auth];
  const rot = !x.persist ? 'No aplica' : x.rotated === null ? (x.credAge === null ? 'Desconocida' : 'Sin rotación observada') : `Hace ${x.rotated} días`;
  const gov = [['Responsable', x.ownerState === 'assigned' ? `${esc(x.owner)} ${evTag('declared')}` : x.ownerState === 'none' ? evTag('absent') : evTag('unknown')],
    ['Aplicación de negocio', x.appObj ? `${esc(x.appObj.name)} ${evTag('declared')}` : x.appState === 'none' ? evTag('absent') : evTag('unknown')],
    ['Certificación', ({ certified: `Certificada · vence en ${x.certDue} d`, pending: `Pendiente · campaña vence en ${x.certDue} d`, expired: `Vencida hace ${-x.certDue} d`, none: 'Sin certificación definida' })[x.cert]],
    ['Justificación de uso', x.justif === 'documented' ? evTag('declared') : x.justif === 'missing' ? evTag('absent') : evTag('unknown')],
    ['Permisos de riesgo', x.riskyPending ? 'Pendientes de revisión' : x.priv === 'elevated' ? 'Revisados' : 'No aplica'],
    ['Estado de gobierno', GOV_LABEL[x.gov]]];
  const acc2 = [['Privilegios', x.priv === 'elevated' ? 'Elevados' : 'Estándar'], ['Recursos sensibles', x.sensitive ? 'Sí' : 'No'], ['Permisos sin uso', x.unusedPerms === null ? 'No evaluable' : `${x.unusedPerms}%`], ['Cargas de trabajo', x.workloads > 1 ? `${x.workloads} (compartida)` : '1'], ['Consumidores desconocidos', x.unknownConsumers === null ? 'No evaluable' : x.unknownConsumers], ['Última actividad', x.logs === 'none' ? 'Desconocida (sin registros)' : lastSeenTxt(x.lastSeen)]];
  const cov = [['Registros', ({ full: 'Cobertura completa', partial: 'Cobertura parcial', none: 'Sin registros' })[x.logs]], ['Histórico atribuible', `${x.hist} días`], ['Perímetro', PERIM_LABEL[x.perimState]], ['Ventana de aprendizaje', `${x.learningWindow} días`], ['Descubierta', x.discovered >= x.obsDays ? 'Inventario inicial' : `Hace ${x.discovered} días`], ['Origen', ORIGIN_LABEL[x.origin]]];
  const kv = arr => `<div class="kv">${arr.map(([a, b]) => `<div><span>${a}</span><span>${b}</span></div>`).join('')}</div>`;
  const kv1 = arr => `<div class="kv" style="grid-template-columns:1fr">${arr.map(([a, b]) => `<div><span>${a}</span><span>${b}</span></div>`).join('')}</div>`;
  const meter = (l, v) => `<div><small>${l}</small><div class="space"><b class="num">${v}/100</b>${lvl(NhiEngine.levelOf(v))}</div><div class="meter"><b style="width:${v}%;background:${LV_COLOR[NhiEngine.levelOf(v)]}"></b></div></div>`;
  return `${drawerHead('NON-HUMAN IDENTITY · FICHA', esc(x.name), `${esc(x.typeLabel)} · ${esc(x.scopeObj ? x.scopeObj.nativeId : '')} · ${esc(x.env)}`, `<div class="flex" style="margin-top:12px">${cloudTag(x.provider)} ${nhiRiskPill(x.risk)} ${x.agents.length ? pill(`Identidad de ejecución de ${x.agents.length} agente${x.agents.length > 1 ? 's' : ''}`, 'purple') : ''}</div>`)}
  <div class="drawer-body">
    <div class="panel panel-inner"><h3>Riesgo</h3><p class="small" style="margin-bottom:12px">Resultado del motor de riesgo de CERTIK, separado por origen.</p><div class="riskparts">${meter('De la propia identidad', x.rId)}${meter('De sus accesos', x.rAcc)}${meter('De su comportamiento', x.rBeh)}</div></div>
    <div class="panel panel-inner" style="margin-top:14px"><h3>¿Cómo actúa esta identidad?</h3><div class="relationship"><div class="relbox"><span>CREDENCIAL</span><strong>${esc(credTxt)}</strong></div>${icon('arrow')}<div class="relbox"><span>IDENTIDAD</span><strong>${esc(x.typeLabel)}</strong></div>${icon('arrow')}<div class="relbox"><span>ÁMBITO</span><strong>${esc(x.scopeObj ? x.scopeObj.nativeId : '')}</strong></div>${icon('arrow')}<div class="relbox"><span>CLOUD ACCOUNT</span><strong>${esc(acc ? acc.name : x.account)}</strong></div></div>${kv([['Rotación', rot], ...acc2])}</div>
    <div class="nhi-sec"><h3>Perímetro de comportamiento</h3><p class="sub">Comportamiento habitual aprendido (dentro de la valla) y desviaciones activas en el periodo (fuera).</p>${fence}</div>
    <div class="nhi-sec"><h3>Desviaciones y evidencias</h3><p class="sub">Una desviación histórica no implica una operación no autorizada.</p>${devRows}</div>
    <div class="nhi-grid c2 nhi-sec"><div class="panel panel-inner"><h3>Gobierno</h3>${kv1(gov)}</div><div class="panel panel-inner"><h3>Cobertura de la información</h3>${kv1(cov)}</div></div>
    ${x.agents.length ? `<div class="nhi-sec"><h3>Agentes que la usan como identidad de ejecución</h3>${x.agents.map(a => `<button class="lrow" data-action="nhi-open-agent" data-id="${esc(a.id)}"><span class="sw" style="background:#9b87ff"></span><span class="nm">${esc(a.name)} · ${esc(a.platform)}</span><span class="v">${PURPOSE_LABEL[a.purpose]}</span></button>`).join('')}</div>` : ''}
    <div class="actions" style="margin-top:20px">${nhiState().stack.length > 1 ? `<button class="btn outline" data-action="nhi-back">Volver</button>` : `<button class="btn outline" data-action="nhi-close">Volver al dashboard</button>`}${acc ? `<button class="btn primary" data-action="nhi-project" data-id="${acc.id}">${icon('cloud', 'sm')} Ver Cloud Account</button>` : ''}</div></div>`;
}

// ---------- Nivel 3: ficha de agente -------------------------------------------------------
function agentDrawer(e) {
  const a = NHI.api.agent(nhiCtx(), e.id, nhiState().period);
  if (!a) return `${drawerHead('AGENTIC IDENTITY', 'Agente no disponible', 'No existe en la organización activa.')}<div class="drawer-body"></div>`;
  const acc = getProject(a.account);
  const act = a.devs.filter(d => d.active);
  const habitualOP = a.outPurpose.filter(o => o.habitual), newOP = a.outPurpose.filter(o => !o.habitual);
  const model = {
    inside: HABITUAL.slice(0, habitualOP.length ? 3 : 4),
    outside: [...act.map(d => ({ key: d.c, label: catShort(d.c), count: d.n, side: SIDE[d.c] || 'right', hc: a.level === 'critical' || a.level === 'high' ? .6 : .1, pattern: d.p, tip: `<b>${esc(catLabel(d.c))}</b><br>${PATTERN_LABEL[d.p]} · ${fmt(d.n)} eventos` })),
],
    noteval: [], purpose: habitualOP.length && a.perim === 'learned' ? { count: undefined, drill: null, tip: `<b>Habitual, no justificado por su propósito</b><br>${habitualOP.map(o => esc(catLabel(o.c)) + ` · desde hace ${o.since} d`).join('<br>')}` } : null
  };
  const learned = a.perim === 'learned';
  const fence = `<div class="fence-mini">${fenceSvg(model, { single: true, static: true, muted: !learned, center: learned ? '' : PERIM_LABEL[a.perim], aria: 'Perímetro individual del agente' })}</div>`;
  const kv = arr => `<div class="kv" style="grid-template-columns:1fr">${arr.map(([x, y]) => `<div><span>${x}</span><span>${y}</span></div>`).join('')}</div>`;
  const rel = (arr, f) => arr.length ? arr.map(f).join('') : '<p class="micro muted">Sin relaciones registradas.</p>';
  return `${drawerHead('AGENTIC IDENTITY · FICHA', esc(a.name), `${esc(a.platform)} · ${esc(a.scopeObj ? a.scopeObj.nativeId : '')} · ${esc(a.env)}`, `<div class="flex" style="margin-top:12px">${cloudTag(a.provider)} ${nhiRiskPill(a.risk)} ${a.shared ? pill('Identidad de ejecución compartida', 'red') : ''}</div>`)}
  <div class="drawer-body">
    <div class="nhi-grid c2" style="margin-bottom:0"><div class="panel panel-inner"><h3>Quién responde</h3>${kv([['Responsable técnico', a.techState === 'assigned' ? `${esc(a.techOwner)} ${evTag('declared')}` : a.techState === 'none' ? evTag('absent') : evTag('unknown')], ['Responsable funcional (sponsor)', a.sponsorState === 'assigned' ? `${esc(a.sponsor)} ${evTag('declared')}` : a.sponsorState === 'none' ? evTag('absent') : evTag('unknown')], ['Estado de gobierno', GOV_LABEL[a.gov]], ['Atribución de actividad', ({ full: 'Completa', partial: 'Parcial', none: 'Sin atribución' })[a.attribution]]])}</div>
    <div class="panel panel-inner"><h3>Para qué existe</h3><p class="small" style="margin:4px 0 8px"><span class="st ${a.purpose === 'validated' ? 'inside' : a.purpose === 'pending' ? 'outside' : 'unk'}">${PURPOSE_LABEL[a.purpose]}</span></p><p class="small">${a.purposeText ? esc(a.purposeText) : 'Sin propósito declarado: no se puede contrastar su actividad.'}</p>
      ${a.outPurpose.length ? a.outPurpose.map(o => `<div class="violet-row static"><span>${esc(catLabel(o.c))}<small>${o.habitual ? `Habitual desde hace ${o.since} días: dentro de su valla, no justificado por su propósito` : `Actividad nueva (hace ${o.since} días) fuera del propósito`}</small></span><strong style="font-size:12px">${o.habitual ? 'HABITUAL' : 'NUEVA'}</strong></div>`).join('') : a.purpose === 'validated' ? '<p class="micro muted" style="margin-top:8px">Actividad observada coherente con el propósito validado.</p>' : ''}</div></div>
    <div class="nhi-sec"><h3>Identidades técnicas de ejecución</h3><p class="sub">Principales cloud existentes que ejecutan el agente. No se duplican en el inventario.</p>${a.exec.map(x => `<button class="lrow" data-action="nhi-open-nhi" data-id="${esc(x.id)}"><span class="sw" style="background:${TYPE_COLOR[x.type]}"></span><span class="nm">${esc(x.name)} · ${esc(x.typeLabel)}${x.sharedAgents > 1 ? ` · usada por ${x.sharedAgents} agentes` : ''}${x.workloads > 1 ? ` · ${x.workloads} cargas` : ''}</span><span class="v">${lvl(x.level)}</span></button>`).join('')}</div>
    <div class="nhi-sec"><h3>Perímetro de comportamiento</h3><p class="sub">Habitual dentro de la valla; desviaciones fuera. En violeta, comportamiento habitual no justificado por su propósito validado.${newOP.length ? ` La actividad nueva fuera de propósito (${newOP.length}) se detalla en «Para qué existe».` : ''}</p>${fence}</div>
    <div class="nhi-grid c3 nhi-sec"><div><div class="eyebrow" style="margin-bottom:6px">Invocadores</div>${rel(a.invokers, x => `<div class="lrow static"><span class="sw" style="background:#7cd8ff"></span><span class="nm">${esc(x.name)}<br><span class="micro muted">${NhiData.INVOKER_KINDS[x.kind]}</span></span><span class="v">${evTag(x.evidence)}</span></div>`)}</div>
      <div><div class="eyebrow" style="margin-bottom:6px">Herramientas · APIs · recursos</div>${rel(a.tools, t => `<div class="lrow static"><span class="sw" style="background:${t.sensitive ? '#ef5870' : '#8ea0bd'}"></span><span class="nm">${esc(t.name)}<br><span class="micro muted">${t.ext ? 'Externa' : 'Interna'}${t.sensitive ? ' · sensible' : ''}</span></span><span class="v">${evTag(t.evidence)}</span></div>`)}</div>
      <div><div class="eyebrow" style="margin-bottom:6px">Agentes invocados · delegación</div>${rel(a.invokedAgents, b => `<button class="lrow" data-action="nhi-open-agent" data-id="${esc(b.id)}"><span class="sw" style="background:#2fd3b1"></span><span class="nm">${esc(b.name)}</span><span class="v">${evTag(b.evidence)}</span></button>`)}${a.delegation.mode !== 'none' ? `<div class="lrow static"><span class="sw" style="background:#f2a84b"></span><span class="nm">${a.delegation.mode === 'impersonation' ? 'Suplanta a' : 'Actúa en nombre de'} ${esc(a.delegation.target)}</span><span class="v">${evTag(a.delegation.evidence)}</span></div>` : ''}</div></div>
    <div class="nhi-sec"><h3>Desviaciones</h3>${a.devs.length ? `<div class="panel" style="overflow:auto"><table class="nhi-table"><thead><tr><th>Desviación</th><th>Patrón</th><th>Primera / última</th><th>Eventos</th><th>Estado</th></tr></thead><tbody>${a.devs.map(d => `<tr><td class="nm">${esc(catLabel(d.c))}<small>Evidencia: telemetría ${esc(a.platform)}</small></td><td>${PATTERN_LABEL[d.p]}</td><td class="small">hace ${d.f} d · hace ${d.l} d</td><td class="num">${fmt(d.n)}</td><td>${d.active ? '<span class="st outside">Activa en el periodo</span>' : '<span class="st unk">Sin registros posteriores</span>'}</td></tr>`).join('')}</tbody></table></div>` : `<p class="small muted">${learned ? 'Sin desviaciones respecto a su perímetro.' : 'No evaluable: sin perímetro aprendido.'}</p>`}</div>
    <div class="actions" style="margin-top:20px">${nhiState().stack.length > 1 ? `<button class="btn outline" data-action="nhi-back">Volver</button>` : `<button class="btn outline" data-action="nhi-close">Volver al dashboard</button>`}${acc ? `<button class="btn primary" data-action="nhi-project" data-id="${acc.id}">${icon('cloud', 'sm')} Ver Cloud Account</button>` : ''}</div></div>`;
}

// ---------- Inventario: pestañas Cloud accounts / NHI / Agentes ----------------------------
function nhiInventoryView() {
  const t = session.invTab || 'accounts';
  const sw = `<div class="tabbar inv-switch"><button class="${t === 'accounts' ? 'active' : ''}" data-action="nhi-invtab" data-id="accounts">Cloud accounts</button><button class="${t === 'nhi' ? 'active' : ''}" data-action="nhi-invtab" data-id="nhi">Identidades no humanas</button><button class="${t === 'agents' ? 'active' : ''}" data-action="nhi-invtab" data-id="agents">Agentes</button></div>`;
  if (t === 'accounts') return sw + inventory();
  nhiEnsure();
  const inv = session.nhiInv;
  let L;
  try { L = NHI.api.list(nhiCtx(), { scope: inv.scope, filters: inv.filters, period: inv.period, drill: inv.drill, page: inv.page, pageSize: 50, search: inv.search }); }
  catch (er) { return sw + `<div class="panel empty">${esc(er.message)}</div>`; }
  const st = nhiState();
  const chips = Object.entries(inv.filters).flatMap(([k, vals]) => (vals || []).map(v => `<span class="nhi-chip">${esc(filterName(k, st))}: ${esc(nhiLabel(k, v))}<button data-action="nhi-inv-fremove" data-field="${k}" data-id="${esc(v)}" aria-label="Quitar filtro">${icon('x', 'tiny')}</button></span>`));
  if (inv.drill && inv.drill !== 'all') chips.unshift(`<span class="nhi-chip" style="background:#f2efff;border-color:#e2dbff;color:#4b3d99">Indicador: ${esc(indTitle(inv.drill, inv.scope))}<button data-action="nhi-inv-drillclear" aria-label="Quitar indicador">${icon('x', 'tiny')}</button></span>`);
  return `${sw}${pageIntro('CLOUD INVENTORY', inv.scope === 'agents' ? 'Inventario de agentes' : 'Inventario de identidades no humanas', `${fmt(L.total)} ${inv.scope === 'agents' ? 'agentes' : 'identidades'} · periodo de actividad de ${inv.period} días · datos de demostración`, `<button class="btn outline" data-action="nhi-back-dashboard">${icon('dashboard', 'sm')} Volver al dashboard NHI</button>`)}
  <div class="nhi-chips">${chips.join('')}${chips.length ? `<button class="btn flat sm" data-action="nhi-inv-reset">${icon('refresh', 'sm')} Ver inventario completo</button>` : ''}<div class="searchbox" style="margin-left:auto;width:320px">${icon('search', 'sm')}<input id="nhi-isearch" class="input" data-nhi-input="isearch" placeholder="Buscar por nombre o id" value="${esc(inv.search)}" autocomplete="off"></div></div>
  ${listTable(L, inv.scope, 'nhi-inv-page')}`;
}

// ---------- Navegación lateral --------------------------------------------------------------
function nhiSideNav() {
  const open = session.navDashOpen !== false;
  const v = session.view;
  const link = (id, ic, n, cls = '') => `<button class="nav-link ${v === id ? 'active' : ''} ${cls}" data-action="nav" data-id="${id}" title="${n}">${icon(ic)}<span class="navtext">${n}</span></button>`;
  return `<div class="nav-group ${open ? 'open' : ''}"><button class="nav-link ${v === 'dashboard' || v === 'nhi' ? 'active' : ''}" data-action="nhi-navgroup" aria-expanded="${open}" title="Dashboard">${icon('dashboard')}<span class="navtext">Dashboard</span>${icon('chevdown', 'tiny chev')}</button>
  <div class="nav-sub">${link('dashboard', 'layers', 'Dashboard general')}${link('nhi', 'bot', 'Identidades no humanas (NHI)')}</div></div>${link('inventory', 'boxes', 'Inventario')}${link('campaigns', 'clipboard', 'Campañas')}`;
}

// ---------- Acciones ---------------------------------------------------------------------------
function nhiAct(action, el) {
  const st = nhiState(), id = el.dataset.id, field = el.dataset.field;
  const toggle = (obj, k, v) => { const a = new Set(obj[k] || []); a.has(v) ? a.delete(v) : a.add(v); if (a.size) obj[k] = [...a]; else delete obj[k]; };
  switch (action) {
    case 'nhi-navgroup': {
      // En pantallas estrechas (menú compacto) abre directamente el dashboard NHI.
      if (window.innerWidth <= 1000) { navigate(session.view === 'nhi' ? 'dashboard' : 'nhi'); break; }
      session.navDashOpen = session.navDashOpen === false; render(); break;
    }
    case 'nhi-tab': st.tab = id; st.open = null; render(); break;
    case 'nhi-fopen': st.open = st.open === id ? null : id; st.fsearch = ''; render(); document.getElementById('nhi-fsearch')?.focus(); break;
    case 'nhi-fopt': toggle(st.filters, field, id); if (field === 'provider') { ['type', 'scope'].forEach(k => { if (st.filters[k] && st.filters.provider) { const prov = new Set(st.filters.provider); st.filters[k] = st.filters[k].filter(v => prov.has(k === 'type' ? NhiData.NHI_TYPES[v].provider : (NHI.scopeMap.get(v) || {}).provider)); if (!st.filters[k].length) delete st.filters[k]; } }); } render(); break;
    case 'nhi-fclear': delete st.filters[id]; render(); break;
    case 'nhi-fremove': toggle(st.filters, field, id); render(); break;
    case 'nhi-freset': st.filters = {}; st.open = null; render(); break;
    case 'nhi-period': st.period = Number(id); render(); break;
    case 'nhi-drill': nhiPush({ type: 'drill', scope: el.dataset.scope === 'agents' ? 'agents' : 'nhi', drill: id }); break;
    case 'nhi-push-drill': nhiPush({ type: 'drill', scope: el.dataset.scope === 'agents' ? 'agents' : 'nhi', drill: id }); break;
    case 'nhi-open-nhi': nhiPush({ type: 'nhi', id }); break;
    case 'nhi-open-agent': nhiPush({ type: 'agent', id }); break;
    case 'nhi-back': nhiBack(); break;
    case 'nhi-crumb': saveDrawerScroll(); st.stack = st.stack.slice(0, Number(id) + 1); render(); restoreDrawerScroll(); break;
    case 'nhi-close': st.stack = []; session.drawer = null; render(); break;
    case 'nhi-page': { const t = nhiTop(); if (t) { saveDrawerScroll(); t.page = Math.max(0, Number(id)); render(); restoreDrawerScroll(); } break; }
    case 'nhi-project': saveDrawerScroll(); session.drawer = 'project'; session.projectId = id; session.projectTab = 'overview'; render(); break;
    case 'nhi-apply': { st.filters[field] = [...new Set([...(st.filters[field] || []), id])]; st.stack = []; session.drawer = null; render(); toast(`Filtro aplicado: ${nhiLabel(field, id)}`); break; }
    case 'nhi-inventory': { const t = nhiTop(); if (!t) break; saveDrawerScroll(); st.scrollY = window.scrollY; session.nhiInv = { scope: t.scope, drill: t.drill, filters: JSON.parse(JSON.stringify(st.filters)), period: st.period, page: 0, search: '' }; session.invTab = t.scope; st.returnStack = st.stack.slice(); st.stack = []; session.drawer = null; session.view = 'inventory'; render(); jumpTo(0); break; }
    case 'nhi-invtab': {
      session.invTab = id;
      if (id !== 'accounts' && (!session.nhiInv || session.nhiInv.scope !== id)) session.nhiInv = { scope: id, drill: 'all', filters: JSON.parse(JSON.stringify(st.filters)), period: st.period, page: 0, search: '' };
      render(); break;
    }
    case 'nhi-inv-page': session.nhiInv.page = Math.max(0, Number(id)); render(); jumpTo(0); break;
    case 'nhi-inv-fremove': toggle(session.nhiInv.filters, field, id); session.nhiInv.page = 0; render(); break;
    case 'nhi-inv-drillclear': session.nhiInv.drill = 'all'; session.nhiInv.page = 0; render(); break;
    case 'nhi-inv-reset': session.nhiInv.drill = 'all'; session.nhiInv.filters = {}; session.nhiInv.page = 0; render(); break;
    case 'nhi-back-dashboard': {
      session.view = 'nhi';
      // Restaura el punto exacto de la investigación: filtros, panel de detalle y desplazamiento.
      if (st.returnStack && st.returnStack.length) { st.stack = st.returnStack; session.drawer = 'nhi'; }
      st.returnStack = null; render(); jumpTo(st.scrollY || 0); restoreDrawerScroll(); break;
    }
    default: break;
  }
}
// Cierre del cajón: si se cerró una ficha existente abierta desde el dashboard, vuelve al panel anterior.
function nhiOnCloseDrawer() {
  const st = nhiState();
  if (session.drawer === 'project' && st.stack.length) { session.drawer = 'nhi'; render(); restoreDrawerScroll(); return true; }
  if (session.drawer === 'nhi') { st.stack = []; session.drawer = null; render(); return true; }
  st.stack = []; // se cerró otro cajón: el contexto NHI anterior ya no aplica
  return false;
}

// ---------- Eventos ----------------------------------------------------------------------------
document.addEventListener('click', e => {
  const st = session.nhi;
  if (st && st.open && !e.target.closest('.nhi-pop') && !e.target.closest('[data-action="nhi-fopen"]') && !e.target.closest('[data-action="nhi-fopt"]')) { st.open = null; render(); }
});
function refocus(id, pos) { const n = document.getElementById(id); if (n) { n.focus(); try { n.setSelectionRange(pos, pos); } catch (er) { } } }
document.addEventListener('input', e => {
  const k = e.target.dataset && e.target.dataset.nhiInput; if (!k || k === 'scenario') return;
  const val = e.target.value, pos = e.target.selectionStart, st = nhiState();
  if (k === 'fsearch') { st.fsearch = val; render(); refocus('nhi-fsearch', pos); }
  if (k === 'dsearch') { const t = nhiTop(); if (t) { t.search = val; t.page = 0; const sc = document.querySelector('.drawer')?.scrollTop; render(); const d = document.querySelector('.drawer'); if (d) d.scrollTop = sc; refocus('nhi-dsearch', pos); } }
  if (k === 'isearch') { session.nhiInv.search = val; session.nhiInv.page = 0; render(); refocus('nhi-isearch', pos); }
});
document.addEventListener('change', e => {
  if (e.target.dataset && e.target.dataset.nhiInput === 'scenario') {
    NHI.scenario = e.target.value; const st = nhiState(); st.filters = {}; st.stack = []; st.open = null; session.drawer = null;
    render(); toast(`Escenario de demostración: ${NhiData.SCENARIOS[NHI.scenario].label}`);
  }
});
document.addEventListener('keydown', e => {
  if ((e.key === 'Enter' || e.key === ' ') && e.target.matches && e.target.matches('g[data-action],tr[data-action]')) { e.preventDefault(); act(e.target.dataset.action, e.target); }
  if (e.key === 'Escape' && session.nhi && session.nhi.open) { session.nhi.open = null; render(); e.stopPropagation(); }
}, true);
// Tooltip compartido para nodos, segmentos y gráficas.
(function () {
  let tip;
  document.addEventListener('mouseover', e => {
    const t = e.target.closest && e.target.closest('[data-tip]');
    if (!t) { if (tip) tip.style.display = 'none'; return; }
    if (!tip) { tip = document.createElement('div'); tip.className = 'nhi-tip'; document.body.appendChild(tip); }
    tip.innerHTML = t.dataset.tip; tip.style.display = 'block';
  });
  document.addEventListener('mousemove', e => { if (tip && tip.style.display === 'block') { const x = Math.min(window.innerWidth - tip.offsetWidth - 12, e.clientX + 14), y = Math.min(window.innerHeight - tip.offsetHeight - 12, e.clientY + 14); tip.style.left = x + 'px'; tip.style.top = y + 'px'; } });
  document.addEventListener('scroll', () => { if (tip) tip.style.display = 'none'; }, true);
})();
