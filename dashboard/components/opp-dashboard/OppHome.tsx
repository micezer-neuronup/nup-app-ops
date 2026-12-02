"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { ResponsiveContainer, AreaChart, Area, Tooltip } from "recharts";
import { ArrowRight, Hourglass, Inbox, Layers, Sparkles, UserCheck, CheckCircle2, Trophy, ArrowUpCircle, type LucideIcon } from "lucide-react";
import { planOf } from "./shared/PlanInfo";
import { parseTrigger } from "./shared/types";
import { isManaged } from "./cases";
import { OPP_MODULES, type OppModule } from "./modules";
import { OppHeader } from "./shared/OppHeader";
import type { ModuleConfig } from "./shared/moduleConfig";
// Configuración de tablero de cada módulo activo (pestañas, producto…): la home cuenta con los mismos filtros
import { MODULE_CONFIGS, productsOf } from "./moduleConfigs";

const SERVER_URL = process.env.NEXT_PUBLIC_SERVER_URL || "";
const DAY_MS = 24 * 60 * 60 * 1000;

interface DailyPoint {
  date: Date;
  count: number;
}

// counts: oportunidades de cada pestaña del módulo (config.tabs), con los mismos filtros que el tablero
interface ModuleStats {
  daily: DailyPoint[];
  total: number;
  counts: Record<string, number>;
  converted: number;
  new7d: number;
  new30d: number;
}

const fmtDay = (d: Date) => d.toLocaleDateString("es", { day: "numeric", month: "short" });

// ---------- HOME COMPACTA (02/12/2026) ----------
// Arriba, el estado general (pendientes, nuevas, con oferta de plan, asignadas, revisadas, convertidas).
// Debajo, los 4 módulos principales (Ampliar plan, Uso alto, Retención, Adopción) en tarjetas iguales, y en una fila pequeña
// los secundarios: Revisar (centros que seguramente pagan pero no están bien registrados) y los que están por llegar.
// Todo visible sin scroll; las explicaciones salen al pasar el ratón. Gestionadas es el botón de la cabecera.
// Se pide todo en una sola llamada (todos los productos) y cada módulo cuenta con los filtros de sus pestañas.

// ---------- GRÁFICO MÍNIMO (Recharts): nuevas por día, últimos 30 días, sin ejes ----------
function ChartTooltip({ active, payload }: { active?: boolean; payload?: any[] }) {
  if (!active || !payload?.length) return null;
  const p = payload[0].payload as { date: Date; count: number };
  return (
    <div className="rounded-md border border-border bg-popover px-2 py-1 text-xs text-popover-foreground shadow-md">
      <span className="font-semibold">{fmtDay(p.date)}</span>
      <span className="text-foreground/70"> · {p.count} {p.count === 1 ? "nueva" : "nuevas"}</span>
    </div>
  );
}

function Sparkline({ daily }: { daily: DailyPoint[] | null }) {
  return (
    <div className="h-12 min-w-0 text-[#0091ad] dark:text-[#00a4c2]" title="Nuevas por día, últimos 30 días">
      {daily && (
        <ResponsiveContainer width="100%" height="100%" minWidth={0}>
          <AreaChart data={daily} margin={{ top: 4, right: 2, left: 2, bottom: 0 }}>
            <Tooltip content={<ChartTooltip />} cursor={{ stroke: "var(--muted-foreground)", strokeWidth: 1, strokeDasharray: "3 3" }} />
            <Area
              type="monotone"
              dataKey="count"
              stroke="currentColor"
              strokeWidth={1.5}
              fill="currentColor"
              fillOpacity={0.1}
              dot={false}
              activeDot={{ r: 3, fill: "currentColor", stroke: "var(--card)", strokeWidth: 1.5 }}
              isAnimationActive={false}
            />
          </AreaChart>
        </ResponsiveContainer>
      )}
    </div>
  );
}

function ModuleIcon({ mod }: { mod: OppModule }) {
  const Icon = mod.icon;
  return mod.image ? (
    <Image src={mod.image} alt="" width={32} height={32} className="w-8 h-8 object-contain shrink-0" />
  ) : (
    <span className={`inline-flex items-center justify-center w-8 h-8 rounded-md border border-border bg-muted/40 shrink-0 ${mod.accent}`}>
      <Icon className="w-4 h-4" />
    </span>
  );
}

