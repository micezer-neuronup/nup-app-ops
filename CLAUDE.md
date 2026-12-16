# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Visión general

Herramientas internas de operaciones de NeuronUP. Hay dos aplicaciones, que se despliegan con `docker-compose.yml` en la raíz:

- **`backend-integration/`**: servidor Express (`server/server.js`, puerto 3001) más jobs en Python (`scripts/`) que el propio servidor lanza por cron. Va en un único contenedor (`backend-integration/dockerfile`: Node 18 con un venv de Python en `/opt/venv`).
- **`dashboard/`**: Next.js 16 (App Router) con Tailwind v4, Radix/shadcn y Recharts. Puerto 3000, build `output: 'standalone'`.
- **Infraestructura**: PostgreSQL 15 (`postgres-michael`) y Redis 7 (`redis-michael`). Todos los servicios están en la red `network-michael`.

`dashboard/AGENTS.md` (lo genera `next dev`) avisa de que esta versión de Next tiene cambios incompatibles. Antes de escribir código de Next, lee la guía correspondiente en `dashboard/node_modules/next/dist/docs/`. Por ejemplo, en `next/image` `priority` está obsoleto y se usa `preload`.

## Comandos

### Dashboard (`cd dashboard`)
```bash
npm run dev          # next dev en :3000
npm run build        # build standalone
npx tsc --noEmit     # comprobación de tipos (la forma fiable de validar cambios)
```
- `npm run lint` / ESLint falla con "Converting circular structure to JSON". Es un problema de configuración que ya existía y no tiene que ver con tus cambios.
- No hay tests automatizados en el repo.

### Servidor (`cd backend-integration/server`)
```bash
NODE_ENV=development node server.js   # carga ../.env.development (NODE_ENV=production carga ../.env.production)
```
- El cliente de Stripe se crea en la primera línea de `server.js`, antes de que dotenv cargue el `.env`. Por eso `STRIPE_SECRET_KEY` tiene que venir del entorno del proceso.
- Para arrancarlo fuera de Docker contra los contenedores locales:
  `STRIPE_SECRET_KEY=... DB_HOST=localhost REDIS_HOST=localhost PORT=3001 node server.js`

### Jobs de Python (`cd backend-integration/scripts/opportunities`)
Un subdirectorio por módulo (`assessment/`, `sessions/`) y el código común en `shared/`. Cada script añade `scripts/opportunities` al `sys.path` para importar `shared.*`.
```bash
DB_HOST=localhost ../venv/bin/python assessment/opportunity_detector.py --dry-run   # semanal: imprime el pool y los candidatos, no escribe nada
DB_HOST=localhost ../venv/bin/python assessment/opportunity_detector.py             # semanal: escribe en la BD
DB_HOST=localhost ../venv/bin/python assessment/daily_usage_detector.py             # diario
DB_HOST=localhost ../venv/bin/python sessions/sessions_detector.py --dry-run        # semanal (Sesiones)
```
- Todos los scripts cargan `backend-integration/.env.development` con `load_dotenv`. Las variables que ya existen en el entorno tienen prioridad, y así funcionan en el contenedor.
- La llamada a la Ops API tarda unos 3 minutos (cerca de 385 páginas).
- El venv local está en `backend-integration/scripts/venv` y las dependencias en `scripts/requirements.txt`.

### Docker
`docker compose up -d --build server-michael` (o `dashboard-michael`) desde la raíz.
- Los `.env.*` y `docker-compose*.yml` están en `.gitignore`.
- **Base de datos (`michael_db`)**, cuatro esquemas (migraciones 008 y 009); el `search_path` de la BD es `core, analytics, opportunities, billing, public`, así que el código no cualifica los nombres (las consultas nuevas pueden hacerlo):
  - `core`: `centers`, `subscriptions`, `subscription_items`, `subscription_events`.
  - `analytics`: `events`, `daily_stats`, `feature_requests`, `fetch_metadata`, `center_profile` (migración 013).
  - `opportunities`: `commercial_opportunity`, `opportunity_detections`.
  - `billing`: `invoices`, `invoice_items`, `credit_notes`, `credit_note_items`, `products`, `sync_state` (facturas y abonos de Zoho copiados de HubSpot; ver Flujo de datos).
  - `backend-integration/server/db/schema.sql`: la estructura completa, para crear una BD vacía. Si una migración cambia la estructura, actualizarlo en el mismo cambio.
  - Tras cambiar el `search_path` o mover tablas, reiniciar el servidor: el pool de pg conserva conexiones con el anterior.
- Las migraciones SQL (`backend-integration/server/db/migrations/`) se aplican a mano con `psql`. No hay un runner de migraciones. La cabecera de cada una dice si va antes o después del rebuild (p. ej. 004 antes, 005 justo después).

## Arquitectura

