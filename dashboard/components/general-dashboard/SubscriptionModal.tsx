"use client";

// ────── SubscriptionModal ("Gestionar" in the Suscripción card) ─────────────────────────────────────────────────────────────────────────
// ─── Left: every subscription of the centre (the live one first, as getSubscriptionByCenterId sends it), one compact line each.
// ─── Right: the selected one. Key facts first (state, plan, dates, price), then products, modules and, for the current one, the
// ─── billing of the centre (Zoho) and NUP2GO. IDs and technical fields stay folded at the end.
// ─── Closes with Esc or clicking outside.
// ───────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────

import { useState, useEffect } from "react";
import { X, ShieldCheck, Copy, Check, AlertTriangle, ArrowRightLeft, Smartphone } from "lucide-react";
import { BillingSection } from "./BillingSection";
import {
  featureLabel,
  formatShortDate,
  intervalLabel,
  normalizeFeatures,
  sourceLabel,
  stateLabel,
  toneClasses,
  currencySymbols,
  LIVE_STATES,
} from "./labels";

const isLive = (sub: any) => LIVE_STATES.includes(String(sub?.current_state || "").toLowerCase());

// ── Items of a subscription without the NUP2GO placeholder; the plan name is the first one (the platform plan)
const itemsOf = (sub: any): any[] => {
  const items = sub?.items || sub?.subscription_items || [];
  return Array.isArray(items) ? items.filter((i: any) => i && i.product_name !== "NUP2GO") : [];
};

const planName = (sub: any) => {
  const all = itemsOf(sub);
  // ── For a live one, removed (canceled) items are not part of the plan name
  const kept = isLive(sub) ? all.filter((i: any) => i.status !== "canceled") : all;
  const items = kept.length ? kept : all;
  if (!items.length) return sourceLabel(sub?.source) === "Manual" ? "Suscripción manual" : "Sin productos";
  const first = items[0]?.product_name || "Producto";
  return items.length > 1 ? `${first} +${items.length - 1}` : first;
};

// ── Same rule as the server for the live one: removed items stay as 'canceled' and do not count. Ended subs: what they had.
const featuresOf = (sub: any): string[] => {
  const items = itemsOf(sub);
  const counted = isLive(sub)
    ? items.filter((i: any) => i.status === "active" || (sub.is_forever && i.status !== "canceled"))
    : items;
  return Array.from(new Set<string>(counted.flatMap((i: any) => normalizeFeatures(i.features))));
};

const periodEndOf = (sub: any): string | null => {
  const ends = itemsOf(sub)
    .map((i: any) => i.current_period_end)
    .filter(Boolean)
    .map((d: string) => new Date(d).getTime())
    .filter((t: number) => !isNaN(t));
  return ends.length ? new Date(Math.max(...ends)).toISOString() : null;
};

// ── The date that matters for each case, with its label
function endFact(sub: any, billing: any, isCurrent: boolean): { label: string; value: string } {
  const manual = String(sub?.source || "").toLowerCase() === "backend";
  if (!isLive(sub)) {
    const end = sub.revoked_access_date || sub.cancelation_date;
    return { label: "Terminó", value: formatShortDate(end) };
  }
  if (sub.cancelation_date) return { label: "Se cancela el", value: formatShortDate(sub.cancelation_date) };
  if (manual) {
    const paid = (isCurrent && billing?.paid_until_platform) || sub.paid_until;
    return paid ? { label: "Pagado hasta", value: formatShortDate(paid) } : { label: "Renovación", value: "Manual (sin facturas)" };
  }
  const end = periodEndOf(sub);
  return { label: String(sub.current_state).startsWith("trial") ? "Fin de la prueba" : "Próxima renovación", value: formatShortDate(end) };
}

function priceOf(sub: any, currency: string) {
  const items = itemsOf(sub);
  if (!items.length) return "—";
  const byInterval: Record<string, number> = {};
  items
    .filter((i: any) => i.status !== "canceled" || !isLive(sub))
    .forEach((i: any) => {
      const key = i.billing_interval || "otro";
      byInterval[key] = (byInterval[key] || 0) + Number(i.unit_price || 0) * Number(i.quantity || 1);
    });
  const symbol = currencySymbols[String(sub.currency || currency || "").toLowerCase()] || "";
  const parts = Object.entries(byInterval).map(([interval, total]) => {
    const per = interval === "month" ? "/mes" : interval === "year" ? "/año" : "";
    return `${total.toLocaleString("es", { maximumFractionDigits: 2 })} ${symbol}${per}`;
  });
  return parts.length ? parts.join(" + ") : "—";
}