const cardFrame = "flex flex-col gap-2.5 p-4 rounded-xl border border-border/60 bg-card shadow-sm min-w-0";

// ---------- MÓDULO ACTIVO: cabecera con el total, cifras por pestaña y nuevas ----------
function ActiveCard({ mod, config, stats }: { mod: OppModule; config: ModuleConfig; stats: ModuleStats | null }) {
  // La pestaña "Todas" es el total: solo se enseñan las demás
  const tabs = config.tabs.filter((t) => t.key !== "all");
  return (
    <Link
      href={mod.href}
      title={mod.description}
      className={`${cardFrame} group hover:border-[#00a4c2]/60 transition-colors`}
    >
      <div className="flex items-center gap-3 min-w-0">
        <ModuleIcon mod={mod} />
        <h2 className="flex-1 min-w-0 text-lg font-semibold text-foreground truncate">{mod.title}</h2>
        <span className="text-2xl font-bold tabular-nums text-foreground">{stats ? stats.total : "—"}</span>
        <ArrowRight className="h-4 w-4 text-foreground/40 group-hover:text-[#00a4c2] transition-colors shrink-0" />
      </div>

      {tabs.length > 1 || config.showConverted ? (
        <ul className="flex flex-wrap gap-1.5">
          {tabs.length > 1 &&
            tabs.map((t) => {
              const Icon = t.icon;
              return (
                <li
                  key={t.key}
                  title={t.hint}
                  className="inline-flex items-center gap-1.5 h-7 px-2 rounded-md border border-border bg-muted/30 text-xs text-foreground/75"
                >
                  <Icon className="h-3.5 w-3.5 text-foreground/50" />
                  {t.label}
                  <span className="font-bold tabular-nums text-foreground">{stats ? stats.counts[t.key] ?? 0 : "—"}</span>
                </li>
              );
            })}
          {config.showConverted && (
            <li
              title="El centro compró un plan con tests después de la oportunidad"
              className="inline-flex items-center gap-1.5 h-7 px-2 rounded-md border border-border bg-muted/30 text-xs text-foreground/75"
            >
              Convertidas
              <span className="font-bold tabular-nums text-foreground">{stats ? stats.converted : "—"}</span>
            </li>
          )}
        </ul>
      ) : (
        <p className="text-xs text-foreground/60 line-clamp-1">{mod.description}</p>
      )}

      <div className="grid grid-cols-[auto_minmax(0,1fr)] items-end gap-3">
        <div className="flex flex-col text-xs text-foreground/60 leading-tight">
          <span title="Creadas en los últimos 7 días">
            <b className="text-sm tabular-nums text-foreground">{stats ? stats.new7d : "—"}</b> en 7 días
          </span>
          <span title="Creadas en los últimos 30 días">
            <b className="text-sm tabular-nums text-foreground">{stats ? stats.new30d : "—"}</b> en 30 días
          </span>
        </div>
        <Sparkline daily={stats ? stats.daily : null} />
      </div>
    </Link>
  );
}

// ---------- MÓDULOS PRÓXIMOS: una línea ----------
function SoonCard({ mod }: { mod: OppModule }) {
  return (
    <div
      title={mod.description}
      className="flex items-center gap-3 px-4 h-14 rounded-xl border border-dashed border-border/70 bg-card/60 opacity-70 min-w-0"
    >
      <ModuleIcon mod={mod} />
      <h2 className="text-base font-semibold text-foreground truncate">{mod.title}</h2>
      <span className="flex-1 min-w-0 truncate text-xs text-foreground/60">{mod.description}</span>
      <span className="inline-flex items-center gap-1 text-xs text-foreground/60 shrink-0">
        <Hourglass className="h-3.5 w-3.5" />
        Próximamente
      </span>
    </div>
  );
}

// ---------- ESTADÍSTICAS DE UN MÓDULO (con todas las oportunidades ya pedidas) ----------
const createdWithin = (o: any, days: number, now: number) =>
  !!o.created_at && now - new Date(o.created_at).getTime() <= days * DAY_MS;

