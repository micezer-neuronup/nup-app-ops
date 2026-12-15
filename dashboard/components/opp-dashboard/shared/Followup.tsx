import { Phone, Mail, CalendarCheck, StickyNote, CheckCircle, Circle, UserCheck } from "lucide-react";
import type { OppAssignment } from "./types";

// ---------- SEGUIMIENTO EN HUBSPOT ----------
// Oportunidades repartidas a CS como tarea de HubSpot (servidor: services/opportunityAssignment.js). El sync diario lee de HubSpot
// el estado de la tarea y las llamadas, correos, reuniones y notas que una persona ha registrado en la empresa desde que se asignó.
// El resultado lo marca el owner de la tarea en la tarjeta de la empresa.

const OUTCOME_LABEL: Record<string, Record<string, string>> = {
  churn: { positive: "Renovará", negative: "No quiere renovar", no_answer: "No contesta" },
  upsell: { positive: "Hay interés", negative: "Sin interés", no_answer: "No contesta" },
};

const TASK_LABEL: Record<string, string> = {
  NOT_STARTED: "sin empezar",
  IN_PROGRESS: "en curso",
  WAITING: "en espera",
  COMPLETED: "completada",
  DEFERRED: "aplazada",
  DELETED: "borrada",
};

const fmt = (d?: string | null) => (d ? new Date(d).toLocaleDateString("es-ES", { day: "2-digit", month: "2-digit" }) : "");

export const outcomeLabel = (a: OppAssignment) => (a.outcome ? OUTCOME_LABEL[a.track]?.[a.outcome] ?? a.outcome : null);

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

// Línea corta para la lista: "2 llamadas · 1 correo · Hay interés" o "Sin contacto aún"
export function followupLine(a?: OppAssignment | null): string | null {
  if (!a) return null;
  const parts = [
    a.calls ? plural(a.calls, "llamada", "llamadas") : null,
    a.emails ? plural(a.emails, "correo", "correos") : null,
    a.meetings ? plural(a.meetings, "reunión", "reuniones") : null,
    a.notes ? plural(a.notes, "nota", "notas") : null,
  ].filter(Boolean);
  const outcome = outcomeLabel(a);
  if (!parts.length && !outcome) return "Sin contacto aún";
  return [...parts, outcome].filter(Boolean).join(" · ");
}

// Bloque del modal: owner, tarea, contactos registrados y resultado
export function Followup({ a }: { a: OppAssignment }) {
  const contacted = a.calls + a.emails + a.meetings + (a.notes ?? 0) > 0;
  const outcome = outcomeLabel(a);
  const counters = [
    { icon: Phone, label: "Llamadas", value: a.calls },
    { icon: Mail, label: "Correos", value: a.emails },
    { icon: CalendarCheck, label: "Reuniones", value: a.meetings },
    { icon: StickyNote, label: "Notas", value: a.notes ?? 0 },
  ];
  return (
    <section className="flex-1 rounded-lg border border-border bg-muted/20 p-4">
      <h3 className="text-sm font-semibold text-foreground mb-3">Seguimiento en HubSpot</h3>
      <div className="flex flex-col gap-2.5 text-sm">
        <div className="flex items-center gap-2 text-foreground">
          <UserCheck className="h-4 w-4 text-foreground/60" aria-hidden />
          <span>
            {a.owner_name || "Sin owner"} · {a.track === "churn" ? "Churn" : "Upsell"} · asignada el {fmt(a.created_at)}
          </span>
        </div>
        <div className="flex items-center gap-2 text-foreground">
          {a.task_status === "COMPLETED" ? (
            <CheckCircle className="h-4 w-4 text-green-600" aria-hidden />
          ) : (
            <Circle className="h-4 w-4 text-foreground/40" aria-hidden />
          )}
          <span>
            Tarea {TASK_LABEL[a.task_status ?? ""] ?? a.task_status ?? "sin crear"}
            {a.task_completed_at ? ` el ${fmt(a.task_completed_at)}` : ""}
          </span>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2" title="Registradas por una persona en la empresa desde que se asignó">
          {counters.map(({ icon: Icon, label, value }) => (
            <div
              key={label}
              className={`rounded-md border px-2.5 py-2 ${value ? "border-[#00a4c2]/40 bg-[#00a4c2]/5" : "border-border"}`}
            >
              <div className="flex items-center gap-1.5 text-xs text-foreground/60">
                <Icon className="h-3.5 w-3.5" aria-hidden />
                {label}
              </div>
              <div className="text-lg font-semibold tabular-nums text-foreground">{value}</div>
            </div>
          ))}
        </div>
        <p className="text-xs text-foreground/60">
          {contacted
            ? `Primer contacto el ${fmt(a.activity_at)}${a.last_activity_at !== a.activity_at ? `, último el ${fmt(a.last_activity_at)}` : ""}.`
            : "Sin llamadas, correos, reuniones ni notas registrados desde la asignación."}
        </p>
        <div className="text-foreground">
          <span className="font-medium">Resultado:</span>{" "}
          {outcome ? `${outcome}${a.outcome_at ? ` (${fmt(a.outcome_at)})` : ""}` : "sin marcar"}
          {a.lead ? " · lead creado" : ""}
        </div>
      </div>
    </section>
  );
}
