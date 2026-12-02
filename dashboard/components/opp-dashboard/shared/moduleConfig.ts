import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { CheckCircle2 } from "lucide-react";
import type { Opportunity } from "./types";
import type { CheckReason } from "./PriorityBadge";

// ---------- CONFIGURACIÓN DE UN MÓDULO DEL TABLERO ----------
// OppBoard, OpportunityList, ModalOpp y la home son comunes; lo que cambia por módulo vive en <modulo>/config.ts.

export interface BoardTab {
  key: string;
  label: string;
  icon: LucideIcon;
  empty: string;
  // Explicación corta que aparece al pasar el ratón (o enfocar) por la pestaña
  hint: string;
  // Qué oportunidades van en la pestaña
  filter: (o: Opportunity) => boolean;
}

// Métrica del módulo: la columna de daily_stats que puntúa el job (tests_finished, sessions_finished)
export interface ModuleMetric {
  // Prefijo de las claves de trigger_details: <prefix>_recent / <prefix>_previous
  prefix: "tests" | "sessions";
  // Cabecera de la columna de la tabla y del KPI del modal ("Tests 60d", "Sesiones 60d")
  column: string;
  // Unidad en singular / plural ("test" / "tests", "sesión" / "sesiones")
  one: string;
  many: string;
  // Subtítulo del KPI de días activos ("con algún test")
  activeDaysSub: string;
  // Unidad de la columna de uso en las listas que mezclan productos, si no es many (Retención: "actividades")
  listUnit?: string;
}

export interface KindTag {
  label: string;
  icon: LucideIcon;
  title: string;
}

// Columna propia de un módulo en la tabla (Retención). Va entre Prioridad y Acciones, en lugar de Score / métrica /
// tendencia / detectada. width es un trozo de grid-template-columns ("110px", "minmax(120px,1fr)").
// td es trigger_details ya parseado. Con sortValue la cabecera ordena por esa columna.
export interface ListColumn {
  key: string;
  label: string;
  width: string;
  title?: string;
  render: (o: Opportunity, td: Record<string, any> | null) => ReactNode;
  sortValue?: (o: Opportunity, td: Record<string, any> | null) => number;
}

// KPI del bloque "¿Por qué está aquí?" del modal (sustituye a score / métrica / días / tendencia)
export interface ModalKpi {
  label: string;
  value: ReactNode;
  sub?: ReactNode;
  title?: string;
}

// Cifra suelta del modal (chips bajo los KPI), leída de trigger_details[key]
export interface DetailItem {
  key: string;
  label: string;
  format: (v: any) => string;
}

export interface ModuleConfig {
  // Valor de commercial_opportunity.product
  product: string;
  // Productos que pide el tablero, si son varios (los módulos por acción mezclan productos; ver cases.ts)
  products?: string[];
  title: string;
  image?: string;
  metric: ModuleMetric;
  tabs: BoardTab[];
  // Motivos de revisión que pueden salir en este módulo (para la leyenda y la ayuda)
  reasons: CheckReason[];
  // Etiqueta del modal según opportunity_kind (p. ej. "Uso alto con Assessment")
  kindTags?: Record<string, KindTag>;
  // Explicaciones del botón "?" (pestañas y columnas propias del módulo)
  help: { term: string; text: string }[];
  // Texto de cada parte del score en el popover del modal (módulos con score de uso: Assessment, Sesiones)
  scoreHints?: { volume: string; consistency: string; trend: string };
  // Columnas propias de la tabla (si no hay, las comunes: score, métrica, tendencia, detectada)
  columns?: ListColumn[];
  // KPI propios del modal y cifras sueltas (si no hay: los de uso y, si existen, el detalle de sesiones)
  kpis?: (td: Record<string, any> | null, o: Opportunity) => ModalKpi[];
  detail?: DetailItem[];
  // Claves de trigger_details que ya enseñan los KPI o las columnas (no se repiten en Detalles técnicos)
  shownKeys?: string[];
  // Segunda línea del gráfico de uso (el endpoint la manda en 'secondary'), p. ej. actividades en Retención
  usageSecondary?: { one: string; many: string };
  // Cuenta "Convertidas" en la home (solo Assessment: el centro compró test_all)
  showConverted?: boolean;
}

// Pestaña común a todos los módulos: revisadas en el tablero o asignadas a un comercial.
// Ya no sale en los tableros: las revisadas y asignadas de todos los productos están en el módulo Gestionadas.
export const REVIEWED_TAB: BoardTab = {
  key: "reviewed",
  label: "Revisadas / Asignadas",
  icon: CheckCircle2,
  empty: "No hay oportunidades revisadas o asignadas",
  hint: "Oportunidades ya revisadas o asignadas a un comercial. Se pueden devolver a pendiente con Deshacer.",
  filter: (o) => o.status === "completed" || !!o.upsell_object,
};