function moduleStats(config: ModuleConfig, all: any[]): ModuleStats {
  const products = config.products ?? [config.product];
  const own = all.filter((o) => products.includes(o.product));
  // Solo las del módulo: un módulo por acción enseña algunos casos de sus productos (las de sus pestañas)
  const data = own.filter((o) => config.tabs.some((t) => t.filter(o)));
  const now = Date.now();
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const daily: DailyPoint[] = Array.from({ length: 30 }, (_, i) => ({
    date: new Date(today.getTime() - (29 - i) * DAY_MS),
    count: 0,
  }));
  for (const o of data) {
    if (!o.created_at) continue;
    const d = new Date(o.created_at);
    d.setHours(0, 0, 0, 0);
    const idx = 29 - Math.round((today.getTime() - d.getTime()) / DAY_MS);
    if (idx >= 0 && idx < 30) daily[idx].count++;
  }
  return {
    daily,
    total: data.length,
    counts: Object.fromEntries(config.tabs.map((t) => [t.key, data.filter(t.filter).length])),
    converted: own.filter((o) => o.status === "converted").length,
    new7d: data.filter((o) => createdWithin(o, 7, now)).length,
    new30d: data.filter((o) => createdWithin(o, 30, now)).length,
  };
}

// ---------- ESTADO GENERAL: pocas cifras de todo el módulo de oportunidades ----------
interface Overview {
  pending: number;
  new7d: number;
  withOffer: number;
  assigned: number;
  reviewed: number;
  converted: number;
}

function overviewOf(all: any[]): Overview {
  const now = Date.now();
  const pending = all.filter((o) => o.status === "pending" && !o.upsell_object);
  return {
    pending: pending.length,
    new7d: all.filter((o) => o.status !== "converted" && createdWithin(o, 7, now)).length,
    withOffer: pending.filter((o) => planOf(parseTrigger(o.trigger_details))?.offer).length,
    assigned: all.filter((o) => !!o.upsell_object).length,
    reviewed: all.filter((o) => o.status === "completed" && !o.upsell_object).length,
    converted: all.filter((o) => o.status === "converted").length,
  };
}

const OVERVIEW: { key: keyof Overview; label: string; icon: LucideIcon; title: string }[] = [
  { key: "pending", label: "Pendientes", icon: Layers, title: "Oportunidades abiertas, sin revisar ni asignar, de todos los módulos" },
  { key: "new7d", label: "Nuevas en 7 días", icon: Sparkles, title: "Detectadas en los últimos 7 días" },
  { key: "withOffer", label: "Con plan a ofrecer", icon: ArrowUpCircle, title: "Pendientes con un plan claro que ofrecer (según su plan, su equipo y su uso)" },
  { key: "assigned", label: "Asignadas", icon: UserCheck, title: "Asignadas a un comercial" },
  { key: "reviewed", label: "Revisadas", icon: CheckCircle2, title: "Revisadas en el tablero sin asignar" },
  { key: "converted", label: "Convertidas", icon: Trophy, title: "Centros que compraron un plan con tests después de la oportunidad (Assessment)" },
];

function OverviewStrip({ data }: { data: Overview | null }) {
  return (
    <section aria-label="Estado general" className="grid grid-cols-3 lg:grid-cols-6 rounded-xl border border-border/60 bg-card shadow-sm divide-x divide-border/60 overflow-hidden">
      {OVERVIEW.map((d) => {
        const Icon = d.icon;
        return (
          <div key={d.key} title={d.title} className="flex flex-col gap-1 px-4 py-3 min-w-0">
            <span className="flex items-center gap-1.5 text-xs font-medium text-foreground/60 truncate">
              <Icon className="h-3.5 w-3.5 shrink-0" />
              {d.label}
            </span>
            <span className="text-2xl font-bold tabular-nums text-foreground leading-none">{data ? data[d.key] : "—"}</span>
          </div>
        );
      })}
    </section>
  );
}

