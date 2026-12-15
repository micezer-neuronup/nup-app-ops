# Datos y Oportunidades

Última actualización: 2026-12-02 · Michael

Convención: cada dato indica su fuente. Las cifras de producción son las que salieron al ejecutar las consultas y scripts en `maquina-operaciones`, con su fecha. Lo marcado como **Por confirmar** se ha dado por hecho y está sujeto a revisión.

## Resumen y alcance

Este documento recoge el trabajo hecho en `nup-app-ops` del 27/10/2026 al 19/11/2026. Ese trabajo tiene tres partes:

1. **El dashboard de oportunidades**: los módulos Assessment y Sesiones, con su detección semanal.
2. **El arreglo de la base de datos**: suscripciones, centros, esquemas, facturación de Zoho y reconciliación con HubSpot. Producto pidió nuevas formas de detectar oportunidades y bajas, y para eso hacían falta datos fiables.
3. **El módulo Retención**: riesgo de baja con el perfil del centro (modelo V1 de Producto), las facturas y el uso. Sustituye a la pestaña de churn de Sesiones.

**Reglas generales** (decisiones de Michael):

- La base de datos es la fuente de verdad. Si HubSpot no coincide con la BD, se corrige HubSpot.
- El estado y las fechas de las suscripciones manuales no son fiables. Lo que demuestra el acceso es el uso.
- Todo se comprueba con datos de producción. Dev tiene la misma estructura, pero sus datos son otros: el sandbox de HubSpot, Stripe parado desde septiembre y datos de prueba en `daily_stats`.
- Michael ejecuta en producción las migraciones, los rebuilds y los scripts, a mano y en tmux. Los commits y los push también los gestiona él.

**Fuera del alcance**

- Envío a HubSpot del riesgo de baja o de las oportunidades de Retención, más allá de lo que ya hace "asignar".
- El sync de Zoho por Python: sigue desactivado. La facturación entra desde HubSpot.
- `sync_hubspot_metrics` de `daily_events.py` sigue enviando `health_score` y `churn_risk` a HubSpot. Si se sustituye por el riesgo nuevo, se decidirá aparte.

## Decisiones tomadas

Las decisiones de negocio vienen de Michael y de Producto. Las de diseño las propusimos nosotros, se aceptaron y son reversibles.

| Fecha | Decisión | Quién | Fuente |
| --- | --- | --- | --- |
| 2026-10-27 | El dashboard de oportunidades tiene una página de inicio con un módulo por producto (Assessment, Sesiones, Actividad, Licencias) | Michael | Conversación |
| 2026-10-28 | La Ops API es la única fuente de qué centros tienen cada feature. Se consulta sin filtro `kind`. Si falla, el job se para sin escribir y nunca usa datos locales como alternativa | Michael | Conversación |
| 2026-10-28 | La justificación de cada oportunidad pasa a ser una plantilla. La IA (OpenRouter, `gpt-4o-mini`) solo genera un brief de resumen y dos puntos, con datos de uso y sin datos de contacto | Michael | Conversación |
| 2026-10-29 | El uso es la prueba de acceso. Un centro que usa una funcionalidad sin suscripción también sale, en la pestaña Revisar: "mejor tenerlo en el tablero y preguntar que perder la oportunidad" | Michael | Conversación |
| 2026-10-29 | No se exige actividad reciente en Assessment: los tests no se usan a diario | Michael | Conversación |
| 2026-10-29 | `fullBackfillManual.js` deduce el estado con `canceledAt` y `currentPeriodEnd`, sabiendo que también pueden estar desactualizados | Michael | Conversación |
| 2026-10-29 | Sesiones va en su propia carpeta (`scripts/opportunities/sessions/`), reutilizando lo común de `shared/`. El backfill de eventos se hace en producción con fechas fijas en el código y 90 días | Michael | Conversación |
| 2026-11-03 | Umbrales de Sesiones más estrictos, elegidos con `--calibrate`, porque las detecciones eran demasiadas. En Revisar solo entran los centros con uso al menos en la mediana de los clientes | Michael | Calibración en producción |
| 2026-12-03 | Revisar de Sesiones exige uso al menos en el percentil 70 de los clientes (63 de 114 oportunidades eran de Revisar). En Adopción de Retención, Alta solo con riesgo medio o alto: con equipo también, 286 de 480 eran Alta | Michael | Dry run de producción |
| 2026-11-06 | Cambio de plan: antes de seguir con oportunidades, se arregla y se separa la base de datos | Michael, tras hablar con Producto | Conversación |
| 2026-11-07 | `is_forever` lo calcula Postgres (columna generada) | Michael | Conversación |
| 2026-11-07 | Los datos de dinero no salen de Stripe, porque Zoho añade cosas a la factura. Se dejan para cuando esté Zoho | Michael | Conversación |
| 2026-11-07 | Se registran las suscripciones manuales que pasan a Stripe (`migrated_to_subscription_id`) | Michael | Conversación |
| 2026-11-07 | El webhook de Stripe responde 200 antes de procesar. Un cron nocturno recupera lo que falle | Michael | En el panel de Stripe salían todos los envíos como fallidos |
| 2026-11-08 | Si HubSpot no coincide con la BD, se cambia HubSpot (reconciliación de los domingos con `--apply`) | Michael | Conversación |
| 2026-11-08 | El universo de centros son las empresas de HubSpot con `nup_center_id` numérico, tengan o no suscripción | Michael | Conversación |
| 2026-11-08 | La empresa del centro se toma de HubSpot (la que tiene el `nup_center_id`), no del `hubspotCompanyId` de la Ops API | Decisión de diseño | ~165 centros con la empresa fusionada en la Ops API |
| 2026-11-08 | Tablas separadas por esquemas (`core`, `analytics`, `opportunities`, `billing`) dentro de `michael_db`, no en bases distintas | Decisión de diseño | Conversación |
| 2026-11-10 | La facturación se lee de los objetos de Zoho en HubSpot (los mantiene el jefe de Michael con webhooks), no de Zoho directamente | Michael | Conversación |
| 2026-11-16 | `billing_status` se calcula con `paid_until_platform` (solo planes de NeuronUP), no con cualquier producto | Michael | Comprobaciones de facturación |
| 2026-11-17 | Opción 3: los datos de facturación del centro se copian a todas sus suscripciones vivas y se envían a HubSpot. No se asignan facturas a suscripciones concretas | Michael | El 97 % de los centros tiene una sola suscripción viva |
| 2026-11-17 | NeuronUP2GO suelto es por demanda (`on_demand`): 1 unidad equivale a un mes de sesiones online para un paciente | Michael | Conversación y export de Zoho |
| 2026-11-17 | `pending_payment` no cambia de regla de momento. Las facturas pendientes de más de 90 días se pasan a finanzas | Decisión de diseño | 152 facturas pendientes de más de 90 días |
| 2026-11-18 | En vez de 6 o 7 pestañas de upsell, cross-sell y churn sin base, solo 1 o 2 pestañas basadas en datos analizados | Michael y su compañero | Reunión con Producto |
| 2026-11-18 | Se olvida la definición de midmarket. El orden de importancia sale del segmento de HubSpot y, si no lo hay, de profesionales y pacientes de Amplitude | Michael | Conversación |
| 2026-11-18 | La lista de centros sigue saliendo de HubSpot. El perfil del centro sale de Amplitude | Michael | Conversación |
| 2026-11-18 | No se replica la hoja de Jorge. Se usa su modelo de riesgo V1 como una pieza más | Michael ("lo que consideres mejor") | Conversación |
| 2026-11-18 | Módulo nuevo Retención. Se quita la pestaña Riesgo (churn) de Sesiones | Michael | Elección en el plan |
| 2026-11-18 | Universo de Retención: manuales y Stripe anual. Stripe mensual queda fuera porque es para acciones automáticas de Marketing | Michael, en línea con Producto | Elección en el plan y hoja de Producto |
| 2026-11-18 | Se respeta el grupo de control de Producto hasta el 15/02/2027 | Decisión de diseño | Hoja de Producto |
| 2026-11-18 | Retención ordena por pérdida esperada (probabilidad por facturado en 12 meses), no solo por probabilidad | Decisión de diseño | El modelo pone arriba centros pequeños y casi ningún centro de España |

