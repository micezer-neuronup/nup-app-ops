"use client";

import { Receipt } from "lucide-react";
import { formatEur, formatShortDate } from "./labels";

// ────── Billing (Zoho invoices) ────────────────────────────────────────────────────────────────────────────────────────────────────────
// ─── billing comes from /api/company-data (billing.center_billing + last 5 invoices). All amounts in EUR, before taxes.
// ─── Stripe centres usually have no Zoho invoices: billing_status 'no_invoice' and the section says so.
// ───────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
const billingStatusLabels: Record<string, { label: string; className: string }> = {
  up_to_date: { label: "Al día", className: "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-300" },
  renewal_due: { label: "Renovación pendiente", className: "bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-300" },
  expired: { label: "Plan caducado", className: "bg-rose-100 text-rose-800 dark:bg-rose-900/30 dark:text-rose-300" },
  no_platform: { label: "Sin plan facturado", className: "bg-secondary text-muted-foreground" },
  no_service_dates: { label: "Sin fechas de servicio", className: "bg-secondary text-muted-foreground" },
  no_invoice: { label: "Sin facturas en Zoho", className: "bg-secondary text-muted-foreground" },
};

const invoiceStatusLabels: Record<string, { label: string; className: string }> = {
  paid: { label: "Pagada", className: "text-emerald-600" },
  sent: { label: "Pendiente", className: "text-amber-600" },
  partially_paid: { label: "Pago parcial", className: "text-amber-600" },
  overdue: { label: "Vencida", className: "text-rose-600" },
  refunded: { label: "Reembolsada", className: "text-muted-foreground" },
};



// ── compact (Suscripción card): no invoice list, and no "Plan pagado hasta" for manual centres (the card already shows it as
// ── "Fin del ciclo"); the full view is in the "Gestionar" modal.
export function BillingSection({ billing, source, compact = false }: { billing: any; source: string; compact?: boolean }) {
  const status = billing?.billing_status || "no_invoice";
  const statusInfo = billingStatusLabels[status] || { label: status, className: "bg-secondary text-muted-foreground" };
  const invoices: any[] = billing?.invoices || [];
  const pending = Number(billing?.pending_invoices || 0);
  const overdue = Number(billing?.overdue_invoices || 0);

  return (
    <div className="space-y-3 pt-4 border-t">
      <div className="flex items-center justify-between">
        <p className="text-xs text-muted-foreground flex items-center gap-1">
          <Receipt className="h-3 w-3" /> Facturación (Zoho)
        </p>
        <span className={`text-[11px] font-medium px-2 py-0.5 rounded-full ${statusInfo.className}`}>{statusInfo.label}</span>
      </div>

      {status === "no_invoice" ? (
        <p className="text-xs text-muted-foreground">
          {source === "stripe"
            ? "Factura por Stripe: el estado de pago es el de la suscripción."
            : "No hay facturas de este centro en Zoho."}
        </p>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-x-4 gap-y-2">
            {!(compact && source === "backend") && (
              <div className="space-y-0.5">
                <p className="text-[11px] text-muted-foreground">Plan pagado hasta</p>
                <p className="text-sm font-medium">{formatShortDate(billing?.paid_until_platform)}</p>
              </div>
            )}
            <div className="space-y-0.5">
              <p className="text-[11px] text-muted-foreground">Pendiente de pago</p>
              <p className={`text-sm font-medium ${pending > 0 ? (overdue > 0 ? "text-rose-600" : "text-amber-600") : ""}`}>
                {pending > 0
                  ? `${formatEur(billing?.pending_invoices_eur)} (${pending} ${pending === 1 ? "factura" : "facturas"}${overdue > 0 ? `, ${overdue} vencida${overdue === 1 ? "" : "s"}` : ""})`
                  : "Nada pendiente"}
              </p>
            </div>
            <div className="space-y-0.5">
              <p className="text-[11px] text-muted-foreground">Facturado últimos 12 meses</p>
              <p className="text-sm font-medium">{formatEur(billing?.net_invoiced_eur_12m)}</p>
            </div>
            <div className="space-y-0.5">
              <p className="text-[11px] text-muted-foreground">Renovaciones</p>
              <p className="text-sm font-medium">
                {Number(billing?.renewals_count || 0)}
                {billing?.first_invoice_date ? <span className="text-muted-foreground font-normal"> · cliente desde {formatShortDate(billing.first_invoice_date)}</span> : null}
              </p>
            </div>
          </div>

          {compact && invoices.length > 0 && (
            <p className="text-[11px] text-muted-foreground">Últimas facturas y detalle en &quot;Gestionar&quot;.</p>
          )}

          {!compact && invoices.length > 0 && (
            <div className="space-y-1">
              <p className="text-[11px] text-muted-foreground">Últimas facturas</p>
              {invoices.map((inv) => {
                const st = invoiceStatusLabels[inv.status] || { label: inv.status || "—", className: "text-muted-foreground" };
                const credited = Number(inv.credited_eur || 0) > 0;
                return (
                  <div key={inv.invoice_number} className="flex items-start justify-between gap-2 text-xs">
                    <div className="min-w-0">
                      <p className="font-medium truncate" title={inv.products || ""}>
                        {formatShortDate(inv.invoice_date)} · {inv.products || inv.invoice_number}
                      </p>
                      <p className="text-[11px] text-muted-foreground">
                        {inv.invoice_number}
                        {inv.service_end ? ` · servicio hasta ${formatShortDate(inv.service_end)}` : ""}
                        {credited ? ` · abonado ${formatEur(inv.credited_eur)}` : ""}
                      </p>
                    </div>
                    <div className="text-right shrink-0">
                      <p className="font-semibold">{formatEur(inv.amount_eur)}</p>
                      <p className={`text-[11px] font-medium ${st.className}`}>{st.label}</p>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}
    </div>
  );
}
