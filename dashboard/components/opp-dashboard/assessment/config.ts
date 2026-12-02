import { Clock, AlertTriangle, Gauge } from "lucide-react";
import { reviewReasons } from "../shared/PriorityBadge";
import { REVIEWED_TAB, type ModuleConfig } from "../shared/moduleConfig";

// ---------- MÓDULO ASSESSMENT (product 'assessments', job scripts/opportunities/assessment) ----------
// Ya no es un módulo del tablero (ver actions/config.ts): esta config es la del modal de sus oportunidades (sources.ts).
// opportunity_kind: upgrade / review (sin Assessment) y expansion (ya tiene Assessment: test_all o test_basic, uso alto)

export const ASSESSMENT_CONFIG: ModuleConfig = {
  product: "assessments",
  title: "Assessment",
  image: "/assesment-logo.webp",
  metric: { prefix: "tests", column: "Tests 60d", one: "test", many: "tests", activeDaysSub: "con algún test" },
  tabs: [
    {
      key: "pending",
      label: "Pendientes",
      icon: Clock,
      empty: "No hay oportunidades pendientes",
      hint: "Clientes con la suscripción verificada que usan tests sin tenerlos en su plan. Debajo del nombre, el plan que tienen y el que hay que ofrecer. Si tuvieron test_all antes, lo indica su icono.",
      // Clientes verificados sin test_all, candidatos directos a upsell (aunque hayan tenido test_all antes)
      filter: (o) => o.status === "pending" && o.opportunity_kind !== "expansion" && reviewReasons(o).length === 0,
    },
    {
      key: "review",
      label: "Revisar",
      icon: AlertTriangle,
      empty: "No hay oportunidades por revisar",
      hint: "Centros que usan tests pero con dudas sobre su suscripción (sin suscripción activa, cancelada con acceso o sin verificar) o cuyas features no coinciden con lo que han comprado. Comprobar su situación antes de ofrecer nada.",
      // Hay que comprobar su suscripción antes de vender (acceso sin verificar, sin suscripción, cancelada…)
      filter: (o) => o.status === "pending" && o.opportunity_kind !== "expansion" && reviewReasons(o).length > 0,
    },
    {
      key: "expansion",
      label: "Uso alto",
      icon: Gauge,
      empty: "No hay centros con Assessment y uso alto",
      hint: "Clientes que ya tienen Assessment (completo o Basic) y están en el top 15% de uso. Si su plan o su equipo se les quedan cortos, se indica qué plan ofrecer; si no, contactar para conocer sus necesidades.",
      // Ya tienen test_all y están en el top de uso
      filter: (o) => o.status === "pending" && o.opportunity_kind === "expansion",
    },
    REVIEWED_TAB,
  ],
  reasons: ["no_active_subscription", "cancelled_with_access", "access_unverified", "test_all_unverified", "had_test_all_before", "plan_mismatch"],
  kindTags: {
    expansion: {
      label: "Uso alto con Assessment",
      icon: Gauge,
      title: "Ya tiene Assessment y está en el top de uso",
    },
  },
  help: [
    { term: "Prioridad", text: "Alta si el centro está en el top 15% de uso entre los centros sin Assessment; Media si tiene un uso constante por encima del mínimo." },
    { term: "Pendientes", text: "Clientes verificados que usan tests sin tenerlos en su plan." },
    { term: "Plan", text: "Plan del centro según sus features y productos (debajo del nombre) y, si está claro, el plan a ofrecer: siempre uno de los que se venden. A un plan legacy se le ofrece el plan nuevo que cubre lo que usa." },
    { term: "Revisar", text: "Hay que comprobar su suscripción antes de vender. El icono junto a la prioridad dice qué (el de Tuvo test_all es solo contexto y también aparece en Pendientes)." },
    { term: "Uso alto", text: "Clientes que ya tienen Assessment y están en el top 15% de uso." },
    { term: "Tests 60d", text: "Tests finalizados en los últimos 60 días." },
  ],
  scoreHints: {
    volume: "Percentil de tests en 60 días frente al resto de centros de su grupo (con o sin Assessment)",
    consistency: "Días con tests sobre los 60 días de la ventana",
    trend: "Últimos 30 días frente a los 30 anteriores (50 = estable, 100 = el doble o más)",
  },
  showConverted: true,
};