## Fuentes de datos

De dónde sale cada cosa que tenemos en la base de datos.

| Dato | Fuente | Cómo llega | Tabla |
| --- | --- | --- | --- |
| Suscripciones de Stripe | Stripe | Webhook `POST /apiwebhooks/stripe`, más la recuperación nocturna y `fullBackfillStripe.js` | `core.subscriptions`, `core.subscription_items` |
| Suscripciones manuales | Ops API (`/ops/subscriptions`) | `fullBackfillManual.js` (9, 12 y 16 h) | `core.subscriptions`, `core.subscription_items` |
| Qué features tiene cada centro | Ops API | Se consulta al ejecutar cada detector | No se guarda |
| Centros (nombre, segmento, mercado, moneda, empresa) | Empresas de HubSpot con `nup_center_id` | `centersSync.js` (05:00) | `core.centers` |
| Cliente de Stripe y contacto de Zoho del centro | Ops API | `centersSync.js` | `core.centers` |
| Uso diario por centro | Amplitude (Export API, EU) | `daily_events.py` (06:00) | `analytics.events`, `analytics.daily_stats` |
| Perfil del centro (profesionales, pacientes, organización, tipo, país, suscripción, antigüedad, última conexión) | Amplitude, `group_properties.center_id` de cada evento | `daily_events.py` y `profile_backfill.py` | `analytics.center_profile` |
| Facturas, líneas, abonos y líneas de abono | Zoho, copiado a HubSpot como objetos personalizados | `billingSync.js` (01:30, 07:30, 13:30 y 19:30) | Esquema `billing` |
| Familia, catálogo y periodo de cada producto | Reglas por nombre, revisadas con el export de artículos de Zoho | `db/data/2026-11_billing_products_mapping.sql` (a mano) | `billing.products` |
| Estado de facturación del centro | Calculado desde las facturas | Vista | `billing.center_billing` |
| Campos de dinero de las suscripciones | `center_billing` | `applyBillingToSubscriptions` tras cada sync de facturas | `core.subscriptions` |
| Riesgo de baja por perfil | Modelo V1 de Producto (Jorge, 06/11/2026) | `retention/risk_model.py` en cada ejecución | `trigger_details` de la oportunidad |
| Oportunidades | Nuestros detectores | Crons de los lunes y diario de Assessment | `opportunities.commercial_opportunity` |

**Objetos de Zoho en HubSpot**

| Objeto | Id | Qué es | Clave |
| --- | --- | --- | --- |
| Zoho Invoices | 2-145603246 | La factura | `id_factura_zoho`. Número visible `invoice_id` (INV-…, desde 2026 con formato 2026-…) |
| Zoho Articles | 2-202420827 | Cada línea de una factura (no es el catálogo) | `zoho_line_item_id`. El producto es `zoho_item_id` |
| Zoho Credit Notes | 2-199692678 | El abono | `creditnote_zoho_id`. Número CN… |
| Zoho Credit Note Articles | 2-202874136 | Cada línea de un abono | Apunta a la línea de factura que abona (`invoice_item_id`) |

**Por qué Amplitude y no HubSpot para el perfil.** Se comparó el 18/11 una hora de eventos (558 centros) con HubSpot:

