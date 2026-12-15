"use client";

import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import {
  AlertTriangle, ArrowLeft, ArrowRight, Ban, BadgeCheck, Check, Copy, FlaskConical, Info, Link2, Loader2, MessageCircle, Minus, Plus,
  RefreshCw, ShieldCheck, ShoppingCart,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter,
  AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import Image from "next/image";
import { AnimatePresence, animate, motion } from "framer-motion";
import { SiteHeader } from "@/components/layout/site-header";
import { cn } from "@/lib/utils";
import {
  annulSale, cancelTrial, discardAlta, fetchDealContext, retryAlta, submitAlta,
  type AltaExtra, type AltaResponse, type CenterState, type DealContext, type FailedAlta, type Kind,
} from "@/lib/alta/api";
import { isValidCif } from "@/lib/alta/cif";

// ────── AltaPanel ─────────────────────────────────────────────────────────
// ─── Pantalla completa sin scroll, en 3 pasos: Cliente → Producto → Confirmar
// ─── 1. Lee el deal de la URL del iframe y pide al backend el contexto (HubSpot + catálogo)
// ─── 2. El comercial revisa los datos y elige plan con opciones cerradas
// ─── 3. Envía el alta; el backend lee los ids de HubSpot y llama a la Ops API
// ──────────────────────────────────────────────────────────────────────────

const DEAL_TYPE = "0-3";
const STEPS = ["Cliente", "Producto", "Confirmar"] as const;

// es-ES no separa los miles en números de 4 cifras por defecto: se fuerza ("4.800,00 €")
const EUR = new Intl.NumberFormat("es-ES", { style: "currency", currency: "EUR", useGrouping: "always" } as Intl.NumberFormatOptions);
const EUR0 = new Intl.NumberFormat("es-ES", { style: "currency", currency: "EUR", useGrouping: "always", maximumFractionDigits: 0 } as Intl.NumberFormatOptions);
const eur = (n: number) => EUR.format(n);
// En las tarjetas de la tienda, sin decimales si el importe es redondo
const eurShort = (n: number) => (Number.isInteger(n) ? EUR0.format(n) : EUR.format(n));
const round2 = (n: number) => Math.round(n * 100) / 100;
const inputCls =
  "h-10 w-full rounded-md border bg-background px-3 text-sm outline-none focus:ring-2 focus:ring-ring disabled:opacity-60";

function Field({ label, children, className, error }: {
  label: string; children: React.ReactNode; className?: string; error?: string | null;
}) {
  return (
    <label className={cn("flex flex-col gap-1.5 text-sm", className)}>
      <span className="flex items-center gap-1.5 font-medium text-muted-foreground">
        {label}
        {/* Error del campo: icono rojo; el mensaje se ve al pasar el ratón */}
        {error && (
          <span title={error} aria-label={error} className="cursor-help text-destructive">
            <AlertTriangle className="h-4 w-4" />
          </span>
        )}
      </span>
      {children}
    </label>
  );
}

function PctSelect({ value, options, onChange, disabled }: {
  value: number; options: number[]; onChange: (v: number) => void; disabled?: boolean;
}) {
  return (
    <select className="h-8 rounded-md border bg-background px-2 text-sm disabled:opacity-60" value={value}
      disabled={disabled || options.length === 0} onChange={e => onChange(Number(e.target.value))}>
      <option value={0}>Sin dto.</option>
      {options.map(d => <option key={d} value={d}>{d} %</option>)}
    </select>
  );
}

// Pasos de la cabecera: se puede saltar a uno si ya se ha visitado o si lo anterior está completo
function Stepper({ step, canGo, onGo }: { step: number; canGo: (i: number) => boolean; onGo: (i: number) => void }) {
  return (
    <ol className="flex items-center gap-2">
      {STEPS.map((s, i) => {
        const clickable = i !== step && canGo(i);
        return (
          <li key={s} className="flex items-center gap-2">
            <button type="button" disabled={!clickable} onClick={() => onGo(i)}
              className={cn("flex items-center gap-2 rounded-full transition-opacity", clickable ? "cursor-pointer hover:opacity-75" : "cursor-default")}>
              <span
                className={cn(
                  "flex h-7 w-7 items-center justify-center rounded-full border text-xs font-semibold",
                  i < step && "border-primary bg-primary text-primary-foreground",
                  i === step && "border-primary text-primary",
                  i > step && (clickable ? "border-primary/50 text-foreground" : "text-muted-foreground")
                )}
              >
                {i < step ? <Check className="h-4 w-4" /> : i + 1}
              </span>
              <span className={cn("text-sm", i === step ? "font-semibold" : clickable ? "text-foreground" : "text-muted-foreground")}>{s}</span>
            </button>
            {i < STEPS.length - 1 && <span className="mx-2 h-px w-10 bg-border" />}
          </li>
        );
      })}
    </ol>
  );
}

// Barra de progreso dentro de un paso (una marca por pantalla)
function Progress({ count, at }: { count: number; at: number }) {
  return (
    <div className="mb-4 flex items-center gap-1.5 [@media(max-height:600px)]:mb-1">
      {Array.from({ length: count }, (_, i) => (
        <span key={i} className={cn("h-1.5 flex-1 rounded-full transition-colors duration-300", i <= at ? "bg-primary" : "bg-muted")} />
      ))}
    </div>
  );
}

// Campo que aparece con un pequeño retraso: el formulario "se va rellenando" al entrar
function Reveal({ i, children, className }: { i: number; children: React.ReactNode; className?: string }) {
  return (
    <motion.div className={className} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}
      transition={{ delay: 0.08 + i * 0.07, duration: 0.25 }}>
      {children}
    </motion.div>
  );
}

function Section({ title, children, className, action }: {
  title: string; children: React.ReactNode; className?: string; action?: React.ReactNode;
}) {
  return (
    <section className={cn("rounded-xl border bg-card p-4 shadow-sm [@media(min-height:800px)]:p-6 [@media(max-height:600px)]:p-3", className)}>
      <div className="mb-3 flex items-center justify-between gap-3 [@media(min-height:800px)]:mb-5 [@media(max-height:600px)]:mb-2">
        <h2 className="text-base font-semibold">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

// Importe que sube desde 0 hasta su valor (efecto "contador" al llegar a Confirmar)
function CountUp({ value }: { value: number }) {
  const [shown, setShown] = useState(0);
  useEffect(() => {
    const c = animate(0, value, { duration: 0.9, ease: "easeOut", onUpdate: v => setShown(v) });
    return () => c.stop();
  }, [value]);
  return <>{eur(Math.round(shown * 100) / 100)}</>;
}

type QuoteLine = { key: string; name: string; detail?: string | null; base: number; pct: number; options: number[];
  onPct: (n: number) => void; disc: number; net: number; vat: number; total: number };

function QuoteTable({ lines, totals, vatRate, editable, maxDiscount, countUp, large }: {
  lines: QuoteLine[]; totals: { net: number; vat: number; total: number }; vatRate: number; editable?: boolean; maxDiscount?: number;
  countUp?: boolean;  // los totales suben desde 0 (paso Confirmar)
  large?: boolean;    // letra más grande (pantallas de solo lectura con espacio de sobra)
}) {
  const money = (n: number) => (countUp ? <CountUp value={n} /> : eur(n));
  const small = large ? "text-sm" : "text-xs";
  if (!lines.length) return <p className="text-sm text-muted-foreground">Elige un plan.</p>;
  return (
    <div className={cn("flex flex-col gap-2", large ? "text-base" : "text-sm")}>
      <table className="w-full">
        <thead>
          <tr className={cn("border-b text-left text-muted-foreground", small)}>
            <th className="pb-2 font-medium">Producto</th>
            <th className="pb-2 text-right font-medium">Precio</th>
            <th className="pb-2 text-right font-medium">Dto.</th>
            <th className="pb-2 text-right font-medium">Base</th>
            {!editable && <th className="pb-2 text-right font-medium">IVA</th>}
            {!editable && <th className="pb-2 text-right font-medium">Total</th>}
          </tr>
        </thead>
        <tbody>
          {lines.map(l => (
            <tr key={l.key} className="border-b align-middle last:border-0">
              <td className="py-1.5 pr-2 [@media(min-height:720px)]:py-2">
                <span className="font-medium">{l.name}</span>
                {l.detail && <span className={cn("block text-muted-foreground", small)}>{l.detail}</span>}
              </td>
              <td className="py-2 text-right tabular-nums">{eur(l.base)}</td>
              <td className="py-2 pl-2 text-right tabular-nums">
                {editable ? <PctSelect value={l.pct} options={l.options} onChange={l.onPct} />
                  : l.pct ? <span>{l.pct} % <span className={cn("block text-muted-foreground", small)}>−{eur(l.disc)}</span></span> : "—"}
              </td>
              <td className="py-2 text-right tabular-nums">{eur(l.net)}</td>
              {!editable && <td className="py-2 text-right tabular-nums">{eur(l.vat)}</td>}
              {!editable && <td className="py-2 text-right tabular-nums font-medium">{eur(l.total)}</td>}
            </tr>
          ))}
        </tbody>
      </table>
      <dl className={cn("ml-auto grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 border-t pt-2", large ? "w-80" : "w-64")}>
        <dt className="text-muted-foreground">Base imponible</dt><dd className="text-right tabular-nums">{money(totals.net)}</dd>
        <dt className="text-muted-foreground">IVA ({vatRate} %)</dt><dd className="text-right tabular-nums">{money(totals.vat)}</dd>
        <dt className="font-semibold">Total</dt><dd className="text-right font-semibold tabular-nums">{money(totals.total)}</dd>
      </dl>
      <p className={cn("text-muted-foreground [@media(max-height:600px)]:hidden", small)}>
        Precios sin IVA{maxDiscount ? `; descuento por línea, máximo ${maxDiscount} %` : ""}. IVA según la provincia (0 % en Canarias, Ceuta y Melilla).
      </p>
    </div>
  );
}

// ─── Tienda: piezas del paso Producto ───────────────────────────────────────
const GROUP_HINTS: Record<string, string> = {
  full: "Rehabilitación y evaluación",
  rehab: "Solo rehabilitación",
  assessment: "Solo evaluación",
  professional: "Para un único profesional (autónomos)",
};

// Transición entre pantallas: entra desde el lado hacia el que se avanza
const slide = {
  enter: (dir: number) => ({ x: dir * 48, opacity: 0 }),
  center: { x: 0, opacity: 1 },
  exit: (dir: number) => ({ x: dir * -48, opacity: 0 }),
};

function ShopPage({ title, subtitle, children }: { title: string; subtitle?: string; children: React.ReactNode }) {
  return (
    <>
      <div className="text-center">
        <h2 className="text-xl font-semibold tracking-tight [@media(min-height:720px)]:text-2xl">{title}</h2>
        {subtitle && <p className="mt-1 text-sm text-muted-foreground">{subtitle}</p>}
      </div>
      {children}
    </>
  );
}

function ChoiceCard({ title, subtitle, price, selected, onClick, compact, className }: {
  title: string; subtitle?: string; price?: string; selected: boolean; onClick: () => void; compact?: boolean; className?: string;
}) {
  return (
    <button type="button" onClick={onClick}
      className={cn(
        "relative flex flex-col items-center justify-center rounded-xl border bg-card text-center transition-all duration-200",
        compact ? "min-h-[4.5rem] px-3 py-2.5 [@media(max-height:600px)]:min-h-0 [@media(max-height:600px)]:py-1.5" : "min-h-24 px-4 py-4 [@media(min-height:720px)]:min-h-28 [@media(max-height:600px)]:min-h-20 [@media(max-height:600px)]:py-3",
        className,
        selected ? "border-primary ring-2 ring-primary shadow-sm" : "hover:-translate-y-0.5 hover:border-primary/50 hover:shadow-sm"
      )}>
      {selected && (
        <span className="absolute right-2 top-2 flex h-5 w-5 items-center justify-center rounded-full bg-primary text-primary-foreground">
          <Check className="h-3 w-3" />
        </span>
      )}
      <span className={cn("font-semibold leading-tight", compact ? "text-sm" : "text-base")}>{title}</span>
      {subtitle && <span className="mt-0.5 text-xs leading-tight text-muted-foreground">{subtitle}</span>}
      {price && <span className={cn("mt-1 font-medium tabular-nums", compact ? "text-sm" : "text-base")}>{price}</span>}
    </button>
  );
}

function DiscountPills({ value, options, onChange }: { value: number; options: number[]; onChange: (v: number) => void }) {
  if (!options.length) return null;
  return (
    <div className="flex flex-col items-center gap-2 [@media(max-height:600px)]:gap-1">
      <span className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Descuento</span>
      <div className="flex flex-wrap justify-center gap-1.5">
        {[0, ...options].map(d => (
          <button key={d} type="button" onClick={() => onChange(d)}
            className={cn("rounded-full border px-3.5 py-1.5 text-sm transition-colors [@media(max-height:600px)]:py-1",
              value === d ? "border-primary bg-primary text-primary-foreground" : "hover:bg-muted")}>
            {d ? `${d} %` : "Sin dto."}
          </button>
        ))}
      </div>
    </div>
  );
}

function QtyInput({ value, onChange, min = 0, max, suffix }: {
  value: number; onChange: (v: number) => void; min?: number; max: number; suffix?: string;
}) {
  const set = (v: number) => onChange(Math.max(min, Math.min(max, Math.floor(v) || min)));
  return (
    <div className="flex items-center gap-3">
      <Button type="button" variant="outline" size="icon" className="h-11 w-11 rounded-full" onClick={() => set(value - 1)} disabled={value <= min}>
        <Minus className="h-4 w-4" />
      </Button>
      <input type="number" min={min} max={max} value={value} onChange={e => set(Number(e.target.value))}
        className="h-12 w-28 rounded-lg border bg-background text-center text-xl font-semibold tabular-nums outline-none focus:ring-2 focus:ring-ring" />
      <Button type="button" variant="outline" size="icon" className="h-11 w-11 rounded-full" onClick={() => set(value + 1)} disabled={value >= max}>
        <Plus className="h-4 w-4" />
      </Button>
      {suffix && <span className="text-sm text-muted-foreground">{suffix}</span>}
    </div>
  );
}

// Carrito: lo que lleva el cliente hasta ahora (venta) o el trial elegido
function Cart({ kind, lines, totals, vatRate, trialPlan, trialDays }: {
  kind: Kind; lines: QuoteLine[]; totals: { net: number; vat: number; total: number }; vatRate: number;
  trialPlan?: string; trialDays: number;
}) {
  return (
    <aside className="hidden flex-col rounded-xl border bg-card p-5 shadow-sm lg:flex [@media(max-height:600px)]:p-4">
      <h3 className="mb-4 flex items-center gap-2 text-sm font-semibold">
        <ShoppingCart className="h-4 w-4" /> {kind === "trial" ? "Tu trial" : "Tu pedido"}
      </h3>
      {kind === "trial" ? (
        trialPlan ? (
          <div className="flex flex-col gap-2 text-sm">
            <span className="font-medium">{trialPlan}</span>
            <span className="text-muted-foreground">{trialDays} días de prueba · sin coste</span>
          </div>
        ) : <p className="text-sm text-muted-foreground">Aún no has elegido plan.</p>
      ) : lines.length === 0 ? (
        <p className="text-sm text-muted-foreground">Aún no has elegido nada.</p>
      ) : (
        <>
          <ul className="flex flex-1 flex-col gap-3 text-sm">
            <AnimatePresence initial={false}>
              {lines.map(l => (
                <motion.li key={l.key} layout initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, x: 12 }}
                  transition={{ duration: 0.2 }} className="flex items-start justify-between gap-3">
                  <span className="min-w-0">
                    <span className="block truncate font-medium">{l.name}</span>
                    {l.pct > 0 && <span className="text-xs text-primary">−{l.pct} %</span>}
                  </span>
                  <span className="shrink-0 tabular-nums">{eur(l.net)}</span>
                </motion.li>
              ))}
            </AnimatePresence>
          </ul>
          <dl className="mt-4 grid grid-cols-[1fr_auto] gap-y-1 border-t pt-3 text-sm">
            <dt className="text-muted-foreground">Base imponible</dt><dd className="text-right tabular-nums">{eur(totals.net)}</dd>
            <dt className="text-muted-foreground">IVA ({vatRate} %)</dt><dd className="text-right tabular-nums">{eur(totals.vat)}</dd>
            <dt className="text-base font-semibold">Total</dt>
            <dd className="text-right text-base font-semibold tabular-nums">{eur(totals.total)}</dd>
          </dl>
        </>
      )}
    </aside>
  );
}

