import { Gauge, AlertTriangle, TimerOff } from "lucide-react";
import { REVIEWED_TAB, type ModuleConfig } from "../shared/moduleConfig";

// ---------- MÓDULO SESIONES (product 'sessions', job scripts/opportunities/sessions) ----------
// Ya no es un módulo del tablero (ver actions/config.ts): esta config es la del modal de sus oportunidades (sources.ts).
// Todos los centros tienen sesiones (no es una feature): se mira cuánto y cómo las usan.
// opportunity_kind: high_use, access_review, adoption (ver sessions/pool.py). La pestaña Riesgo (churn, caída frente al mes
// anterior) se quitó el 18/11/2026: el riesgo de baja está en el módulo Retención.

// Umbrales que salen en los textos de ayuda: tienen que coincidir con sessions/pool.py
// (TOP_PERCENTILE, HIGH_USE_MIN_COMPLETION, ADOPTION_MIN_STARTED, ADOPTION_MAX_RATIO, REVIEW_MIN_PERCENTILE)
export const T = { topPct: 3, highUseMinCompletionPct: 50, adoptionMinStarted: 40, adoptionMaxPct: 15, reviewMinPercentile: 50 };

const pendingOf =(kind: string) => (o: { status: string; opportunity_kind?: string }) =>
  o.status === "pending" && o.opportunity_kind === kind;

export const SESSIONS_CONFIG: ModuleConfig = {
  product: "sessions",
  title: "Sesiones",
  image: "/sesiones.svg",
  metric: { prefix: "sessions", column: "Sesiones 60d", one: "sesión", many: "sesiones", activeDaysSub: "con alguna sesión" },
  tabs: [
    {
      key: "high_use",
      label: "Uso alto",
      icon: Gauge,
      empty: "No hay clientes con uso alto de sesiones",
      hint: `Clientes con la suscripción verificada en el top ${T.topPct}% de uso de sesiones que terminan al menos el ${T.highUseMinCompletionPct}% de las que inician. Si su plan se queda corto, se indica qué plan ofrecer; si no, contactar para conocer sus necesidades.`,
      filter: pendingOf("high_use"),
    },
    {
      key: "access_review",
      label: "Revisar",
      icon: AlertTriangle,
      empty: "No hay centros por revisar",
      hint: `Centros que usan sesiones (al menos tanto como el ${T.reviewMinPercentile}% de los clientes) pero con dudas sobre su suscripción: sin suscripción activa, cancelada con acceso o sin verificar. Comprobar su situación antes de contactar.`,
      filter: pendingOf("access_review"),
    },
    {
      key: "adoption",
      label: "Adopción",
      icon: TimerOff,
      empty: "No hay clientes con baja finalización",
      hint: `Clientes que inician muchas sesiones (al menos ${T.adoptionMinStarted}) pero terminan muy pocas (${T.adoptionMaxPct}% o menos). Contactar para ver si tienen alguna dificultad.`,
      filter: pendingOf("adoption"),
    },
    REVIEWED_TAB,
  ],
  reasons: ["no_active_subscription", "cancelled_with_access", "access_unverified"],
  kindTags: {
    high_use: { label: "Uso alto de sesiones", icon: Gauge, title: `En el top ${T.topPct}% de uso de sesiones y termina al menos el ${T.highUseMinCompletionPct}%` },
    adoption: { label: "Baja finalización", icon: TimerOff, title: `Termina el ${T.adoptionMaxPct}% o menos de las sesiones que inicia` },
  },
  help: [
    { term: "Prioridad", text: `Alta si el centro está en el top 15% de uso de sesiones entre los clientes; Media si no. En Uso alto todas son Alta (top ${T.topPct}%).` },
    { term: "Uso alto", text: `Clientes verificados en el top ${T.topPct}% de uso que terminan al menos el ${T.highUseMinCompletionPct}% de las sesiones que inician.` },
    { term: "Plan", text: "Plan del centro según sus features y productos (debajo del nombre). En Uso alto, si su plan o su equipo se le quedan cortos, el plan a ofrecer: siempre uno de los que se venden." },
    { term: "Revisar", text: "Usan sesiones, pero hay que comprobar su suscripción. El icono junto a la prioridad dice qué." },
    { term: "Adopción", text: `Clientes que terminan el ${T.adoptionMaxPct}% o menos de las sesiones que inician (con al menos ${T.adoptionMinStarted} iniciadas).` },
    { term: "Sesiones 60d", text: "Sesiones finalizadas en los últimos 60 días. Asignadas e iniciadas se ven en el modal, por separado." },
  ],
  scoreHints: {
    volume: "Percentil de sesiones finalizadas en 60 días frente al resto de clientes",
    consistency: "Días con sesiones sobre los 60 días de la ventana",
    trend: "Últimos 30 días frente a los 30 anteriores (50 = estable, 100 = el doble o más)",
  },
};