### Flujo de datos
1. **Ingesta con cron**: los crons se definen en `server.js` con `node-cron` y lanzan los scripts con `spawn`.

   | Horario | Job |
   |---|---|
   | 06:00 diario | `scripts/amplitude/daily_events.py`: eventos de Amplitude a la tabla `daily_stats`, una fila por centro y día, y el perfil de cada centro a `center_profile`. Procesa todos los días pendientes desde `fetch_metadata` (si una ejecución falla, la siguiente se pone al día) |
   | Lunes 06:00 | `scripts/opportunities/assessment/opportunity_detector.py`: detección semanal de oportunidades de Assessment |
   | Lunes 06:30 | `scripts/opportunities/sessions/sessions_detector.py`: detección semanal de oportunidades de Sesiones |
   | Lunes 06:45 | `scripts/opportunities/retention/retention_detector.py`: detección semanal de oportunidades de Retención (no llama a la Ops API) |
   | 07:00 diario | `scripts/opportunities/assessment/daily_usage_detector.py`: detecciones diarias, refresco del score y paso a `converted` (solo `product = 'assessments'`) |
   | Cada 6 h | Sincronización de respaldo con HubSpot (`processPendingHubspotSyncs`), con un flag que impide ejecuciones en paralelo |
   | Cada 4 h | Refresco de la caché de HubSpot |
   | 09/12/16 h | `server/scripts/fullBackfillManual.js`: suscripciones manuales desde la Ops API |
   | 03:00 diario | `services/stripeCatchup.js`: reprocesa las suscripciones con eventos de Stripe de las últimas 26 h (el webhook responde 200 antes de procesar y Stripe no reintenta). Manual: `server/scripts/stripeCatchup.js [horas]` |
   | 05:00 diario | `services/centersSync.js`: tabla `centers` desde HubSpot (empresas con `nup_center_id`) + IDs de Stripe/Zoho de la Ops API. Manual: `server/scripts/syncCenters.js` |
   | Domingo 04:00 | `server/scripts/reconcileHubspotStatuses.js --apply`: la BD es la fuente de verdad; las suscripciones de HubSpot que no coinciden (estado, isforever, fechas) y las vivas que faltan pasan a `PENDING`. Sin `--apply` es un dry run |
   | 01:30, 07:30, 13:30 y 19:30 | `services/billingSync.js`: facturas, abonos y sus artículos de Zoho desde HubSpot al esquema `billing`, y después `applyBillingToSubscriptions` (facturación del centro a sus suscripciones vivas). Incremental por `hs_lastmodifieddate`; el del domingo a la 01:30 es completo (marca `hubspot_deleted_at`). Manual: `server/scripts/syncBilling.js [--full]` y `server/scripts/applyBillingToSubscriptions.js [--dry-run]` |

   El cron de Zoho (script de Python) está desactivado.
