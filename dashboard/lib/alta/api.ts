// ─── Cliente del backend de altas (link_pago, Python) ──────
export const ALTA_URL = process.env.NEXT_PUBLIC_LINK_PAGO_URL || 'http://localhost:5001';

export type Kind = 'trial' | 'sale';
export type Interval = 'month' | 'year';

export interface Plan { key: string; name: string; group: string; amounts: Record<Interval, number>; discounts: number[] }

export interface Extra {
  key: string;
  group: string;
  name: string;
  detail: string | null;
  amount: number | null;        // precio de la línea (Onboarding, packs)
  unit_amount: number | null;   // precio por unidad (accesos sueltos)
  max_quantity: number | null;
  fixed_quantity: boolean;      // packs: la cantidad la fija el catálogo
}

export interface Catalog {
  currency: string;
  intervals: Record<Kind, Interval[]>;
  groups: { key: string; name: string }[];
  plans: Plan[];
  extras: { groups: { key: string; name: string }[]; items: Extra[] };
  discount_options: number[];
  max_discount_pct: number;
  vat: { rate: number; exempt_rate: number; exempt_regions: string[] };
  trial: { min_days: number; max_days: number; default_days: number };
}

export interface CenterSubscription {
  id: string | null;
  state: string;  // trial | paid | processing; en manuales, el estado de la BD (active, canceled…)
  source: string;
  products: string[];
  start: string | null;
  end: string | null;
  // Última factura de Stripe (suscripciones de pago), en formato factura
  invoice?: { lines: SummaryLine[]; vat_rate: number; net: number; vat: number; total: number;
    number: string | null; status: string | null; date: string | null;
    paid_at?: string | null; due_date?: string | null; amount_paid?: number; amount_remaining?: number;
    period_start?: string | null; period_end?: string | null } | null;
}

export interface SummaryLine { name: string; base: number; discount_pct: number; net: number; vat: number; total: number }

// Qué tiene ya el cliente al abrir el panel (lo decide el backend con Stripe, la BD de Michael y el registro)
export interface CenterState {
  status: 'none' | 'no_subscription' | 'previous' | 'trial' | 'pending_link' | 'paid' | 'processing' | 'manual' | 'unknown';
  center_id: string | null;
  contact_email: string;
  contact_name: string;
  subscriptions: CenterSubscription[];
  simulated?: boolean;
  link?: {
    url: string | null;
    created_at: string;
    seller_email: string | null;
    summary: { lines: SummaryLine[]; vat_rate: number; net: number; vat: number; total: number };
  };
}

// Envío que falló (App o Stripe no respondieron): se puede reintentar con los mismos datos
export interface FailedAlta {
  kind: Kind;
  at: string;
  error: string;
  seller_email: string | null;
  plan_name: string | null;
  trial_days: number | null;
  center_name: string | null;
  user_email: string | null;
  summary: { lines: SummaryLine[]; vat_rate: number; net: number; vat: number; total: number } | null;
}

export interface DealContext {
  deal_id: string;
  deal_name: string | null;
  owner_email: string | null;
  existing_center_id: string | null;
  has_company: boolean;
  companies: { id: string; name: string; nup_center_id: string | null }[];
  contacts: { id: string; email: string; name: string; of_selected_company: boolean }[];
  selected_company_id: string | null;
  selected_contact_id: string | null;
  suggested_contact_id: string | null;
  needs_company_choice: boolean;
  needs_contact_choice: boolean;
  previous: { kind: Kind; created_at: string }[];
  center_state: CenterState;
  failed: FailedAlta[];
  // Equipo de pruebas (Michael, Álvaro, Esteban): puede elegir el comercial entre los usuarios de HubSpot
  seller_picker: boolean;
  owners: { email: string; name: string }[];
  has_contact: boolean;
  trial: { allowed: boolean; stage_label: string | null; trial_stage: string };
  sale: { allowed: boolean; stage_label: string | null; required_stage: string };
  user: { email: string; name: string; surnames: string; newsletter: boolean };
  center: { name: string; cif: string; region: string };
  field_hints: Record<string, string>;
  country_error: string | null;
  catalog: Catalog;
  provinces: { code: string; name: string }[];
}

