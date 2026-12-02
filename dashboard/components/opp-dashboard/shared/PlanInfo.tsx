import { AlertTriangle, ArrowUpCircle, Layers } from "lucide-react";

// ---------- PLAN Y OFERTA (trigger_details, ver scripts/opportunities/shared/plans.py y PRODUCTOS.md) ----------
// plan: plan del centro según sus features y productos. offer: plan a ofrecer (solo si está claro), con sus motivos.
// plan_mismatch: suscripciones de Stripe cuyas features no coinciden con sus productos.

export const PLAN_KEYS = [
  "plan",
  "plan_generation",
  "plan_family",
  "plan_tier",
  "plan_features",
  "plan_mismatch",
  "offer",
  "offer_reasons",
];

interface Mismatch {
  subscription: string;
  products: string[];
  missing: string[];
  extra: string[];
}

export interface PlanData {
  plan: string | null;
  legacy: boolean;
  features: string[];
  offer: string | null;
  offerReasons: string[];
  mismatch: Mismatch[];
}

export function planOf(td: Record<string, any> | null): PlanData | null {
  if (!td || typeof td.plan !== "string") return null;
  return {
    plan: td.plan,
    legacy: td.plan_generation === "legacy",
    features: Array.isArray(td.plan_features) ? td.plan_features : [],
    offer: typeof td.offer === "string" ? td.offer : null,
    offerReasons: Array.isArray(td.offer_reasons) ? td.offer_reasons : [],
    mismatch: Array.isArray(td.plan_mismatch) ? td.plan_mismatch : [],
  };
}

// Línea corta para la lista: "NeuronUP Rehab Basic · Ofrecer NeuronUP Basic"
export function planLine(p: PlanData | null): string | null {
  if (!p) return null;
  return [p.plan, p.offer ? `Ofrecer ${p.offer}` : null].filter(Boolean).join(" · ");
}

// Bloque del modal: plan actual, features, oferta con sus motivos y aviso si las features no coinciden
export function PlanBlock({ data }: { data: PlanData }) {
  return (
    <div className="mt-3 rounded-md border border-border/60 bg-muted/30 p-3 flex flex-col gap-2 text-sm">
      <div className="flex items-start gap-2">
        <Layers className="h-4 w-4 mt-0.5 shrink-0 text-foreground/60" aria-hidden />
        <div className="min-w-0">
          <p className="text-foreground">
            <span className="text-foreground/60">Plan: </span>
            <span className="font-semibold">{data.plan}</span>
            {data.legacy && <span className="text-foreground/60"> (ya no se vende)</span>}
          </p>
          {data.features.length > 0 && (
            <p className="text-xs text-foreground/55 break-words">Features: {data.features.join(", ")}</p>
          )}
        </div>
      </div>

      {data.offer && (
        <div className="flex items-start gap-2">
          <ArrowUpCircle className="h-4 w-4 mt-0.5 shrink-0 text-green-500" aria-hidden />
          <div className="min-w-0">
            <p className="text-foreground">
              <span className="text-foreground/60">Ofrecer: </span>
              <span className="font-semibold">{data.offer}</span>
            </p>
            {data.offerReasons.length > 0 && (
              <p className="text-xs text-foreground/55">{data.offerReasons.join(" · ")}</p>
            )}
          </div>
        </div>
      )}

      {data.mismatch.length > 0 && (
        <div className="flex items-start gap-2">
          <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0 text-orange-500" aria-hidden />
          <div className="min-w-0 flex flex-col gap-1">
            <p className="text-foreground">Sus features no coinciden con lo que ha comprado: revisar antes de ofrecer.</p>
            {data.mismatch.map((m) => (
              <p key={m.subscription} className="text-xs text-foreground/55 break-words">
                {m.products.join(" + ")}
                {m.missing.length > 0 && ` · le faltan ${m.missing.join(", ")}`}
                {m.extra.length > 0 && ` · le sobran ${m.extra.join(", ")}`}
              </p>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
