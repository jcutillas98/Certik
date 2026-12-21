# Dashboard de identidades no humanas (NHI) e identidades agénticas

## Estado de partida

El repositorio contenía una única demo autónoma (`index.html`, CERTIK) con identidades **humanas**, 4 cloud accounts y
campañas de certificación. **No existían** fichas NHI ni agénticas, la valla de comportamiento, un modelo de datos NHI
ni backend. Por eso:

- El modelo de datos NHI/agentes se ha definido aquí (`nhi/nhi-data.js`) como contrato explícito.
- Las fichas individuales NHI y de agente se han creado sobre el patrón de cajón existente (`.drawer`, `.relationship`),
  y la valla se implementa **una sola vez** (`fenceSvg`) y se usa en el observatorio global y en las fichas.
- La capa de servicio (`nhi/nhi-engine.js`) emula los endpoints de backend.

Si existe otro repositorio con las fichas definitivas de Skycer, la integración consiste en sustituir `nhi-data.js` por
el adaptador de los datos reales y `fenceSvg` por el componente de la ficha. El contrato del motor no cambia.

## Arquitectura

| Fichero | Papel |
|---|---|
| `nhi/nhi-data.js` | Contrato de datos + generador determinista del **entorno de demostración** (escenarios: 120, 25.000, 100.000, cobertura parcial y sin datos). |
| `nhi/nhi-engine.js` | Capa de servicio: `summary`, `facets`, `list`, `drillDetail`, `identity` y `agent`. Equivale a `GET /orgs/:org/nhi/...`. |
| `nhi/nhi-ui.js` | Vista agregada (nivel 1): filtros, KPIs, distribución, observatorio, evolución, exposición, gobierno, cobertura, propósito y relaciones. |
| `nhi/nhi-detail.js` | Nivel 2 (panel de detalle), nivel 3 (fichas), inventario filtrado, acciones y conservación del contexto. |
| `nhi/nhi.css` | Extiende los tokens existentes; no introduce un sistema de diseño nuevo. |

- **El navegador no recibe eventos ni relaciones en bruto**: sólo agregados y páginas de 25 o 50 filas. El mapa de
  relaciones recibe los 8 agentes de mayor riesgo y los totales del conjunto.
- **Un único registro de predicados** define cada indicador: el mismo predicado calcula el KPI, la agrupación, el listado
  y «Ver en inventario». Por eso las cifras coinciden por construcción, y así lo verifican los tests.
- **Sin un segundo motor**: el riesgo (`risk`, `rId`, `rAcc`, `rBeh`) y el estado del perímetro (`perim`, `devs`) se leen
  como resultados de la plataforma. El riesgo de un agente es el máximo del riesgo ya calculado de sus identidades de ejecución.
- **Multitenant y permisos**: toda llamada exige `{org, role}`. Una organización no resuelve ids de otra, y un rol no
  autorizado provoca `AccessError`. La demo carga una segunda organización (`globex`) para comprobarlo.
- Los derivados se cachean por periodo y los resúmenes por combinación de filtros. Con 100.000 identidades, el resumen
  en frío tarda unos 0,3–0,6 s y el cambio de escenario o de periodo, unos 0,6 s.

## Modelo y criterios

- **Agente ≠ identidad**: un agente referencia por `execIds` principales existentes. «Identidades agénticas» cuenta
  principales únicos y la pestaña agéntica cuenta agentes, mostrando ambos números juntos.
- **Desconocido explícito**: `ownerState`, `appState` y `justif` distinguen *asignado/documentado*, *ausencia confirmada*
  y *desconocido*. Otros campos usan `null` cuando la fuente no permite calcular el valor: `unknownConsumers`,
  `unusedPerms`, `credAge` y `lastSeen` (sin registros).