2. **Suscripciones**:
   - Llegan por el webhook de Stripe `POST /apiwebhooks/stripe`, que usa `express.raw` y verifica la firma. Responde 200 antes de procesar.
   - Las procesan `services/subscriptionServices.js` y `db/dbSubscriptions.js`, y se sincronizan con HubSpot (`services/hubspotServices.js`).
   - **Mapeo Stripe → filas**: `services/stripeMapping.js` (`mapStripeSubscription`, función pura). Lo usan el webhook y `scripts/fullBackfillStripe.js`; no duplicar la lógica en ninguno de los dos.
     - Fin (`cancelation_date` = `revoked_access_date`): si está `canceled`, `ended_at`; si no, `cancel_at`. El periodo de facturación se lee del item (API de Stripe ≥ 2025-03).
   - **`is_forever` lo calcula Postgres** (columna generada, migración 005): viva (`active`/`past_due`/`trial`) y sin fecha de fin. No se escribe desde el código. `subscription_items` ya no tiene `is_forever`.
   - **Manuales** (`scripts/fullBackfillManual.js`): `start_date` = `createdAt` de la Ops API. Solo reescribe y marca `PENDING` para HubSpot cuando algo cambia. `revoked_access_date` vacío (la Ops API aún no da la fecha de fin real).
   - **Manual → Stripe**: la Ops API cambia el `kind` del mismo registro. `closeMigratedManualSubs` rellena `migrated_to_subscription_id` (la de Stripe, que lleva el id manual en `backend_subscription_id`) y cierra la manual si seguía viva.
   - `hubspot_subscription_id` / `hubspot_item_id`: record ID de HubSpot, guardado por `saveHubspotIds` tras el sync.
   - **Campos de dinero de `subscriptions`** (migración 012): `pending_payment`, `last_invoice_date`, `last_invoice_amount` (EUR sin IVA), `last_invoice_status`, `number_of_renovations`, `paid_until` y `billing_status`.
     - Única fuente: `billing.center_billing`. Su único escritor es `applyBillingToSubscriptions` (`db/dbBilling.js`), que corre tras cada sync de facturas.
     - Son datos del centro y se copian a todas sus suscripciones vivas (`active`, `past_due`, `trial`); las no vivas conservan el último valor. Solo escribe lo que cambia, y lo que cambia vuelve a `PENDING` para HubSpot.
     - Stripe ya no los escribe: ni el webhook (`updateInvoiceData` solo guarda el evento en `subscription_events`), ni `processSubscriptionUpsert`, ni `fullBackfillStripe.js`.
     - `paid_until` no cambia `current_state`, `cancelation_date` ni `is_forever`.
     - `subscription_items.number_of_renovations` ya no se escribe; HubSpot y el dashboard usan el de la suscripción.
     - HubSpot: las propiedades del objeto suscripción (`pending_payment`, `last_invoice_date`, `last_invoice_amount_eur`, `last_invoice_status`, `number_of_renovations`, `paid_until`, `billing_status`) las crea `server/scripts/hubspotSubscriptionBillingProperties.js [--apply]`. Las envía `services/hubspotBillingProps.js` (solo si `billing_status` no es nulo; las fechas `date` se formatean con la fecha local), y la reconciliación compara `pending_payment` y `paid_until`.
     - `unit_price` sigue viniendo de Stripe.
   - **Facturación (`billing`, migración 009)**: Zoho envía a HubSpot facturas (`2-145603246`), sus artículos (`2-202420827`), abonos (`2-199692678`) y artículos de abono (`2-202874136`); `services/billingSync.js` los copia.
     - Claves: factura = `id_factura_zoho`; artículo = `zoho_line_item_id`. Un artículo pertenece a la factura cuyo `invoice_number` (`INV-…`, desde 2026 `2026-…`) es su `zoho_invoice_number`; el centro sale de la factura (JOIN). Los artículos son líneas de factura, no el catálogo: el producto es `zoho_item_id`.
     - Abonos: clave `creditnote_zoho_id`; `credit_note_number` (`CN…`) y `invoice_number` de su factura (una por abono). Sus artículos llevan `credit_note_number` e `invoice_line_item_id` (la línea de factura que abonan). Sin impuestos.
     - Importes antes de impuestos: factura `amount` = Σ `total` de sus artículos (el impuesto solo está en `tax_amount` del artículo; confirmar con los checks); abono `sub_total` = Σ `total`. `credit_note_amount_eur` de la factura = Σ `amount_eur` de sus abonos. `discount_percentage` no es fiable (0 con descuento); usar `discount_amount`.
     - Columnas de texto sin límite (`text`): un valor largo de Zoho paraba todo el sync. Cada objeto se sincroniza por separado; si uno falla, los demás siguen.
     - `status` normalizado (`paid`, `sent`, `overdue`…) y `status_raw` tal cual. Solo se escribe lo que cambia (Zoho/HubSpot tocan registros sin cambiarlos).
     - `products`: una fila por `zoho_item_id`; `family`, `catalogue` (`legacy`/`2026`), `billing_period` y `notes` no los toca el sync: los rellenan las reglas por nombre de `db/data/2026-11_billing_products_mapping.sql` (vista previa por defecto, `-v apply=1` para aplicar; las reglas son la fuente, volver a ejecutarlo tras cambiarlas). Identificar productos por `zoho_item_id`, no por nombre; el mismo producto tiene un id distinto en cada organización de Zoho (`8747…` S.L., `9608…` Academy, `5154…` MX).
     - **`billing.center_billing`** (vista, migraciones 010 y 011): estado de facturación por centro. Deja fuera facturas anuladas/canceladas/borrador, las cubiertas del todo por abonos (desde mediados de 2025 se cancela y se reemite a menudo) y las líneas abonadas. Da `pending_payment`, última factura, `renewals_count`, `net_invoiced_eur_12m`, `paid_until` (último `service_end` recurrente de cualquier producto), `paid_until_platform` (solo planes de NeuronUP: `family` `platform` o `legacy_licence`) y `billing_status` según `paid_until_platform` (`no_invoice`, `no_platform`, `no_service_dates`, `up_to_date`, `renewal_due`, `expired`). Depende del mapeo de productos: la 011 va después de aplicarlo. Las facturas son del centro, no de una suscripción concreta.
     - No se guardan los campos de empresa copiados en la factura (`company_*`, segmento, mercado): están en `centers`.
   - **`centers`** (migración 006): una fila por centro. El universo son las empresas de HubSpot con `nup_center_id` numérico (no todas tienen suscripción).
     - De HubSpot: `hubspot_company_id` (la empresa que TIENE el `nup_center_id`), `name`, `commercial_name`, `segment` (se va rellenando; null si vacío), `market`, `currency` (mayúsculas).
     - De la Ops API: `stripe_customer_id`, `zoho_contact_id`. Su `hubspotCompanyId` no se usa: tras un merge en HubSpot guarda el id de la empresa que desapareció.
     - El sync de HubSpot (`findCompanyHubspotId`) lee la empresa de `centers`; la búsqueda por `nup_center_id` queda como respaldo.
     - `subscriptions` ya no guarda datos del centro (`center_name`, `segment`, `market`; migración 007): quien los necesite hace JOIN con `centers` (`COALESCE(name, commercial_name)`).
