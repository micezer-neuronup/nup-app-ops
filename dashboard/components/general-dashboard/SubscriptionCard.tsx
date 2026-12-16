// ────── Client Component ───────────────────────────────────────────────────────────────────────────────────────────────────────────────
// ─── Directive use client is necessary as we use Next.js AppRouter (app folder).
// ─── This means all components are Server Components but they cant use React Hooks.
// ─── The directive allows to send the js to the browser to be interactive.
// ───────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
"use client";

import { useState } from "react";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { 
  Calendar, 
  CreditCard, 
  CheckCircle2, 
  ShieldCheck, 
  AlertCircle, 
  Users, 
  Globe, 
  Package, 
  CreditCard as CreditCardIcon,
  Info,
  RotateCcw,
  Zap,
  Receipt
} from "lucide-react";
import { BillingSection } from "./BillingSection";
import { featureLabel, formatShortDate, stateLabel, toneClasses, LIVE_STATES } from "./labels";


// ────── Format Date ────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
// ─── Format Date function turns the database date to the js date format.
// ───────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
const formatDate = (dateStr: string | null) => {
  if (!dateStr) return "—";
  const date = new Date(dateStr);
  return date.toLocaleDateString("es", { day: "numeric", month: "long", year: "numeric" });
};


// ────── Currency Symbols ───────────────────────────────────────────────────────────────────────────────────────────────────────────────
// ─── Mapping of currencies to their symbol.
// ───────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
const currencySymbols: Record<string, string> = {
  eur: "€",
  usd: "$",
  gbp: "£",
  brl: "R$",
  mxn: "$",
  aud: "$",
  inr: "₹",
};