- **Riesgo**: se usa la escala existente (≥ 75 alto, ≥ 45 medio). Se añade *crítico* (≥ 90) dentro de la misma escala.
- **Autenticación de riesgo** (criterio aplicado): clave de acceso o secreto estático. No lo son los certificados,
  la federación, las identidades gestionadas ni las credenciales temporales.
- **Periodo frente a aprendizaje**: el periodo de actividad (7, 30 o 90 días) filtra los indicadores de periodo. El perímetro
  se aprende con una ventana fija de 90 días y un mínimo de 14 días de histórico. Cada KPI indica si es «Inventario actual» o «Últimos N días».
- **Comparativa** con el periodo anterior: sólo si hay ≥ 2×periodo de histórico. Se calcula para *nuevas* y *con desviaciones*.
  No se muestra una variación del inventario total porque no hay instantáneas históricas.
- **Desviaciones que dejan de observarse**: sólo si la identidad siguió generando registros completos después. Si no hay
  registros, el estado es «sin registros posteriores», nunca «resuelta».
- **Motivo principal** (agrupación excluyente del observatorio), en este orden: credenciales → origen de ejecución →
  delegación → identidad de ejecución → invocadores → relaciones → agentes invocados → herramientas → proyectos →
  servicios → operaciones → recursos → horario/volumen. El panel de cada agrupación ofrece también el recuento «por
  cualquier motivo», además de los patrones y eventos.
- **Patrones**: aislada, tendencia emergente (primera detección < 14 días, varios eventos) y recurrente (semanas).
- **Propósito frente a comportamiento**: `outPurpose[].habitual` marca la actividad dentro de la valla que no está justificada
  por el propósito validado. Se representa en violeta *dentro* de la valla.
- **Sin perímetro evaluable** (aprendizaje en curso, histórico insuficiente, sin registros): zona independiente, nunca
  contada como normal ni como anómala. Si no hay ningún perímetro, el KPI muestra «No evaluable», no «0».

## Navegación

1. **Vista agregada** → cualquier KPI, segmento, nodo, gráfica o fila.
2. **Panel de detalle** (cajón): recuentos, riesgo, recurrencia, momento de detección, tipo de desviación, cloud accounts,
   aplicaciones y unidades nativas, listado paginado con búsqueda, criterio y evidencia, y «Ver en inventario».
3. **Ficha**: NHI, agente o la ficha **existente** de Cloud Account (`openProject`). Al cerrar la ficha de Cloud Account se
   vuelve al panel NHI anterior. Se conserva la pila de paneles, su desplazamiento, los filtros y el desplazamiento de la
   página, también al ir y volver del inventario.

Las aplicaciones de negocio no tienen ficha propia en CERTIK. En lugar de abrir una ficha, aplican el filtro al dashboard.

## Limitaciones de datos (para el entorno real)

| Indicador | Datos necesarios |
|---|---|
| Consumidores de credenciales desconocidos | Registros con origen de la llamada: CloudTrail `sourceIPAddress`/`userAgent`, Audit Logs `callerIp` y, en Azure, sign-in logs de service principals. |
| Accesos aparentemente sin uso | 30+ días de registros completos, incluidos los Data Access logs. |
| Certificación vencida | Campañas con vencimiento definido. Sin él, se informa «sin certificación definida». |
| Delegación, herramientas y agentes invocados | Telemetría de la plataforma agéntica (Bedrock, AI Foundry, Vertex). Sin ella no se infieren relaciones. |
| Atribución de actividad del agente | Correlación entre la telemetría agéntica y los registros cloud de su identidad de ejecución. |
| Variación del inventario total | Instantáneas históricas del inventario (hoy sólo hay fecha de descubrimiento). |
| Ficha de aplicación de negocio | No existe en CERTIK; se usa un filtro. |

## Pruebas

```
node --test tests/nhi-engine.test.js   # 58 pruebas de coherencia, aislamiento, volumetría y estados sin datos
node tests/e2e/run-e2e.js              # regresión de la demo existente + flujos NHI en Chromium
```