3. **API para el dashboard**:
   - Las consultas viven en `server/db/dbAnalytics.js`.
   - Endpoints de oportunidades:
     - `GET /api/opportunities?product=assessments|sessions|retention` (o varios separados por comas): excluye las que están `expired`. Cada módulo del dashboard pide los productos que enseña.
     - `GET /api/opportunities/:id/usage`: uso por día de los últimos 60 días con la métrica del módulo (`tests_finished` o `sessions_finished`).
     - `PATCH /api/commercial-opportunities/:id`: cambia el estado.
     - `POST /api/commercial-opportunities/:id/assign-upsell`: actualiza la compañía en HubSpot (propiedades "Oportunidad CS") y la BD.
   - Otros endpoints:
     - `GET /api/hubspot/owners`;
     - `GET /api/company-data`: datos para la tarjeta embebida en HubSpot (las oportunidades del centro, con el mismo formato que el tablero y sin las expiradas). Incluye `billing` (`getCenterBilling` en `db/dbBilling.js`: la fila de `billing.center_billing` y las 5 últimas facturas válidas con sus productos), que la tarjeta de Suscripción del dashboard general enseña en "Facturación (Zoho)" (resumen, `BillingSection compact`) y el modal "Gestionar" (`SubscriptionModal`: todas las suscripciones del centro, productos, módulos, facturas y NUP2GO) en detalle; etiquetas y formatos comunes en `components/general-dashboard/labels.ts`; en las manuales, "Fin del ciclo" pasa a ser "Pagado hasta" (`paid_until_platform`).
   - **Oportunidades en HubSpot** (`services/hubspotEmbed.js`): CS no ve el tablero, solo el modal de cada oportunidad.
     - `GET /api/hubspot/opportunities?objectId&objectTypeId`: lo llama la tarjeta "Backend Integration" con `hubspot.fetch`. Solo con firma v3 de HubSpot válida (`verifyHubspotSignature`, secreto `HUBSPOT_APP_CLIENT_SECRET`; detrás de un proxy que termina TLS se prueban `https` y `http` con el mismo host; `HUBSPOT_SIGNATURE_BASE_URL` si el proxy cambia el host, y entonces es la única; un fallo deja en el log "Signature mismatch" con las URI probadas, sin la query; `HUBSPOT_SIGNATURE_DISABLED=true` solo en local). Devuelve las pendientes del centro con caso (`caseOf`, copia de `cases.ts`: cambiar los dos), motivo, plan a ofrecer y un token de 2 h.
     - `GET /api/opportunities/:id/embed?t=token`: la oportunidad para la página `/opp/[id]` del dashboard; sin token válido, 401.
     - **Reparto a CS** (`services/opportunityAssignment.js`, tabla `opportunities.assignments`, migración 014): no se reparten todas, solo lo mejor de dos líneas, con tope semanal por persona (`WEEKLY_CAP`, 5 y 5).
       - churn: Retención · Renovación, prioridad alta, las que renuevan antes primero. upsell: Ampliar plan (cliente verificado) y Uso alto (Assessment y Sesiones), prioridad alta y con plan a ofrecer, por score. Revisar y Adopción no se reparten. Una abierta por centro.
       - Owner: el de la empresa si es de CS y tiene hueco; si no, el de CS con menos abiertas. Los owners se leen siempre en vivo (`services/csOwners.js`); `CS_OWNERS` solo dice qué emails son de CS (sandbox: Michael y Álvaro; prod: vacío, no se reparte nada) y cada uno se comprueba contra la lista viva antes de asignar.
       - Crea una tarea de HubSpot (llamada, asociada a la empresa) y marca la oportunidad como asignada (`upsell_object = 'Task'`). El texto (`taskBody`): por qué aparece, lo que recomendamos (brief y plan) como sugerencia que puede no ser la mejor opción, y que revisen el caso en la pestaña "Backend Integration" antes de llamar. Nunca se toca el owner de la empresa.
       - En el tablero, una repartida sigue en su módulo (con "Tarea de X: seguimiento" bajo el nombre) hasta que CS marca un resultado; entonces pasa a Gestionadas (`isAssigned` / `awaitingOutcome` en `cases.ts`), que filtra por resultado (Interés / Renovará, Sin interés / No renueva, No contesta) y tiene la columna Seguimiento. Las asignadas a mano van a Gestionadas como siempre.
       - Propiedades propias de la empresa "Oportunidad CS" (`cs_opportunity_owner` de tipo owner, `_case`, `_status`, `_date`), para una vista de empresas filtrada por owner = yo: las escribe `pushCompanyProps` al repartir, al marcar el resultado y en el sync (la última asignación de cada empresa, 60 días). El botón "Asignar" del tablero (`assignUpsellOpportunity`) también las escribe (estado pendiente; sin owner, las vacía). Las antiguas (`upsell_opportunity_object`, `upsell_opportunity_owner`, `upsell_ai_justification`) ya no se envían: se pueden borrar en HubSpot. Se crean con `server/scripts/hubspotCsOpportunityProperties.js [--apply]` (en el sandbox ya están).
       - Resultado: botones en la tarjeta (`POST /api/hubspot/opportunities/:id/outcome`, firmado; quién = `userId`), solo para el owner de la tarea (el servidor lo comprueba) y con confirmación. Hay interés / Sin interés completan la tarea; No contesta no. "Hay interés" en un upsell crea un lead a nombre de quien lo marca, con `hubspot_owner_id` y `sdr_who_manages` (el stock control reparte los que tienen `sdr_who_manages` vacío) en el pipeline por defecto.
       - Sync: estado y owner de la tarea; llamadas, correos, reuniones y notas con owner en la empresa desde la asignación (`calls`, `emails`, `meetings`, `notes`, primera y última; durante 60 días, también ya cerrada; el tablero lo enseña en la lista y en el modal, `shared/Followup.tsx`) y cierre (oportunidad fuera de pendiente, resultado, tarea completada o borrada). Leads: sin `sdr_who_manages` se repone; sin `hubspot_owner_id` se archiva.
       - Crons: lunes 08:00 reparto, 08:30 diario sync, cada 15 min leads. A mano: `server/scripts/assignOpportunities.js [--dry-run]` y `server/scripts/syncAssignments.js`.
     - Owners del portal (para el reparto): `server/scripts/listHubspotOwners.js [--csv]`, de solo lectura. Da `ownerId` (el de `hubspot_owner_id` y `sdr_who_manages`), `userId` (el que añade `hubspot.fetch`: quién mira la tarjeta) y equipos.
     - La lista va en la tarjeta "Backend Integration" (empresa y negocio), debajo del botón del dashboard general: borrador en `hubspot-card/backend-integration.tsx` (el proyecto de HubSpot está en `nup-hubspot-sales`). Usa las variables `SERVER_URL` y `DASHBOARDS_URL` del proyecto, y `SERVER_URL` tiene que estar en `permittedUrls.fetch` de `app-hsmeta.json`.

