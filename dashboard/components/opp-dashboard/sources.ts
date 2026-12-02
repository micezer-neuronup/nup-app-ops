import type { ModuleConfig } from "./shared/moduleConfig";
import type { Opportunity } from "./shared/types";
import { ASSESSMENT_CONFIG } from "./assessment/config";
import { SESSIONS_CONFIG } from "./sessions/config";
import { RETENTION_CONFIG } from "./retention/config";

// ---------- CONFIG DE CADA PRODUCTO ----------
// Lo propio de cada producto (métrica, KPI y detalle del modal, partes del score, etiquetas por tipo) sigue en
// <producto>/config.ts. Los módulos del tablero van por acción y mezclan productos: el modal y la unidad de cada fila usan
// la config del producto de la oportunidad.
export const SOURCE_CONFIGS: Record<string, ModuleConfig> = {
  assessments: ASSESSMENT_CONFIG,
  sessions: SESSIONS_CONFIG,
  retention: RETENTION_CONFIG,
};

export const sourceConfig = (o: Pick<Opportunity, "product">, fallback: ModuleConfig) =>
  SOURCE_CONFIGS[o.product] ?? fallback;