// ---------- MÓDULO SECUNDARIO (Revisar): una línea con su total y sus pestañas ----------
function SecondaryCard({ mod, config, stats }: { mod: OppModule; config: ModuleConfig; stats: ModuleStats | null }) {
  const tabs = config.tabs.filter((t) => t.key !== "all");
  return (
    <Link
      href={mod.href}
      title={mod.description}
      className="group flex items-center gap-3 px-4 h-14 rounded-xl border border-border/60 bg-card shadow-sm hover:border-[#00a4c2]/60 transition-colors min-w-0"
    >
      <ModuleIcon mod={mod} />
      <h2 className="text-base font-semibold text-foreground truncate">{mod.title}</h2>
      <span className="text-lg font-bold tabular-nums text-foreground">{stats ? stats.total : "—"}</span>
      <span className="flex-1 min-w-0 truncate text-xs text-foreground/60">
        {tabs.map((t) => `${t.label} ${stats ? stats.counts[t.key] ?? 0 : "—"}`).join(" · ")}
      </span>
      <ArrowRight className="h-4 w-4 text-foreground/40 group-hover:text-[#00a4c2] transition-colors shrink-0" />
    </Link>
  );
}

// ---------- COMPONENTE PRINCIPAL ----------
// Los 4 módulos principales; el resto (Revisar, próximos) va en la fila pequeña
const MAIN_MODULES = ["upsell", "high_use", "retention", "adoption"];

export function OppHome() {
  const [all, setAll] = useState<any[] | null>(null);

  useEffect(() => {
    const products = [...new Set(Object.values(MODULE_CONFIGS).flatMap((c) => (c ? c.products ?? [c.product] : [])))];
    fetch(`${SERVER_URL}/api/opportunities?product=${encodeURIComponent(products.join(","))}`, {
      headers: { "ngrok-skip-browser-warning": "true" },
    })
      .then((res) => {
        if (!res.ok) throw new Error(`Error ${res.status}: ${res.statusText}`);
        return res.json();
      })
      .then(setAll)
      .catch((error) => console.error("Error fetching opportunities:", error));
  }, []);

  const stats = useMemo(() => {
    if (!all) return {} as Record<string, ModuleStats>;
    return Object.fromEntries(
      Object.entries(MODULE_CONFIGS).flatMap(([key, config]) => (config ? [[key, moduleStats(config, all)]] : []))
    ) as Record<string, ModuleStats>;
  }, [all]);
  const overview = useMemo(() => (all ? overviewOf(all) : null), [all]);

  const main = OPP_MODULES.filter((m) => MAIN_MODULES.includes(m.key));
  const secondary = OPP_MODULES.filter((m) => !MAIN_MODULES.includes(m.key) && m.key !== "managed");
  const managed = OPP_MODULES.find((m) => m.key === "managed");
  const managedTotal = all ? all.filter(isManaged).length : undefined;

  return (
    <div className="flex flex-col min-h-screen bg-background text-foreground">
      <OppHeader
        title="Oportunidades de Upsell"
        right={
          managed && (
            <Link
              href={managed.href}
              title={managed.description}
              className="inline-flex items-center gap-2 h-10 px-3.5 rounded-md border border-border bg-muted/40 text-sm font-semibold text-foreground hover:border-[#00a4c2]/70 hover:text-[#00a4c2] transition-colors"
            >
              <Inbox className="h-4 w-4" />
              {managed.title}
              <span className="tabular-nums">{managedTotal ?? "—"}</span>
            </Link>
          )
        }
      />

      <main className="max-w-[1900px] mx-auto w-full px-4 md:px-6 py-4 flex flex-col gap-3">
        <OverviewStrip data={overview} />

        {/* Módulos principales */}
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
          {main.map((mod) => {
            const config = MODULE_CONFIGS[mod.key];
            return config ? <ActiveCard key={mod.key} mod={mod} config={config} stats={stats[mod.key] ?? null} /> : null;
          })}
        </div>

        {/* Secundarios: Revisar y los que están por llegar */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {secondary.map((mod) => {
            const config = MODULE_CONFIGS[mod.key];
            return mod.status === "active" && config ? (
              <SecondaryCard key={mod.key} mod={mod} config={config} stats={stats[mod.key] ?? null} />
            ) : (
              <SoonCard key={mod.key} mod={mod} />
            );
          })}
        </div>
      </main>
    </div>
  );
}