### Oportunidades (`scripts/opportunities/`)
- **`shared/`**: `ops_filter.py` (acceso), `scoring.py` (score genérico por métrica: `fetch_usage(cursor, metric)`, `compute_usage_score`, motivos de acceso), `ai_brief.py` (llamada a OpenRouter, validación, contexto de uso, `write_briefs`), `plans.py` (plan del centro y oferta, ver abajo) y `ops_status_report.py`.
- **`assessment/`**: `opportunity_detector.py`, `daily_usage_detector.py`, `pool.py` (clasificación) y `brief.py` (prompt).
- **`sessions/`**: `sessions_detector.py`, `pool.py` y `brief.py`. Ver abajo.
- Las columnas `*_tests_60d` de `commercial_opportunity` guardan la métrica del módulo (tests o sesiones finalizadas).
- **`shared/ops_filter.py`: la Ops API es la única fuente de qué centros tienen cada feature.**
  - Se consulta sin filtro `kind`, porque se quieren todas las suscripciones.
  - Si falla (falta el token, falla una página o se alcanza `MAX_PAGES`), lanza `OpsApiError` y el job se para sin escribir nada. Nunca se usan datos locales como alternativa.
  - `load_center_access` asigna un nivel de acceso a cada centro: `verified`, `cancelling`, `unverified`, `trial` o `none`.
    - **Organizaciones**: un centro con `parent_id` (perfil de Amplitude) toma el nivel de su organización si es mejor que el suyo, y sus suscripciones si no tiene de pago (`inherit_parent_access`).
    - **Revisar, una por organización** (`collapse_review_by_parent`, Assessment y Sesiones): los centros a revisar de la misma organización se agrupan en la oportunidad del de mayor score (`org_parent_id`, `org_centres` en `trigger_details` y en la justificación); las de los demás expiran.
    - **Stripe**: se usa el `current_state` de la tabla `subscriptions`, que es fiable. Una suscripción de 31 días o menos terminada sin ninguna factura del centro (`trial_canceled`, o la prueba acabó y el primer pago no llegó) cuenta como `trial`.
    - **Manuales**: se usa el payload de la Ops API. El `status` de la Ops API solo indica el tipo de acceso (`active` o `trial`), nunca si está cancelada. El `current_state` de las suscripciones manuales se deduce de fechas que suelen estar desactualizadas, así que lo que cuenta son `canceledAt` y `currentPeriodEnd`.
  - **El uso es la prueba de acceso**: cualquier centro que supere el mínimo de tests en 60 días entra, tenga o no suscripción. El nivel de acceso solo decide qué hay que revisar. No se exige actividad reciente: los tests no se usan a diario.
  - **Grupos de `build_scored_pool`**:
    - "Tener Assessment" es `test_all` o `test_basic` (`ASSESSMENT_FEATURES` en `assessment/pool.py`; también para pasar a `converted`).
    - `assessment`: centros sin Assessment. Si son clientes verificados van a Pendientes; si tienen algún `check_reasons`, a Revisar (incluido `plan_mismatch`: sus features de Stripe no coinciden con sus productos).
    - `expansion`: clientes verificados que ya tienen Assessment y están en el top 15 %. Van a la pestaña "Uso alto" y nunca pasan a `converted`.
    - Los centros con solo acceso de prueba (`trial`) quedan fuera.
  - `scripts/opportunities/shared/ops_status_report.py`: informe de solo lectura con los valores que devuelve la Ops API.
