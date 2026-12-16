# Health score

Qué es el health score de un centro, cómo se calcula hoy, qué se ha comprobado con datos reales y qué falta para el nuevo. Este documento es la referencia del tema: si algo cambia, se actualiza aquí.

## 1. Estado actual (15/12/2026)

### Dónde se calcula y a dónde va
- **Cálculo:** `backend-integration/scripts/health_score/model.py` (`compute_health_scores`). Lo llama `sync_hubspot_metrics` de `scripts/amplitude/daily_events.py` en el cron diario de las 06:00, después de cargar `daily_stats`.
- **Destino:** la misma propiedad de siempre, `health_score`, en la empresa de HubSpot (buscada por `nup_center_id`), y sus motivos en `health_score_reasons` ("Health score: motivos", texto, ver abajo). Junto a ella van `pending_feature` (si tiene alguna feature request pendiente) y `latest_requested_feature` (la pedida en las últimas 24 h).
- **Dónde se ve:**
  - en la propiedad de la empresa en HubSpot;
  - en el dashboard general (iframe "ABRIR DASHBOARD"), tarjeta "Información del Centro", como "X / 100". Si el centro no tiene score, sale "—".
  - Colores del dashboard: rojo por debajo de 20, ámbar de 20 a 49 y verde de 50 en adelante.

### Modelo nuevo (versión 2026-12-15)
**Qué centros puntúa:** los que tienen una suscripción de pago viva (`active` o `past_due`).
- **Trials:** el campo se vacía.
- **Centros sin suscripción viva:** no se tocan, así que HubSpot conserva el último valor.

**Tipo de cliente:**
- **Anual:** Stripe anual, o manual cuyo último periodo de plan facturado en Zoho dura más de 45 días. Un manual sin facturas también cuenta como anual.
- **Mensual:** Stripe mensual, o manual con periodos de 45 días o menos. Stripe mensual usa los pesos mensuales, porque el backtest solo tenía manuales mensuales.
- Si un centro tiene los dos tipos, cuenta como anual.

**Señales**, medidas sobre los 60 días hasta la fecha de referencia:
- días con login, en tramos: 0, 1-5 y 6-15, frente a 16 o más;
- caída de uso: los días con login de los últimos 30 días son la mitad o menos que los de los 30 anteriores;
- vuelta al uso: tras 30 días sin login, vuelve a entrar en los últimos 30. No cuenta en los clientes nuevos (primera suscripción hace menos de 60 días, según `core.subscriptions` o el perfil): ese mes sin uso es de antes de ser clientes, y en el backtest los momentos son renovaciones.
- **Solo en anuales:** el riesgo de perfil V1 de Producto (`retention/risk_model.py`, como logit). Si el centro no tiene perfil, se usa el modelo `anual_sin_perfil`.

**Riesgo:** sale de una regresión logística con los pesos de `COEFFICIENTS`, que vienen del bloque "Modelo final" del backtest (sección 3).

**Score:** es el percentil dentro de su tipo, es decir, el % de centros de su tipo que tienen más riesgo que él.
- Un 0 es de los que más riesgo tienen. Comparten el 0 todos los que empatan con el peor, por ejemplo los que no han entrado ningún día en 60 días.
- Cerca de 100 es de los más sanos.
- Ordena centros: no es una probabilidad. Un 50 anual y un 50 mensual no tienen el mismo riesgo.

**Motivos (`health_score_reasons`, `reasons_of` en `model.py`):** solo las señales que suben el riesgo en el modelo del centro (coeficiente positivo), separadas por " · ". Por ejemplo: "Solo 3 días con conexión en 60 días · Uso a la mitad o menos (1 día con conexión en 30 días, 4 en los 30 anteriores) · Perfil de riesgo alto: Primer año (3 a 12 meses), Fuera de España (resto de Europa)".
- El perfil solo aparece en banda media o alta, con los factores del modelo V1.
- Sin ninguna señal: "Sin señales de riesgo". En los trials se vacía.
- La propiedad se crea con `server/scripts/hubspotHealthScoreProperties.js [--apply]`, que solo crea si falta. En el sandbox ya existe. **Tiene que existir en prod antes de desplegar el job:** si no, HubSpot rechaza el envío entero de cada centro.

