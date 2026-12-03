import { createElement } from "react";
import { CalendarClock, Layers } from "lucide-react";
import { OPP_MODULES } from "../modules";
import type { ModuleConfig } from "../shared/moduleConfig";
import { pendingIn } from "../cases";

// ---------- MÓDULO RETENCIÓN (product 'retention', job scripts/opportunities/retention) ----------
// Centros de pago (manuales y Stripe anual; Stripe mensual va a Marketing) que CS tiene que llamar.
// Tres fuentes por centro, todas en trigger_details: riesgo de baja por perfil (modelo V1 de Producto, retention/risk_model.py),
// facturas (fin del plan pagado, facturado en 12 meses) y uso (daily_stats).
// opportunity_kind: renewal (Renovación en riesgo), adoption (Adopción de sesiones). Ver retention/pool.py
// El tablero Retención solo enseña renewal: adoption va al módulo Adopción y las revisadas o asignadas a Gestionadas.
// Esta config es también la del modal de cualquier oportunidad de Retención (sources.ts).

// Umbrales que salen en los textos: tienen que coincidir con retention/pool.py (RENEWAL_*, WEAK_*, MEDIUM_MIN_EMPLOYEES,
// ADOPTION_*) y risk_model.py (bandas, CONTROL_UNTIL)
export const T = {
  renewalAhead: 90, renewalOverdue: 30, renewalUrgent: 30, weakNoLogin: 30, weakDropPct: 50, mediumMinEmployees: 2,
  adoptionMinDays: 8, adoptionMinActivities: 30, adoptionMaxSessions: 5, highFrom: 35, mediumFrom: 15, controlUntil: "15/02/2027",
};

const n = (v: any): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const eur = (v: any) => (n(v) === null ? "—" : `${Math.round(v).toLocaleString("es")} €`);
const day = (iso?: string | null) =>
  iso ? new Date(`${iso}T00:00:00`).toLocaleDateString("es", { day: "numeric", month: "short", year: "numeric" }) : "—";
const untilRenewal = (d: any) =>
  n(d) === null ? "" : d > 0 ? `en ${d} días` : d === 0 ? "hoy" : `vencida hace ${-d} días`;

const BAND: Record<string, { label: string; className: string }> = {
  alto: { label: "Alto", className: "text-red-600 dark:text-red-400" },
  medio: { label: "Medio", className: "text-amber-600 dark:text-amber-400" },
  bajo: { label: "Bajo", className: "text-foreground/60" },
};

const BILLING: Record<string, string> = {
  up_to_date: "Al día",
  renewal_due: "Renovación pendiente",
  expired: "Caducada",
  no_platform: "Sin plan de plataforma",
  no_service_dates: "Sin fechas de servicio",
  no_invoice: "Sin facturas",
};

const VIA: Record<string, string> = { manual: "Manual", stripe_annual: "Stripe anual", stripe_monthly: "Stripe mensual" };

const riskCell = (td: Record<string, any> | null) => {
  const prob = n(td?.risk_prob);
  if (prob === null) return createElement("span", { className: "text-foreground/40", title: "Sin perfil de Amplitude" }, "—");
  const band = BAND[td?.risk_band] ?? BAND.bajo;
  return createElement(
    "span",
    { className: "tabular-nums", title: td?.risk_factor1 || undefined },
    `${Math.round(prob)}% `,
    createElement("span", { className: `text-xs font-semibold ${band.className}` }, band.label)
  );
};