- `last_company_login` en HubSpot está parado en el 17/07/2026.
- `num_patients` es distinto en 232 de 267 centros, y el valor de HubSpot es el más antiguo.
- `subscription_current_period_end` es distinto en 83 de 268: HubSpot tiene la renovación anterior.
- `num_employees` coincide en el 91 %.
- Organización: HubSpot tiene empresa padre en 20 centros y Amplitude tiene `parent_id` en 211.

No se guardan datos identificativos del centro (cif, nombre, dirección, ciudad, código postal).

## Base de datos

Una sola base, `michael_db` (PostgreSQL 15), con cuatro esquemas. El `search_path` es `core, analytics, opportunities, billing, public`, así que el código antiguo funciona sin poner el esquema.

| Esquema | Tablas |
| --- | --- |
| `core` | `centers`, `subscriptions`, `subscription_items`, `subscription_events` |
| `analytics` | `events`, `daily_stats`, `feature_requests`, `fetch_metadata`, `center_profile` |
| `opportunities` | `commercial_opportunity`, `opportunity_detections` |
| `billing` | `invoices`, `invoice_items`, `credit_notes`, `credit_note_items`, `products`, `sync_state` y la vista `center_billing` |

`backend-integration/server/db/schema.sql` tiene la estructura completa y se actualiza con cada migración. Las migraciones se aplican a mano con `psql`.

| Migración | Qué hace |
| --- | --- |
| 001 y 002 | Estado `expired` en oportunidades. Columnas del brief de IA |
| 003 | Columnas de sesiones en `daily_stats` (en casa, pacientes por día) |
| 004 | Registro de migraciones de manual a Stripe e índices |
| 005 | `is_forever` como columna generada |
| 006 | Tabla `centers` |
| 007 | Quita de `subscriptions` los datos del centro y las columnas que nadie rellenaba |
| 008 | Esquemas `core`, `analytics` y `opportunities` |
| 009 | Esquema `billing` |
| 010 y 011 | Vista `billing.center_billing` (la 011 añade `paid_until_platform`) |
| 012 | Campos de facturación en `subscriptions` |
| 013 | `analytics.center_profile` (aplicada en dev, **pendiente en producción**) |

## Suscripciones

### Qué estaba mal (auditoría de producción, 07/11)

| Hallazgo | Cifra |
| --- | --- |
| Canceladas marcadas como "para siempre" (`is_forever`) | 25.215 |
| Items de Stripe con el periodo de facturación relleno | Solo el 4 %. La API nueva de Stripe lo guarda en el item y el backfill lo leía de la suscripción |
| Canceladas con fecha de fin en el futuro | 24 (cancelación programada y después inmediata) |
| Manuales congeladas en `active` tras pasar a Stripe | 13 |
| Items sin centro | 1.009 |
| Manuales reenviadas a HubSpot sin cambios | Unas 5.200 cada 6 horas |

### Qué se hizo

1. **Un único mapeo de Stripe** (`services/stripeMapping.js`, función pura) que usan el webhook y el backfill. El periodo se lee del item. Como fecha de fin se usa `ended_at` si la suscripción está cancelada y `cancel_at` si no.
   *Ejemplo:* un centro programa la baja para el 30/12 y el 10/11 se le cancela de inmediato. Antes guardábamos el 30/12; ahora guardamos el 10/11.
2. **`is_forever` calculado por Postgres**: la suscripción está viva y no tiene fecha de fin. Las incorrectas pasaron de 25.215 a 0.
3. **Manuales:** `start_date` sale de `createdAt` de la Ops API. La fila solo se reescribe y se marca `PENDING` cuando cambia algo; se compara la fila, no `updatedAt`.
4. **De manual a Stripe:** la suscripción de Stripe lleva el id de la manual en `backend_subscription_id`. `closeMigratedManualSubs` rellena `migrated_to_subscription_id` y cierra la manual si seguía viva. Se registraron 57 migraciones en producción.
5. **Webhook:** responde 200 antes de procesar. Cada noche, a las 03:00, `stripeCatchup.js` vuelve a pedir a Stripe los eventos de las últimas 26 horas y reprocesa esas suscripciones.
6. **Ids de HubSpot:** se guardan `hubspot_subscription_id` y `hubspot_item_id` tras el sync (3.455 suscripciones y 4.226 items).
7. **Incidente del despliegue:** la imagen antigua marcó unas 39.000 suscripciones como `PENDING`. Se devolvieron a `SKIPPED_STATE` con un UPDATE. El backfill corregido dio `Changed: 0`.

### Reconciliación con HubSpot

`reconcileHubspotStatuses.js` se ejecuta los domingos a las 04:00 con `--apply`. Compara con HubSpot el estado, `isforever`, las fechas de inicio y fin, y desde el 17/11 también `pending_payment` y `paid_until`. Lo que no coincide, y las suscripciones vivas que faltan en HubSpot, pasa a `PENDING`.

- 08/11: 0 diferencias en 3.566 registros.
- 17/11: 0 diferencias en 3.748 registros.

### Estado de las manuales: lo que sabemos

- La Ops API no devuelve el estado. Su `status` solo dice el tipo de acceso (`active` o `trial`). Fuente: Michael (29/10).
- La Ops API no da la fecha de fin real. Están trabajando en ello. Fuente: Michael (03/11).
- Por eso el universo y el acceso se deciden por uso y por facturas, nunca solo por `current_state`.

## Centros

Tabla `core.centers` (migración 006), con una fila por centro.

- **Universo:** empresas de HubSpot con `nup_center_id` numérico. Se dejan fuera 75 con valores no numéricos (teléfonos, NIF, códigos de otros productos).
- **De HubSpot:** `hubspot_company_id`, `name`, `commercial_name`, `segment`, `market` y `currency`. El segmento se va rellenando poco a poco; si está vacío, se guarda como nulo.
- **De la Ops API:** `stripe_customer_id` y `zoho_contact_id`.
- **Producción (08/11):** 52.591 centros. 15.998 tienen segmento, 27.284 cliente de Stripe y 12.050 contacto de Zoho.