- **`shared/plans.py`: plan del centro y qué ofrecerle.** El catálogo (planes nuevos, legacy y sus features) está en `PRODUCTOS.md`, copiado de `nup-hubspot-sales/LINK_DE_PAGO.md`; si cambia, cambiar los dos.
  - Plan: features de sus suscripciones de pago (Ops API en Assessment y Sesiones; `subscription_items.features` en Retención) más el producto de Stripe y, para las manuales, el catálogo de su última factura de Zoho. Con las features solas no siempre se distingue un plan nuevo de uno legacy (Professional Pro = "Adults + Kids + All Tests + Statistics"): sin producto ni factura queda "sin identificar" (la oferta sigue saliendo del equipo, porque las dos opciones llevan al mismo plan).
  - Oferta (`recommend_offer`): solo planes que se venden, solo si está claro. La familia crece si usa lo que su plan no incluye (tests o actividades); el nivel sube con el equipo (`center_profile.num_employees`: Professional Pro con 2+ pasa a Pro, más de 4 a Enterprise) o, en Basic, con uso muy alto. Un legacy siempre pasa al plan nuevo (al renovar es obligatorio), con el nivel mayor entre el que pide el equipo y el que ya incluye su plan (`employee_4` o `extra_employee`: Pro como mínimo). Si falta algo, no hay oferta.
  - Quién la recibe: Assessment (Pendientes y Uso alto, no Revisar), Sesiones (`high_use`) y Retención (`renewal`). Todas las oportunidades llevan el plan en `trigger_details` (`plan`, `offer`, `offer_reasons`, `plan_mismatch`…); el dashboard lo enseña bajo el nombre y en el modal (`shared/PlanInfo.tsx`).
  - Comprobación: features esperadas por sus productos frente a las de la Ops API, por suscripción de Stripe. Informe de solo lectura: `shared/plan_check_report.py [--all]`. Tests sin BD: `shared/test_plans.py`.
- **`shared/scoring.py`** (y `assessment/pool.py` para las reglas de Assessment):
  - Constantes: ventana de 60 días, tendencia de 30 frente a 30, mínimo de 10 tests y 3 días activos, prioridad `alta` a partir del percentil 0,85, enfriamiento de 90 días.
  - Score = 50 % volumen (percentil de tests) + 30 % constancia (días activos / 60) + 20 % tendencia.
  - `kind` es `review` si el centro tuvo test_all antes y `upgrade` si no.
- **Estados en `commercial_opportunity`**: `pending`, `completed` (revisada en la UI), `converted` (el centro ya tiene Assessment: test_all o test_basic) y `expired` (dejó de ser elegible).
  - Las `completed` dentro del enfriamiento se refrescan pero nunca se expiran.
  - La migración `001_...expired_status.sql` añade `expired`.
- **`trigger_details` (JSON)**: contiene métricas, partes del score, prioridad, `track_reason` y umbrales, y el frontend lo lee directamente.
  - La justificación es una plantilla determinista (`build_justification`).
  - `generate_ai_justification` (OpenRouter) se conserva pero no se llama.
- **Brief de IA (`shared/ai_brief.py` + `<modulo>/brief.py`)**: lo genera el job semanal, con OpenRouter y `gpt-4o-mini`.
  - Contenido: `{summary, points[2]}`, guardado en `ai_brief`, `ai_brief_at` y `ai_brief_signature` (migración 002).
  - Datos: solo el scoring y el resto de columnas de `daily_stats`. Nada de HubSpot ni datos de contacto.
  - Se genera **después** del commit principal, y se regenera solo si cambia la firma `PROMPT_VERSION|kind|priority|trend_dir|check_reasons` (subir `PROMPT_VERSION` en `<modulo>/brief.py` regenera todos). Hay un tope de 300 por ejecución (`AI_BRIEF_MAX_PER_RUN`, solo como protección; cada brief cuesta unos 0,0002 $), por score: las que no entran se generan en la siguiente.
  - **Control** (`check_brief`, `with_offer` en `shared/ai_brief.py`): cada cifra del brief tiene que estar en los datos enviados; nada de términos internos, beneficios ni las palabras prohibidas del caso ("dificultad" salvo en Adopción de Sesiones; "test" en Renovación). Si no pasa, no se guarda y el modal enseña la guía. Si hay plan a ofrecer y el brief no lo nombra, el segundo punto lo pone el código. Un brief cuya firma cambió y no se regenera (tope o descartado) se borra, para que no se vea uno de otro caso.
  - Retención: solo `renewal` (`retention/brief.py`: renovación, factores de riesgo, uso, plan legacy y oferta; `--dry-run --brief`). Si una oportunidad pasa a `adoption`, se borra su brief.
  - Sin brief (Retención · Sin sesiones, o mientras no se ha generado), el modal enseña la guía fija del caso (`components/opp-dashboard/guides.ts`, "Cómo proceder"), con el mismo formato.
  - Un prompt por caso: Revisar usa `review_system_prompt` (`shared/ai_brief.py`): qué comprobar de la empresa y, si usa sin pagar, plantearlo como cliente potencial; nada de preguntas de uso. Uso alto y Adopción llevan su objetivo (`KIND_GOAL` en Sesiones). En Assessment, Revisar = `is_review` (cualquier motivo menos `had_test_all_before`, que es Ampliar plan y sí recibe oferta).
  - Las sesiones van al prompt por separado (iniciadas, finalizadas), nunca sumadas. Las asignadas no se envían: el modelo acababa sugiriendo "asignar más sesiones". `sessions_created` siempre es 0 porque `Session - Created` está en `IGNORED_EVENTS`.
  - Si falla, solo deja un aviso y el job sigue.
  - Para revisar el tono sin escribir nada: `--dry-run --brief`.