// Ayuda: abre Google Chat en otra pestaña para escribir en privado a Operaciones
// (no hay enlace directo a un chat privado por email; el comercial busca a la persona).
const GOOGLE_CHAT_URL = "https://chat.google.com/";

function HelpLink({ name, email, text = "¿Crees que es un error?" }: { name: string; email: string; text?: string }) {
  return (
    <span className="inline-flex flex-wrap items-center justify-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
      {text}
      <a href={GOOGLE_CHAT_URL} target="_blank" rel="noopener noreferrer"
        className="inline-flex items-center gap-1 rounded-full border px-2.5 py-1 font-medium text-foreground transition-colors hover:bg-muted">
        <MessageCircle className="h-3.5 w-3.5" /> Escribir a Operaciones
      </a>
      <span>Busca a {name} ({email}) en Google Chat.</span>
    </span>
  );
}

// Estados de una factura de Stripe
const INVOICE_STATES: Record<string, string> = { paid: "pagada", open: "pendiente de pago", draft: "borrador", void: "anulada", uncollectible: "incobrable" };

// Estados de las suscripciones manuales (base de datos de Michael)
const MANUAL_STATES: Record<string, string> = {
  active: "activa", canceled: "cancelada", trial: "trial", trial_canceled: "trial cancelado", past_due: "pago pendiente",
};

const fmtDate = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleDateString("es-ES") : "-");
const daysLeft = (iso: string | null | undefined) =>
  iso ? Math.max(0, Math.ceil((new Date(iso).getTime() - Date.now()) / 86_400_000)) : null;

// Lo que ya tiene el cliente: trial activo, link sin pagar, suscripción de pago o estado desconocido
// ─── Envío que no se completó: reintentar con los mismos datos o empezar de nuevo ───
function RetryView({ failed, busy, error, onRetry, onDiscard, contactName, contactEmail }: {
  failed: FailedAlta; busy: boolean; error: string | null; onRetry: () => void; onDiscard: () => void;
  contactName: string; contactEmail: string;
}) {
  const sale = failed.kind === "sale";
  const s = failed.summary;
  const info = (
    <div className="flex flex-col items-center gap-4 text-center">
      <span className="flex h-11 w-11 items-center justify-center rounded-full bg-destructive/10 text-destructive"><AlertTriangle className="h-5 w-5" /></span>
      <div>
        <h2 className="text-xl font-semibold tracking-tight">{sale ? "La venta no se llegó a generar" : "El trial no se llegó a crear"}</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          El envío del {fmtDate(failed.at)}{failed.seller_email ? ` (${failed.seller_email})` : ""} falló. Puedes reintentarlo con los mismos datos, sin volver a rellenar nada.
        </p>
      </div>
      <p className="flex max-w-md items-start gap-2 text-left text-sm text-destructive"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />{failed.error}</p>
      {!sale && (
        <dl className="grid w-full max-w-md grid-cols-[auto_1fr] gap-x-6 gap-y-2 rounded-xl border bg-card p-4 text-left text-sm">
          <dt className="text-muted-foreground">Centro</dt><dd className="font-medium">{failed.center_name ?? "-"}</dd>
          <dt className="text-muted-foreground">Usuario</dt><dd>{failed.user_email ?? "-"}</dd>
          <dt className="text-muted-foreground">Plan</dt><dd>{failed.plan_name ?? "-"}</dd>
          <dt className="text-muted-foreground">Días</dt><dd>{failed.trial_days ?? "-"}</dd>
        </dl>
      )}
      <div className="flex flex-col items-center gap-2">
        <div className="flex gap-2">
          <Button disabled={busy} onClick={onRetry}>
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />} Reintentar
          </Button>
          <Button variant="outline" disabled={busy} onClick={onDiscard}>Empezar de nuevo</Button>
        </div>
        {error && error !== failed.error && <p className="flex max-w-md items-start gap-2 text-left text-sm text-destructive"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />{error}</p>}
        <HelpLink name={contactName} email={contactEmail} text="Si vuelve a fallar, avisa a Operaciones" />
      </div>
    </div>
  );
  if (!sale || !s) {
    return (
      <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.25 }}
        className="mx-auto flex h-full w-full max-w-3xl flex-col items-center justify-center py-2">{info}</motion.div>
    );
  }
  return (
    <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.25 }}
      className="mx-auto grid h-full w-full max-w-6xl items-center gap-6 py-2 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)]">
      {info}
      <div className="rounded-xl border bg-card p-4 text-left">
        <p className="mb-2 text-xs text-muted-foreground">{failed.center_name} · {failed.user_email}</p>
        <QuoteTable vatRate={s.vat_rate} totals={s}
          lines={s.lines.map((l, i) => ({
            key: String(i), name: l.name, base: l.base, pct: l.discount_pct, options: [], onPct: () => {},
            disc: Math.round((l.base - l.net) * 100) / 100, net: l.net, vat: l.vat, total: l.total,
          }))} />
      </div>
    </motion.div>
  );
}