**Pesos:** salen del backtest en prod del 15/12/2026. AUC con validación cruzada: anual 0,702, anual sin perfil 0,622 y mensual 0,692.
- En el modelo anual con perfil, 6-15 días con login pesa un poco **menos** que 16 o más (coeficiente -0,42). Es lo que dan los datos (868 momentos) y no sale como motivo.
- Si el cálculo falla (por ejemplo, si `COEFFICIENTS` es `None`), el job no envía nada a HubSpot, ni el score ni las features, y deja un error en el log.

**A mano:** `scripts/health_score/sync_hubspot.py [--dry-run]` calcula con el último día de `daily_stats` como referencia.
- Con `--dry-run` no escribe nada: imprime los centros por tipo, la distribución del score y ejemplos de motivos.
- Sin `--dry-run` envía exactamente lo mismo que el job.
- Hace falta porque `daily_events.py` solo sincroniza cuando tiene días nuevos de Amplitude que procesar.
```bash
sudo docker exec server-michael python3 -u scripts/health_score/sync_hubspot.py --dry-run
```

### Fórmula anterior (hasta el 15/12/2026)
Se calculaba sobre los últimos 30 días, para los centros con suscripción `active`, `trial` o `past_due` y con algún registro de uso:

```
frecuencia = min(50, días con login / 10 × 50)                        → 10 días o más = 50
adopción   = min(50, (sesiones terminadas / iniciadas) / 0,8 × 50)    → 0 si no ha iniciado ninguna
health_score = round(frecuencia + adopción)                           → 0-100
```

Sus problemas:
- **Solo miraba sesiones:** un centro que no las usaba no pasaba de 50.
- **Dejaba valores viejos en HubSpot:** los centros sin uso no se recalculaban.
- **Mezclaba trials con clientes de pago.**
- **Solo separaba a los peores:** entre 30 y 100 no había diferencia (sección 2).

### `churn_risk`: retirado el 15/12/2026
Se calculaba con el mismo uso:
- **bajo** si el centro había entrado menos de 5 días en 30;
- **alto** si llevaba 14 días o más sin entrar o tenía un score menor de 30;
- **medio** si tenía un score menor de 40, o más de 5 sesiones iniciadas y ninguna terminada;
- **bajo** en el resto de casos.

La auditoría (sección 2) mostró que está al revés. El grupo que más se pierde, el de menos de 5 días con login (24,2 %), era el que etiquetaba como riesgo **bajo**, y su "alto" se pierde solo un 13,4 %.

Qué se ha quitado:
- `daily_events.py`: ya no lo calcula ni lo envía.
- `services/hubspotServices.js`: ya no lo pide a HubSpot.
- `CenterInfoCard.tsx` y `GeneralDashboard.tsx`: ya no lo enseñan. La fila es solo Health Score.

**En HubSpot la propiedad `churn_risk` conserva el último valor enviado.** Si no la usa ninguna lista ni workflow, se puede borrar u ocultar.

## 2. Auditoría: ¿hay datos y qué señales avisan?

`backend-integration/server/db/audits/2026-12_health_score_checks.sql` es de solo lectura: solo crea tablas TEMP.

**Ejecución:**
```bash
sudo docker exec -i postgres-michael sh -c 'psql -U "$POSTGRES_USER" -d michael_db' < backend-integration/server/db/audits/2026-12_health_score_checks.sql
```

### Cómo se construyen los casos ("momentos")
- **Origen:** cada periodo pagado de un plan de NeuronUP según las facturas de Zoho (`billing.invoice_items` con `family` `platform` o `legacy_licence`). Se descartan las facturas anuladas, las cubiertas del todo por abonos y las líneas abonadas.
- **Momento:** 30 días antes del fin del periodo (`service_end - 30`), que es cuando CS llamaría.
- **Perdido:** no hay otro periodo pagado que termine más de 15 días después.
- **Requisitos:**
  - el periodo terminó hace 60 días o más, para que haya dado tiempo a renovar;
  - hay 60 días de `daily_stats` antes del momento.
- **Tipo de periodo:**
  - anual: 300 días o más;
  - mensual: 45 días o menos;
  - otro: el resto.