**Empresas fusionadas en HubSpot (17/11).** En unos 165 centros la Ops API guarda el id de una empresa que se fusionó con otra. HubSpot devuelve la empresa superviviente al pedir el id antiguo, que además aparece en `hs_merged_object_ids`. Así que en 162 casos la Ops API no está rota.

*Ejemplo:* la Ops API guarda 210414175452 para el centro 2928. HubSpot contesta con la empresa 248854287583, que es la que tiene hoy ese `nup_center_id`.

Los 17 casos que sí son un problema hay que arreglarlos a mano en HubSpot:

| Caso | Centros |
| --- | --- |
| Fusionada con la empresa de otro centro | 9014, 65290, 65293, 127365, 130131 |
| El id no existe y el centro no tiene empresa | 7, entre ellos 37866 y 164234 (suscripción viva y `FAILED_NO_COMPANY`) |
| La empresa existe pero sin `nup_center_id` | 9840, 165368, 169848 |
| Archivada | 41261 |
| El id no existe, pero el centro sí tiene empresa | 127110 (basta con corregirlo en la Ops API) |

## Facturación

### Lo que hay en HubSpot (auditorías del 11/11 al 16/11)

- 68.135 facturas desde 2016 y 72.879 líneas. Hay tres organizaciones de Zoho: NeuronUP S.L. (casi todas), Academy (106) y NeuronUP MX (22).
- **Importes sin IVA:** en el 99,94 % de las facturas, `amount` es la suma de las líneas sin impuestos. El IVA va en `tax_amount` de cada línea.
- **Fechas de servicio:** las líneas recurrentes tienen inicio y fin en el 100 % de los casos. Duran 12 meses (36.505 líneas) o 1 mes (32.152).
- **Abonos:** 1.066 en total. El 85 % anula la factura entera. No llevan impuestos. Un abono pertenece a una sola factura.
- **Desde junio de 2025 hay muchos más abonos.** Se ha generalizado anular y volver a emitir: hasta mayo de 2025 había de 5 a 12 al mes, y en 2026 hay de 30 a 60. Por eso, al buscar la última factura, hay que ignorar las anuladas.
- **Productos:** 113 `zoho_item_id`. El mismo producto tiene un id distinto en cada organización (8747… S.L., 9608… Academy, 5154… MX). Por eso se identifican por id y no por nombre.

**Factura y abono, con el ejemplo del centro 317:**

1. El 10/11/2026 se emite la factura 2026-00008791, renovación de Rehab Pro anual: 873,60 € más IVA, con servicio hasta el 02/11/2027.
2. El 16/11 se emite el abono CN2026-000459 por 873,60 €.
3. La factura pasa a Reembolsada y el neto es 0.

Un abono no es un pago: un centro con suscripción mensual tiene 12 facturas al año y ningún abono.

**Neto facturado por año** (EUR sin IVA):

| Año | Neto |
| --- | --- |
| 2023 | 1,32 M |
| 2024 | 1,57 M |
| 2025 | 2,47 M |
| 2026 (a 16/11) | 2,34 M |

### El sync (`services/billingSync.js`, migración 009)

- Lee de HubSpot de 200 en 200, ordenado por `hs_object_id`. Así evita el límite de 10.000 resultados de la búsqueda.
- **Incremental:** pide lo modificado desde la última ejecución correcta, con una hora de margen. Se ejecuta a las 01:30, 07:30, 13:30 y 19:30.
- **Completo:** el del domingo a la 01:30. Marca con `hubspot_deleted_at` lo que ya no existe en HubSpot.
- Solo escribe lo que cambia, porque Zoho y HubSpot tocan registros sin cambiarlos. En la segunda carga completa se leyeron 68.142 facturas y se escribieron 3.
- Las columnas de texto no tienen límite, porque un valor largo de Zoho paraba todo el sync. Cada objeto se sincroniza por separado.

### Mapeo de productos

Rellena `family`, `catalogue` y `billing_period` con reglas por nombre. Las reglas son la fuente: si una regla cambia, se vuelve a ejecutar con `-v apply=1`.

- **Familias:** `platform`, `neuronup2go`, `addon`, `onboarding`, `legacy_licence`, `academy`, `event`, `stimulus`, `hardware` y `services`.
- **Catálogo:** `2026` si el producto apareció desde el 01/10/2025; si no, `legacy`.
- **Cambios del 17/11, tras revisar el export de Zoho:**
  - NeuronUP2GO suelto pasa a `on_demand`. Los planes 2GO nuevos (Micro, Essential…) mantienen su periodo.
  - NeuronUP Assessment Starter pasa a `2026`.
  - Los packs de pantalla pasan a `platform`, porque incluyen la suscripción.
- El vínculo de Zoho con Stripe (`CF.product_id_stripe`) está vacío: solo está relleno en 1 producto.

### Vista `billing.center_billing` (migraciones 010 y 011)

Da una fila por centro. Primero deja fuera las facturas anuladas, canceladas y en borrador, las cubiertas del todo por abonos y las líneas abonadas. Después calcula:

- `pending_payment` y la última factura;
- `renewals_count` y `net_invoiced_eur_12m`;
- `paid_until`, el último fin de cualquier producto recurrente;
- `paid_until_platform`, lo mismo pero solo de planes de NeuronUP;
- `billing_status`: `up_to_date`, `renewal_due` (terminó hace menos de 30 días), `expired`, `no_platform`, `no_service_dates` o `no_invoice`.

*Ejemplo:* un centro cuyo plan terminó hace 100 días pero sigue comprando NeuronUP2GO sale `expired`. Sin `paid_until_platform` habría salido al día.

**Producción (16/11):**

