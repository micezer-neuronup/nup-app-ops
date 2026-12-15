import { Tag } from "../shared/Tag";
import { trendOf, trendSortValue, TrendCell } from "../shared/OpportunityList";
import type { ListColumn } from "../shared/moduleConfig";
import type { Opportunity } from "../shared/types";
import { CASES, caseOf, caseLabel } from "../cases";
import { SOURCE_CONFIGS } from "../sources";
import { outcomeLabel } from "../shared/Followup";
import { Phone, Mail, CalendarCheck, StickyNote } from "lucide-react";

// ---------- COLUMNAS DE LOS MÓDULOS QUE MEZCLAN PRODUCTOS ----------
// Caso (etiqueta de producto y tipo), score, uso en 60 días con la unidad de su producto, tendencia y fecha de detección.
// detail: la etiqueta lleva también el tipo ("Sesiones · Uso alto"); sin él, solo el producto (el módulo ya dice el tipo).

const fmtDate = (d: string) => new Date(d).toLocaleDateString("es", { day: "numeric", month: "short" });

const metricOf = (o: Opportunity) => SOURCE_CONFIGS[o.product]?.metric;

export function mixedColumns(detail: boolean): ListColumn[] {
  return [
    {
      key: "case",
      label: "Caso",
      width: detail ? "minmax(190px,1fr)" : "130px",
      title: "Producto de origen y tipo de oportunidad",
      render: (o) => {
        const key = caseOf(o);
        return key ? (
          <Tag tone="neutral" icon={CASES[key].icon} label={caseLabel(key, detail)} title={CASES[key].hint} />
        ) : (
          <span className="text-foreground/40">—</span>
        );
      },
      sortValue: (o) => {
        const key = caseOf(o);
        return key ? Object.keys(CASES).indexOf(key) : 99;
      },
    },
    {
      key: "score",
      label: "Score",
      width: "70px",
      title: "Puntuación de 0 a 100 de su producto",
      render: (o) => <span className="text-base font-bold tabular-nums">{o.score ?? 0}</span>,
      sortValue: (o) => o.score || 0,
    },
    {
      key: "tests",
      label: "Uso 60d",
      width: "150px",
      title: "Uso de los últimos 60 días con la métrica de su producto (tests, sesiones finalizadas o actividades)",
      render: (o) => {
        const m = metricOf(o);
        return (
          <span className="tabular-nums">
            {o.total_tests_60d}
            <span className="text-sm text-foreground/55"> {m?.listUnit ?? m?.many ?? ""}</span>
          </span>
        );
      },
      sortValue: (o) => o.total_tests_60d || 0,
    },
    {
      key: "trend",
      label: "Tendencia",
      width: "110px",
      title: "Últimos 30 días frente a los 30 anteriores",
      render: (o) => <TrendCell trend={trendOf(o, metricOf(o)?.prefix)} />,
      sortValue: (o) => trendSortValue(trendOf(o, metricOf(o)?.prefix)),
    },
    {
      key: "created",
      label: "Detectada",
      width: "96px",
      render: (o) => <span className="tabular-nums text-foreground/70">{o.created_at ? fmtDate(o.created_at) : "—"}</span>,
      sortValue: (o) => new Date(o.created_at).getTime() || 0,
    },
  ];
}

// Gestionadas: seguimiento de las repartidas a CS (resultado marcado en la tarjeta y llamadas, correos, reuniones y notas registrados en
// HubSpot desde la asignación). Las asignadas a mano y las revisadas no tienen.
export const followupColumn: ListColumn = {
  key: "followup",
  label: "Seguimiento",
  width: "minmax(170px,1fr)",
  title: "Resultado marcado por CS en HubSpot y contactos registrados desde la asignación",
  render: (o) => {
    const a = o.assignment;
    if (!a) return <span className="text-foreground/40">—</span>;
    const counters = [
      { icon: Phone, n: a.calls, label: "llamadas" },
      { icon: Mail, n: a.emails, label: "correos" },
      { icon: CalendarCheck, n: a.meetings, label: "reuniones" },
      { icon: StickyNote, n: a.notes ?? 0, label: "notas" },
    ];
    return (
      <div className="min-w-0">
        <p className="text-sm font-medium text-foreground truncate">{outcomeLabel(a) ?? "Sin resultado"}</p>
        <p className="flex items-center gap-2.5 text-xs text-foreground/55 tabular-nums">
          {counters.map(({ icon: Icon, n, label }) => (
            <span key={label} className={`inline-flex items-center gap-1 ${n ? "text-foreground" : ""}`} title={`${n} ${label}`}>
              <Icon className="h-3 w-3" aria-hidden />
              {n}
            </span>
          ))}
        </p>
      </div>
    );
  },
  sortValue: (o) => (o.assignment ? o.assignment.calls + o.assignment.emails + o.assignment.meetings + (o.assignment.notes ?? 0) : -1),
};
