// ────── Labels and formatters of the general dashboard ─────────────────────────────────────────────────────────────────────────────────
// ─── Shared by SubscriptionCard and SubscriptionModal. Feature names follow PRODUCTOS.md (catalogue of plans and features).
// ───────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────

export const featureLabels: Record<string, string> = {
  activity_all: "Todas las actividades",
  activity_basic: "Actividades (básico)",
  adults_digital: "Actividades digitales adultos",
  adults_kids_digital: "Actividades digitales adultos y niños",
  adults_kids_paper: "Actividades en papel adultos y niños",
  adults_paper: "Actividades en papel adultos",
  kids_digital: "Actividades digitales niños",
  kids_paper: "Actividades en papel niños",
  test_all: "Todos los tests",
  test_basic: "Tests (básico)",
  statistic: "Estadísticas",
  statistics: "Estadísticas",
  employee_4: "4 profesionales",
  extra_employee: "Profesionales extra",
  nup2go: "NUP2GO",
  extra_barranquilla: "Extra Barranquilla",
  extra_grupo5: "Extra Grupo5",
  extras_biodonostia: "Extra Biodonostia",
  extras_ub: "Extra UB",
  investigacion_biocruces: "Investigación Biocruces",
  investigacion_demo: "Investigación demo",
  investigacion_loyola: "Investigación Loyola",
  proximamente: "Próximamente",
  testing: "Testing (uso interno)",
};

export const featureLabel = (key: string) =>
  featureLabels[key] || key.charAt(0).toUpperCase() + key.slice(1).replace(/_/g, " ");

// ── Subscription states (Stripe and manual) → Spanish label and tone
export const stateInfo: Record<string, { label: string; tone: "ok" | "warn" | "bad" | "muted" }> = {
  active: { label: "Activa", tone: "ok" },
  trial: { label: "Prueba", tone: "ok" },
  trialing: { label: "Prueba", tone: "ok" },
  past_due: { label: "Pago pendiente", tone: "warn" },
  unpaid: { label: "Impagada", tone: "bad" },
  incomplete: { label: "Incompleta", tone: "warn" },
  incomplete_expired: { label: "Expirada", tone: "muted" },
  trial_canceled: { label: "Prueba cancelada", tone: "muted" },
  canceled: { label: "Cancelada", tone: "muted" },
  paused: { label: "Pausada", tone: "warn" },
};

export const toneClasses: Record<string, string> = {
  ok: "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-300",
  warn: "bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-300",
  bad: "bg-rose-100 text-rose-800 dark:bg-rose-900/30 dark:text-rose-300",
  muted: "bg-secondary text-muted-foreground",
};

export const stateLabel = (state?: string | null) => {
  if (!state) return { label: "—", tone: "muted" as const };
  return stateInfo[state.toLowerCase()] || { label: state, tone: "muted" as const };
};

export const LIVE_STATES = ["active", "trial", "trialing", "past_due"];

export const sourceLabel = (source?: string | null) => {
  if (!source) return "—";
  const lower = source.toLowerCase();
  if (lower === "backend") return "Manual";
  if (lower === "stripe") return "Stripe";
  return source;
};

export const intervalLabel = (interval?: string | null) =>
  interval === "month" ? "Mensual" : interval === "year" ? "Anual" : interval || "—";

export const currencySymbols: Record<string, string> = {
  eur: "€",
  usd: "$",
  gbp: "£",
  brl: "R$",
  mxn: "$",
  aud: "$",
  inr: "₹",
};

// ── Dates: "YYYY-MM-DD" strings are read as local dates (new Date("2026-03-01") would be UTC and can show the day before)
export const formatShortDate = (value?: string | Date | null) => {
  if (!value) return "—";
  let date: Date;
  if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const [y, m, d] = value.split("-").map(Number);
    date = new Date(y, m - 1, d);
  } else {
    date = new Date(value);
  }
  if (isNaN(date.getTime())) return "—";
  return date.toLocaleDateString("es", { day: "numeric", month: "short", year: "numeric" });
};

export const formatEur = (value: string | number | null | undefined) => {
  if (value === null || value === undefined || value === "") return "—";
  const n = Number(value);
  if (!Number.isFinite(n)) return "—";
  return n.toLocaleString("es", { minimumFractionDigits: 0, maximumFractionDigits: 2 }) + " €";
};

export function normalizeFeatures(rawFeatures: any): string[] {
  if (!rawFeatures) return [];
  const featureArray = Array.isArray(rawFeatures) ? rawFeatures : typeof rawFeatures === "string" ? rawFeatures.split(",") : [];
  return Array.from(
    new Set(
      featureArray
        .flatMap((f: any) => (typeof f === "string" ? f.split(",") : []))
        .map((f: string) => f.trim())
        .filter((f: string) => f.length > 0)
    )
  );
}