| Estado | Centros |
| --- | --- |
| `up_to_date` | 1.518 |
| `renewal_due` | 130 |
| `expired` | 3.832 |
| `no_platform` | 173 |
| `no_service_dates` | 76 |
| `no_invoice` | 47.103 |

### Opción 3: la facturación en las suscripciones y en HubSpot (17/11)

- **Migración 012:** añade a `subscriptions` las columnas `number_of_renovations`, `paid_until` y `billing_status`. `pending_payment` y `last_invoice_*` pasan a salir de las facturas.
- **Un solo escritor, `applyBillingToSubscriptions`.** Se ejecuta tras cada sync de facturas, copia el valor del centro a sus suscripciones vivas y solo escribe lo que cambia. Lo que cambia pasa a `PENDING` para HubSpot.
- **Stripe ya no escribe esos campos:** ni el webhook, ni el upsert, ni el backfill.
- **HubSpot:** `hubspotSubscriptionBillingProperties.js` creó las propiedades nuevas en el objeto suscripción. El envío del 17/11 fue de 2.700 suscripciones sin errores.

**Suscripciones vivas por estado de facturación (17/11, 2.707):**

| | Manuales | Stripe |
| --- | --- | --- |
| `up_to_date` | 1.131 (286 con factura pendiente) | 361 (15 con factura pendiente) |
| `no_invoice` | 761 | 79 (pruebas, que nunca se facturan) |
| `expired` | 254 | 6 |
| `renewal_due` | 12 | 13 |
| `no_platform` | 61 | 0 |
| `no_service_dates` | 18 | 0 |

**Facturas pendientes de centros con suscripción viva, por antigüedad:**

| Antigüedad | Facturas | Importe |
| --- | --- | --- |
| Menos de 30 días | 97 | 172.000 € |
| De 30 a 90 días | 61 | 81.000 € |
| Más de 90 días | 152 | 151.000 € (105 pagadas en parte) |

HubSpot no da el saldo pendiente, así que una factura pagada en parte puede deber 2 € o 2.000 €.

## Uso: Amplitude

- **`daily_events.py` (06:00):** descarga los eventos del día y calcula `daily_stats`, una fila por centro y día. Procesa todos los días pendientes desde `fetch_metadata`, así que si falla un día, el siguiente se pone al día.
- **`daily_stats`:**
  - conexiones y terapeutas activos;
  - tests;
  - sesiones asignadas, iniciadas y finalizadas, en casa y pacientes por día;
  - actividades iniciadas y descargas de ejercicios y materiales;
  - informes.
- **`events`** se purga cada pocos meses. Lo que se quiere conservar va a `daily_stats`.
- **Backfill de 90 días (03/11):** con `scripts/amplitude/backfill.py`, con fechas fijas, para tener el histórico de sesiones.
- **`center_profile` (migración 013):** `daily_events.py` guarda la foto más reciente de cada centro visto ese día. Nunca la sustituye por una más antigua y solo escribe si cambia. Para la carga inicial está `profile_backfill.py [--days 120]`, que va hacia atrás día a día y se para cuando todas las suscripciones vivas tienen perfil.
- **Por confirmar:** en dev no hay eventos `Activity - Started`, así que `activities_started` vale 0. En producción sí existen, unos 11.000 por hora.

## Módulos de oportunidades

Hay tres módulos. Los estados de una oportunidad son:

- `pending`: abierta;
- `completed`: revisada en el dashboard;
- `converted`: el centro ya compró (solo en Assessment);
- `expired`: dejó de ser elegible.

El enfriamiento es de 90 días desde la última acción en el dashboard.

### Assessment (en producción desde el 29/10)

- **Para qué:** encontrar centros que usan los tests de evaluación y no tienen `test_all`.
- **Fuente de acceso:** la Ops API.
  - Stripe usa el `current_state`, que es fiable.
  - Las manuales usan `canceledAt` y `currentPeriodEnd`.
  - El resultado es un nivel de acceso por centro: `verified`, `cancelling`, `unverified`, `trial` o `none`.
- **Pestañas:**
  - Pendientes: clientes verificados sin `test_all`.
  - Revisar: centros con algún motivo de acceso por revisar.
  - Uso alto: clientes verificados que ya tienen `test_all`, en el top 15 %.
  - Los trials quedan fuera.
- **Mínimo de uso:** 10 tests en 3 días, en una ventana de 60 días.
- **Score:** 50 % volumen, 30 % constancia y 20 % tendencia.
- **Cron:** semanal los lunes a las 06:00 y diario a las 07:00, que pasa las oportunidades a `converted` cuando el centro ya tiene `test_all`.

### Sesiones (en producción desde el 03/11)

- **Para qué:** todos los centros tienen sesiones, así que no hay feature que detectar. La métrica es `sessions_finished`.
- **Mínimo propio:** 30 sesiones finalizadas en 8 días o más.
- **Pestañas,** en orden de prioridad:
  - Revisar (`access_review`): sin acceso verificado y con uso al menos en el percentil 70 de los clientes (la mediana hasta el 03/12/2026).
  - Adopción: 40 o más iniciadas y finalización del 15 % o menos.
  - Uso alto: clientes verificados en el top 3 %.
- **Calibración en producción (03/11):**

| Pestaña | Primera ejecución | Con los umbrales finales |
| --- | --- | --- |
| Revisar | 116 | 31 |
| Adopción | 102 | 29 |
| Uso alto | 41 | 16 |
| Riesgo (churn) | 43 | 10 |
| Total | 302 | 86 |

- **Pestaña Riesgo:** la caída frente al mes anterior se quitó el 18/11, porque no tenía base. El riesgo de baja pasa a Retención. Las oportunidades `churn` abiertas expiran solas en la siguiente ejecución.
- **Brief de IA:** no se envían al modelo las sesiones asignadas, porque acababa sugiriendo "asignar más sesiones".

### Retención (construido, pendiente de producción)

**De dónde sale la idea (reunión con Producto, 18/11).**