- **Uso medido en los 60 días previos al momento:**
  - días con login, en total y por mitades (los últimos 30 días frente a los 30 anteriores);
  - partes del producto usadas: actividades, sesiones, tests e informes;
  - terapeutas activos.

### Resultados en prod (15/12/2026)

**Datos disponibles:**
- **Historial de `daily_stats`:** del 01/10/2025 al 14/12/2026, 15 meses y 6.777 centros.
- **Momentos:** 4.064 de 1.604 centros, con 606 perdidos (14,9 %).
  - Anual: 1.113 momentos, 29,3 % perdidos.
  - Mensual: 2.951 momentos, 9,5 % perdidos. Un mismo centro mensual aparece unas 5 veces.
- **Stripe:** 1.444 cancelaciones con historial de uso (1.341 mensuales y 103 anuales). Solo se han contado: sin fechas de renovación no tienen un momento comparable.

**% perdido por tramo** (tasa base 14,9 %):

| Señal | Tramos |
|---|---|
| Días con login (60 d) | 0: 30,0 % · 1-5: 27,1 % · 6-15: 12,4 % · 16-30: 9,1 % · más de 30: 8,9 % |
| Tendencia | sin uso: 30,0 % · empieza: 32,0 % · cae a la mitad o menos: 18,1 % · estable: 9,8 % · sube: 9,7 % |
| Partes del producto | 0: 29,9 % · 1: 16,6 % · 2: 11,2 % · 3: 11,8 % · 4: 5,0 % |
| Terapeutas / equipo | ninguno: 18,6 % · menos de la mitad: 14,1 % · la mitad o más: 8,5 % · sin perfil: 44,6 % (artefacto, ver abajo) |
| `health_score` actual | < 30: 25,0 % · 30-59: 9,0 % · 60 o más: 9,4 % |
| `churn_risk` actual | alto: 13,4 % · medio: 10,1 % · bajo con hábito: 9,1 % · bajo sin hábito: 24,2 % |

**Lectura:**
- **La señal más clara son los días con login.** El corte está en torno a 6 días en 60, y por encima de 15 ya no mejora.
- **La caída de uso es una señal:** 18 % frente a 10 %.
- **El `health_score` actual solo separa a los peores.** Entre 30 y 100 no hay diferencia.
- **"Sin perfil" no es una señal.** `center_profile` es la foto actual, y los centros que se fueron antes de que se empezara a recoger no la tienen. Por lo mismo, "terapeutas / equipo" usa el tamaño de equipo actual, no el que había en ese momento.

## 3. Backtest: qué combinación predice mejor

`backend-integration/scripts/health_score/backtest.py` es de solo lectura. La regresión logística está escrita en Python puro, porque `requirements.txt` no tiene numpy.

**Ejecución** (el script va dentro del contenedor, así que necesita un rebuild tras cambiarlo):
```bash
sudo docker exec server-michael python3 -u scripts/health_score/backtest.py [--split 2026-06-01]
```

### Método
- **Momentos:** los mismos de la auditoría, salvo los perdidos cuyo centro abrió una suscripción de Stripe entre 60 días antes y 60 días después del fin. Esos pasaron de manual a Stripe, no se fueron: son 125.
- **Modelos comparados:**
  - el `health_score` actual, recalculado en cada momento;
  - solo los días con login;
  - **uso:** días con login en tramos (0, 1-5 y 6-15, frente a 16 o más), si el uso cae a la mitad o menos, si vuelve a empezar tras un mes sin uso y cuántas partes del producto usa (de 0 a 4);
  - **perfil:** el modelo V1 de Producto (`retention/risk_model.py`) sin reajustar, con la antigüedad calculada en el momento y la vía manual (se facturaban en Zoho);
  - **uso + perfil:** el logit del perfil como una variable más.
- **Medida:** AUC, que es la probabilidad de que un perdido puntúe peor que uno que renovó. 0,5 es azar y 1 es perfecto.
- **Validación:**
  - **validación cruzada en 5 grupos por centro**, para que un centro nunca esté a la vez en entrenamiento y en prueba;
  - **partición temporal:** entrena con los periodos que terminan antes del 01/06/2026 y prueba con los posteriores.
- **Salida:** pesos (coeficiente y OR) del modelo de uso y calibración por deciles (riesgo previsto frente al % perdido real).
- **El perfil se compara solo donde existe**, y el uso se vuelve a medir en ese mismo subconjunto.