// ────── SubscriptionCard ───────────────────────────────────────────────────────────────────────────────────────────────────────────────
// ─── SubscriptionCard recieves subscriptionData, currency, segment, allSubscriptionDays, nup2goBalance and onOpenModal.
// ─── SubscriptionCard function has a isFlipped state.
// ─── The return statement renders the front card with the analytics.
// ─── If the isFlipped constant is set to True, the cards flips to the dictionary. 
// ─── 
// ───────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
export function SubscriptionCard({
  subscriptionData,
  billing,
  currency,
  segment,
  allSubscriptionDays,
  nup2goBalance,
  onOpenModal,
}: {
  subscriptionData: any;
  billing?: any;
  currency: string;
  segment: string;
  allSubscriptionDays: number;
  nup2goBalance?: number;
  onOpenModal?: () => void;
}) {

  const [isFlipped, setIsFlipped] = useState(false);

  const status = subscriptionData?.current_state || "—";
  const isForever = subscriptionData?.is_forever;
  const source = subscriptionData?.source?.toLowerCase() || "";
  const features: string[] = subscriptionData?.features || [];
  const items = subscriptionData?.items || [];

  let productItems = [...items];
  const hasNup2go = productItems.some((item: any) => item.product_name === "NUP2GO");
  // ── NUP2GO only when the centre really uses it (credits): a "0 créditos" row for every centre was noise
  if (!hasNup2go && nup2goBalance !== undefined && Number(nup2goBalance) > 0) {
    productItems.push({
      product_name: "NUP2GO",
      billing_interval: "month",
      unit_price: 0,
      quantity: 1,
    });
  }

  const isActive = LIVE_STATES.includes(String(status).toLowerCase());
  const statusInfo = stateLabel(subscriptionData?.current_state);
  const StatusIcon = isActive ? CheckCircle2 : AlertCircle;

  let rawEndDate = null;
  if (items.length > 0) {
    const endDates = items
      .map((item: any) => item.current_period_end)
      .filter((date: any) => date != null)
      .map((date: any) => new Date(date).getTime());

    if (endDates.length > 0) {
      rawEndDate = new Date(Math.max(...endDates));
    }
  }

  let endDateDisplay = "—";
  
  // ── Manual subscriptions: their period end is not reliable; the invoices say until when the plan is paid
  const paidUntil = billing?.paid_until_platform;
  if (source === "backend" && paidUntil) {
    endDateDisplay = `Pagado hasta ${formatShortDate(paidUntil)}`;
  } else if (isForever) {
    if (source === "backend") {
      endDateDisplay = "Renovación Manual";
    } else {
      endDateDisplay = "Renovación Automática"; 
    }
  } else if (rawEndDate) {
    endDateDisplay = formatDate(rawEndDate.toISOString());
  }

  const currencyKey = currency?.toLowerCase();
  const currencySymbol = currencySymbols[currencyKey] || "";
  const currencyDisplay = currency && currency !== "—"
    ? `${currencySymbol} (${currency.toUpperCase()})`
    : "—";

  const productList = productItems.map((item: any) => {
    if (item.product_name === "NUP2GO") {
      return { 
        name: "NUP2GO", 
        value: nup2goBalance !== undefined ? `${nup2goBalance} créditos` : "—" 
      };
    }

    const price = item.unit_price != null ? item.unit_price : 0;
    const interval = item.billing_interval === "month" ? "mes" : item.billing_interval === "year" ? "año" : item.billing_interval;
    const intervalDisplay = interval ? `/${interval}` : "";
    const quantityDisplay = item.quantity && item.quantity > 1 ? ` (x${item.quantity})` : "";

    return {
      name: item.product_name || "Producto Desconocido",
      value: `${price} ${currencySymbol}${intervalDisplay}${quantityDisplay}`,
    };
  });

  return (
    <div className="relative h-[500px] w-full [perspective:1000px] group">
      <div 
        className={`w-full h-full transition-all duration-500 [transform-style:preserve-3d] ${isFlipped ? '[transform:rotateY(180deg)]' : ''}`}
      >
        
        <Card className="absolute inset-0 [backface-visibility:hidden] flex flex-col overflow-hidden transition-all duration-300 hover:shadow-lg hover:bg-accent/30">
          <CardHeader className="pb-2 flex flex-row items-start justify-between shrink-0">
            <div>
              <CardDescription className="flex items-center gap-1 text-xs uppercase tracking-wider">
                <CreditCard className="h-3 w-3" /> Suscripción
              </CardDescription>
              <CardTitle className="text-xl font-semibold mt-1 flex items-center gap-2">
                <span className={`inline-flex items-center text-xs font-semibold px-2 py-0.5 rounded-full ${toneClasses[statusInfo.tone]}`}>
                  <StatusIcon className="h-3 w-3 mr-1" /> {statusInfo.label}
                </span>
              </CardTitle>
            </div>
            <div className="flex items-center gap-2">
              <Button variant="outline" size="sm" onClick={onOpenModal}>
                Gestionar
              </Button>
              <Button 
                variant="ghost" 
                size="icon" 
                className="h-8 w-8 rounded-full text-muted-foreground hover:text-primary hover:bg-primary/10" 
                onClick={() => setIsFlipped(true)}
                title="Ver explicación"
              >
                <Info className="h-4 w-4" />
              </Button>
            </div>
          </CardHeader>
          
          <CardContent className="flex-1 overflow-y-auto px-6 space-y-4 pb-4 min-h-0 pt-2 text-sm">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1">
                <p className="text-xs text-muted-foreground flex items-center gap-1">
                  <Calendar className="h-3 w-3" /> Fin del ciclo
                </p>
                <p className="text-sm font-medium">{endDateDisplay}</p>
              </div>
              <div className="space-y-1">
                <p className="text-xs text-muted-foreground flex items-center gap-1">
                  <Users className="h-3 w-3" /> Segmento
                </p>
                <p className="text-sm font-medium">{segment}</p>
              </div>
              <div className="space-y-1">
                <p className="text-xs text-muted-foreground flex items-center gap-1">
                  <Calendar className="h-3 w-3" /> Días suscrito
                </p>
                <p className="text-sm font-medium">{allSubscriptionDays > 0 ? `${allSubscriptionDays} días` : "—"}</p>
              </div>
              <div className="space-y-1">
                <p className="text-xs text-muted-foreground flex items-center gap-1">
                  <Globe className="h-3 w-3" /> Moneda
                </p>
                <p className="text-sm font-medium">{currencyDisplay}</p>
              </div>
            </div>

            <BillingSection billing={billing} source={source} compact />

            {productList.length > 0 && (
              <div className="space-y-2 pt-4 border-t">
                <p className="text-xs text-muted-foreground flex items-center gap-1">
                  <Package className="h-3 w-3" /> Productos de la suscripción
                </p>
                <div className="space-y-1">
                  {productList.map((product, idx) => (
                    <div key={idx} className="flex items-center justify-between text-sm">
                      <div className="flex items-center gap-2">
                        <CreditCardIcon className="h-3 w-3 text-muted-foreground" />
                        <span className="font-medium">{product.name}</span>
                      </div>
                      <span className="font-semibold text-muted-foreground">{product.value}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="space-y-2 pt-4 border-t">
              <p className="text-xs text-muted-foreground">Módulos habilitados:</p>
              <div className="flex flex-wrap gap-2 pb-2">
                {features.length > 0 ? (
                  features.map((featureKey: string, idx: number) => (
                    <Badge key={idx} variant="secondary" title={featureKey} className="font-normal bg-blue-100 text-blue-800 dark:bg-blue-900/30 dark:text-blue-300">
                      <ShieldCheck className="h-3 w-3 mr-1" />
                      {featureLabel(featureKey)}
                    </Badge>
                  ))
                ) : (
                  <span className="text-sm text-muted-foreground">Ningún módulo extra detectado.</span>
                )}
              </div>
            </div>
          </CardContent>
        </Card>

        <Card className="absolute inset-0 [backface-visibility:hidden] [transform:rotateY(180deg)] flex flex-col overflow-hidden bg-accent/20 border-primary/20 shadow-lg">
          <CardHeader className="pb-2 border-b bg-background/50 shrink-0">
            <div className="flex justify-between items-center">
              <CardTitle className="text-sm font-semibold flex items-center gap-2">
                <Info className="h-4 w-4 text-primary" /> Detalles de Suscripción
              </CardTitle>
              <Button 
                variant="ghost" 
                size="icon" 
                className="h-7 w-7 rounded-full text-muted-foreground hover:text-primary hover:bg-primary/10" 
                onClick={() => setIsFlipped(false)}
                title="Volver a los datos"
              >
                <RotateCcw className="h-4 w-4" />
              </Button>
            </div>
          </CardHeader>
          <CardContent className="flex-1 overflow-y-auto px-4 pb-4 pt-4 space-y-4 text-sm">
            <div>
              <p className="font-semibold flex items-center gap-1"><Calendar className="h-3 w-3"/> Fin del ciclo</p>
              <p className="text-muted-foreground text-xs mt-1">
                Stripe: la fecha en la que se emitirá la próxima factura o caducará el periodo de prueba. Manuales: hasta cuándo está pagado el plan según las facturas de Zoho.
              </p>
            </div>
            
            <div>
              <p className="font-semibold flex items-center gap-1"><Receipt className="h-3 w-3"/> Facturación (Zoho)</p>
              <p className="text-muted-foreground text-xs mt-1">
                Facturas de Zoho del centro (sin las anuladas ni las abonadas por completo), importes en euros sin IVA. <span className="font-medium text-foreground">Plan pagado hasta</span> es el último periodo de servicio de un plan de NeuronUP; <span className="font-medium text-foreground">Renovación pendiente</span> = caducó hace 30 días o menos; <span className="font-medium text-foreground">Plan caducado</span> = hace más. Los centros de Stripe normalmente no tienen facturas en Zoho.
              </p>
            </div>

            <div>
              <p className="font-semibold flex items-center gap-1"><Calendar className="h-3 w-3"/> Días suscrito</p>
              <p className="text-muted-foreground text-xs mt-1">
                Total de días históricos que el centro ha estado activo. Es un buen indicador de fidelidad (LTV).
              </p>
            </div>

            <div>
              <p className="font-semibold flex items-center gap-1"><Package className="h-3 w-3"/> Productos vs Módulos</p>
              <p className="text-muted-foreground text-xs mt-1">
                Los <span className="font-medium text-foreground">Productos</span> son los items de facturación de Stripe. Los <span className="font-medium text-foreground">Módulos</span> son simplemente lo que internamente conocemos como <strong>Features</strong> (lo que desbloquea el producto).
              </p>
            </div>

            <div className="bg-primary/10 p-2 rounded border border-primary/20 mt-2">
              <p className="text-xs text-primary font-medium flex items-center gap-1"><Zap className="h-3 w-3"/> Gestión</p>
              <p className="text-xs text-muted-foreground mt-1">
                "Gestionar" abre todas las suscripciones del centro (la actual y las anteriores) con sus productos, módulos, la facturación de Zoho y NUP2GO. Por ahora es de solo consulta.
              </p>
            </div>
          </CardContent>
        </Card>

      </div>
    </div>
  );
}