- Los centros que solo usan actividades se dan de baja más del doble.
  - Nuestra medición (auditoría de prod del 02/12/2026, 3.881 renovaciones entre el 30/12/2025 y el 03/10/2026, según facturas) no lo confirma: no renuevan el 11,8 % de los que solo usan actividades frente al 9,5 % de los que usan sesiones. Lo que sí separa es el uso: sin uso, 30,5 %; poco uso, 24,3 %.
- El objetivo es que usen sesiones, porque crean adherencia.
- Hay que centrarse en los ciclos de renovación: "los que pagan y no se conectan se van al renovar".
- Jorge pasó la hoja "Score de riesgo de baja V1". Incluye:
  - el modelo;
  - los centros en riesgo;
  - la pestaña "Por dónde empezar" para CS;
  - la serie de churn;
  - los segmentos;
  - el grupo de control.

**Qué cogemos de la hoja y qué no.** Cogemos tres cosas:

- la probabilidad del modelo;
- el grupo de control;
- las reglas de segmento, solo como respaldo.

No replicamos el resto: la serie de churn, los segmentos y la medición a 90 días son el análisis de Producto y los mantienen ellos. Si los duplicamos, habría dos versiones de la verdad. Lo que añadimos nosotros es lo que la hoja no tiene: el uso real, si ha pagado y cuándo renueva, y cuánto vale el centro.

**Modelo de riesgo V1** (`retention/risk_model.py`). Fuente: pestaña Riesgo de la hoja de Jorge.

- Regresión logística sobre los centros de pago activos a 01/11/2025 (2.895). Validada con el corte de 01/11/2024, con AUC 0,75. No usa datos de uso.
- **Entradas:**
  - vía de pago (manual, Stripe mensual, Stripe anual);
  - mercado, según `country_code`;
  - organización (`parent_id`);
  - profesionales (`num_employees`);
  - tipo de centro;
  - antigüedad: meses desde `first_subscription_created_at`, en días divididos por 30,4375 y redondeados.
- **Bandas:** alto por encima del 35 %, medio del 15 % al 35 %, bajo por debajo del 15 %.
- **Motivos:** los dos rasgos que más suben el riesgo, con los textos de CS de la hoja.
- **Comprobación:** `test_risk_model.py` reproduce exactamente 8 centros de la hoja. Por ejemplo, 171204 da 75,3 %, 109404 da 59,4 % y 98209 da 57,8 %.
- **Mercados.** Fuente: la lista de países que pasó Michael. Los casos dudosos los repartimos nosotros.

| Mercado | Países |
| --- | --- |
| España | ES (referencia) |
| Brasil | BR |
| Hispanoamérica | MX, AR, CO, CL, PE, EC, UY, PY, BO, VE, PR, DO, CR, PA, GT, HN, SV, NI |
| Resto de Europa | PT, FR, IT, DE, CH, GB, BE, NL, LU, AT, IE, AD, GI, NO, SE, FI, PL, HU, RO, RS, UA, XK, RU y el resto de la UE; territorios franceses de ultramar (GP, GF, RE, NC, PF, MQ, YT) |
| Otros | Todo lo demás (US, CA, MA, TR…) |

**Por confirmar:** si los territorios franceses de ultramar y Andorra van bien en Resto de Europa. Afecta a muy pocos centros.

**Grupo de control.** Fuente: hoja de Producto. Son los centros de banda alta cuyo número acaba en 0 o en 5. No salen en el tablero hasta el 15/02/2027, para que Producto pueda medir si las acciones reducen las bajas. El 18/11 eran 71 de los 387 de riesgo alto.

**Universo.** Entran los centros con una suscripción viva (`active` o `past_due`, sin trials) que sea:

- manual;
- o Stripe anual (item con `billing_interval = 'year'`);
- o un centro manual sin suscripción viva cuyo plan pagado terminó hace 30 días o menos.

Stripe mensual queda fuera: casi la mitad se da de baja (45,6 %, hoja de Producto), pero es para acciones automáticas de Marketing.

**Pestañas** (`retention/pool.py`):

| Pestaña | Entra si | Prioridad Alta si | Orden |
| --- | --- | --- | --- |
| Renovación en riesgo | El plan pagado termina en los próximos 90 días o terminó hace 30 o menos, y además tiene riesgo alto, riesgo medio con 2 o más profesionales, o uso débil | Renueva en 30 días o menos (o ya venció), o tiene riesgo alto y uso débil | Pérdida esperada (probabilidad por facturado en 12 meses), en percentil |
| Adopción de sesiones | En 60 días: 8 o más días con conexión, 30 o más actividades iniciadas o descargadas, y 5 o menos sesiones iniciadas | Riesgo medio o alto | 70 % facturado y 30 % actividad |

- **Uso débil:** 30 días o más sin conectarse, o días con conexión del último mes a la mitad o menos que el anterior.
- **Fecha de renovación:** `paid_until_platform` de las facturas o, si el centro no tiene facturas de plan, `subscription_current_period_end` de Amplitude.
- **Segmento:** `centers.segment` de HubSpot o, si falta, las reglas aproximadas de Producto:
  - con organización: hospital, grupo grande (15 o más centros activos) o grupo pequeño;
  - sin organización: Stripe, investigación, universidad, hospital o PYMES.
- **Por qué se ordena por importe.** El modelo pone arriba centros de un profesional, nuevos y de Hispanoamérica, y casi no saca centros de España. Sin embargo, en los últimos 12 meses España tuvo 282 bajas, más que Hispanoamérica (235). Fuente: hoja de Producto.
- **Ciclo de vida:** el mismo que Sesiones. Las abiertas se refrescan cada semana, las pendientes que dejan de cumplir expiran y las nuevas se insertan. No genera brief de IA.
- **Cron:** lunes a las 06:45. No llama a la Ops API.
- **Prueba en dev (18/11):**
  - 709 perfiles cargados con 2 horas de Amplitude; una segunda ejecución no cambió ninguno;
  - 15 oportunidades de renovación, y la segunda ejecución solo las refrescó;
  - 138297 da 24,0 % y 20711 da 25,5 %, igual que la hoja;
  - Adopción sale vacía porque en dev no hay actividades.

