// components/Dashboards/CenterInfoCard.tsx
"use client";

import { useState } from "react";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
} from "@/components/ui/card";
import {
  Building2,
  Mail,
  FileText,
  MapPin,
  Stethoscope,
  Users,
  Briefcase,
  Copy,
  Check,
  Globe,
  Activity,
} from "lucide-react";
import * as Tooltip from "@radix-ui/react-tooltip";

interface CenterInfoCardProps {
  centerId?: string | number;
  email?: string;
  cif?: string;
  region?: string;
  specialty?: string;
  numPatients?: string | number;
  numEmployees?: string | number;
  market?: string | number;
  healthScore?: number | string;
}

const specialtyLabels: Record<string, string> = {
  brain_injury: "Daño Cerebral",
  brain_damage: "Daño Cerebral",
  multiple_sclerosis: "Esclerosis Múltiple",
  cancer: "Cáncer",
  down: "Síndrome de Down",
  cerebral_palsy: "Parálisis Cerebral",
  intellectual_disability: "Discapacidad Intelectual",
  tea: "TEA",
  tdah: "TDAH",
  neurodevelopmental_disorders: "Trastornos del Neurodesarrollo",
  mental_illness: "Enfermedad Mental",
  normal_aging: "Envejecimiento Normal",
  alzheimer: "Alzheimer",
};

const MetricRow = ({ icon: Icon, label, value, copyField, color }: any) => {
  const displayValue = value === undefined || value === null || value === "" ? "—" : value;
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    if (!displayValue || displayValue === "—") return;
    try {
      await navigator.clipboard.writeText(String(displayValue));
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      const textarea = document.createElement("textarea");
      textarea.value = String(displayValue);
      textarea.style.position = "fixed";
      textarea.style.opacity = "0";
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand("copy");
      document.body.removeChild(textarea);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  const valueClassName = color ? `text-sm font-semibold ${color}` : "text-sm font-semibold";

  return (
    <div className="flex items-center justify-between py-2 border-b last:border-0 px-2 -mx-2 rounded-md transition-colors hover:bg-secondary/50">
      <div className="flex items-center gap-2 min-w-0 flex-1">
        <Icon className="h-4 w-4 text-muted-foreground shrink-0" />
        <span className="text-sm font-medium text-muted-foreground shrink-0">{label}</span>
      </div>
      <div className="flex items-center gap-2 max-w-[65%] justify-end">
        <span className={valueClassName}>{displayValue}</span>
        {copyField && displayValue !== "—" && (
          <button
            onClick={handleCopy}
            className="relative flex h-7 w-7 shrink-0 items-center justify-center rounded-md hover:bg-secondary border transition-all duration-200 hover:scale-105"
            title="Copiar al portapapeles"
          >
            {copied ? (
              <Check className="h-3.5 w-3.5 text-emerald-500" />
            ) : (
              <Copy className="h-3.5 w-3.5 text-muted-foreground/60" />
            )}
            {copied && (
              <span className="absolute -top-8 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-md bg-foreground px-2 py-1 text-[10px] font-medium text-background shadow-md z-50">
                ¡Copiado!
              </span>
            )}
          </button>
        )}
      </div>
    </div>
  );
};

export function CenterInfoCard({
  centerId,
  email,
  cif,
  region,
  specialty,
  numPatients,
  numEmployees,
  market,
  healthScore,
}: CenterInfoCardProps) {
  // ── Unknown values are shown with a capital letter (e.g. a new specialty not in specialtyLabels yet)
  const specialtyKey = specialty?.trim().toLowerCase();
  const formattedSpecialty = specialtyKey && specialtyLabels[specialtyKey]
    ? specialtyLabels[specialtyKey]
    : specialty ? specialty.trim().charAt(0).toUpperCase() + specialty.trim().slice(1).replace(/_/g, " ")
    : specialty;


   // Función para el color del badge de Health Score
  // ── Health score = percentil dentro de su tipo (anual / mensual): % de centros de su tipo con más riesgo (HEALTH_SCORE.md).
  // ── Vacío en los trials y en los centros sin suscripción de pago viva.
  const score = healthScore === undefined || healthScore === null || healthScore === "" ? NaN : Number(healthScore);
  const hasScore = Number.isFinite(score);
  const getHealthBadgeColor = (value: number) => {
    if (!hasScore) return "bg-secondary text-muted-foreground border-border";
    if (value >= 50) return "bg-emerald-100 text-emerald-800 border-emerald-200";
    if (value >= 20) return "bg-amber-100 text-amber-800 border-amber-200";
    return "bg-rose-100 text-rose-800 border-rose-200";
  };

  return (
    <Card className="group overflow-hidden transition-all duration-300 hover:shadow-lg hover:-translate-y-1 hover:bg-accent/30 h-[500px] flex flex-col">
      <CardHeader className="pb-2">
        <CardDescription className="flex items-center gap-1 text-xs uppercase tracking-wider">
          <Building2 className="h-3 w-3" /> Información del Centro
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-1">
        <MetricRow icon={Building2} label="ID Centro" value={centerId} copyField={true} />
        <MetricRow icon={Mail} label="Email" value={email} copyField={true} />
        <MetricRow icon={FileText} label="CIF" value={cif} copyField={true} />
        <MetricRow icon={MapPin} label="Región" value={region} />
        <MetricRow icon={Stethoscope} label="Especialidad" value={formattedSpecialty} />
        <MetricRow icon={Users} label="Pacientes" value={numPatients} />
        <MetricRow icon={Briefcase} label="Empleados" value={numEmployees} />
        <MetricRow icon={Globe} label="Mercado" value={market} />

        {/* ── Health Score (el riesgo de churn se quitó el 15/12/2026: su fórmula marcaba como riesgo bajo a los centros que más se pierden) */}
<div className="flex items-center justify-between py-2 border-b last:border-0 px-2 -mx-2 rounded-md transition-colors hover:bg-secondary/50">
  <div className="flex items-center gap-2">
    <Activity className="h-4 w-4 text-muted-foreground shrink-0" />
    <span className="text-sm font-medium text-muted-foreground shrink-0">Health Score</span>
  </div>
  <Tooltip.Provider delayDuration={150}>
    <Tooltip.Root>
      <Tooltip.Trigger asChild>
        <span className={`cursor-help text-sm font-semibold px-2.5 py-0.5 rounded-full ${getHealthBadgeColor(score)}`}>
          {hasScore ? `${score} / 100` : "—"}
        </span>
      </Tooltip.Trigger>
      <Tooltip.Portal>
        <Tooltip.Content
          side="top"
          align="end"
          sideOffset={6}
          className="z-50 max-w-[260px] rounded-md border bg-popover px-3 py-2 text-xs leading-relaxed text-popover-foreground shadow-md"
        >
          {hasScore ? (
            <>
              <p className="font-semibold mb-1">Percentil dentro de su tipo de cliente (anual o mensual)</p>
              <p>Es el % de centros de su tipo con más riesgo de no renovar. 0 = de los que más riesgo tienen; cerca de 100 = de los más sanos.</p>
              <p className="mt-1 text-muted-foreground">Los motivos están en la propiedad de HubSpot &quot;Health score: motivos&quot;.</p>
            </>
          ) : (
            <p>Sin health score: es un trial o no tiene una suscripción de pago viva.</p>
          )}
          <Tooltip.Arrow className="fill-popover" />
        </Tooltip.Content>
      </Tooltip.Portal>
    </Tooltip.Root>
  </Tooltip.Provider>
        </div>
      </CardContent>
    </Card>
  );
}