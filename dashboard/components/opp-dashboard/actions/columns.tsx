import { Tag } from "../shared/Tag";
import { trendOf, trendSortValue, TrendCell } from "../shared/OpportunityList";
import type { ListColumn } from "../shared/moduleConfig";
import type { Opportunity } from "../shared/types";
import { CASES, caseOf, caseLabel } from "../cases";
import { SOURCE_CONFIGS } from "../sources";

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