## Dashboard

- **Inicio** (`/opp-dashboard`): un panel por módulo. Desde el 02/12/2026 los módulos van por acción, no por producto:

  | Módulo | Qué enseña | Quién actúa |
  | --- | --- | --- |
  | Ampliar plan | Clientes que usan tests sin tenerlos en su plan, con el plan a ofrecer | Ventas |
  | Uso alto | Top de uso de Assessment y de sesiones | Ventas |
  | Retención | Renovación en riesgo | CS |
  | Adopción | Sesiones que no terminan y centros que usan actividades sin sesiones | CS |
  | Revisar | Uso de Assessment o sesiones con dudas sobre la suscripción o el plan | Operaciones |
  | Gestionadas | Revisadas y asignadas de todos los productos | Todos |

  Cada oportunidad lleva una etiqueta de su caso (producto y tipo, por ejemplo "Sesiones · Uso alto"). Actividad y Licencias todavía no están.
- **Cada módulo** es el mismo tablero (`shared/OppBoard`) con su propia configuración: pestañas, filtros, etiquetas y ayuda. Retención añade:
  - sus propias columnas: Score, Riesgo, Renueva, Facturado 12m, Sin conexión, Ses. / Act. y Segmento;
  - sus propias cifras en el modal;
  - una segunda línea en el gráfico de uso (actividades, junto a las sesiones iniciadas).
- **Los umbrales que salen en los textos** están en la constante `T` de cada `config.ts`. Tienen que coincidir con `pool.py`: si cambian, se cambian los dos.
- **Datos:** el dashboard los pide desde el navegador al servidor (`NEXT_PUBLIC_SERVER_URL`). En local, el servidor se expone por ngrok.

## Crons

| Hora | Qué hace |
| --- | --- |
| 01:30, 07:30, 13:30 y 19:30 | Sync de facturación y copia a las suscripciones (completo el domingo a la 01:30) |
| 03:00 diario | Recuperación de eventos de Stripe de las últimas 26 horas |
| 05:00 diario | Sync de `centers` |
| 06:00 diario | Amplitude a `daily_stats` y `center_profile` |
| 07:00 diario | Detecciones diarias de Assessment |
| 09, 12 y 16 h | Suscripciones manuales desde la Ops API |
| Cada 6 h | Envío a HubSpot de lo `PENDING` |
| Cada 4 h | Refresco de la caché de HubSpot |
| Domingo 04:00 | Reconciliación con HubSpot (`--apply`) |
| Lunes 06:00, 06:30 y 06:45 | Detección semanal de Assessment, Sesiones y Retención |

## Estado actual y pasos en producción

**Hecho y en producción:**

- Assessment y Sesiones.
- Suscripciones, centros, esquemas y reconciliación.
- Facturación y opción 3.

**Hecho, sin subir.** El código está en el repo sin commit y todavía no se ha desplegado:

- migración 013;
- perfil de Amplitude;
- módulo Retención;
- quitar churn de Sesiones;
- cambios del dashboard.

**Orden en producción** (lo ejecuta Michael, en tmux):

```bash
cd ~/nup-app-ops && git pull
# 1. Migración 013 (antes del rebuild)
sudo docker exec -i postgres-michael psql -U michael -d michael_db -v ON_ERROR_STOP=1 < backend-integration/server/db/migrations/013_center_profile.sql
# 2. Rebuild
sudo docker compose up -d --build server-michael dashboard-michael
# 3. Carga inicial del perfil (revisar el resumen de cobertura)
sudo docker exec -it server-michael python3 -u scripts/amplitude/profile_backfill.py --days 120
# 4. Comprobación previa, de solo lectura
sudo docker exec -i postgres-michael psql -U michael -d michael_db < backend-integration/server/db/audits/2026-11_retention_checks.sql
# 5. Ver cuántos saldrían en cada pestaña y con otros umbrales
sudo docker exec server-michael python3 -u scripts/opportunities/retention/retention_detector.py --dry-run --calibrate
# 6. Ejecución real
sudo docker exec server-michael python3 -u scripts/opportunities/retention/retention_detector.py
# 7. Sesiones, para que expiren las oportunidades churn
sudo docker exec server-michael python3 -u scripts/opportunities/sessions/sessions_detector.py
```

La comprobación del paso 4 contesta a cuatro preguntas:

1. Desde cuándo hay `daily_stats`.
2. Qué parte de las suscripciones vivas tiene perfil.
3. Si el uso antes de una renovación predice que el centro no renueva, según las facturas: sin uso, solo actividades, usa sesiones o poco uso.
4. Lo mismo por tamaño de equipo.

Con esas salidas y la calibración se ajustan los umbrales.

## Pendientes y preguntas

**Para Producto**

- La lista de centros internos, para `INTERNAL_CENTERS`. Ahora está vacía.
- Confirmar el reparto de los países dudosos entre mercados.
- Cuando tengan el modelo V2 (con uso): podemos darles nuestra medición de si el uso predice las bajas.

**Para finanzas**

- Las 152 facturas pendientes de más de 90 días. Hay que ver si de verdad están pendientes o si hay que cerrarlas en Zoho. Si siguen siendo muchas, se puede hacer que `pending_payment` cuente solo las recientes.

**En HubSpot (manual)**

- Los 17 centros con la empresa mal enlazada. Entre ellos están 37866 y 164234, que tienen suscripción viva y no tienen empresa.
- Al fusionar empresas, hacerlo solo entre empresas del mismo centro.