### Oportunidades de Sesiones (`scripts/opportunities/sessions/`)
- Todos los centros tienen sesiones: no hay feature que detectar. La métrica es `sessions_finished`; `sessions_assigned` no clasifica (muchos centros inician sin asignar).
- Un `opportunity_kind` por centro, el primero que aplique: `access_review` (sin acceso verificado y con uso al menos en el percentil 70 de los clientes, a Revisar) > `adoption` (≥ 40 iniciadas y finalización ≤ 15 %) > `high_use` (clientes verificados en el top 3 % que terminan al menos el 50 % de las sesiones que inician, `HIGH_USE_MIN_COMPLETION`). Trials fuera. El tipo `churn` (caída frente al mes anterior) se quitó el 18/11/2026: el riesgo de baja es el módulo Retención.
- Mínimo de uso propio del módulo: 30 sesiones finalizadas en ≥ 8 días (no el compartido de 10 en 3). Los umbrales están en `sessions/pool.py` y se repiten en los textos de `dashboard/.../sessions/config.ts` (constante `T`): si cambian, cambiar los dos.
- `sessions_detector.py --dry-run --calibrate` imprime cuántos centros saldrían en cada pestaña con otros valores de cada umbral, para ajustarlos con los datos reales.
- El tipo de una oportunidad abierta puede cambiar de una semana a otra; el job la refresca con el nuevo tipo.
- `daily_stats` tiene `sessions_home_started`, `sessions_home_finished` (`event_properties.home`) y `session_patients` (pacientes distintos por día, se usa como media por día activo). Migración 003. `events` se purga cada pocos meses, así que lo que se quiera conservar va a `daily_stats`.
- `scripts/amplitude/backfill.py` (fechas fijas en el código) vuelve a descargar eventos de Amplitude y recalcula `daily_stats` de cada día con `aggregate_daily_stats` de `daily_events.py`. Solo el paso 1: las feature requests no son idempotentes.

### Oportunidades de Retención (`scripts/opportunities/retention/`)
- Centros de pago que CS tiene que llamar. Universo: suscripción viva (`active`/`past_due`, sin trials) manual (`source = 'backend'`) o Stripe anual (item con `billing_interval = 'year'`), más los manuales sin suscripción viva cuyo plan terminó hace 30 días o menos. Stripe mensual queda fuera (acciones automáticas de Marketing).
- **Perfil (`analytics.center_profile`, migración 013)**: cada evento de Amplitude lleva las propiedades de su centro (`group_properties.center_id`). `daily_events.py` guarda la foto más reciente de cada centro visto ese día (`collect_center_profile`, `upsert_center_profiles`: nunca con una foto más antigua, `seen_at`, y solo si cambia). Sin datos identificativos (cif, nombre, dirección). Carga inicial: `scripts/amplitude/profile_backfill.py [--days N]` (va hacia atrás día a día; para cuando todas las vivas tienen perfil). Es más fiable que las mismas propiedades en HubSpot (allí `last_company_login` está parado desde julio de 2026). La lista de centros sigue siendo `centers` (HubSpot).
- **Riesgo de perfil (`retention/risk_model.py`)**: modelo V1 de Producto (regresión logística del 06/11/2026, sin uso, AUC 0,75): vía de pago, mercado (por `country_code`), organización (`parent_id`), profesionales (`num_employees`), tipo y antigüedad (`first_subscription_created_at`, meses = días / 30,4375 redondeado). Bandas: alto > 35 %, medio 15-35 %, bajo < 15 %. `retention/test_risk_model.py` comprueba centros de la hoja de Producto; si Producto recalcula el modelo, cambiar `COEFFICIENTS` y los tests.
- **Grupo de control de Producto**: los centros de banda alta acabados en 0 o 5 no salen hasta `CONTROL_UNTIL` (15/02/2027).
- Un `opportunity_kind` por centro (`retention/pool.py`):
  - `renewal` (Renovación en riesgo): el plan pagado termina en los próximos 90 días o terminó hace 30 o menos (`paid_until_platform`; si no hay, la fecha de Amplitude) y riesgo alto, medio con 2+ profesionales o uso débil (30 días sin conectarse, o días con conexión del último mes a la mitad o menos). Alta si renueva en 30 días o menos o si es riesgo alto con uso débil. Score = percentil de la pérdida esperada (probabilidad × `net_invoiced_eur_12m`; sin facturas en 12 meses, el importe mediano). Los centros con `parent_id` y sin facturas propias no entran: los factura su organización.
  - `adoption` (Adopción de sesiones): en 60 días, 8+ días con conexión, 30+ actividades iniciadas o descargadas y 5 o menos sesiones iniciadas. Alta si el riesgo es medio o alto. Score = 70 % facturado + 30 % actividad.
- Segmento: `centers.segment` o, si falta, las reglas aproximadas de Producto (`parent_id` con 15+ centros activos, tipo, vía).
- Columnas `*_tests_60d`: actividades iniciadas (total), días con conexión y actividades por día activo. Todo lo demás va en `trigger_details`.
- Umbrales en `retention/pool.py`, repetidos en `dashboard/.../retention/config.ts` (constante `T`). `retention_detector.py --dry-run --calibrate` para ajustarlos. `INTERNAL_CENTERS` (centros internos) está vacío: falta la lista de Producto.
- Comprobación previa (solo lectura): `server/db/audits/2026-11_retention_checks.sql` (histórico de `daily_stats`, cobertura del perfil y si el uso antes de renovar predice la no renovación, según las facturas).

