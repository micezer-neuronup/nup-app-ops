import { Gauge, AlertTriangle, Layers, Inbox, UserCheck, CheckCircle2, ThumbsUp, ThumbsDown, PhoneMissed, type LucideIcon } from "lucide-react";
import type { BoardTab, ModuleConfig, ModuleMetric } from "../shared/moduleConfig";
import type { CheckReason } from "../shared/PriorityBadge";
import type { Opportunity } from "../shared/types";
import { CASES, pendingIn, isManaged, isAssigned, type CaseKey } from "../cases";
import { mixedColumns, followupColumn } from "./columns";
import { ASSESSMENT_CONFIG } from "../assessment/config";
import { T as SESSIONS_T } from "../sessions/config";
import { T as RETENTION_T } from "../retention/config";

// ---------- MÓDULOS POR ACCIÓN (02/12/2026) ----------
// El tablero ya no va por producto (Assessment, Sesiones) sino por lo que hay que hacer, con una etiqueta por caso
// (cases.ts) para saber de dónde sale cada oportunidad:
//   Ampliar plan: Assessment sin tests en su plan (antes Pendientes de Assessment).
//   Uso alto: Assessment y Sesiones.            Revisar: Assessment y Sesiones.
//   Adopción: Sesiones (baja finalización) y Retención (actividades sin sesiones).
//   Retención: renovación en riesgo (retention/config.ts).
//   Gestionadas: revisadas o asignadas de todos los productos (antes una pestaña en cada módulo).
// El modal de cada oportunidad usa la config de su producto (sources.ts).

// Métrica de las listas que mezclan productos: la unidad de cada fila sale de su producto (actions/columns.tsx)
const MIXED_METRIC: ModuleMetric = { prefix: "tests", column: "Uso 60d", one: "uso", many: "uso", activeDaysSub: "con uso" };

// Umbrales en los textos: los de Assessment están en shared/scoring.py y assessment/pool.py (top 15 %)
const TAB_HINT: Record<CaseKey, string> = {
  assessment_upsell: CASES.assessment_upsell.hint,
  assessment_review: CASES.assessment_review.hint,
  assessment_high_use: "Clientes que ya tienen Assessment (completo o Basic) en el top 15% de uso de tests.",
  sessions_high_use: `Clientes verificados en el top ${SESSIONS_T.topPct}% de uso de sesiones que terminan al menos el ${SESSIONS_T.highUseMinCompletionPct}% de las que inician.`,
  sessions_review: `Usan sesiones (al menos tanto como el ${SESSIONS_T.reviewMinPercentile}% de los clientes) con dudas sobre su suscripción: sin suscripción activa, cancelada con acceso o sin verificar.`,
  sessions_adoption: `Inician muchas sesiones (${SESSIONS_T.adoptionMinStarted} o más) pero terminan muy pocas (${SESSIONS_T.adoptionMaxPct}% o menos): ver si tienen alguna dificultad.`,
  retention_renewal: CASES.retention_renewal.hint,
  retention_adoption: `Centros de pago que trabajan con actividades (${RETENTION_T.adoptionMinActivities}+ iniciadas o descargadas en 60 días, ${RETENTION_T.adoptionMinDays}+ días con conexión) pero casi no usan sesiones (${RETENTION_T.adoptionMaxSessions} o menos). Ofrecer formación en sesiones.`,
};

// Una pestaña por caso, con la etiqueta corta (el producto) o la larga (producto y tipo)
const caseTab = (key: CaseKey, detail: boolean): BoardTab => ({
  key,
  label: detail ? CASES[key].what : CASES[key].source,
  icon: CASES[key].icon,
  empty: "No hay oportunidades de este caso",
  hint: TAB_HINT[key],
  filter: pendingIn([key]),
});

// Pestaña "Todas" + una por caso
const tabsFor = (keys: CaseKey[], icon: LucideIcon, detail: boolean, hint: string): BoardTab[] => [
  { key: "all", label: "Todas", icon, empty: "No hay oportunidades pendientes", hint, filter: pendingIn(keys) },
  ...keys.map((k) => caseTab(k, detail)),
];

const CASE_HELP = { term: "Caso", text: "De qué producto sale la oportunidad y qué tipo es. El modal enseña los datos de su producto." };
const PLAN_HELP = {
  term: "Plan",
  text: "Plan del centro según sus features y productos (debajo del nombre) y, si está claro, el plan a ofrecer: siempre uno de los que se venden. A un plan legacy se le ofrece el plan nuevo que cubre lo que usa.",
};
const MANAGED_HELP = {
  term: "Revisadas y asignadas",
  text: "Al revisarla o asignarla, la oportunidad pasa al módulo Gestionadas. Las repartidas a CS como tarea de HubSpot siguen aquí hasta que CS marca el resultado en la tarjeta.",
};

// Resultado que CS marca en la tarjeta de HubSpot (Gestionadas filtra por él)
const outcomeIs = (outcome: string) => (o: Opportunity) => o.assignment?.outcome === outcome;

const ASSESSMENT_REASONS: CheckReason[] = ["no_active_subscription", "cancelled_with_access", "access_unverified", "test_all_unverified", "plan_mismatch"];