**En nuestros datos**

- Manuales "activas" que nunca se han facturado: 761, de las que unas 270 no tienen uso. Hay que decidir si se cierran en la Ops API; nosotros solo damos la lista.
- 198 centros manuales que usan NeuronUP sin factura en vigor (CSV del 16/11).
- Enfriamiento y oportunidades asignadas. Una asignada puede expirar mientras se trabaja y volver a crearse al momento. Se propuso que las asignadas no expiren y subir el enfriamiento a 180 días. **Sin decidir.**
- En dev hay 503 suscripciones en `PENDING` por la prueba de la opción 3. No pasa nada mientras no haya un servidor de dev con crons.

**Retención, tras la primera ejecución**

- Revisar con CS una muestra de centros, comparándola con "Por dónde empezar".
- Ajustar los umbrales con la calibración.

## Registro de cambios

| Fecha | Cambio |
| --- | --- |
| 2026-10-27 | Página de inicio del dashboard de oportunidades con un módulo por producto |
| 2026-10-28 | Nueva versión de Assessment: Ops API como fuente de acceso, pestañas, score, brief de IA y rediseño del tablero y del modal |
| 2026-10-29 | Assessment en producción. Columnas que faltaban (`last_detected_at`) y estado deducido con `canceledAt` en las manuales |
| 2026-10-29 | Módulo Sesiones y backfill de eventos de 90 días |
| 2026-11-03 | Sesiones en producción, con los umbrales calibrados (86 oportunidades) |
| 2026-11-06 | Consultas sueltas de centros con actividades y sin sesiones. Cambio de plan: arreglar la base de datos |
| 2026-11-07 | Auditoría de producción. Mapeo único de Stripe, `is_forever` generado, de manual a Stripe, webhook rápido, recuperación nocturna (migraciones 004 y 005) |
| 2026-11-08 | Reconciliación con HubSpot, tabla `centers` (006 y 007), esquemas (008) y `daily_events.py` procesa los días pendientes |
| 2026-11-11 a 2026-11-16 | Auditorías de facturas y abonos, sync de facturación (009), comprobaciones, mapeo de productos y `center_billing` (010 y 011) |
| 2026-11-17 | Empresas fusionadas comprobadas, reglas de productos revisadas con Zoho, opción 3 (012) en producción y envío a HubSpot |
| 2026-11-18 | Reunión con Producto. Perfil de Amplitude (013), modelo V1, módulo Retención y se quita churn de Sesiones (en dev) |
| 2026-11-23 | Este documento |
| 2026-12-02 | Plan del centro y oferta en las oportunidades (`shared/plans.py`, catálogo en `PRODUCTOS.md`): solo planes que se venden y solo si está claro; los legacy pasan siempre al plan nuevo. `test_basic` cuenta como Assessment. Revisar en Assessment si las features no coinciden con los productos. Uso alto de Sesiones exige terminar al menos el 50 % de las sesiones iniciadas |
| 2026-12-02 | Dashboard por acción: Ampliar plan, Uso alto, Revisar, Adopción, Retención y Gestionadas, con una etiqueta por caso (producto y tipo). Las revisadas y asignadas de todos los productos van a Gestionadas |
| 2026-12-02 | Home compacta (sin scroll; Gestionadas en la cabecera; se quita Actividad). En desarrollo el listado de oportunidades no llama a HubSpot: nombres desde `centers` |
| 2026-12-03 | Comprobación de planes: solo cuentan los artículos vivos de Stripe (los quitados al cambiar de plan seguían contando: 16 diferencias falsas en producción, ahora 0). El perfil ignora eventos con fecha futura. Revisar de Sesiones desde el percentil 70; Adopción de Retención, Alta solo con riesgo medio o alto |
| 2026-12-03 | Organizaciones (`parent_id` de Amplitude): un centro toma el acceso de su organización si es mejor (27 centros de una organización estaban en Revisar de Sesiones). Renovación: fuera los centros de una organización sin facturas propias (41) y, sin facturas en 12 meses, importe mediano para el score (antes todos empataban abajo) |
| 2026-12-03 | Revisar (Assessment y Sesiones): una oportunidad por organización, la del centro con más score, con la lista de sus centros. La organización 36186 no está verificada y sus 27 centros salían por separado |
| 2026-12-03 | Una suscripción de Stripe de 31 días o menos terminada sin ninguna factura del centro cuenta como prueba: fuera de Revisar (10 de los 14 "sin suscripción activa" de Assessment eran pruebas que no pagaron) |
| 2026-12-03 | Brief de IA por caso: Revisar dice qué comprobar de la empresa y cómo plantearlo como cliente potencial (antes preguntaba por dificultades a centros que terminan el 96 % de las sesiones). En Assessment, "tuvo test_all antes" ya no cuenta como Revisar: recibe oferta |
| 2026-12-03 | Brief de IA en Renovación en riesgo. En el modal, "Cómo proceder": guía fija por caso cuando no hay brief de IA (Sin sesiones, o brief aún sin generar), pensando en embeber el modal en HubSpot |
| 2026-12-03 | Control de los briefs de IA: cifras que no están en los datos, términos internos, beneficios o preguntas por dificultades fuera de Adopción, descartan el brief y sale la guía genérica. El plan a ofrecer siempre aparece. Los briefs desfasados se borran |
| 2026-12-03 | Tope de briefs de IA por ejecución de 50 a 300: solo como protección (unos 0,0002 $ por brief), así todo se genera en una ejecución |
| 2026-12-03 | Oportunidades en HubSpot: lista en la tarjeta "Backend Integration" de empresa y negocio (llamada firmada por HubSpot) y modal de cada una en un iframe con token (`/opp/[id]`). Dashboard general: oportunidades con su caso y el mismo modal, sin expiradas; features sin los artículos quitados; corregida la fecha de la última asignación de NUP2GO |