function StateChip({ state, small }: { state?: string; small?: boolean }) {
  const info = stateLabel(state);
  return (
    <span className={`inline-flex items-center rounded-full font-semibold ${small ? "text-[10px] px-1.5 py-0" : "text-xs px-2 py-0.5"} ${toneClasses[info.tone]}`}>
      {info.label}
    </span>
  );
}

function Fact({ label, value, hint }: { label: string; value: React.ReactNode; hint?: string }) {
  return (
    <div className="rounded-md border bg-muted/20 px-3 py-2 min-w-0">
      <p className="text-[11px] text-muted-foreground">{label}</p>
      <p className="text-sm font-semibold truncate" title={hint || (typeof value === "string" ? value : undefined)}>{value}</p>
    </div>
  );
}

function CopyId({ label, value }: { label: string; value?: string | null }) {
  const [copied, setCopied] = useState(false);
  if (!value) return null;
  return (
    <div className="flex items-center justify-between gap-2 py-1 text-xs">
      <span className="text-muted-foreground shrink-0">{label}</span>
      <button
        onClick={async () => {
          try { await navigator.clipboard.writeText(value); setCopied(true); setTimeout(() => setCopied(false), 1500); } catch { /* clipboard blocked in the iframe */ }
        }}
        className="flex items-center gap-1 font-mono truncate hover:text-primary"
        title="Copiar"
      >
        <span className="truncate">{value}</span>
        {copied ? <Check className="h-3 w-3 text-emerald-600 shrink-0" /> : <Copy className="h-3 w-3 opacity-50 shrink-0" />}
      </button>
    </div>
  );
}

function SectionTitle({ children }: { children: React.ReactNode }) {
  return <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-2">{children}</h3>;
}