### Resultados en prod (15/12/2026)
De los 4.064 momentos, 125 se excluyen por el paso a Stripe y 3.338 tienen perfil.

**AUC** (validación cruzada / temporal):

| Modelo | Anual (1.107, 28,9 % perdidos) | Mensual (2.832, 5,7 %) |
|---|---|---|
| `health_score` actual | 0,628 / 0,658 | 0,706 / 0,682 |
| Solo días con login | 0,638 / 0,676 | 0,702 / 0,688 |
| Uso (modelo) | 0,616 / 0,671 | 0,698 / 0,697 |
| *Solo con perfil:* uso | 0,591 / 0,491 | 0,619 / 0,497 |
| *Solo con perfil:* perfil V1 | 0,680 / 0,637 | 0,674 / 0,688 |
| *Solo con perfil:* uso + perfil | **0,703** / 0,646 | **0,703** / 0,522 |

El grupo "todos" da 0,785 en uso. **No es una mejora real:** sale de la variable anual/mensual, porque los anuales se pierden mucho más que los mensuales, y eso no sirve para ordenar centros del mismo tipo. En "todos", el perfil sin reajustar da 0,53 por la misma mezcla.

**Pesos del modelo de uso** (OR: por cuánto multiplica las probabilidades de perderse):

| Variable | Anual | Mensual |
|---|---|---|
| 0 días con login | 3,13 | 3,88 |
| 1-5 días | 3,14 | 4,61 |
| 6-15 días | 1,16 | 2,83 |
| Uso cae a la mitad o menos | 1,50 | 1,38 |
| Vuelve a empezar tras un mes sin uso | 2,51 | 0,34 |
| Partes del producto (por cada una) | 1,04 | 0,81 |

**Calibración:**
- **Anual:** los 7 deciles de menor riesgo previsto pierden entre un 18 % y un 26 %, y los 3 de mayor riesgo entre un 38 % y un 51 %.
- **Mensual:** va del 2 % al 14 %, bien calibrado.

### Conclusiones
1. **El uso por sí solo avisa poco,** con un AUC de 0,62 a 0,70. Sirve para separar a un tercio de centros con más riesgo, pero no para dar por seguro al resto. En los anuales, incluso el 10 % con mejor uso se pierde un 26 %.
2. **Afinar los pesos del uso apenas mejora la fórmula actual.** Con la misma información (días con login), el `health_score` actual ya ordena casi igual (0,63 en anual y 0,71 en mensual).
3. **El perfil aporta en los anuales.** Uso + perfil da 0,70, frente a 0,59 del uso en el mismo subconjunto.
4. **La partición temporal con perfil es inestable** (0,49 y 0,52 en el subconjunto con perfil). El perfil es la foto actual, no la del momento, y el subconjunto cambia con el tiempo. No hay que fiarse de esos números hasta tener perfiles fechados.
5. **Las partes del producto no aportan** una vez se cuentan los días con login: van muy ligadas a ellos.
6. **"Vuelve a empezar" va al revés según el tipo.** En los anuales es mala señal (OR 2,5): puede ser entrar a sacar datos antes de irse. En los mensuales es buena (0,34).
7. **6-15 días con login** es riesgo en los mensuales (2,8) y casi nada en los anuales (1,2).

## 4. Decisiones (15/12/2026) y pendientes
- **Score:** percentil dentro de su tipo (anual o mensual). Se escribe en la propiedad actual `health_score`, no en una nueva.
- **Stripe mensual:** usa los pesos mensuales, porque el backtest solo tenía manuales mensuales. Cuando haya datos de renovación de Stripe, habrá que validarlo.
- **Motivos:** en la propiedad aparte `health_score_reasons`.
- **Pesos:** en `model.py`, desde el backtest en prod del 15/12/2026.
- **En prod desde el 15/12/2026:** primer envío a mano con referencia 14/12 (2.109 anuales, 321 mensuales y 49 trials vaciados). Se actualizaron 2.472 empresas; 7 centros no están en HubSpot.
- **Pendiente:**
  - **Perfil con fecha** (un histórico de `center_profile`), para validar el riesgo de perfil tal y como era en cada momento.