export interface AltaExtra { key: string; quantity?: number; discount_pct?: number }

export interface AltaRequest {
  deal_id: string;
  company_id?: string | null;
  contact_id?: string | null;
  kind: Kind;
  user: DealContext['user'];
  center: DealContext['center'];
  plan_key: string;
  trial_days?: number;
  plan_discount_pct?: number;
  extras: AltaExtra[];
  viewer_email?: string | null;
  seller_email?: string | null;
}

export interface AltaResponse {
  kind: Kind;
  mock: boolean;
  duplicate?: boolean;
  deal_stage: string | null;
  result: {
    centerId?: string;
    userId?: string;
    stripeCustomerId?: string;
    stripeSubscriptionId?: string;
    paymentUrl?: string;
  };
  warnings: string[];
}

const HEADERS = { 'Content-Type': 'application/json', 'ngrok-skip-browser-warning': 'true' };

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const r = await fetch(`${ALTA_URL}${path}`, { ...init, headers: HEADERS });
  const data = await r.json().catch(() => null);
  if (!r.ok) {
    // FastAPI: {detail: "..."} o {detail: [{msg, loc}]} en errores de validación
    const d = data?.detail;
    const msg = Array.isArray(d) ? d.map((e: any) => `${e.loc?.slice(1).join('.')}: ${e.msg}`).join(' · ') : d;
    // status: 409 = el estado del cliente ha cambiado (el panel recarga y avisa)
    throw Object.assign(new Error(msg || `Error ${r.status}`), { status: r.status });
  }
  return data as T;
}

export const fetchDealContext = (dealId: string, companyId?: string | null, contactId?: string | null, viewerEmail?: string | null) => {
  const q = new URLSearchParams({ deal_id: dealId });
  if (viewerEmail) q.set("viewer_email", viewerEmail);
  if (companyId) q.set("company_id", companyId);
  if (contactId) q.set("contact_id", contactId);
  // Tamaño real del modal de HubSpot (se registra en el backend para ajustar el diseño)
  if (typeof window !== "undefined") { q.set("vw", String(window.innerWidth)); q.set("vh", String(window.innerHeight)); }
  return request<DealContext>(`/api/deal-context?${q}`);
};

export const submitAlta = (body: AltaRequest) =>
  request<AltaResponse>('/api/alta', { method: 'POST', body: JSON.stringify(body) });

export const cancelTrial = (dealId: string, companyId: string | null, contactId: string | null, viewerEmail: string | null) =>
  request<{ ok: boolean; mock: boolean }>('/api/trial/cancel', {
    method: 'POST', body: JSON.stringify({ deal_id: dealId, company_id: companyId, contact_id: contactId, viewer_email: viewerEmail }),
  });

export const annulSale = (dealId: string, companyId: string | null, contactId: string | null, viewerEmail: string | null) =>
  request<{ ok: boolean; mock: boolean; warnings: string[] }>('/api/sale/annul', {
    method: 'POST', body: JSON.stringify({ deal_id: dealId, company_id: companyId, contact_id: contactId, viewer_email: viewerEmail }),
  });

export const retryAlta = (dealId: string, kind: Kind, companyId: string | null, contactId: string | null, viewerEmail: string | null) =>
  request<AltaResponse>('/api/alta/retry', {
    method: 'POST', body: JSON.stringify({ deal_id: dealId, kind, company_id: companyId, contact_id: contactId, viewer_email: viewerEmail }),
  });

export const discardAlta = (dealId: string, kind: Kind, companyId: string | null, contactId: string | null, viewerEmail: string | null) =>
  request<{ ok: boolean }>('/api/alta/discard', {
    method: 'POST', body: JSON.stringify({ deal_id: dealId, kind, company_id: companyId, contact_id: contactId, viewer_email: viewerEmail }),
  });