export const UPSELL_CONFIG: ModuleConfig = {
  product: "assessments",
  title: "Ampliar plan",
  metric: ASSESSMENT_CONFIG.metric,
  tabs: [{ ...caseTab("assessment_upsell", true), key: "upsell", empty: "No hay centros para ampliar plan" }],
  reasons: ["had_test_all_before"],
  help: [
    { term: "Ampliar plan", text: "Clientes verificados que usan tests sin tenerlos en su plan. La oferta es siempre un plan de los que se venden: a un plan legacy, el plan nuevo que cubre lo que usa; a un Rehab, el plan completo de su nivel." },
    PLAN_HELP,
    { term: "Prioridad", text: "Alta si el centro está en el top 15% de uso entre los centros sin Assessment; Media si tiene un uso constante por encima del mínimo." },
    { term: "Tests 60d", text: "Tests finalizados en los últimos 60 días." },
    MANAGED_HELP,
  ],
  scoreHints: ASSESSMENT_CONFIG.scoreHints,
  showConverted: true,
};

export const HIGH_USE_CONFIG: ModuleConfig = {
  product: "assessments",
  products: ["assessments", "sessions"],
  title: "Uso alto",
  metric: MIXED_METRIC,
  tabs: tabsFor(["assessment_high_use", "sessions_high_use"], Gauge, false,
    "Clientes en el top de uso de Assessment o de sesiones."),
  reasons: [],
  columns: mixedColumns(false),
  help: [
    CASE_HELP,
    PLAN_HELP,
    { term: "Assessment", text: TAB_HINT.assessment_high_use },
    { term: "Sesiones", text: TAB_HINT.sessions_high_use },
    { term: "Uso 60d", text: "Tests finalizados (Assessment) o sesiones finalizadas (Sesiones) en los últimos 60 días." },
    MANAGED_HELP,
  ],
};

export const REVIEW_CONFIG: ModuleConfig = {
  product: "assessments",
  products: ["assessments", "sessions"],
  title: "Revisar",
  metric: MIXED_METRIC,
  tabs: tabsFor(["assessment_review", "sessions_review"], AlertTriangle, false,
    "Centros que usan Assessment o sesiones con dudas sobre su suscripción o su plan. Comprobar su situación antes de contactar."),
  reasons: ASSESSMENT_REASONS,
  columns: mixedColumns(false),
  help: [
    CASE_HELP,
    { term: "Assessment", text: TAB_HINT.assessment_review },
    { term: "Sesiones", text: TAB_HINT.sessions_review },
    { term: "Uso 60d", text: "Tests finalizados (Assessment) o sesiones finalizadas (Sesiones) en los últimos 60 días." },
    MANAGED_HELP,
  ],
};

export const ADOPTION_CONFIG: ModuleConfig = {
  product: "sessions",
  products: ["sessions", "retention"],
  title: "Adopción",
  metric: MIXED_METRIC,
  tabs: tabsFor(["sessions_adoption", "retention_adoption"], Layers, true,
    "Centros que no sacan partido a las sesiones: las inician y no las terminan, o trabajan con actividades sin usarlas. Ofrecer ayuda o formación."),
  reasons: [],
  columns: mixedColumns(true),
  help: [
    CASE_HELP,
    { term: "Baja finalización", text: TAB_HINT.sessions_adoption },
    { term: "Sin sesiones", text: TAB_HINT.retention_adoption },
    { term: "Uso 60d", text: "Sesiones finalizadas (Baja finalización) o actividades iniciadas (Sin sesiones) en los últimos 60 días." },
    MANAGED_HELP,
  ],
};

export const MANAGED_CONFIG: ModuleConfig = {
  product: "assessments",
  products: ["assessments", "sessions", "retention"],
  title: "Gestionadas",
  metric: MIXED_METRIC,
  tabs: [
    { key: "all", label: "Todas", icon: Inbox, empty: "No hay oportunidades revisadas o asignadas", hint: "Revisadas o asignadas, de todos los productos.", filter: isManaged },
    {
      key: "positive",
      label: "Interés / Renovará",
      icon: ThumbsUp,
      empty: "Ninguna con resultado positivo",
      hint: "CS marcó en HubSpot \"Hay interés\" (upsell, se crea un lead a su nombre) o \"Renovará\" (churn).",
      filter: outcomeIs("positive"),
    },
    {
      key: "negative",
      label: "Sin interés / No renueva",
      icon: ThumbsDown,
      empty: "Ninguna con resultado negativo",
      hint: "CS marcó en HubSpot \"Sin interés\" (upsell) o \"No quiere renovar\" (churn).",
      filter: outcomeIs("negative"),
    },
    {
      key: "no_answer",
      label: "No contesta",
      icon: PhoneMissed,
      empty: "Ninguna sin respuesta",
      hint: "CS lo intentó y el centro no contestó. La tarea sigue abierta: puede cambiar el resultado más adelante.",
      filter: outcomeIs("no_answer"),
    },
    {
      key: "assigned",
      label: "Asignadas a mano",
      icon: UserCheck,
      empty: "No hay oportunidades asignadas a mano",
      hint: "Asignadas a un comercial desde el tablero (no repartidas como tarea de HubSpot).",
      filter: (o) => isAssigned(o) && !o.assignment,
    },
    {
      key: "reviewed",
      label: "Revisadas",
      icon: CheckCircle2,
      empty: "No hay oportunidades revisadas sin asignar",
      hint: "Revisadas en el tablero y sin asignar. Se pueden devolver a pendiente con Deshacer.",
      filter: (o) => o.status === "completed" && !o.upsell_object,
    },
  ],
  reasons: [...ASSESSMENT_REASONS, "had_test_all_before"],
  columns: [...mixedColumns(true), followupColumn],
  help: [
    CASE_HELP,
    PLAN_HELP,
    { term: "Deshacer", text: "Devuelve la oportunidad a pendiente: vuelve a su módulo." },
  ],
};

