import {
  ArrowUpCircle, AlertTriangle, Gauge, TimerOff, Layers, CalendarClock, type LucideIcon,
} from "lucide-react";
import { reviewReasons } from "./shared/PriorityBadge";
import type { Opportunity } from "./shared/types";

// ---------- CASOS: qué es cada oportunidad, sea del producto que sea ----------
// El tablero va por acción (Ampliar plan, Uso alto, Revisar, Adopción, Retención, Gestionadas), no por producto.
// Cada oportunidad tiene un caso según su producto (commercial_opportunity.product) y su tipo (opportunity_kind); el caso
// decide en qué módulo sale y es la etiqueta que la identifica en las listas que mezclan productos.

export type CaseKey =
  | "assessment_upsell"
  | "assessment_review"
  | "assessment_high_use"
  | "sessions_high_use"
  | "sessions_review"
  | "sessions_adoption"
  | "retention_renewal"
  | "retention_adoption";

export interface CaseDef {
  // Producto de origen y su nombre corto para la etiqueta
  product: string;
  source: string;
  // Qué es, en dos o tres palabras ("Uso alto", "Baja finalización")
  what: string;
  icon: LucideIcon;
  // Explicación corta (título de la etiqueta). Las de las pestañas, con los umbrales, están en actions/config.ts
  hint: string;
}

export const CASES: Record<CaseKey, CaseDef> = {
  assessment_upsell: {
    product: "assessments",
    source: "Assessment",
    what: "Ampliar plan",
    icon: ArrowUpCircle,
    hint: "Clientes verificados que usan tests sin tenerlos en su plan. Debajo del nombre, el plan que tienen y el que hay que ofrecer.",
  },
  assessment_review: {
    product: "assessments",
    source: "Assessment",
    what: "Revisar",
    icon: AlertTriangle,
    hint: "Usan tests con dudas sobre su suscripción (sin suscripción activa, cancelada con acceso, sin verificar) o con features que no coinciden con lo que han comprado.",
  },
  assessment_high_use: {
    product: "assessments",
    source: "Assessment",
    what: "Uso alto",
    icon: Gauge,
    hint: "Ya tienen Assessment (completo o Basic) y están en el top de uso de tests.",
  },
  sessions_high_use: {
    product: "sessions",
    source: "Sesiones",
    what: "Uso alto",
    icon: Gauge,
    hint: "Clientes verificados en el top de uso de sesiones que terminan la mayoría de las que inician.",
  },
  sessions_review: {
    product: "sessions",
    source: "Sesiones",
    what: "Revisar",
    icon: AlertTriangle,
    hint: "Usan sesiones con dudas sobre su suscripción.",
  },
  sessions_adoption: {
    product: "sessions",
    source: "Sesiones",
    what: "Baja finalización",
    icon: TimerOff,
    hint: "Inician muchas sesiones pero terminan muy pocas: ver si tienen alguna dificultad.",
  },
  retention_renewal: {
    product: "retention",
    source: "Retención",
    what: "Renovación en riesgo",
    icon: CalendarClock,
    hint: "Su plan pagado termina pronto y tiene riesgo de baja.",
  },
  retention_adoption: {
    product: "retention",
    source: "Retención",
    what: "Sin sesiones",
    icon: Layers,
    hint: "Trabajan con actividades pero casi no usan sesiones: ofrecer formación en sesiones.",
  },
};

export function caseOf(o: Pick<Opportunity, "product" | "opportunity_kind" | "trigger_details">): CaseKey | null {
  const kind = o.opportunity_kind;
  switch (o.product) {
    case "assessments":
      if (kind === "expansion") return "assessment_high_use";
      return reviewReasons(o).length > 0 ? "assessment_review" : "assessment_upsell";
    case "sessions":
      return kind === "high_use" ? "sessions_high_use"
        : kind === "access_review" ? "sessions_review"
        : kind === "adoption" ? "sessions_adoption"
        : null;
    case "retention":
      return kind === "renewal" ? "retention_renewal" : kind === "adoption" ? "retention_adoption" : null;
    default:
      return null;
  }
}

export const caseLabel = (key: CaseKey | null, detail = true) =>
  !key ? "—" : detail ? `${CASES[key].source} · ${CASES[key].what}` : CASES[key].source;

// Repartida a CS (tarea de HubSpot) y aún sin resultado marcado en la tarjeta: sigue en su módulo, con su seguimiento
export const awaitingOutcome = (o: Opportunity) => !!o.assignment && !o.assignment.outcome;

// Asignada a mano desde el tablero, o repartida a CS con resultado ya marcado (cualquiera de los tres botones)
export const isAssigned = (o: Opportunity) => !!o.upsell_object && !awaitingOutcome(o);

// Gestionadas: revisadas en el tablero o asignadas (de cualquier producto)
export const isManaged = (o: Opportunity) => o.status === "completed" || isAssigned(o);

// Pendientes de un caso: sin revisar y sin asignar (las asignadas van a Gestionadas, así cada una sale en un solo sitio).
// Las repartidas a CS sin resultado siguen aquí hasta que CS lo marca.
export const pendingIn = (keys: CaseKey[]) => (o: Opportunity) => {
  const key = caseOf(o);
  return o.status === "pending" && !isAssigned(o) && key !== null && keys.includes(key);
};