export function SubscriptionModal({
  open,
  onOpenChange,
  currency,
  subscriptionData,
  billing,
  nup2goBalance,
  nup2goPatients,
  lastNup2goAssignment,
  lastNup2goPaymentDate,
  market,
}: any) {
  const [selectedIndex, setSelectedIndex] = useState(0);

  useEffect(() => {
    if (open) setSelectedIndex(0);
  }, [open, subscriptionData]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onOpenChange(false); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onOpenChange]);

  if (!open) return null;

  const history: any[] = subscriptionData?.history || (subscriptionData ? [subscriptionData] : []);
  const sub = history[selectedIndex] || {};
  const isCurrent = selectedIndex === 0;
  const items = itemsOf(sub);
  const features = featuresOf(sub);
  const end = endFact(sub, billing, isCurrent);
  const symbol = currencySymbols[String(sub.currency || currency || "").toLowerCase()] || "";
  const usesNup2go = Number(nup2goBalance || 0) > 0 || Number(nup2goPatients || 0) > 0 || !!lastNup2goAssignment;
  const centerName = subscriptionData?.center_name || sub.center_name;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-3" onClick={() => onOpenChange(false)}>
      <div
        className="relative bg-background rounded-lg shadow-lg w-full max-w-6xl max-h-[92vh] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* ── Header */}
        <div className="border-b px-5 py-3 flex items-center justify-between shrink-0">
          <div className="min-w-0">
            <h2 className="text-lg font-semibold truncate">Suscripciones{centerName ? ` · ${centerName}` : ""}</h2>
            <p className="text-xs text-muted-foreground">
              {history.length} {history.length === 1 ? "suscripción" : "suscripciones"}
              {market ? ` · Mercado ${market}` : ""}
            </p>
          </div>
          <button onClick={() => onOpenChange(false)} className="p-1 rounded-full hover:bg-accent transition-colors" title="Cerrar (Esc)">
            <X className="h-5 w-5" />
          </button>
        </div>

        {history.length === 0 ? (
          <div className="p-8 text-center text-sm text-muted-foreground">Este centro no tiene suscripciones registradas.</div>
        ) : (
          <div className="flex flex-col md:flex-row flex-1 min-h-0">
            {/* ── List of subscriptions */}
            <div className="md:w-64 shrink-0 border-b md:border-b-0 md:border-r bg-muted/10 overflow-y-auto max-h-40 md:max-h-none p-2 space-y-1">
              {history.map((h: any, idx: number) => {
                const selected = idx === selectedIndex;
                const from = formatShortDate(h.start_date);
                const to = isLive(h) ? (h.cancelation_date ? formatShortDate(h.cancelation_date) : "hoy") : formatShortDate(h.revoked_access_date || h.cancelation_date);
                return (
                  <button
                    key={h.subscription_id || idx}
                    onClick={() => setSelectedIndex(idx)}
                    className={`w-full text-left rounded-md px-2.5 py-2 border transition-colors ${
                      selected ? "bg-primary/5 border-primary" : "border-transparent hover:bg-accent"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-medium truncate">{planName(h)}</span>
                      <StateChip state={h.current_state} small />
                    </div>
                    <p className="text-[11px] text-muted-foreground mt-0.5">
                      {sourceLabel(h.source)} · {from} → {to}
                    </p>
                  </button>
                );
              })}
            </div>

            {/* ── Selected subscription */}
            <div className="flex-1 min-w-0 overflow-y-auto p-5 space-y-5">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-base font-semibold">{planName(sub)}</h3>
                <StateChip state={sub.current_state} />
                <span className="text-xs text-muted-foreground">
                  {sourceLabel(sub.source)}
                  {items[0]?.billing_interval ? ` · ${intervalLabel(items[0].billing_interval)}` : ""}
                </span>
              </div>

              {/* ── Warnings that change what CS should do */}
              {(sub.precancelled_date && isLive(sub)) || sub.migrated_to_subscription_id || sub.current_state === "past_due" ? (
                <div className="space-y-2">
                  {sub.precancelled_date && isLive(sub) && (
                    <div className="flex items-start gap-2 rounded-md border border-amber-300 bg-amber-50 dark:bg-amber-900/20 px-3 py-2 text-xs">
                      <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0" />
                      <span>
                        Cancelación solicitada el {formatShortDate(sub.precancelled_date)}
                        {sub.cancelation_date ? `: pierde el acceso el ${formatShortDate(sub.cancelation_date)}` : ""}.
                      </span>
                    </div>
                  )}
                  {sub.current_state === "past_due" && (
                    <div className="flex items-start gap-2 rounded-md border border-rose-300 bg-rose-50 dark:bg-rose-900/20 px-3 py-2 text-xs">
                      <AlertTriangle className="h-4 w-4 text-rose-600 shrink-0" />
                      <span>El último cobro de Stripe ha fallado: la suscripción sigue activa mientras Stripe reintenta.</span>
                    </div>
                  )}
                  {sub.migrated_to_subscription_id && (
                    <div className="flex items-start gap-2 rounded-md border bg-muted/30 px-3 py-2 text-xs">
                      <ArrowRightLeft className="h-4 w-4 text-muted-foreground shrink-0" />
                      <span>Esta suscripción manual pasó a Stripe ({sub.migrated_to_subscription_id}).</span>
                    </div>
                  )}
                </div>
              ) : null}

              {/* ── Key facts */}
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">
                <Fact label="Inicio" value={formatShortDate(sub.start_date)} />
                <Fact label={end.label} value={end.value} />
                <Fact label="Precio" value={priceOf(sub, currency)} />
                <Fact label="Renovaciones" value={sub.number_of_renovations ?? "—"} hint="Renovaciones del centro según las facturas" />
                <Fact label="Origen" value={sourceLabel(sub.source)} />
                <Fact label="Método de pago" value={sub.payment_method_type || "—"} />
                <Fact label="Moneda" value={sub.currency ? `${String(sub.currency).toUpperCase()} ${symbol}` : (currency && currency !== "—" ? String(currency).toUpperCase() : "—")} />
                <Fact label="Sin fecha de fin" value={sub.is_forever ? "Sí" : "No"} hint="Viva y sin cancelación programada" />
              </div>

              {/* ── Products */}
              <div>
                <SectionTitle>Productos ({items.length})</SectionTitle>
                {items.length === 0 ? (
                  <p className="text-sm text-muted-foreground">Sin productos registrados.</p>
                ) : (
                  <div className="rounded-md border overflow-hidden">
                    <table className="w-full text-sm">
                      <thead className="bg-muted/30 text-[11px] text-muted-foreground">
                        <tr>
                          <th className="text-left font-medium px-3 py-1.5">Producto</th>
                          <th className="text-left font-medium px-3 py-1.5">Periodicidad</th>
                          <th className="text-right font-medium px-3 py-1.5">Precio</th>
                          <th className="text-left font-medium px-3 py-1.5">Estado</th>
                          <th className="text-left font-medium px-3 py-1.5">Fin del periodo</th>
                        </tr>
                      </thead>
                      <tbody>
                        {items.map((item: any, idx: number) => (
                          <tr key={item.item_id || idx} className={`border-t ${item.status === "canceled" && isLive(sub) ? "opacity-50" : ""}`}>
                            <td className="px-3 py-1.5 font-medium">{item.product_name || "Producto"}</td>
                            <td className="px-3 py-1.5">{intervalLabel(item.billing_interval)}</td>
                            <td className="px-3 py-1.5 text-right whitespace-nowrap">
                              {item.unit_price != null ? `${Number(item.unit_price).toLocaleString("es", { maximumFractionDigits: 2 })} ${symbol}` : "—"}
                              {Number(item.quantity || 1) > 1 ? ` × ${item.quantity}` : ""}
                            </td>
                            <td className="px-3 py-1.5"><StateChip state={item.status} small /></td>
                            <td className="px-3 py-1.5 whitespace-nowrap">{formatShortDate(item.current_period_end)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
                {items.some((i: any) => i.status === "canceled") && isLive(sub) && (
                  <p className="text-[11px] text-muted-foreground mt-1">Los productos en gris se quitaron de la suscripción (por ejemplo, al cambiar de plan) y no cuentan.</p>
                )}
              </div>

              {/* ── Modules */}
              <div>
                <SectionTitle>Módulos {isLive(sub) ? "habilitados" : "que tenía"}</SectionTitle>
                <div className="flex flex-wrap gap-1.5">
                  {features.length > 0 ? (
                    features.map((f) => (
                      <span key={f} title={f} className="inline-flex items-center rounded-md bg-blue-100 text-blue-800 dark:bg-blue-900/30 dark:text-blue-300 text-xs px-2 py-0.5">
                        <ShieldCheck className="h-3 w-3 mr-1" /> {featureLabel(f)}
                      </span>
                    ))
                  ) : (
                    <span className="text-sm text-muted-foreground">Ningún módulo detectado.</span>
                  )}
                </div>
              </div>

              {/* ── Centre level: billing and NUP2GO (only with the current subscription selected) */}
              {isCurrent && (
                <div className={`grid gap-5 ${usesNup2go ? "lg:grid-cols-[2fr_1fr]" : ""}`}>
                  <div className="[&>div]:border-t-0 [&>div]:pt-0">
                    <BillingSection billing={billing} source={String(sub.source || "").toLowerCase()} />
                  </div>
                  {usesNup2go && (
                    <div>
                      <SectionTitle><span className="inline-flex items-center gap-1"><Smartphone className="h-3 w-3" /> NUP2GO</span></SectionTitle>
                      <div className="grid grid-cols-2 gap-2">
                        <Fact label="Créditos" value={nup2goBalance ?? "—"} />
                        <Fact label="Pacientes" value={nup2goPatients ?? "—"} />
                        <Fact label="Última tarea" value={formatShortDate(lastNup2goAssignment)} />
                        <Fact label="Último pago" value={formatShortDate(lastNup2goPaymentDate)} />
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* ── Technical data, folded */}
              <details className="rounded-md border px-3 py-2">
                <summary className="text-xs font-medium text-muted-foreground cursor-pointer select-none">Datos técnicos</summary>
                <div className="mt-2 divide-y">
                  <CopyId label="ID suscripción" value={sub.subscription_id} />
                  <CopyId label="ID backend" value={sub.backend_subscription_id} />
                  <CopyId label="ID HubSpot" value={sub.hubspot_subscription_id} />
                  <div className="flex justify-between py-1 text-xs">
                    <span className="text-muted-foreground">Estado (valor original)</span>
                    <span className="font-mono">{sub.current_state || "—"}</span>
                  </div>
                  <div className="flex justify-between py-1 text-xs">
                    <span className="text-muted-foreground">Última actualización</span>
                    <span>{formatShortDate(sub.updated_at)}</span>
                  </div>
                </div>
              </details>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