// Cabecera de la factura de Stripe: número, estado y detalle del cobro
const INVOICE_TONE: Record<string, string> = {
  paid: "border-green-600/30 bg-green-600/10 text-green-700 dark:text-green-400",
  open: "border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-400",
  uncollectible: "border-destructive/40 bg-destructive/10 text-destructive",
  void: "border-border bg-muted text-muted-foreground",
  draft: "border-border bg-muted text-muted-foreground",
};
function InvoiceHeader({ inv }: { inv: NonNullable<CenterState["subscriptions"][number]["invoice"]> }) {
  const st = inv.status ?? "";
  const facts: [string, string][] = [
    ["Emitida", fmtDate(inv.date)],
    st === "paid" ? ["Pagada el", fmtDate(inv.paid_at ?? null)] : ["Vence el", inv.due_date ? fmtDate(inv.due_date) : "—"],
    ["Periodo", inv.period_start ? `${fmtDate(inv.period_start)} al ${fmtDate(inv.period_end ?? null)}` : "—"],
    st === "paid" ? ["Cobrado", eur(inv.amount_paid ?? inv.total)] : ["Pendiente", eur(inv.amount_remaining ?? inv.total)],
  ];
  return (
    <div className="mb-3 flex flex-col gap-3 border-b pb-3">
      <div className="flex items-center justify-between gap-3">
        <h3 className="text-lg font-semibold">Última factura{inv.number ? ` ${inv.number}` : ""}</h3>
        {st && (
          <span className={cn("rounded-full border px-3 py-1 text-sm font-medium", INVOICE_TONE[st] ?? INVOICE_TONE.draft)}>
            {(INVOICE_STATES[st] ?? st).replace(/^./, ch => ch.toUpperCase())}
          </span>
        )}
      </div>
      {/* Cada dato en una sola línea (el periodo, "del … al …", no se parte) */}
      <dl className="flex flex-wrap gap-x-8 gap-y-2">
        {facts.map(([k, v]) => (
          <div key={k} className="whitespace-nowrap"><dt className="text-sm text-muted-foreground">{k}</dt><dd className="text-base font-medium tabular-nums">{v}</dd></div>
        ))}
      </dl>
    </div>
  );
}

function CenterStateView({ state, onAction, onRetry, onCopy, copied, linkRef, viewerEmail, ownerEmail, flash, sale, team }: {
  state: CenterState; onAction: (a: "cancel" | "annul") => void; onRetry: () => void;
  viewerEmail: string | null; ownerEmail: string | null; flash: AltaResponse | null; sale: DealContext["sale"]; team: boolean;
  onCopy: (t?: string | null) => void; copied: "ok" | "manual" | null; linkRef: React.RefObject<HTMLInputElement | null>;
}) {
  const trial = state.subscriptions.find(s => s.state === "trial");
  const paid = state.subscriptions.filter(s => s.state === "paid" || s.state === "processing");
  const link = state.link;
  const head = {
    trial: { icon: FlaskConical, title: "Trial activo",
      text: "No se puede crear otro trial. Para vender, primero hay que cancelar el trial." },
    pending_link: { icon: Link2, title: "Link de pago pendiente de pago",
      text: "El cliente aún no ha pagado. Si hay que cambiar algo, anula el link y vuelve a preparar la venta." },
    paid: { icon: BadgeCheck, title: "Este centro ya tiene una suscripción activa",
      text: "No se puede crear un trial ni una venta. Si hay que cambiar algo, habla con Operaciones o administración." },
    processing: { icon: Loader2, title: "Pago en curso",
      text: "El cliente ha iniciado el pago y Stripe lo está procesando. No se puede anular ni generar otro link; vuelve a abrir el panel más tarde." },
    manual: { icon: AlertTriangle, title: "Este centro tiene suscripciones manuales",
      text: "Desde el panel no se puede hacer un trial ni una venta a un centro con suscripciones manuales, estén activas o canceladas. Verifica el centro con Operaciones." },
    unknown: { icon: AlertTriangle, title: "Ha habido una incidencia",
      text: "No se puede continuar ahora mismo. Recarga el panel o inténtalo más tarde; si persiste, contacta con Operaciones." },
  }[state.status as "trial" | "pending_link" | "paid" | "processing" | "manual" | "unknown"];
  // Recién hecho en esta sesión: el título lo dice ("generado"/"creado"), no "pendiente"/"activo"
  const justDone = !!flash && ((flash.kind === "sale" && state.status === "pending_link") || (flash.kind === "trial" && state.status === "trial"));
  if (justDone && flash!.kind === "sale") {
    head.title = "Link de pago generado";
    head.text = "Pendiente de que el cliente pague. Si hay algo mal, anúlalo y vuelve a prepararlo.";
  } else if (justDone) {
    head.title = "Trial creado";
    head.text = "El cliente ya puede probar NeuronUP. Se cancelará solo al terminar.";
  }
  const Icon = justDone ? Check : head.icon;
  const iconCls = justDone ? "bg-green-600/10 text-green-700 dark:text-green-400" : "bg-primary/10 text-primary";
  const done = justDone && (
    <div className="flex flex-col items-center gap-1 text-xs text-muted-foreground">
      {flash!.deal_stage && <span>El negocio se ha movido a {flash!.deal_stage}.{flash!.mock ? " (simulado)" : ""}</span>}
      {flash!.warnings.map(w => (
        <span key={w} className="flex items-center gap-1.5 text-sm text-destructive"><AlertTriangle className="h-4 w-4" />{w}. Avisa a Operaciones.</span>
      ))}
    </div>
  );
  // Quién puede actuar: solo el propietario actual del negocio (anular el link y cancelar el trial)
  const same = (a?: string | null, b?: string | null) => !!a && !!b && a.toLowerCase() === b.toLowerCase();
  const isOwner = same(viewerEmail, ownerEmail) || team;  // los superadmin actúan como propietario
  const canAnnul = isOwner;
  // Cancelar el trial es solo para vender: el propietario, con el negocio ya en una etapa de venta
  const canCancel = isOwner && sale.allowed;
  const actionNote = state.status === "pending_link" && !canAnnul
    ? `Solo el propietario del negocio (${ownerEmail ?? "sin propietario"}) puede anular el link.`
    : state.status === "trial" && !isOwner
    ? `Solo el propietario del negocio (${ownerEmail ?? "sin propietario"}) puede cancelar el trial.`
    : state.status === "trial" && !sale.allowed
    ? `Para vender, mueve antes el negocio a ${sale.required_stage} (ahora está en "${sale.stage_label ?? "?"}"); entonces podrás cancelar el trial.`
    : null;
  const buttons = (
    <div className="flex flex-col items-center gap-1.5">
      {state.status === "trial" && canCancel && (
        <Button variant="outline" className="border-destructive/40 text-destructive hover:bg-destructive/5" onClick={() => onAction("cancel")}>
          <Ban className="h-4 w-4" /> Cancelar el trial para vender
        </Button>
      )}
      {state.status === "pending_link" && canAnnul && (
        <Button variant="outline" className="border-destructive/40 text-destructive hover:bg-destructive/5" onClick={() => onAction("annul")}>
          <Ban className="h-4 w-4" /> Anular link
        </Button>
      )}
      {state.status === "unknown" && (
        <Button variant="outline" onClick={onRetry}><RefreshCw className="h-4 w-4" /> Reintentar</Button>
      )}
      {actionNote && <p className="text-xs text-muted-foreground">{actionNote}</p>}
      <HelpLink name={state.contact_name} email={state.contact_email} />
    </div>
  );

  // Suscripción de pago con su última factura: dos columnas (datos | factura), como el link pendiente
  const invoiced = paid.filter(s => s.invoice && s.invoice.lines.length);
  if ((state.status === "paid" || state.status === "processing") && invoiced.length) {
    return (
      <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.25 }}
        className="mx-auto grid h-full w-full max-w-6xl items-center gap-6 py-2 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)]">
        <div className="flex flex-col items-center gap-4 text-center">
          <span className={cn("flex h-12 w-12 items-center justify-center rounded-full", iconCls)}><Icon className="h-6 w-6" /></span>
          <div>
            <h2 className="text-2xl font-semibold tracking-tight">{head.title}</h2>
            <p className="mt-1.5 text-base text-muted-foreground">{head.text}</p>
          </div>
          <ul className="flex w-full max-w-md flex-col gap-2 text-left text-base">
            {paid.map((s, i) => (
              <li key={s.id ?? i} className="rounded-xl border bg-card px-5 py-3">
                <span className="font-medium">{s.products.join(", ") || "Suscripción"}</span>
                <span className="block text-sm text-muted-foreground">
                  Stripe · desde {fmtDate(s.start)}{s.end ? ` · renueva el ${fmtDate(s.end)}` : ""}
                </span>
              </li>
            ))}
          </ul>
          {buttons}
        </div>
        <div className="flex flex-col gap-3">
          {invoiced.slice(0, 2).map((s, i) => (
            <div key={s.id ?? i} className="rounded-xl border bg-card p-5 text-left">
              <InvoiceHeader inv={s.invoice!} />
              <QuoteTable large vatRate={s.invoice!.vat_rate} totals={s.invoice!}
                lines={s.invoice!.lines.map((l, j) => ({
                  key: String(j), name: l.name, base: l.base, pct: l.discount_pct, options: [], onPct: () => {},
                  disc: Math.round((l.base - l.net) * 100) / 100, net: l.net, vat: l.vat, total: l.total,
                }))} />
            </div>
          ))}
        </div>
      </motion.div>
    );
  }

  // Link pendiente: dos columnas (datos y acciones | factura) para que quepa sin scroll en el modal
  if (state.status === "pending_link" && link) {
    return (
      <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.25 }}
        className="mx-auto grid h-full w-full max-w-6xl items-center gap-6 py-2 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)]">
        <div className="flex flex-col items-center gap-4 text-center">
          <span className={cn("flex h-11 w-11 items-center justify-center rounded-full", iconCls)}><Icon className="h-5 w-5" /></span>
          <div>
            <h2 className="text-xl font-semibold tracking-tight">{head.title}</h2>
            <p className="mt-1 text-sm text-muted-foreground">{head.text}</p>
            <p className="mt-1 text-xs text-muted-foreground">
              Generado el {fmtDate(link.created_at)}{link.seller_email ? ` · ${link.seller_email}` : ""}
            </p>
          </div>
          {done}
          {link.url && (
            <div className="flex w-full gap-2">
              <input ref={linkRef} readOnly value={link.url} className={inputCls} onFocus={e => e.currentTarget.select()} />
              <Button variant="outline" className="h-10" onClick={() => onCopy(link.url)} title="Copiar link">
                {copied === "ok" ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
              </Button>
            </div>
          )}
          {buttons}
        </div>
        <div className="rounded-xl border bg-card p-4 text-left">
          <QuoteTable vatRate={link.summary.vat_rate} totals={link.summary}
            lines={link.summary.lines.map((l, i) => ({
              key: String(i), name: l.name, base: l.base, pct: l.discount_pct, options: [], onPct: () => {},
              disc: Math.round((l.base - l.net) * 100) / 100, net: l.net, vat: l.vat, total: l.total,
            }))} />
        </div>
      </motion.div>
    );
  }
  return (
    <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.25 }}
      className="mx-auto flex h-full w-full max-w-3xl flex-col items-center justify-center gap-4 py-2 text-center">
      <span className={cn("flex h-12 w-12 items-center justify-center rounded-full", iconCls)}><Icon className="h-6 w-6" /></span>
      <div>
        <h2 className="text-2xl font-semibold tracking-tight">{head.title}</h2>
        <p className="mt-1.5 text-sm text-muted-foreground">{head.text}</p>
      </div>
      {done}

      {state.status === "trial" && trial && (
        <dl className="grid w-full max-w-md grid-cols-[auto_1fr] gap-x-6 gap-y-2 rounded-xl border bg-card p-5 text-left text-sm">
          <dt className="text-muted-foreground">Plan</dt><dd className="font-medium">{trial.products.join(", ") || "-"}</dd>
          <dt className="text-muted-foreground">Desde</dt><dd>{fmtDate(trial.start)}</dd>
          <dt className="text-muted-foreground">Hasta</dt>
          <dd>{fmtDate(trial.end)}{daysLeft(trial.end) !== null && <span className="text-muted-foreground"> · quedan {daysLeft(trial.end)} días</span>}</dd>
          {state.simulated && <><dt className="text-muted-foreground">Origen</dt><dd><Badge variant="outline">simulado</Badge></dd></>}
        </dl>
      )}

      {state.status === "manual" && (
        <ul className="flex w-full max-w-md flex-col gap-2 text-left text-sm">
          {state.subscriptions.slice(0, 3).map((s, i) => (
            <li key={s.id ?? i} className="flex items-center justify-between rounded-xl border bg-card px-5 py-2.5">
              <span>Suscripción manual {s.id}<span className="block text-xs text-muted-foreground">desde {fmtDate(s.start)}</span></span>
              <Badge variant="outline">{MANUAL_STATES[s.state] ?? s.state}</Badge>
            </li>
          ))}
          {state.subscriptions.length > 3 && (
            <li className="text-center text-xs text-muted-foreground">y {state.subscriptions.length - 3} más</li>
          )}
        </ul>
      )}

      {(state.status === "paid" || state.status === "processing") && (
        <ul className="flex w-full max-w-md flex-col gap-2 text-left text-sm">
          {paid.map((s, i) => (
            <li key={s.id ?? i} className="rounded-xl border bg-card px-5 py-3">
              <span className="font-medium">{s.products.join(", ") || "Suscripción"}</span>
              <span className="block text-xs text-muted-foreground">
                {s.source === "backend" ? "Manual" : "Stripe"} · desde {fmtDate(s.start)}{s.end ? ` · hasta ${fmtDate(s.end)}` : ""}
              </span>
            </li>
          ))}
        </ul>
      )}

      {buttons}
    </motion.div>
  );
}