### Health score
Todo en `HEALTH_SCORE.md` (raíz): cálculo actual (`daily_events.py`, `sync_hubspot_metrics`), `churn_risk` retirado el 15/12/2026, la auditoría `server/db/audits/2026-12_health_score_checks.sql`, el backtest `scripts/health_score/backtest.py` con sus resultados en prod y el score nuevo (`scripts/health_score/model.py`: percentil dentro de su tipo en `health_score`, motivos en `health_score_reasons`). Si algo cambia, actualizarlo allí.

### Dashboard (`dashboard/`)
- **Rutas**:
  - `app/[dashboard]/` → `GeneralDashboard`: solo admite `general`. Lee `objectId` y `objectTypeId` de la URL porque se embebe desde HubSpot.
  - `app/opp-dashboard/` → `OppHome`: rejilla de módulos configurada en `components/opp-dashboard/modules.ts`.
  - **Módulos por acción (02/12/2026)**, no por producto. Rutas `app/opp-dashboard/upsell` (Ampliar plan), `high-use` (Uso alto), `review` (Revisar), `adoption` (Adopción), `retention` (Retención) y `managed` (Gestionadas) → `shared/OppBoard` con la config del módulo (`actions/config.ts`; Retención, `retention/config.ts`). `assessment`, `sessions` y `activity` redirigen a la home. La home (`OppHome`) cabe sin scroll y pide todo en una llamada: arriba el estado general (pendientes, nuevas en 7 días, con plan a ofrecer, asignadas, revisadas, convertidas); los 4 módulos principales (Ampliar plan, Uso alto, Retención, Adopción) en tarjetas compactas (total, cifra por pestaña, nuevas y línea de nuevas por día; explicaciones al pasar el ratón); Revisar y Licencias en una fila pequeña. Gestionadas es un botón de la cabecera, no una tarjeta.
    - Cada oportunidad tiene un **caso** según producto y `opportunity_kind` (`cases.ts`): decide su módulo y es la etiqueta de la columna "Caso" en las listas que mezclan productos (`actions/columns.tsx`). Ampliar plan = Assessment sin tests en su plan; Uso alto = Assessment `expansion` + Sesiones `high_use`; Revisar = Assessment con motivo bloqueante + Sesiones `access_review`; Adopción = Sesiones `adoption` + Retención `adoption`; Retención = `renewal`.
    - Las pendientes asignadas y las revisadas de todos los productos están solo en **Gestionadas** (pestañas Todas, Asignadas, Revisadas); los demás módulos enseñan pendientes sin asignar.
    - `assessment/config.ts`, `sessions/config.ts` y `retention/config.ts` son la config de cada producto: el modal usa la del producto de la oportunidad (`sources.ts`). `config.products` dice qué productos pide un módulo. Un módulo puede traer sus columnas de la tabla (`columns`, plantilla en la variable CSS `--opp-cols`), sus KPI y cifras del modal (`kpis`, `detail`) y una segunda línea en el gráfico (`usageSecondary`).
  - `activity` y `licenses` → `ModulePlaceholder`.
  - `app/opp/[id]` → `opp-dashboard/embed/EmbeddedOpp`: el `ModalOpp` de una oportunidad en modo página y solo lectura (`embedded`), para el iframe que abre la tarjeta de HubSpot con `?t=token`. `normalizeOpportunity` (en `OppBoard`) es común al tablero, a esta página y al dashboard general.
  - `app/stock-control/`: va contra otro backend (`NEXT_PUBLIC_STOCK_CONTROL_URL`, por defecto `:5000`), no contra este servidor.
- **En local**, con `OPPS_SKIP_HUBSPOT=true` en el entorno del proceso (no va en ningún `.env`), `getAllOpportunities` no llama a HubSpot: el sandbox no tiene los centros, los fallos no se guardan en caché y cada carga tardaba minutos. Nombre, segmento, mercado y empresa salen de `core.centers` (`enrichFromCenters`).
- **Fetching**: todo es del lado del cliente con `NEXT_PUBLIC_SERVER_URL` y la cabecera `ngrok-skip-browser-warning: true`, porque en desarrollo el servidor se expone por ngrok. `next.config.js` tiene `allowedDevOrigins` para el túnel del dashboard.
- **Piezas compartidas del módulo de oportunidades** (`components/opp-dashboard/shared/`): `OppBoard`, `OpportunityList`, `ModalOpp`, `AssignUpsellModal`, `types.ts`, `moduleConfig.ts` y además:
  - `Tag`: etiqueta neutra; el color del tipo solo aparece al pasar el ratón.
  - `PriorityBadge`/`getTrack`: leen `trigger_details`.
  - `OppHeader`.
  - `UsageChart`: `GET /api/opportunities/:id/usage`; en Retención la línea principal son las sesiones iniciadas y `secondary` las actividades.
- **Tailwind v4**: el escáner necesita nombres de clase completos y literales, así que no se pueden construir clases concatenando strings.

## Convenciones del código
- Los bloques de comentarios con el formato `// ────── Título ───` / `# ── ...` son del autor. No se borran ni se reescriben; solo se corrigen si son incorrectos. Los comentarios nuevos siguen el mismo estilo.
- Los textos de la UI y los logs de los jobs están en español. Los comentarios de los jobs están en inglés.
