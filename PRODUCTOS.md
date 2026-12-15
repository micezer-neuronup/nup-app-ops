# Productos

Última actualización: 2026-12-02 · Michael

Convención: cada dato indica su fuente. Lo marcado como **Por confirmar** se ha dado por hecho y está sujeto a revisión.

## Para qué sirve

Saber qué producto tiene cada centro, qué features le corresponden y qué ofrecerle cuando sale como oportunidad. Lo usan los módulos de oportunidades (Assessment, Sesiones, Retención) para:

- decidir en qué listas puede salir un centro;
- proponer la venta correcta según su plan (plan nuevo o legacy);
- comprobar que las features que tiene cada suscripción son las que le tocan por su producto.

**Fuente principal:** `nup-hubspot-sales/LINK_DE_PAGO.md` (secciones "Catálogo de productos" y "Stripe ES: lo que ya sabemos", revisado el 2026-12-02) y su configuración `config/catalog_es.json`. Ese documento se consultó en modo lectura; aquí se copia lo que necesita este proyecto. Si cambia el catálogo, se cambia allí primero.

## Catálogo nuevo (planes 2026)

Planes que se venden hoy. Solo se puede vender lo que está en HubSpot, porque los comerciales solo pueden hacer cotizaciones con esos productos (Álvaro, chat del 2026-12-02). Features: Stripe. Importes: los de España (Stripe ES, EUR, sin IVA; `LINK_DE_PAGO.md`, exportación de precios de 2026-11-18 y 2026-11-25).

| Bloque | Plan | Anual | Mensual | Features |
| --- | --- | --- | --- | --- |
| Completos | NeuronUP Basic | 2.340 € | 226 € | `activity_basic`, `test_basic` |
| Completos | NeuronUP Pro (4 profesionales) | 5.028 € | 499 € | `activity_all`, `test_all`, `statistic`, `employee_4` |
| Solo Rehab | NeuronUP Rehab Basic | 1.248 € | 124 € | `activity_basic` |
| Solo Rehab | NeuronUP Rehab Pro | 2.496 € | 249 € | `activity_all`, `statistic`, `employee_4` |
| Solo Assessment | NeuronUP Assessment Basic | 1.500 € | 149 € | `test_basic` |
| Solo Assessment | NeuronUP Assessment Pro | 4.032 € | 400 € | `test_all`, `statistic`, `employee_4` |
| Professional Pro (1 profesional) | NeuronUP Professional Pro | 3.264 € | | `activity_all`, `test_all`, `statistic` |
| Professional Pro (1 profesional) | NeuronUP Rehab Professional Pro | 1.788 € | | `activity_all`, `statistic` |
| Professional Pro (1 profesional) | NeuronUP Assessment Professional Pro | 2.148 € | | `test_all`, `statistic` |

- Features: Stripe Entitlements (`GET /v1/products/{id}/features`, 2026-12-02). Cada producto lleva sus features; al vender un plan, el cliente recibe las del plan.
- `price_id` anuales y mensuales: en `LINK_DE_PAGO.md` y `config/catalog_es.json`.
- Professional Pro es para un solo profesional; Pro incluye cuatro. Más de cuatro es **NeuronUP Enterprise**, sin precio fijo y fuera del catálogo (Álvaro y Esteban, 2026-11-25).
- Statistics y All Tests van incluidos en los planes y ya no se venden aparte. Tampoco Profesional extra (Álvaro y Esteban, 2026-11-25).
- **Pagos únicos, sin features:** Onboarding (300 €) y NUP2GO (accesos sueltos a 7,50 € o packs anuales de 1.200 € a 11.500 €).
- Los mismos tramos de NUP2GO existen en USD, MXN y BRL.

**Productos de HubSpot** (exportación del 2026-12-02, todos activos):

