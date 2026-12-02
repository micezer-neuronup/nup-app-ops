import type { OppModuleKey } from "./modules";
import type { ModuleConfig } from "./shared/moduleConfig";
import { RETENTION_CONFIG } from "./retention/config";
import { UPSELL_CONFIG, HIGH_USE_CONFIG, REVIEW_CONFIG, ADOPTION_CONFIG, MANAGED_CONFIG } from "./actions/config";

// Configuración de tablero de cada módulo activo (por acción, ver actions/config.ts). Se resuelve en el cliente (OppBoard,
// OppHome): la config lleva funciones e iconos, que no se pueden pasar desde un Server Component (las páginas solo pasan la clave).
export const MODULE_CONFIGS: Partial<Record<OppModuleKey, ModuleConfig>> = {
  upsell: UPSELL_CONFIG,
  high_use: HIGH_USE_CONFIG,
  retention: RETENTION_CONFIG,
  adoption: ADOPTION_CONFIG,
  review: REVIEW_CONFIG,
  managed: MANAGED_CONFIG,
};

// Productos que pide un tablero: los de la config (varios) o el suyo
export const productsOf = (config: ModuleConfig) => (config.products ?? [config.product]).join(",");