export const RETENTION_CONFIG: ModuleConfig = {
  product: "retention",
  title: "Retención",
  image: OPP_MODULES.find((m) => m.key === "retention")?.image,
  // La línea principal del gráfico son las sesiones iniciadas; la segunda, las actividades (usageSecondary)
  metric: {
    prefix: "sessions", column: "Actividades 60d", one: "sesión iniciada", many: "sesiones iniciadas", activeDaysSub: "con conexión",
    listUnit: "actividades",
  },
  usageSecondary: { one: "actividad", many: "actividades" },
  tabs: [
    {
      key: "renewal",
      label: "Renovación en riesgo",
      icon: CalendarClock,
      empty: "No hay renovaciones en riesgo",
      hint: `Centros cuyo plan pagado termina en los próximos ${T.renewalAhead} días (o terminó hace menos de ${T.renewalOverdue}) y con riesgo: alto por perfil, medio con equipo (${T.mediumMinEmployees}+ profesionales) o uso débil. Llamar antes de la renovación: qué usa, qué le falta, formación.`,
      filter: pendingIn(["retention_renewal"]),
    },
  ],
  reasons: [],
  kindTags: {
    renewal: { label: "Renovación en riesgo", icon: CalendarClock, title: "Plan a punto de renovar y centro en riesgo" },
    adoption: { label: "Adopción de sesiones", icon: Layers, title: "Usa actividades pero casi no usa sesiones" },
  },
  columns: [
    {
      key: "score",
      label: "Score",
      width: "64px",
      title: "Renovación: pérdida esperada (riesgo x facturado), en percentil. Adopción: facturado y actividad",
      render: (o) => createElement("span", { className: "text-base font-bold tabular-nums" }, o.score ?? 0),
      sortValue: (o) => o.score || 0,
    },
    {
      key: "risk",
      label: "Riesgo",
      width: "100px",
      title: "Probabilidad de baja a 12 meses por perfil (modelo V1 de Producto)",
      render: (_o, td) => riskCell(td),
      sortValue: (_o, td) => n(td?.risk_prob) ?? -1,
    },
    {
      key: "renewal",
      label: "Renueva",
      width: "130px",
      title: "Fin del plan pagado según las facturas (si no hay, la fecha de Amplitude)",
      render: (_o, td) =>
        createElement(
          "span",
          { className: "flex flex-col leading-tight tabular-nums" },
          day(td?.renewal_date),
          createElement("span", { className: "text-xs text-foreground/55" }, untilRenewal(td?.days_to_renewal))
        ),
      sortValue: (_o, td) => -(n(td?.days_to_renewal) ?? 9999),
    },
    {
      key: "invoiced",
      label: "Facturado 12m",
      width: "110px",
      title: "Facturado al centro en los últimos 12 meses, en EUR sin IVA (Zoho)",
      render: (_o, td) => createElement("span", { className: "tabular-nums" }, eur(td?.invoiced_12m)),
      sortValue: (_o, td) => n(td?.invoiced_12m) ?? 0,
    },
    {
      key: "login",
      label: "Sin conexión",
      width: "112px",
      title: "Días desde la última conexión",
      render: (_o, td) =>
        createElement("span", { className: "tabular-nums" }, n(td?.days_since_login) === null ? "—" : `${td!.days_since_login} días`),
      sortValue: (_o, td) => n(td?.days_since_login) ?? 9999,
    },
    {
      key: "usage",
      label: "Ses. / Act.",
      width: "90px",
      title: "Sesiones iniciadas / actividades iniciadas o descargadas, últimos 60 días",
      render: (_o, td) =>
        createElement(
          "span",
          { className: "tabular-nums" },
          `${n(td?.sessions_started) ?? 0} / ${(n(td?.activities_started) ?? 0) + (n(td?.downloads) ?? 0)}`
        ),
    },
    {
      key: "segment",
      label: "Segmento",
      width: "minmax(120px,1fr)",
      render: (_o, td) =>
        createElement(
          "span",
          { className: "block truncate text-foreground/80", title: td?.segment_source === "aprox" ? "Segmento aproximado (reglas de Producto)" : "Segmento de HubSpot" },
          td?.segment || "—"
        ),
    },
  ],
  kpis: (td) => [
    {
      label: "Riesgo de baja",
      value: n(td?.risk_prob) === null ? "—" : `${Math.round(td!.risk_prob)}%`,
      sub: td?.risk_band ? `${BAND[td.risk_band]?.label ?? td.risk_band}${td?.risk_factor1 ? ` · ${td.risk_factor1}` : ""}` : "Sin perfil de Amplitude",
      title: "Probabilidad de baja a 12 meses por perfil (modelo V1 de Producto, sin uso)",
    },
    {
      label: "Renovación",
      value: createElement("span", { className: "text-lg" }, day(td?.renewal_date)),
      sub: `${untilRenewal(td?.days_to_renewal)}${td?.renewal_source === "amplitude" ? " · fecha de Amplitude" : ""}`,
      title: "Fin del plan pagado según las facturas",
    },
    {
      label: "Facturado 12 meses",
      value: createElement("span", { className: "text-lg" }, eur(td?.invoiced_12m)),
      sub: `${BILLING[td?.billing_status] ?? "Sin datos de facturación"}${td?.pending_payment ? " · pago pendiente" : ""}`,
      title: "EUR sin IVA (Zoho)",
    },
    {
      label: "Sin conectarse",
      value: n(td?.days_since_login) === null ? "—" : `${td!.days_since_login} d`,
      sub: `${n(td?.active_days) ?? 0} días con conexión en 60`,
    },
  ],
  detail: [
    { key: "risk_factor2", label: "Segundo motivo", format: (v) => String(v) },
    { key: "sessions_started", label: "Sesiones iniciadas", format: (v) => `${v}` },
    { key: "sessions_finished", label: "Finalizadas", format: (v) => `${v}` },
    { key: "activities_started", label: "Actividades", format: (v) => `${v}` },
    { key: "downloads", label: "Descargas", format: (v) => `${v}` },
    { key: "reports_created", label: "Informes", format: (v) => `${v}` },
    { key: "num_employees", label: "Profesionales", format: (v) => `${v}` },
    { key: "num_patients", label: "Pacientes", format: (v) => `${v}` },
    { key: "segment", label: "Segmento", format: (v) => String(v) },
    { key: "via", label: "Vía", format: (v) => VIA[v] ?? String(v) },
    { key: "country_code", label: "País", format: (v) => String(v) },
    { key: "months_as_customer", label: "Meses de cliente", format: (v) => `${v}` },
    { key: "last_invoice_date", label: "Última factura", format: (v) => day(v) },
  ],
  shownKeys: [
    "risk_prob", "risk_band", "risk_factor1", "renewal_date", "days_to_renewal", "renewal_source", "invoiced_12m",
    "billing_status", "pending_payment", "days_since_login", "active_days", "segment_source", "check_reasons", "invoiced_estimated",
  ],
  help: [
    { term: "Prioridad", text: `Alta si renueva en ${T.renewalUrgent} días o menos (o ya venció) o si tiene riesgo alto y uso débil.` },
    { term: "Riesgo", text: `Probabilidad de baja a 12 meses según el perfil del centro (vía de pago, país, organización, profesionales, tipo y antigüedad): modelo V1 de Producto. Alto: más del ${T.highFrom}%. Medio: ${T.mediumFrom}% a ${T.highFrom}%. No usa datos de uso.` },
    { term: "Plan", text: "Plan del centro según sus features y productos (debajo del nombre). En Renovación, si está claro, el plan a ofrecer: un plan legacy tiene que pasar a uno nuevo al renovar, y a un plan nuevo que se le queda corto (equipo o uso) se le ofrece el que lo cubre." },
    { term: "Uso débil", text: `${T.weakNoLogin} días o más sin conectarse, o días con conexión del último mes a la mitad o menos que el anterior (caída del ${T.weakDropPct}%).` },
    { term: "Renueva", text: "Fin del plan pagado según las facturas de Zoho. Si el centro no tiene facturas de plan, la fecha de renovación de Amplitude." },
    { term: "Score", text: "Pérdida esperada (riesgo x facturado en 12 meses) comparada con el resto. Sin facturas en 12 meses se usa el importe mediano. Los centros de una organización sin facturas propias no salen: los factura su organización." },
    { term: "Grupo de control", text: `Los centros de riesgo alto acabados en 0 o en 5 no salen hasta el ${T.controlUntil}: Producto mide con ellos si las acciones reducen las bajas.` },
    { term: "Fuera", text: "Stripe mensual (acciones automáticas de Marketing) y los trials." },
  ],
};