- Los 9 planes, en anual, creados el 2026-09-29. Cada plan está varias veces, una por idioma o mercado: "Anual", "Annual", "Annuel" y "Annuale" (por ejemplo, "NeuronUP Basic Anual", "NeuronUP Basic Annuel"). **Los planes son los mismos en todos los mercados**; solo cambia el precio.
- NeuronUP Enterprise (varios) y NeuronUP Enterprise University (2026-10-06).
- NeuronUP2GO: Micro, Standard, Essential, Growth, Enterprise, Advanced y Corporate, en anual.
- Onboarding y Training.
- Tablets (iPad 11", Samsung Galaxy Tab A9+ y A11+), de 2025.
- Ningún producto legacy.

En HubSpot solo hay planes anuales. El mensual se vende por la web (Stripe). La tabla de arriba lleva el mensual de España porque lo usan los trials.

## Productos legacy

Productos antiguos, que siguen vivos en muchas suscripciones. Ya no se venden desde el panel. Fuente: Stripe Entitlements (2026-12-02), en `LINK_DE_PAGO.md`.

| Producto | Features | Tipo |
| --- | --- | --- |
| Adults + Kids | `activity_all` | Plan |
| Adults digital / Kids digital / Adults + Kids digital | `adults_digital` / `kids_digital` / `adults_kids_digital` | Plan |
| Adults paper / Kids paper / Adults + Kids paper | `adults_paper` / `kids_paper` / `adults_kids_paper` | Plan |
| Statistics | `statistic` | Complemento |
| All Tests | `test_all` | Complemento |
| Extra Professional | `extra_employee` | Complemento |

- Una suscripción legacy suele combinar un plan con complementos. Por ejemplo, "Adults + Kids + All Tests + Statistics" da `activity_all`, `test_all` y `statistic`.
- En Stripe hay 30 productos y 19 tienen features.
- En nuestra base de datos aparecen features que no están en Stripe: `investigacion_*`, `extras_*`, `extra_grupo5`, `extra_barranquilla` y `proximamente`. Son pocas líneas, creadas para centros o casos concretos. No se comparan con ningún producto.
- "Basic Plan", "Anual Plan" y "product_interval" (sin features) son datos de prueba: solo aparecen en el centro de prueba `1999999999` de dev, en USD, de junio de 2026. Se ignoran.

## Qué significa cada feature

| Feature | Qué da | Fuente |
| --- | --- | --- |
| `activity_all` | Todas las actividades | Nombre de la feature |
| `activity_basic` | Actividades, versión reducida | Nombre de la feature |
| `adults_*`, `kids_*`, `adults_kids_*` | Actividades de adultos, niños o ambos, en digital o papel (legacy) | Nombre de los productos |
| `test_all` | Todos los tests (Assessment completo) | Nombre de la feature |
| `test_basic` | Tests, versión reducida | Nombre de la feature |
| `statistic` | Estadísticas | Nombre del producto legacy "Statistics" |
| `employee_4` | Plan para 4 profesionales | Plan Pro |
| `extra_employee` | Profesional extra (legacy) | Producto "Extra Professional" |

**Sesiones no es una feature:** todos los planes tienen sesiones (Michael, 2026-12-02).

## Dónde está cada dato en nuestros sistemas

| Dato | Dónde | Para qué suscripciones |
| --- | --- | --- |
| Producto (nombre e ID de Stripe) | `core.subscription_items.product_name` y `product_id` | Solo Stripe. Las manuales tienen "Producto Manual" |
| Features de cada línea | `core.subscription_items.features` | Stripe y manuales |
| Features de cada suscripción, al momento | Ops API (`features[].identifier`), que leen los detectores con `shared/ops_filter.py` | Stripe y manuales |
| Producto facturado | Zoho: `billing.invoice_items` + `billing.products` (`family`, `catalogue` `legacy`/`2026`) | Las que se facturan en Zoho, también manuales |

- La Ops API no da el nombre del plan, solo las features (comprobado con las 38.979 suscripciones, 2026-12-02).
- **Con las features solas no se distingue un plan nuevo de uno legacy.** Ejemplos:
  - `activity_all` + `statistic` es Rehab Professional Pro o el legacy "Adults + Kids + Statistics";
  - `activity_all` + `test_all` + `statistic` es Professional Pro o "Adults + Kids + All Tests + Statistics".

  Para saber si es nuevo o legacy hace falta el producto: el de Stripe o, para las manuales, el de su última factura de Zoho (`catalogue = '2026'`).
- IDs de producto de Stripe vistos en dev: Rehab Basic `prod_V2wsIpp5b4OXPh`, Rehab Pro `prod_V2wuo4FCBuvP5i`, Assessment Basic `prod_V2wdUqxFwUMjDA`, Assessment Pro `prod_V2wkW2HIUrWpDg`.

## Comprobación: features esperadas frente a las que tiene

**Idea.** Por cada suscripción viva:

- las **esperadas** son la unión de las features de sus productos (tablas de arriba);
- las **reales** son las de la Ops API.

Si no coinciden, puede ser:

- un error de alta (un plan con las features de otro);
- un cambio de plan que no se reflejó;
- una configuración a medida.

En los tres casos, la oportunidad no puede fiarse de las features y el centro va a Revisar.

**Primera prueba (2026-12-02, base de datos de dev con datos hasta septiembre y Ops API de hoy).** Suscripciones de Stripe vivas:

| Resultado | Suscripciones |
| --- | --- |
| Coinciden | 410 |
| No coinciden | 4 |
| Productos de prueba del centro `1999999999` | 3 |
| No están en la Ops API | 1 |

Las 4 que no coinciden:

- 2 con "Adults + Kids paper + All Tests + Kids digital + Statistics" a las que les falta `test_all`.
- 1 con "Adults + Kids digital + All Tests + Extra Professional + Statistics" que en la Ops API tiene `activity_all` y `employee_4`. Parece un cambio a Pro que nuestra base de datos de dev no tiene.
- 1 trial con "All Tests + Extra Professional + NeuronUP Rehab Basic" que en la Ops API tiene `activity_all`, `employee_4` y `statistic` en vez de `activity_basic`.

La base de datos de dev está desactualizada, así que estas diferencias pueden ser cambios posteriores. **Hay que repetirla en producción.**

**Manuales.** No tienen producto en Stripe. Las esperadas saldrían de su última factura de Zoho, con el mapeo de `billing.products` a features. Ese mapeo no existe todavía: `billing.products` tiene `family` y `catalogue`, no las features. **Pendiente.**

## Qué ofrecer a cada plan

Regla general: se compara lo que tiene (sus features) con el catálogo y se ofrece el plan superior que cubre lo que usa. Un plan menor con uso muy alto puede subir de nivel; un centro que usa lo que su plan no incluye pasa al plan que lo incluye (Michael, 2026-12-02).

**Planes nuevos**

| Tiene | Señal de uso | Ofrecer |
| --- | --- | --- |
| Rehab Basic | Usa tests o pide evaluación | NeuronUP Basic |
| Rehab Basic | Mucho uso de actividades | Rehab Pro (o Rehab Professional Pro si es un solo profesional) |
| Rehab Professional Pro | Usa tests | NeuronUP Professional Pro |
| Rehab Professional Pro | Más de un profesional | Rehab Pro |
| Rehab Pro | Usa tests | NeuronUP Pro |
| Assessment Basic | Usa actividades | NeuronUP Basic |
| Assessment Basic | Mucho uso de tests | Assessment Pro (o Assessment Professional Pro si es un solo profesional) |
| Assessment Professional Pro | Usa actividades | NeuronUP Professional Pro |
| Assessment Professional Pro | Más de un profesional | Assessment Pro |
| Assessment Pro | Usa actividades | NeuronUP Pro |
| NeuronUP Basic | Mucho uso | NeuronUP Pro (o Professional Pro si es un solo profesional) |
| NeuronUP Professional Pro | Más de un profesional | NeuronUP Pro |
| NeuronUP Pro | Más de cuatro profesionales | Enterprise (manual, lo negocia el comercial) |

**Planes legacy**

- Ya no hay complementos que vender (All Tests, Statistics y Profesional extra no se venden). La oferta es pasar al plan nuevo que cubre lo que usa:
  - solo actividades: Rehab;
  - solo tests: Assessment;
  - las dos cosas: un plan completo.

  El nivel (Basic, Professional Pro o Pro) depende de los profesionales y del uso, y nunca es menor que lo que ya incluye su plan: si tiene varios profesionales (`employee_4` o Profesional extra), Pro como mínimo, aunque Amplitude cuente menos.
- A los legacy siempre se les ofrece el plan nuevo, nunca complementos legacy como All Tests (Michael, 2026-12-02).
- **Al renovar, un legacy tiene que pasar obligatoriamente a un plan nuevo.** Los planes antiguos no se pueden vender: no están en HubSpot. A veces el plan nuevo se ofrece con un precio muy bajo para que mantenga lo que tenía (Álvaro, chat del 2026-12-02). En Retención, un legacy en la pestaña de renovación lleva como recomendación el plan nuevo equivalente a sus features.
- La oferta es el plan, nunca el precio: vale para todos los mercados, porque los planes son los mismos.
- Si un caso no está claro, no se recomienda nada.

## Cómo lo usan las oportunidades

Código en `backend-integration/scripts/opportunities/shared/plans.py` (catálogo, plan del centro, oferta y comprobación) y `dashboard/components/opp-dashboard/shared/PlanInfo.tsx`.

1. **Plan del centro.** Sale de las features de sus suscripciones de pago, el producto de Stripe y, para las manuales, el catálogo de su última factura de Zoho. Toda oportunidad lo lleva:
   - en la lista, debajo del nombre del centro, con la oferta si la hay;
   - en el modal, con sus features, la oferta y sus motivos.
2. **Oferta**, solo si está claro:
   - **Assessment:** Pendientes y Uso alto.
   - **Sesiones:** Uso alto.
   - **Retención:** Renovación.
   - Para el nivel se usan los profesionales del perfil de Amplitude (`num_employees`).
3. **Assessment:**
   - Tener Assessment es `test_all` o `test_basic`. Un centro con un plan Basic ya no sale en Pendientes como si no tuviera evaluación: sale en Uso alto si su uso es muy alto, con la oferta del nivel siguiente.
   - Un centro que usa tests con un plan sin tests recibe el plan que los incluye, nunca All Tests.
4. **Revisar (Assessment):** los centros cuyas features no coinciden con sus productos de Stripe (`plan_mismatch`). En Sesiones y Retención solo se avisa en el modal.
5. **Informe de solo lectura:** `shared/plan_check_report.py`. Planes por centro y suscripciones cuyas features no coinciden.

## Pendientes y preguntas

- **Nosotros:**
  - repetir la comprobación en producción;
  - mapear los productos de Zoho (`billing.products`) a features para comprobar las manuales.

## Registro de cambios

| Fecha | Cambio |
| --- | --- |
| 2026-12-03 | Legacy: el nivel ofrecido nunca es menor que el que ya incluye su plan (con `employee_4` o Profesional extra, Pro como mínimo) |
| 2026-12-02 | Implementado en las oportunidades: plan del centro, oferta, `test_basic` cuenta como Assessment y comprobación de features (`plans.py`, `plan_check_report.py`) |
| 2026-12-02 | Productos de HubSpot: mismos planes en todos los mercados (solo anuales), sin legacy. Al renovar, el legacy pasa obligatoriamente a un plan nuevo (Álvaro). Se quita "fuera de España solo etiqueta" |
| 2026-12-02 | Ofertas: a los legacy siempre el plan nuevo; fuera de España solo la etiqueta del plan; sin recomendación si no está claro |
| 2026-12-02 | "Basic Plan", "Anual Plan" y "product_interval": datos de prueba del centro 1999999999 en dev, no son legacy |
| 2026-12-02 | Todos los planes tienen sesiones; `activity_basic` y `test_basic` son las versiones reducidas, sin más detalle |
| 2026-12-02 | Documento creado a partir de `LINK_DE_PAGO.md` (catálogo, Entitlements de Stripe), la Ops API y nuestra base de datos. Primera comprobación de features esperadas frente a reales en dev |