export function AltaPanel() {
  const params = useSearchParams();
  const dealId = params.get("objectId");
  const objectTypeId = params.get("objectTypeId");
  // Usuario de HubSpot que abre el panel (lo pasa la tarjeta). Solo para avisar, no es seguridad.
  const viewerEmail = params.get("userEmail")?.trim().toLowerCase() || null;

  const [ctx, setCtx] = useState<DealContext | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  // Compañía y contacto elegidos cuando el negocio tiene varios
  const [companyId, setCompanyId] = useState<string | null>(null);
  const [contactId, setContactId] = useState<string | null>(null);
  const [pendingCompany, setPendingCompany] = useState<string | null>(null);
  const [pendingContact, setPendingContact] = useState<string | null>(null);
  const [blockAlertOpen, setBlockAlertOpen] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);

  const [step, setStep] = useState(0);
  const [sub, setSub] = useState(0);        // pantalla dentro del paso Producto
  const [dir, setDir] = useState(1);        // 1 = avanzar, -1 = volver (sentido de la animación)
  const [group, setGroup] = useState("");   // tipo de plan elegido
  const [visited, setVisited] = useState(0); // paso más avanzado al que se ha llegado
  const [kindChosen, setKindChosen] = useState(false);  // pantalla inicial: ¿trial o venta?
  const [kind, setKind] = useState<Kind>("trial");
  const [user, setUser] = useState<DealContext["user"]>({ email: "", name: "", surnames: "", newsletter: false });
  const [center, setCenter] = useState<DealContext["center"]>({ name: "", cif: "", region: "" });
  const [planKey, setPlanKey] = useState("");
  const [trialDays, setTrialDays] = useState(7);
  const [seller, setSeller] = useState("");  // comercial elegido (solo superadmin); vacío = propietario
  const [sellerQuery, setSellerQuery] = useState("");
  // Venta: cada línea lleva su propio descuento (nunca sobre el total)
  const [planDiscount, setPlanDiscount] = useState(0);
  const [onboarding, setOnboarding] = useState({ on: false, discount: 0 });
  const [pack, setPack] = useState({ key: "", discount: 0 });       // un pack de NUP2GO como máximo
  const [access, setAccess] = useState({ qty: 0, discount: 0 });    // accesos sueltos de NUP2GO

  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [result] = useState<AltaResponse | null>(null);  // ya no hay pantalla de resultado aparte
  // Tras crear el trial o generar el link se muestra la pantalla de estado del cliente con este aviso
  const [flash, setFlash] = useState<AltaResponse | null>(null);
  const [copied, setCopied] = useState<"ok" | "manual" | null>(null);
  const linkRef = useRef<HTMLInputElement>(null);
  const [loadingCtx, setLoadingCtx] = useState(false);
  const [reload, setReload] = useState(0);   // vuelve a pedir el contexto (tras cancelar trial o anular link)
  const [action, setAction] = useState<null | "cancel" | "annul">(null);
  const [actionBusy, setActionBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  // El estado del cliente cambió mientras el panel estaba abierto (otra persona, App, Stripe…)
  const [staleOpen, setStaleOpen] = useState(false);
  // Confirmación tras cancelar el trial o anular el link
  const [actionDone, setActionDone] = useState<null | "cancel" | "annul">(null);
  // Reintentar un envío fallido (guardado en el backend con los datos del panel)
  const [retryBusy, setRetryBusy] = useState(false);
  const [retryError, setRetryError] = useState<string | null>(null);
  const [discardConfirm, setDiscardConfirm] = useState(false);
  const onStale = () => {
    setAction(null); setConfirmOpen(false); setFlash(null);
    setStep(0); setSub(0);
    setStaleOpen(true);
    setReload(r => r + 1);
  };

  useEffect(() => {
    if (!dealId) return setLoadError("Falta objectId en la URL.");
    if (objectTypeId && objectTypeId !== DEAL_TYPE) return setLoadError("Este panel solo funciona desde un negocio de HubSpot.");
    setLoadingCtx(true);
    fetchDealContext(dealId, companyId, contactId, viewerEmail)
      .then(c => {
        const first = !ctx;
        setCtx(c);
        setUser(c.user);
        setCenter(c.center);
        setPendingContact(c.suggested_contact_id);
        if (first) {
          setTrialDays(c.catalog.trial.default_days);
          // Abre en la pestaña que tiene sentido: si no se puede crear trial y sí vender, en Venta
          const trialOk = c.trial.allowed && c.center_state.status !== "previous";
          setKind(!trialOk && c.sale.allowed ? "sale" : "trial");
        }
      })
      .catch(e => setLoadError(e.message))
      .finally(() => setLoadingCtx(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dealId, objectTypeId, companyId, contactId, reload]);

  // Al volver al modal: si se está viendo una pantalla de estado, se recarga (en el formulario no,
  // borraría lo rellenado; ahí protege la comprobación del backend al confirmar)
  const onStateScreen = !!ctx && ["trial", "pending_link", "paid", "processing", "manual", "unknown"].includes(ctx.center_state.status);
  useEffect(() => {
    // Solo si de verdad se había ido (otra pestaña o ventana): el foco inicial al abrir no cuenta
    let away = false;
    const leave = () => { away = true; };
    const back = () => {
      if (!away || document.visibilityState !== "visible") return;
      away = false;
      if (onStateScreen && !actionBusy && !action) setReload(r => r + 1);
    };
    const onVisibility = () => (document.visibilityState === "hidden" ? leave() : back());
    window.addEventListener("blur", leave);
    window.addEventListener("focus", back);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.removeEventListener("blur", leave);
      window.removeEventListener("focus", back);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [onStateScreen, actionBusy, action]);

  // ─── Estados de carga / error ────────────────────────────
  if (loadError || !ctx) {
    return (
      <div className="flex h-screen items-center justify-center">
        {loadError
          ? <p className="text-destructive">{loadError}</p>
          : <Loader2 className="h-8 w-8 animate-spin text-primary" />}
      </div>
    );
  }

  const c = ctx.catalog;
  const plan = c.plans.find(p => p.key === planKey);
  // IVA orientativo según la provincia (lo calcula App): 0 % en Canarias, Ceuta y Melilla
  const vatRate = c.vat.exempt_regions.includes(center.region) ? c.vat.exempt_rate : c.vat.rate;
  const extraByKey = Object.fromEntries(c.extras.items.map(i => [i.key, i]));
  const packs = c.extras.items.filter(i => i.group === "nup2go" && i.fixed_quantity);
  const accessItem = extraByKey["nup2go_access"];
  const onboardingItem = extraByKey["onboarding"];
  // Descuento del plan: solo los % con cupón (si cambia de plan y no existe, se anula)
  const planPct = plan?.discounts.includes(planDiscount) ? planDiscount : 0;

  // ─── Líneas de la venta (formato cotización): precio base bloqueado + descuento por línea ───
  type Line = { key: string; name: string; detail?: string | null; base: number; pct: number; options: number[]; onPct: (n: number) => void };
  const rawLines: Line[] = [];
  if (plan && kind === "sale") {
    rawLines.push({ key: plan.key, name: `${plan.name} (anual)`, base: plan.amounts.year, pct: planPct, options: plan.discounts, onPct: setPlanDiscount });
    if (onboarding.on && onboardingItem) rawLines.push({
      key: "onboarding", name: onboardingItem.name, detail: "Pago único", base: onboardingItem.amount ?? 0,
      pct: onboarding.discount, options: c.discount_options, onPct: d => setOnboarding({ ...onboarding, discount: d }) });
    const pk = pack.key ? extraByKey[pack.key] : null;
    if (pk) rawLines.push({
      key: pk.key, name: pk.name, detail: pk.detail, base: pk.amount ?? 0,
      pct: pack.discount, options: c.discount_options, onPct: d => setPack({ ...pack, discount: d }) });
    if (access.qty > 0 && accessItem) rawLines.push({
      key: accessItem.key, name: `${accessItem.name} × ${access.qty}`, detail: accessItem.detail,
      base: round2((accessItem.unit_amount ?? 0) * access.qty),
      pct: access.discount, options: c.discount_options, onPct: d => setAccess({ ...access, discount: d }) });
  }
  const lines = rawLines.map(l => {
    const disc = round2(l.base * l.pct / 100);
    const net = round2(l.base - disc);
    const vat = round2(net * vatRate / 100);
    return { ...l, disc, net, vat, total: round2(net + vat) };
  });
  const trialEnd = new Date(Date.now() + trialDays * 86_400_000).toLocaleDateString("es-ES");
  const trialLines = kind === "trial" && plan ? [{
    key: plan.key, name: plan.name, detail: `Trial de ${trialDays} días · hasta el ${trialEnd}`,
    base: 0, pct: 0, options: [] as number[], onPct: () => {}, disc: 0, net: 0, vat: 0, total: 0,
  }] : [];
  const totals = lines.reduce((t, l) => ({ net: round2(t.net + l.net), vat: round2(t.vat + l.vat), total: round2(t.total + l.total) }),
    { net: 0, vat: 0, total: 0 });


  // Errores por campo (icono rojo junto al campo, mensaje al pasar el ratón)
  const fieldErrors: Record<string, string | null> = {
    email: !user.email.trim() ? "Obligatorio." : !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(user.email.trim()) ? "El email no es válido." : null,
    name: user.name.trim() ? null : "Obligatorio.",
    surnames: user.surnames.trim() ? null : "Obligatorio.",
    centerName: center.name.trim() ? null : "Obligatorio.",
    region: center.region ? null : (ctx.field_hints.region ?? "Selecciona la provincia."),
    cif: kind === "sale" && !center.cif.trim() ? "Obligatorio en la venta."
      : center.cif.trim() && !isValidCif(center.cif) ? "El CIF no es válido (formato o dígito de control). Revísalo en HubSpot o corrígelo aquí."
      : null,
  };
  const clientOk = Object.values(fieldErrors).every(e => !e);
  // ─── Bloqueos de la venta: se aplican desde el primer paso ───
  // · Solo en las etapas configuradas (el comercial mueve el deal si está listo)
  // · Solo el propietario del deal (es quien cobra el variable: email_vendedor)
  // El superadmin puede vender sin ser el propietario (y elegir el comercial)
  const notOwner = !!ctx.owner_email && !ctx.seller_picker
    && (!viewerEmail || viewerEmail !== ctx.owner_email.toLowerCase());
  const sellerEmail = (ctx.seller_picker && seller) || ctx.owner_email;
  // Lo que impide cada tipo de alta (sin contar compañía/contacto, que bloquean los dos)
  const kindReason = (k: Kind): string | null => k === "trial"
    // Con centro existente, solo si nunca tuvo trial ni suscripción (lo decide el estado del centro)
    ? (ctx.center_state.status === "previous"
      ? "Este centro ya tuvo un trial o una suscripción: hazle una demo. Si necesita un trial, contacta con administración."
      : !ctx.trial.allowed
      // Solo en una etapa anterior a "Trial": así se llevan bien los estados en HubSpot
      // (la protección real son los datos: centro, trial activo, suscripción…)
      ? `El negocio está en "${ctx.trial.stage_label ?? "?"}". El trial solo se crea con el negocio en una etapa anterior a "${ctx.trial.trial_stage ?? "Trial"}": retrocédelo en HubSpot y vuelve a abrir el panel. Al crearlo, el negocio pasa solo a "${ctx.trial.trial_stage ?? "Trial"}".`
      : null)
    : (!ctx.owner_email ? "No se puede generar la venta: el negocio no tiene propietario."
      : notOwner ? (viewerEmail
          ? `Solo el propietario del negocio (${ctx.owner_email}) puede generar la venta.`
          : "No se ha podido identificar tu usuario de HubSpot. Vuelve a abrir el panel.")
      : !ctx.sale.allowed ? `El negocio está en "${ctx.sale.stage_label ?? "?"}". Muévelo a ${ctx.sale.required_stage} para generar la venta.`
      : null);
  // Sin compañía o contacto no se puede hacer ningún alta: App los necesita (contrato de Jorge)
  const missingAssoc = !ctx.has_company && !ctx.has_contact ? "compañía ni contacto asociados"
    : !ctx.has_company ? "compañía asociada"
    : !ctx.has_contact ? "contacto asociado"
    : null;
  const assocBlockReason = missingAssoc
    ? `El negocio no tiene ${missingAssoc}. ${!ctx.has_company && !ctx.has_contact ? "Asócialos" : "Asócialo"} en HubSpot (ficha del negocio, panel derecho) y vuelve a abrir el panel.`
    : null;
  const choiceBlockReason = ctx.needs_company_choice ? "Elige la compañía correcta del negocio."
    : ctx.needs_contact_choice ? "Elige qué contacto será el usuario administrador."
    : null;
  const blockReason = assocBlockReason ?? ctx.country_error ?? choiceBlockReason ?? kindReason(kind);

  // Datos del paso Cliente que faltan o están mal, vistos desde Producto o Confirmar
  // (p. ej., se rellenó como trial sin CIF y luego se cambió a venta)
  const FIELD_LABELS: Record<string, string> = {
    email: "Email", name: "Nombre", surnames: "Apellidos", centerName: "Centro / empresa", region: "Provincia", cif: "CIF",
  };
  const missingFields = Object.entries(fieldErrors).filter(([, e]) => e).map(([k]) => FIELD_LABELS[k]);
  const incompleteReason = step > 0 && missingFields.length
    ? `Faltan o son incorrectos datos del paso Cliente: ${missingFields.join(", ")}.`
    : null;
  // Lo que impide avanzar y se explica al usuario (abajo en rojo y en la ventana de alerta)
  const stopReason = blockReason ?? incompleteReason;

  // Pantallas de cada paso: Cliente (usuario, centro) y Producto (como una tienda)
  const clientPages = ["user", "center"];
  // Superadmin en la venta: una pantalla más para elegir el comercial (es fácil no ver el desplegable)
  const pages = kind === "sale"
    ? ["group", "plan", "onboarding", "pack", ...(accessItem ? ["access"] : []), ...(ctx.seller_picker && ctx.owners.length ? ["seller"] : [])]
    : ["group", "plan", "days"];
  const stepPages = step === 0 ? clientPages : step === 1 ? pages : [];
  const csub = Math.min(sub, Math.max(stepPages.length - 1, 0));
  const page = pages[Math.min(sub, pages.length - 1)];
  const clientPage = clientPages[Math.min(sub, clientPages.length - 1)];
  const userOk = !fieldErrors.email && !fieldErrors.name && !fieldErrors.surnames;
  const centerOk = !fieldErrors.centerName && !fieldErrors.region && !fieldErrors.cif;
  const productOk = !!plan && plan.group === group;
  const pageOk = step === 0 ? (clientPage === "user" ? userOk : centerOk)
    : page === "group" ? !!group : page === "plan" ? productOk : true;
  const canNext = !stopReason && pageOk;
  const canSubmit = !stopReason && clientOk && !!planKey && !submitting;
  // Con un bloqueo, los botones siguen activos para mostrar el motivo en una ventana de alerta
  const onNext = () => {
    if (stopReason) return setBlockAlertOpen(true);
    setDir(1);
    if (step < 2 && csub < stepPages.length - 1) return setSub(csub + 1);
    setSub(0);
    setStep(step + 1);
    setVisited(v => Math.max(v, step + 1));
  };
  const onBack = () => {
    setDir(-1);
    if (step < 2 && csub > 0) return setSub(csub - 1);
    if (step === 2) { setSub(pages.length - 1); return setStep(1); }
    if (step === 1) { setSub(clientPages.length - 1); return setStep(0); }
    // Desde la primera pantalla, vuelve a "¿Qué quieres hacer?" (para cambiar entre trial y venta)
    setKindChosen(false);
  };
  // Círculos de la cabecera: hacia atrás siempre; hacia delante solo a un paso ya visitado
  // (con Siguiente) y con todo lo obligatorio de los pasos anteriores rellenado
  const canGo = (i: number) => i < step || (i <= visited && (i === 1 ? clientOk : clientOk && productOk));
  const goTo = (i: number) => {
    if (i > step && blockReason) return setBlockAlertOpen(true);
    setDir(i > step ? 1 : -1);
    setSub(0);
    setStep(i);
    setVisited(v => Math.max(v, i));
  };
  // Tipo de plan: al elegirlo se pasa solo a la siguiente pantalla
  const chooseGroup = (g: string) => {
    if (g !== group && plan?.group !== g) { setPlanKey(""); setPlanDiscount(0); }
    setGroup(g);
    setDir(1);
    setTimeout(() => setSub(1), 180);
  };

  // Alta previa del mismo tipo: nota neutra en el paso Confirmar (no se muestra si hay bloqueo)
  const prev = ctx.previous.find(p => p.kind === kind);
  const prevNote = prev && !blockReason
    ? `Ya se generó ${kind === "trial" ? "un trial" : "un link de pago"} para este negocio el ${new Date(prev.created_at).toLocaleDateString("es-ES")}. Si confirmas, se mostrará el mismo resultado.`
    : null;

  // Copiar el link. Dentro del iframe de HubSpot la API moderna del portapapeles está bloqueada
  // (permissions policy), así que se intenta en este orden y nunca se lanza un error:
  // 1) navigator.clipboard  2) selección + execCommand("copy")  3) dejar el texto seleccionado (Ctrl+C)
  const copyLink = async (text?: string | null) => {
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      return setCopied("ok");
    } catch { /* bloqueado en el iframe: se prueba el método clásico */ }
    const input = linkRef.current;
    input?.focus();
    input?.select();
    let ok = false;
    try { ok = document.execCommand("copy"); } catch { ok = false; }
    setCopied(ok ? "ok" : "manual");
  };

  // Estado del cliente: si ya tiene trial, link pendiente o suscripción, se muestra eso y no el formulario
  const cs = ctx.center_state;
  const stateView = !result && ["trial", "pending_link", "paid", "processing", "manual", "unknown"].includes(cs.status);
  // Un envío anterior falló: se ofrece reintentarlo antes de dejar rellenar otro
  const failed = !result && !stateView ? ctx.failed?.[0] : undefined;
  const showWizard = !result && !stateView && !failed;
  const onRetryFailed = async () => {
    if (!failed) return;
    setRetryBusy(true);
    setRetryError(null);
    try {
      const res = await retryAlta(ctx.deal_id, failed.kind, ctx.selected_company_id, ctx.selected_contact_id, viewerEmail);
      setKind(failed.kind);
      setFlash(res);
      setReload(r => r + 1);
    } catch (e: any) {
      if (e.status === 409) onStale();
      else { setRetryError(e.message); setReload(r => r + 1); }
    } finally {
      setRetryBusy(false);
    }
  };
  const onDiscardFailed = async () => {
    if (!failed) return;
    setRetryBusy(true);
    setRetryError(null);
    setDiscardConfirm(false);
    try {
      await discardAlta(ctx.deal_id, failed.kind, ctx.selected_company_id, ctx.selected_contact_id, viewerEmail);
      setKind(failed.kind);
      setStep(0); setSub(0); setDir(1); setKindChosen(false);
      setReload(r => r + 1);
    } catch (e: any) {
      setRetryError(e.message);
    } finally {
      setRetryBusy(false);
    }
  };
  const runAction = async () => {
    if (!action) return;
    setActionBusy(true);
    setActionError(null);
    try {
      if (action === "cancel") await cancelTrial(ctx.deal_id, ctx.selected_company_id, ctx.selected_contact_id, viewerEmail);
      else await annulSale(ctx.deal_id, ctx.selected_company_id, ctx.selected_contact_id, viewerEmail);
      setKind("sale");
      setStep(0); setSub(0); setDir(1);
      setActionDone(action);
      setAction(null);
      setFlash(null);
      setReload(r => r + 1);
    } catch (e: any) {
      if (e.status === 409) onStale();
      else setActionError(e.message);
    } finally {
      setActionBusy(false);
    }
  };

  const onSubmit = async () => {
    setSubmitting(true);
    setSubmitError(null);
    try {
      const extras: AltaExtra[] = kind !== "sale" ? [] : [
        ...(onboarding.on ? [{ key: "onboarding", discount_pct: onboarding.discount || undefined }] : []),
        ...(pack.key ? [{ key: pack.key, discount_pct: pack.discount || undefined }] : []),
        ...(access.qty > 0 ? [{ key: "nup2go_access", quantity: access.qty, discount_pct: access.discount || undefined }] : []),
      ];
      const res = await submitAlta({
        deal_id: ctx.deal_id, company_id: ctx.selected_company_id, contact_id: ctx.selected_contact_id,
        kind, user, center, plan_key: planKey,
        trial_days: kind === "trial" ? trialDays : undefined,
        plan_discount_pct: kind === "sale" && planPct > 0 ? planPct : undefined,
        extras,
        viewer_email: viewerEmail,
        seller_email: kind === "sale" && ctx.seller_picker && seller ? seller : undefined,
      });
      setConfirmOpen(false);
      setFlash(res);
      setStep(0); setSub(0); setDir(1); setKindChosen(false);
      setReload(r => r + 1);
    } catch (e: any) {
      if (e.status === 409) onStale();
      else setSubmitError(e.message);
    } finally {
      setSubmitting(false);
    }
  };

  const provinceName = ctx.provinces.find(p => p.code === center.region)?.name ?? "-";

  return (
    <div className="relative flex h-screen flex-col overflow-hidden bg-background">
      {(loadingCtx || submitting || actionBusy || retryBusy) && (
        <div className="absolute inset-0 z-[80] flex flex-col items-center justify-center gap-3 bg-background/70 backdrop-blur-[1px]">
          <Loader2 className="h-10 w-10 animate-spin text-primary" />
          <p className="text-sm font-medium text-muted-foreground">
            {submitting || retryBusy ? ((retryBusy ? failed?.kind : kind) === "trial" ? "Creando el trial…" : "Generando el link de pago…")
              : actionBusy ? (action === "cancel" ? "Cancelando el trial…" : "Anulando el link…") : "Cargando…"}
          </p>
        </div>
      )}
      <AlertDialog open={blockAlertOpen} onOpenChange={setBlockAlertOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2 text-destructive">
              <AlertTriangle className="h-6 w-6 shrink-0" /> No se puede continuar
            </AlertDialogTitle>
            <AlertDialogDescription className="text-sm text-foreground">{stopReason}</AlertDialogDescription>
          </AlertDialogHeader>
          {blockReason && (
            <HelpLink name={ctx.center_state.contact_name} email={ctx.center_state.contact_email} text="¿Necesitas ayuda?" />
          )}
          <AlertDialogFooter>
            {!blockReason && incompleteReason ? (
              <AlertDialogAction onClick={() => { setDir(-1); setStep(0); setSub(userOk ? 1 : 0); }}>Ir al paso Cliente</AlertDialogAction>
            ) : (
              <AlertDialogAction>Entendido</AlertDialogAction>
            )}
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <AlertDialog open={!!action} onOpenChange={o => !o && !actionBusy && setAction(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{action === "cancel" ? "¿Cancelar el trial?" : "¿Anular el link de pago?"}</AlertDialogTitle>
            <AlertDialogDescription className="text-sm text-foreground">
              {action === "cancel"
                ? "El cliente perderá ya el acceso de prueba. Hazlo solo si va a comprar: después podrás preparar la venta."
                : "El link dejará de funcionar y podrás preparar una venta nueva. Si el cliente ya ha pagado, no se puede anular."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          {actionError && (
            <p className="flex items-start gap-2 text-sm text-destructive"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />{actionError}</p>
          )}
          <AlertDialogFooter>
            <AlertDialogCancel disabled={actionBusy}>No</AlertDialogCancel>
            <Button variant="destructive" disabled={actionBusy} onClick={runAction}>
              {actionBusy && <Loader2 className="h-4 w-4 animate-spin" />}
              {action === "cancel" ? "Sí, cancelar el trial" : "Sí, anular el link"}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <AlertDialog open={discardConfirm} onOpenChange={o => !o && !retryBusy && setDiscardConfirm(false)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>¿Empezar de nuevo?</AlertDialogTitle>
            <AlertDialogDescription className="text-sm text-foreground">
              Se borrará lo que se había seleccionado en el envío anterior ({failed?.kind === "sale" ? "datos del cliente, productos y descuentos" : "datos del cliente, plan y días"}) y tendrás que rellenarlo otra vez.
              <span className="mt-2 block">
                Hazlo solo si {failed?.kind === "sale" ? "la cotización que rellenaste está mal" : "lo que rellenaste está mal"}. Si estaba bien, pulsa
                «Reintentar»; si sigue fallando, inténtalo más tarde: lo seleccionado se mantiene guardado.
              </span>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={retryBusy}>No, volver</AlertDialogCancel>
            <Button variant="destructive" disabled={retryBusy} onClick={onDiscardFailed}>Sí, empezar de nuevo</Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <AlertDialog open={!!actionDone} onOpenChange={o => !o && setActionDone(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2">
              <span className="flex h-7 w-7 items-center justify-center rounded-full bg-green-600/10 text-green-700 dark:text-green-400">
                <Check className="h-4 w-4" />
              </span>
              {actionDone === "cancel" ? "Trial cancelado" : "Link anulado"}
            </AlertDialogTitle>
            <AlertDialogDescription className="text-sm text-foreground">
              {actionDone === "cancel"
                ? "Se ha cancelado el trial del cliente. Ya puedes preparar la venta."
                : "El link de pago ya no funciona. Ya puedes preparar la venta de nuevo."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter><AlertDialogAction>Preparar la venta</AlertDialogAction></AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <AlertDialog open={staleOpen} onOpenChange={setStaleOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2"><RefreshCw className="h-5 w-5" /> El estado del cliente ha cambiado</AlertDialogTitle>
            <AlertDialogDescription className="text-sm text-foreground">
              Ha cambiado mientras tenías el panel abierto (por ejemplo, otra persona ha anulado el link o el cliente ha pagado). Te mostramos el estado actual.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter><AlertDialogAction>Entendido</AlertDialogAction></AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      {/* Confirmación final antes de crear el trial o generar el link */}
      <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <AlertDialogContent className={cn("max-h-[96vh] gap-3 overflow-y-auto", !prev && "sm:max-w-3xl")}>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {prev ? (kind === "trial" ? "¿Ver el trial ya creado?" : "¿Ver el link de pago ya generado?")
                : kind === "trial" ? "¿Crear el trial?" : "¿Generar el link de pago?"}
            </AlertDialogTitle>
          </AlertDialogHeader>
          {/* Venta: la factura completa encima del texto, para revisarla por última vez */}
          {kind === "sale" && !prev && (
            <div className="rounded-lg border p-3">
              <QuoteTable lines={lines} totals={totals} vatRate={vatRate} />
            </div>
          )}
          {/* Trial: el mismo resumen que la venta, a 0 € */}
          {kind === "trial" && !prev && (
            <div className="rounded-lg border p-3">
              <QuoteTable lines={trialLines} totals={{ net: 0, vat: 0, total: 0 }} vatRate={vatRate} />
            </div>
          )}
          <AlertDialogHeader>
            <AlertDialogDescription className="text-sm text-foreground">
              {prev
                ? `Ya ${kind === "trial" ? "se creó un trial" : "se generó un link de pago"} para este negocio el ${new Date(prev.created_at).toLocaleDateString("es-ES")}. No se ${kind === "trial" ? "creará otro" : "generará otro"}: se mostrará el resultado de entonces. Los cambios que hayas hecho ahora (plan, descuento, datos) no se aplicarán.`
                : kind === "trial"
                ? `Se creará el trial y el usuario administrador recibirá el email de bienvenida. No se cobra nada: se cancela solo al terminar. Si hay algo mal, habla con Operaciones; desde el panel solo se puede cancelar para pasar a venta.`
                : `Se generará el link de pago para ${center.name} por ${eur(totals.total)} (IVA incluido) y se enviará al cliente por email para que pague. Si hay algo mal, podrás anularlo desde el panel mientras no haya pagado; después, habrá que corregirlo con administración.`}

            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction onClick={() => onSubmit()}>
              {prev ? "Sí, ver el resultado" : kind === "trial" ? "Sí, crear el trial" : "Sí, generar el link"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      {!ctx.needs_company_choice && ctx.needs_contact_choice && !result && (
        <div className="absolute inset-0 z-[60] flex items-center justify-center bg-black/40 p-4">
          <div className="w-full max-w-lg rounded-xl border bg-card p-6 shadow-lg">
            <h2 className="text-base font-semibold">¿Qué contacto será el usuario administrador?</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              El negocio tiene {ctx.contacts.length} contactos.{ctx.suggested_contact_id ? " Hemos preseleccionado el asociado a la compañía elegida; compruébalo." : ""}
              {" "}Si ninguno es correcto o no estás seguro, corrige las asociaciones en HubSpot antes de continuar.
            </p>
            <div className="mt-4 flex flex-col gap-2">
              {[...ctx.contacts].sort((a, b) => Number(b.of_selected_company) - Number(a.of_selected_company)).map(p => (
                <label key={p.id} className={cn(
                  "flex cursor-pointer items-center justify-between gap-3 rounded-lg border p-3 text-sm",
                  pendingContact === p.id ? "border-primary bg-primary/5 ring-1 ring-primary" : "hover:bg-muted"
                )}>
                  <span className="flex items-center gap-2">
                    <input type="radio" name="contact" checked={pendingContact === p.id} onChange={() => setPendingContact(p.id)} />
                    <span>
                      <span className="font-medium">{p.name}</span>
                      {p.email && <span className="block text-xs text-muted-foreground">{p.email}</span>}
                    </span>
                  </span>
                  {p.of_selected_company && <Badge variant="outline">de esta compañía</Badge>}
                </label>
              ))}
            </div>
            <div className="mt-5 flex justify-end">
              <Button disabled={!pendingContact} onClick={() => setContactId(pendingContact)}>
                Sí, continuar con este contacto
              </Button>
            </div>
          </div>
        </div>
      )}
      {ctx.needs_company_choice && !result && (
        <div className="absolute inset-0 z-[60] flex items-center justify-center bg-black/40 p-4">
          <div className="w-full max-w-lg rounded-xl border bg-card p-6 shadow-lg">
            <h2 className="text-base font-semibold">Este negocio tiene {ctx.companies.length} compañías asociadas</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Elige la compañía del cliente. Si ninguna es correcta o no estás seguro, corrige las asociaciones en HubSpot antes de continuar.
            </p>
            <div className="mt-4 flex flex-col gap-2">
              {ctx.companies.map(co => (
                <label key={co.id} className={cn(
                  "flex cursor-pointer items-center justify-between gap-3 rounded-lg border p-3 text-sm",
                  pendingCompany === co.id ? "border-primary bg-primary/5 ring-1 ring-primary" : "hover:bg-muted"
                )}>
                  <span className="flex items-center gap-2">
                    <input type="radio" name="company" checked={pendingCompany === co.id} onChange={() => setPendingCompany(co.id)} />
                    <span className="font-medium">{co.name}</span>
                  </span>
                  <span className="text-xs text-muted-foreground">{co.nup_center_id ? `Centro ${co.nup_center_id}` : "Sin centro"}</span>
                </label>
              ))}
            </div>
            <div className="mt-5 flex justify-end">
              <Button disabled={!pendingCompany} onClick={() => { setContactId(null); setPendingContact(null); setCompanyId(pendingCompany); }}>
                Sí, continuar con esta compañía
              </Button>
            </div>
          </div>
        </div>
      )}
      {/* Cabecera en una sola fila: logo, pasos, comercial/compañía y Trial/Venta.
          El nombre del negocio va en el título del modal de HubSpot (lo pone la tarjeta). */}
      <header className="border-b border-border/60 bg-background">
        <div className="mx-auto flex h-16 max-w-[1900px] items-center gap-4 px-4 md:px-6 [@media(max-height:600px)]:h-12">
          <Image src="/Icono_NeuronUP-positivo.png" alt="NeuronUP" width={40} height={40}
            className="h-9 w-auto shrink-0 object-contain [@media(max-height:600px)]:h-7" preload />
          {showWizard && kindChosen && (
            <>
              <span className="h-8 w-px shrink-0 bg-border" />
              <div className="shrink-0"><Stepper step={step} canGo={canGo} onGo={goTo} /></div>
            </>
          )}
          <span className="h-8 w-px shrink-0 bg-border" />
          <div className="hidden min-w-0 flex-1 flex-col text-xs leading-5 text-muted-foreground md:flex">
            <span className="truncate">Comercial: <span className="text-foreground">{(kind === "sale" ? sellerEmail : ctx.owner_email) ?? "sin propietario"}</span></span>
            {ctx.selected_company_id && (
              <span className="truncate">Compañía: <span className="text-foreground">{ctx.companies.find(x => x.id === ctx.selected_company_id)?.name}</span></span>
            )}
          </div>
          <div className="ml-auto flex shrink-0 items-center gap-2">
            {/* Superadmin (Michael, Álvaro, Esteban): aviso visible del acceso total */}
            {ctx.seller_picker && (
              <span title="Eres superadmin: puedes actuar sin ser el propietario y elegir el comercial. Las etapas de HubSpot y los bloqueos por datos se aplican igual."
                className="inline-flex cursor-help items-center gap-1.5 whitespace-nowrap rounded-full border border-primary/40 bg-primary/5 px-3 py-1 text-xs font-medium text-primary">
                <ShieldCheck className="h-3.5 w-3.5" /> Acceso total
              </span>
            )}
            {/* Sin selector Trial/Venta aquí: se elige en "¿Qué quieres hacer?", que comprueba si se puede */}
            <SiteHeader />
          </div>
        </div>
      </header>

      <main className="mx-auto flex min-h-0 w-full max-w-[1900px] flex-1 flex-col gap-4 px-4 py-4 md:px-6 [@media(min-height:800px)]:gap-5 [@media(min-height:800px)]:py-6 [@media(max-height:600px)]:gap-2 [@media(max-height:600px)]:py-2">
        {/* Red de seguridad: solo hace scroll si en una pantalla baja no cabe */}
        <div className="min-h-0 flex-1 overflow-y-auto">
          {/* ─── Estado del cliente (ya tiene algo): sin formulario ─── */}
          {stateView && (
            <CenterStateView state={cs} onAction={a => { setActionError(null); setAction(a); }}
              viewerEmail={viewerEmail} ownerEmail={ctx.owner_email} flash={flash} sale={ctx.sale} team={ctx.seller_picker}
              onRetry={() => setReload(r => r + 1)} onCopy={copyLink} copied={copied} linkRef={linkRef} />
          )}

          {/* ─── Envío anterior fallido: reintentar sin rellenar nada ─── */}
          {failed && (
            <RetryView failed={failed} busy={retryBusy} error={retryError} onRetry={onRetryFailed} onDiscard={() => setDiscardConfirm(true)}
              contactName={cs.contact_name} contactEmail={cs.contact_email} />
          )}

          {/* Pantalla inicial: ¿trial o venta? (la pestaña de la cabecera sigue sirviendo para cambiar) */}
          {showWizard && !kindChosen && (
            <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.25 }}
              className="mx-auto flex h-full max-w-3xl flex-col items-center justify-center gap-6 py-2">
              <ShopPage title="¿Qué quieres hacer?" subtitle={ctx.companies.find(x => x.id === ctx.selected_company_id)?.name ?? undefined}>
                {(assocBlockReason ?? ctx.country_error) && (
                  <p className="flex items-center gap-2 text-center text-sm font-medium text-destructive">
                    <AlertTriangle className="h-5 w-5 shrink-0" />{assocBlockReason ?? ctx.country_error}
                  </p>
                )}
                <div className="grid w-full gap-4 sm:grid-cols-2">
                  {(["trial", "sale"] as Kind[]).map(k => {
                    const general = assocBlockReason ?? ctx.country_error;
                    const why = general ?? kindReason(k);
                    return (
                      <div key={k} className="flex flex-col gap-2">
                        <button type="button" disabled={!!why}
                          onClick={() => { if (k !== kind) { setStep(0); setSub(0); setVisited(0); } setKind(k); setDir(1); setKindChosen(true); }}
                          className={cn("flex min-h-36 flex-col items-center justify-center gap-2 rounded-2xl border bg-card px-6 py-6 text-center transition-all duration-200 [@media(max-height:600px)]:min-h-28",
                            why ? "cursor-not-allowed opacity-50" : "hover:-translate-y-0.5 hover:border-primary hover:shadow-md")}>
                          {k === "trial" ? <FlaskConical className="h-8 w-8 text-primary" /> : <Link2 className="h-8 w-8 text-primary" />}
                          <span className="text-xl font-semibold">{k === "trial" ? "Trial" : "Venta"}</span>
                          <span className="text-sm text-muted-foreground">
                            {k === "trial" ? "Prueba gratuita de NeuronUP" : "Link de pago para el cliente"}
                          </span>
                        </button>
                        {why && !general && <p className="px-1 text-center text-xs text-destructive">{why}</p>}
                      </div>
                    );
                  })}
                </div>
              </ShopPage>
            </motion.div>
          )}

          {/* Pasos: entran desde el lado hacia el que se avanza (y al revés al volver) */}
          <AnimatePresence mode="wait" custom={dir} initial={false}>
          {showWizard && kindChosen && (
          <motion.div key={step} custom={dir} variants={slide} initial="enter" animate="center" exit="exit"
            transition={{ duration: 0.25, ease: "easeOut" }} className="h-full">
          {/* ─── Paso 1: Cliente, secuencial: usuario administrador → centro ─── */}
          {step === 0 && (
            <fieldset disabled={!!assocBlockReason} className="flex h-full min-h-0 flex-col disabled:opacity-60">
              <Progress count={clientPages.length} at={csub} />
              <div className="relative min-h-0 flex-1 overflow-hidden">
                <AnimatePresence mode="wait" custom={dir} initial={false}>
                  <motion.div key={`client-${clientPage}`} custom={dir} variants={slide} initial="enter" animate="center" exit="exit"
                    transition={{ duration: 0.22, ease: "easeOut" }}
                    className="mx-auto flex h-full max-w-xl flex-col items-center justify-center gap-6 py-4 [@media(max-height:600px)]:gap-3 [@media(max-height:600px)]:py-1">
                    {clientPage === "user" && (
                      <ShopPage title="Usuario administrador" subtitle="Quien administrará la cuenta. Datos del contacto de HubSpot: revísalos.">
                        <div className="grid w-full gap-3">
                          <Reveal i={0}>
                            <Field label="Email" error={fieldErrors.email}>
                              <input className={inputCls} type="email" value={user.email} onChange={e => setUser({ ...user, email: e.target.value })} />
                            </Field>
                          </Reveal>
                          <div className="grid grid-cols-2 gap-3">
                            <Reveal i={1}>
                              <Field label="Nombre" error={fieldErrors.name}>
                                <input className={inputCls} value={user.name} onChange={e => setUser({ ...user, name: e.target.value })} />
                              </Field>
                            </Reveal>
                            <Reveal i={2}>
                              <Field label="Apellidos" error={fieldErrors.surnames}>
                                <input className={inputCls} value={user.surnames} onChange={e => setUser({ ...user, surnames: e.target.value })} />
                              </Field>
                            </Reveal>
                          </div>
                          <Reveal i={3} className="flex items-center justify-between gap-3">
                            <label className="flex items-center gap-2 text-sm">
                              <Checkbox checked={user.newsletter} onCheckedChange={v => setUser({ ...user, newsletter: v === true })} />
                              Recibir newsletter
                            </label>
                            {ctx.contacts.length > 1 && (
                              <Button type="button" variant="outline" size="sm" onClick={() => setContactId(null)}>Cambiar contacto</Button>
                            )}
                          </Reveal>
                        </div>
                      </ShopPage>
                    )}
                    {clientPage === "center" && (
                      <ShopPage title="Centro" subtitle="Datos de la compañía de HubSpot: revísalos.">
                        <div className="grid w-full gap-3">
                          <Reveal i={0}>
                            <Field label="Centro / empresa" error={fieldErrors.centerName}>
                              <input className={inputCls} value={center.name} onChange={e => setCenter({ ...center, name: e.target.value })} />
                            </Field>
                          </Reveal>
                          <div className="grid grid-cols-2 gap-3">
                            <Reveal i={1}>
                              <Field label={kind === "sale" ? "CIF" : "CIF (opcional)"} error={fieldErrors.cif}>
                                <input className={inputCls} value={center.cif} onChange={e => setCenter({ ...center, cif: e.target.value })} />
                              </Field>
                            </Reveal>
                            <Reveal i={2}>
                              <Field label="Provincia" error={fieldErrors.region}>
                                <select className={inputCls} value={center.region} onChange={e => setCenter({ ...center, region: e.target.value })}>
                                  <option value="">Selecciona…</option>
                                  {ctx.provinces.map(p => <option key={p.code} value={p.code}>{p.name}</option>)}
                                </select>
                              </Field>
                            </Reveal>
                          </div>
                          <Reveal i={3} className="flex items-center justify-between gap-3">
                            <p className="text-xs text-muted-foreground">País: España. La provincia determina el IVA (Canarias, Ceuta y Melilla exentas).</p>
                            {ctx.companies.length > 1 && (
                              <Button type="button" variant="outline" size="sm"
                                onClick={() => { setCompanyId(null); setContactId(null); setPendingCompany(null); setPendingContact(null); setStep(0); setSub(0); }}>
                                Cambiar compañía
                              </Button>
                            )}
                          </Reveal>
                        </div>
                      </ShopPage>
                    )}
                  </motion.div>
                </AnimatePresence>
              </div>
            </fieldset>
          )}

          {/* ─── Paso 2: Producto, como una tienda: una pantalla por elección + carrito lateral ─── */}
          {step === 1 && (
            <div className="grid h-full gap-5 lg:grid-cols-[1fr_20rem] xl:grid-cols-[1fr_22rem]">
              <div className="flex min-h-0 flex-col">
                {/* Progreso dentro del paso Producto */}
                <Progress count={pages.length} at={sub} />
                <div className="relative min-h-0 flex-1 overflow-hidden">
                  <AnimatePresence mode="wait" custom={dir} initial={false}>
                    <motion.div key={`${kind}-${page}`} custom={dir} variants={slide} initial="enter" animate="center" exit="exit"
                      transition={{ duration: 0.22, ease: "easeOut" }}
                      className="mx-auto flex h-full max-w-3xl flex-col items-center justify-center gap-6 py-4 [@media(max-height:600px)]:gap-3 [@media(max-height:600px)]:py-1">
                      {page === "group" && (
                        <ShopPage title="¿Qué tipo de plan necesita el cliente?"
                          subtitle={kind === "trial" ? "El trial no se cobra: se cancela al terminar." : undefined}>
                          <div className="grid w-full gap-3 sm:grid-cols-2">
                            {c.groups.map(g => (
                              <ChoiceCard key={g.key} selected={group === g.key} onClick={() => chooseGroup(g.key)}
                                title={g.name} subtitle={GROUP_HINTS[g.key]} />
                            ))}
                          </div>
                        </ShopPage>
                      )}
                      {page === "plan" && (
                        <ShopPage title="Elige el plan" subtitle={c.groups.find(g => g.key === group)?.name}>
                          <div className="flex w-full flex-wrap justify-center gap-3">
                            {c.plans.filter(p => p.group === group).map(p => (
                              <ChoiceCard key={p.key} selected={planKey === p.key} onClick={() => setPlanKey(p.key)}
                                className="w-52" title={p.name.replace("NeuronUP ", "")}
                                price={kind === "sale" ? `${eurShort(p.amounts.year)} / año` : undefined} />
                            ))}
                          </div>
                          {kind === "sale" && plan && plan.group === group && (
                            <DiscountPills value={planPct} options={plan.discounts} onChange={setPlanDiscount} />
                          )}
                        </ShopPage>
                      )}
                      {page === "onboarding" && onboardingItem && (
                        <ShopPage title="¿Añadimos Onboarding?" subtitle={`Pago único de ${eurShort(onboardingItem.amount ?? 0)}`}>
                          <div className="grid w-full max-w-xl gap-3 sm:grid-cols-2">
                            <ChoiceCard selected={onboarding.on} onClick={() => setOnboarding({ on: true, discount: onboarding.on ? onboarding.discount : 0 })}
                              title="Sí, añadir" price={eurShort(onboardingItem.amount ?? 0)} />
                            <ChoiceCard selected={!onboarding.on} onClick={() => setOnboarding({ on: false, discount: 0 })} title="No, gracias" />
                          </div>
                          {onboarding.on && (
                            <DiscountPills value={onboarding.discount} options={c.discount_options}
                              onChange={d => setOnboarding({ on: true, discount: d })} />
                          )}
                        </ShopPage>
                      )}
                      {page === "pack" && (
                        <ShopPage title="¿Un pack anual de NUP2GO?" subtitle="Tarifa plana según los pacientes únicos al año">
                          <div className="grid w-full gap-2.5 sm:grid-cols-4">
                            <ChoiceCard selected={!pack.key} onClick={() => setPack({ key: "", discount: 0 })} title="Ninguno" compact />
                            {packs.map(p => (
                              <ChoiceCard key={p.key} selected={pack.key === p.key} compact
                                onClick={() => setPack({ key: p.key, discount: pack.key === p.key ? pack.discount : 0 })}
                                title={p.name.replace("NUP2GO ", "")}
                                subtitle={p.detail?.split(" · ")[0]} price={eurShort(p.amount ?? 0)} />
                            ))}
                          </div>
                          {pack.key && (
                            <DiscountPills value={pack.discount} options={c.discount_options} onChange={d => setPack({ ...pack, discount: d })} />
                          )}
                        </ShopPage>
                      )}
                      {page === "access" && accessItem && (
                        <ShopPage title="¿Accesos sueltos de NUP2GO?" subtitle={`${eur(accessItem.unit_amount ?? 0)} por acceso. Déjalo en 0 si no lleva.`}>
                          <QtyInput value={access.qty} max={accessItem.max_quantity ?? 0}
                            onChange={q => setAccess({ qty: q, discount: q > 0 ? access.discount : 0 })} />
                          {access.qty > 0 && (
                            <>
                              <p className="text-sm text-muted-foreground">{access.qty} × {eur(accessItem.unit_amount ?? 0)} = {eur(round2((accessItem.unit_amount ?? 0) * access.qty))}</p>
                              <DiscountPills value={access.discount} options={c.discount_options} onChange={d => setAccess({ ...access, discount: d })} />
                            </>
                          )}
                        </ShopPage>
                      )}
                      {page === "seller" && (() => {
                        const norm = (t: string) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
                        const q = norm(sellerQuery.trim());
                        const found = q ? ctx.owners.filter(o => norm(`${o.name} ${o.email}`).includes(q)) : [];
                        const current = ctx.owners.find(o => o.email === sellerEmail);
                        return (
                          <ShopPage title="¿Quién es el comercial de esta venta?"
                            subtitle="Es quien constará como vendedor (email_vendedor). Por defecto, el propietario del negocio.">
                            <div className="flex w-full max-w-xl flex-col gap-2">
                              <div className="flex items-center justify-between gap-3 rounded-lg border border-primary/40 bg-primary/5 px-4 py-2 text-sm">
                                <span><span className="text-muted-foreground">Seleccionado: </span>
                                  <span className="font-medium">{current?.name ?? sellerEmail}</span>
                                  <span className="text-muted-foreground"> · {sellerEmail}{sellerEmail === ctx.owner_email ? " (propietario)" : ""}</span>
                                </span>
                                {sellerEmail !== ctx.owner_email && (
                                  <button type="button" className="text-xs underline" onClick={() => setSeller("")}>Volver al propietario</button>
                                )}
                              </div>
                              <input className={inputCls} autoFocus placeholder="Busca por nombre o email…" value={sellerQuery}
                                onChange={e => setSellerQuery(e.target.value)} />
                              {q && (
                                <ul className="max-h-40 overflow-y-auto rounded-lg border [@media(max-height:600px)]:max-h-28">
                                  {found.slice(0, 50).map(o => (
                                    <li key={o.email}>
                                      <button type="button" onClick={() => { setSeller(o.email); setSellerQuery(""); }}
                                        className={cn("flex w-full items-center justify-between gap-3 px-4 py-2 text-left text-sm hover:bg-muted",
                                          o.email === sellerEmail && "bg-primary/5")}>
                                        <span className="font-medium">{o.name}</span>
                                        <span className="text-xs text-muted-foreground">{o.email}</span>
                                      </button>
                                    </li>
                                  ))}
                                  {!found.length && <li className="px-4 py-2 text-sm text-muted-foreground">Nadie coincide con "{sellerQuery}".</li>}
                                </ul>
                              )}
                            </div>
                          </ShopPage>
                        );
                      })()}
                      {page === "days" && (
                        <ShopPage title="¿Cuántos días de prueba?" subtitle="Se crea solo el usuario administrador; él da de alta al resto de profesionales.">
                          <div className="flex gap-2">
                            {[7, 14, 30].filter(d => d >= c.trial.min_days && d <= c.trial.max_days).map(d => (
                              <button key={d} type="button" onClick={() => setTrialDays(d)}
                                className={cn("rounded-full border px-5 py-2 text-sm font-medium transition-colors",
                                  trialDays === d ? "border-primary bg-primary text-primary-foreground" : "hover:bg-muted")}>
                                {d} días
                              </button>
                            ))}
                          </div>
                          <QtyInput value={trialDays} min={c.trial.min_days} max={c.trial.max_days} onChange={setTrialDays} suffix="días" />
                        </ShopPage>
                      )}
                    </motion.div>
                  </AnimatePresence>
                </div>
              </div>
              <Cart kind={kind} lines={lines} totals={totals} vatRate={vatRate}
                trialPlan={kind === "trial" ? plan?.name : undefined} trialDays={trialDays} />
            </div>
          )}

          {/* ─── Paso 3: Confirmar ─── */}
          {step === 2 && (
            <div className="grid gap-5 lg:grid-cols-[1fr_1.4fr]">
              <Section title="Datos">
                <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-sm">
                  <dt className="text-muted-foreground">Tipo</dt><dd>{kind === "trial" ? `Trial de ${trialDays} días` : "Venta (link de pago)"}</dd>
                  <dt className="text-muted-foreground">Usuario</dt><dd>{user.name} {user.surnames}</dd>
                  <dt className="text-muted-foreground">Email</dt><dd>{user.email}</dd>
                  <dt className="text-muted-foreground">Centro</dt><dd>{center.name}</dd>
                  <dt className="text-muted-foreground">CIF</dt><dd>{center.cif || "-"}</dd>
                  <dt className="text-muted-foreground">Provincia</dt><dd>{provinceName}</dd>
                  {kind === "sale" && (
                    <>
                      <dt className="text-muted-foreground">Comercial</dt>
                      <dd>
                        {sellerEmail ?? "-"}
                        {/* Superadmin: con muchos usuarios un desplegable no sirve; se cambia en su pantalla (con buscador) */}
                        {ctx.seller_picker && ctx.owners.length > 0 && (
                          <button type="button" className="ml-2 text-xs underline"
                            onClick={() => { setDir(-1); setStep(1); setSub(pages.indexOf("seller")); }}>Cambiar</button>
                        )}
                      </dd>
                    </>
                  )}
                </dl>
              </Section>
              <Section title="Resumen">
                {kind === "sale" ? (
                  <div className="flex flex-col gap-3">
                    <QuoteTable lines={lines} totals={totals} vatRate={vatRate} maxDiscount={c.max_discount_pct} countUp />
                  </div>
                ) : (
                  <QuoteTable lines={trialLines} totals={{ net: 0, vat: 0, total: 0 }} vatRate={vatRate} />
                )}
                {prevNote && (
                  <p className="mt-3 flex items-start gap-2 text-xs text-muted-foreground">
                    <Info className="mt-0.5 h-4 w-4 shrink-0" />{prevNote}
                  </p>
                )}
              </Section>
            </div>
          )}
          </motion.div>
          )}
          </AnimatePresence>
        </div>

        {/* ─── Navegación ─── */}
        {showWizard && kindChosen && (
          <footer className="flex items-center justify-between gap-4 border-t pt-4 [@media(max-height:600px)]:pt-2">
            <Button variant="outline" size="lg" disabled={submitting} onClick={onBack}>
              <ArrowLeft className="h-4 w-4" /> Atrás
            </Button>
            {/* Antes de generar el link: revisar contra la cotización firmada (junto al botón) */}
            {!submitError && !stopReason && step === 2 && kind === "sale" && (
              <p className="flex flex-1 items-center justify-center gap-2 text-center text-sm text-muted-foreground">
                <Info className="h-4 w-4 shrink-0" />
                Revisa que cada línea coincide con la cotización firmada. Si el cliente paga algo equivocado, lo corrige administración.
              </p>
            )}
            {(submitError || stopReason) && (
              <p className="flex flex-1 items-center justify-center gap-3 text-center text-sm font-medium text-destructive">
                <AlertTriangle className="h-6 w-6 shrink-0" />
                <span>{submitError ?? stopReason}</span>
                <AlertTriangle className="h-6 w-6 shrink-0" />
              </p>
            )}
            {step < STEPS.length - 1 ? (
              <Button size="lg" disabled={!stopReason && !canNext} onClick={onNext}>
                Siguiente <ArrowRight className="h-4 w-4" />
              </Button>
            ) : (
              <Button size="lg" disabled={!stopReason && !canSubmit} onClick={() => (stopReason ? setBlockAlertOpen(true) : setConfirmOpen(true))}>
                {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
                {kind === "trial" ? "Crear trial" : "Generar link de pago"}
              </Button>
            )}
          </footer>
        )}
      </main>
    </div>
  );
}
