// components/Dashboards/FeatureRequestsCard.tsx
"use client";

import { useState, useEffect } from "react";
import { createPortal } from "react-dom";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Calendar,
  MessageSquare,
  Info,
  RotateCcw,
  CheckSquare,
  ArrowUp,
  TrendingUp,
  Sparkles,
  ChevronLeft,
  ChevronRight,
  Brain,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { ModalOpp } from "@/components/opp-dashboard/shared/ModalOpp";
import { normalizeOpportunity } from "@/components/opp-dashboard/shared/OppBoard";
import { getTrack } from "@/components/opp-dashboard/shared/PriorityBadge";
import { caseOf, caseLabel } from "@/components/opp-dashboard/cases";
import { SOURCE_CONFIGS } from "@/components/opp-dashboard/sources";
import type { Opportunity } from "@/components/opp-dashboard/shared/types";

// ---------- HELPERS ----------
const featureLabels: Record<string, string> = {
  activity_all: "Acceso a todas las actividades",
  adults_digital: "Actividades digitales para adultos",
  adults_kids_digital: "Actividades digitales para adultos y niños",
  adults_kids_paper: "Actividades en papel para adultos y niños",
  adults_paper: "Actividades en papel para adultos",
  kids_digital: "Actividades digitales para niños",
  kids_paper: "Actividades en papel para niños",
  test_all: "Acceso a todos los tests y evaluaciones",
  employee_4: "Hasta 4 profesionales por centro",
  extra_employee: "Profesionales adicionales",
  nup2go: "Acceso a NUP2GO",
  extra_barranquilla: "Actividades extra Barranquilla",
  extra_grupo5: "Actividades extra Grupo5",
  extras_biodonostia: "Actividades extra Biodonostia",
  extras_ub: "Actividades extra UB",
  investigacion_biocruces: "Investigación Biocruces",
  investigacion_demo: "Investigación demo",
  investigacion_loyola: "Investigación Loyola",
  proximamente: "Próximamente",
  testing: "Testing (uso interno)",
  activity: "Actividades (General)",
  activity_digital: "Actividades digitales",
  activity_paper: "Actividades en papel",
  employee: "Gestión de profesionales",
  employee_excess: "Ampliación de profesionales (Límite superado)",
  test: "Evaluaciones",
};

const formatDate = (dateStr: string) => {
  if (!dateStr) return "—";
  const date = new Date(dateStr);
  return date.toLocaleDateString("es", { day: "numeric", month: "long", year: "numeric" });
};

// ---------- COMPONENTE PRINCIPAL ----------
interface FeatureRequestsCardProps {
  requests?: any[];
  upsellOpportunities?: any[];
}

export function FeatureRequestsCard({
  requests = [], // 👈 Cambio: ahora por defecto vacío
  upsellOpportunities = [], // 👈 Cambio: ahora por defecto vacío
}: FeatureRequestsCardProps) {
  const [localRequests, setLocalRequests] = useState(requests);
  const [localOpportunities, setLocalOpportunities] = useState<Opportunity[]>(upsellOpportunities.map(normalizeOpportunity));
  // Oportunidad abierta en el modal (el mismo del tablero de oportunidades)
  const [selectedOpp, setSelectedOpp] = useState<Opportunity | null>(null);
  const [isFlipped, setIsFlipped] = useState(false);
  const [currentPage, setCurrentPage] = useState<"upsells" | "features">("upsells");

  const hasUpsells = localOpportunities.length > 0;
  const hasFeatures = localRequests.length > 0;

  // Decidir página inicial
  useEffect(() => {
    if (hasUpsells && !hasFeatures) {
      setCurrentPage("upsells");
    } else if (!hasUpsells && hasFeatures) {
      setCurrentPage("features");
    } else {
      setCurrentPage("upsells");
    }
  }, [hasUpsells, hasFeatures]);

  // Sincronizar con props
  useEffect(() => setLocalRequests(requests), [requests]);
  useEffect(() => setLocalOpportunities(upsellOpportunities.map(normalizeOpportunity)), [upsellOpportunities]);

  // Handlers
  const handleCheckboxChange = async (id: number, checked: boolean) => {
    const newStatus = checked ? "completed" : "pending";
    const prev = [...localRequests];
    setLocalRequests((prev) =>
      prev.map((req) => (req.id === id ? { ...req, status: newStatus } : req))
    );
    try {
      const SERVER_URL = process.env.NEXT_PUBLIC_SERVER_URL || "";
      const res = await fetch(`${SERVER_URL}/api/feature-requests/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: newStatus }),
      });
      if (!res.ok) throw new Error(`Error ${res.status}`);
    } catch (error) {
      console.error("❌ Falló la actualización en la BD. Revertiendo:", error);
      setLocalRequests(prev);
    }
  };

  const goToPage = (page: "upsells" | "features") => {
    setCurrentPage(page);
  };

  // ---------- RENDER ----------
  return (
    <div className="relative h-[500px] w-full [perspective:1000px] group">
      <div
        className={`w-full h-full transition-all duration-700 [transform-style:preserve-3d] ${
          isFlipped ? "[transform:rotateY(180deg)]" : ""
        }`}
      >
        {/* ===== CARA FRONTAL ===== */}
        <Card className="absolute inset-0 [backface-visibility:hidden] flex flex-col overflow-hidden transition-all duration-300 hover:shadow-xl hover:border-primary/20">
          <CardHeader className="pb-2 shrink-0">
            <div className="flex justify-between items-center">
              <CardDescription className="flex items-center gap-2 text-xs uppercase tracking-wider font-medium text-muted-foreground">
                <MessageSquare className="h-4 w-4 text-primary" />
                {currentPage === "upsells" ? "Oportunidades de venta" : "Solicitudes de features"}
                <span className="ml-1 text-xs font-bold bg-primary/10 text-primary px-2 py-0.5 rounded-full">
                  {currentPage === "upsells" ? localOpportunities.length : localRequests.length}
                </span>
              </CardDescription>

              <div className="flex items-center gap-1">
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-7 w-7 rounded-full text-muted-foreground hover:text-primary hover:bg-primary/10"
                  onClick={() => goToPage(currentPage === "upsells" ? "features" : "upsells")}
                >
                  <ChevronLeft className="h-4 w-4" />
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-7 w-7 rounded-full text-muted-foreground hover:text-primary hover:bg-primary/10"
                  onClick={() => goToPage(currentPage === "upsells" ? "features" : "upsells")}
                >
                  <ChevronRight className="h-4 w-4" />
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-7 w-7 rounded-full text-muted-foreground hover:text-primary hover:bg-primary/10 transition-colors"
                  onClick={() => setIsFlipped(true)}
                  title="Ver explicación"
                >
                  <Info className="h-4 w-4" />
                </Button>
              </div>
            </div>
          </CardHeader>

          <CardContent className="flex-1 flex flex-col overflow-y-auto px-5 pb-2 pt-3 text-sm min-h-0 relative scrollbar-thin scrollbar-thumb-gray-300 dark:scrollbar-thumb-gray-700">
            <div className="flex-1">
              {currentPage === "upsells" && (
                <div className="space-y-4">
                  {localOpportunities.length === 0 ? (
                    <div className="flex h-full items-center justify-center text-muted-foreground text-center py-8">
                      <div className="space-y-1">
                        <TrendingUp className="h-8 w-8 mx-auto text-muted-foreground/30" />
                        <p>No hay oportunidades de venta en este momento</p>
                      </div>
                    </div>
                  ) : (
                    localOpportunities.map((opp, idx) => {
                      const isCompleted = opp.status === "completed";
                      const key = caseOf(opp);
                      const { priority, reason } = getTrack(opp.trigger_details);

                      return (
                        <div
                          key={opp.id}
                          className={`relative transition-all duration-300 ${
                            isCompleted ? "opacity-50" : "opacity-100"
                          } ${idx > 0 ? "pt-4 border-t border-gray-200/60 dark:border-gray-800/60" : ""}`}
                        >
                          <div className="flex items-start gap-3">
                            <div className="pt-1 shrink-0">
                              {isCompleted ? (
                                <CheckSquare className="h-5 w-5 text-green-600 dark:text-green-400" />
                              ) : (
                                <ArrowUp className="h-5 w-5 text-emerald-500" />
                              )}
                            </div>

                            <div className="flex-1 space-y-1.5 min-w-0">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="text-sm font-bold text-gray-800 dark:text-gray-200">{caseLabel(key)}</span>
                                {priority && (
                                  <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full border border-border text-muted-foreground">
                                    {priority}
                                  </span>
                                )}
                              </div>
                              {reason && <p className="text-sm text-muted-foreground leading-relaxed">{reason}</p>}
                              {opp.ai_brief?.summary && (
                                <p className="text-sm text-gray-900 dark:text-gray-100 leading-relaxed border-l-2 border-primary/40 pl-3">
                                  <Brain className="inline h-3.5 w-3.5 mr-1 text-primary/60" aria-label="IA" />
                                  {opp.ai_brief.summary}
                                </p>
                              )}
                              <Button variant="outline" size="sm" className="h-7 text-xs mt-1" onClick={() => setSelectedOpp(opp)}>
                                Ver oportunidad
                              </Button>
                            </div>

                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              )}

              {currentPage === "features" && (
                <div className="space-y-2">
                  {localRequests.length === 0 ? (
                    <div className="flex h-full items-center justify-center text-muted-foreground text-center py-8">
                      <div className="space-y-1">
                        <MessageSquare className="h-8 w-8 mx-auto text-muted-foreground/30" />
                        <p>No hay solicitudes de features pendientes</p>
                      </div>
                    </div>
                  ) : (
                    localRequests.map((req) => {
                      const readableName = featureLabels[req.feature_name] || req.feature_name;
                      const isCompleted = req.status === "completed";

                      return (
                        <div
                          key={req.id}
                          className={`flex items-center justify-between gap-3 py-2 px-1 rounded-md transition-colors hover:bg-gray-50/70 dark:hover:bg-gray-800/30 ${
                            isCompleted ? "opacity-60" : ""
                          }`}
                        >
                          <div className="flex-1 min-w-0">
                            <div className="flex items-baseline gap-2">
                              <span
                                className={`text-sm font-medium truncate ${
                                  isCompleted
                                    ? "line-through text-muted-foreground"
                                    : "text-gray-800 dark:text-gray-200"
                                }`}
                              >
                                {readableName}
                              </span>
                              <span className="text-xs text-muted-foreground font-mono bg-muted/50 px-1.5 py-0.5 rounded">
                                {req.feature_name}
                              </span>
                            </div>
                            <div className="flex items-center gap-1 mt-0.5 text-xs text-muted-foreground">
                              <Calendar className="h-3 w-3" />
                              <span>{formatDate(req.requested_at)}</span>
                            </div>
                          </div>
                          <div className="flex items-center gap-2">
                            <Checkbox
                              className="border-2 border-gray-400 dark:border-gray-600 h-5 w-5 transition-colors"
                              checked={isCompleted}
                              onCheckedChange={(checked) =>
                                handleCheckboxChange(req.id, checked === true)
                              }
                            />
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              )}
            </div>
          </CardContent>

          <div className="flex items-center justify-center gap-4 p-2 border-t border-gray-100 dark:border-gray-800 text-xs font-medium shrink-0">
            <span
              className={`flex items-center gap-1 cursor-pointer hover:text-primary transition-colors ${
                currentPage === "upsells" ? "text-primary font-bold" : "text-muted-foreground"
              }`}
              onClick={() => goToPage("upsells")}
            >
              <span className="inline-block w-2 h-2 rounded-full bg-current" />
              Oportunidades: {localOpportunities.length}
            </span>
            <span className="text-muted-foreground/30">|</span>
            <span
              className={`flex items-center gap-1 cursor-pointer hover:text-primary transition-colors ${
                currentPage === "features" ? "text-primary font-bold" : "text-muted-foreground"
              }`}
              onClick={() => goToPage("features")}
            >
              <span className="inline-block w-2 h-2 rounded-full bg-current" />
              Solicitudes: {localRequests.length}
            </span>
          </div>
        </Card>

        {/* ===== CARA TRASERA (Info) ===== */}
        <Card className="absolute inset-0 [backface-visibility:hidden] [transform:rotateY(180deg)] flex flex-col overflow-hidden bg-accent/20 border-primary/20 shadow-xl">
          <CardHeader className="pb-2 border-b bg-background/60 backdrop-blur-sm">
            <div className="flex justify-between items-center">
              <CardTitle className="text-sm font-semibold flex items-center gap-2 text-primary">
                <Info className="h-4 w-4" /> Información de Features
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
          <CardContent className="flex-1 overflow-y-auto px-5 pb-5 pt-4 space-y-5 text-sm">
            <div className="bg-white/60 dark:bg-gray-900/50 rounded-lg p-4 shadow-sm border border-gray-100 dark:border-gray-800">
              <p className="font-semibold flex items-center gap-2 text-gray-800 dark:text-gray-200">
                <MessageSquare className="h-4 w-4 text-primary" /> ¿Qué es esto?
              </p>
              <p className="text-muted-foreground text-xs mt-1 leading-relaxed">
                Las <strong>oportunidades</strong> que el sistema ha detectado en el centro (Ampliar plan, Uso alto,
                Retención, Adopción, Revisar), con su motivo, y las solicitudes de módulos bloqueados.
              </p>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* En un portal a body: la tarjeta gira con transform (perspective/rotateY) y un "fixed" dentro de un elemento
          transformado se queda del tamaño de la tarjeta en vez de ocupar la pantalla */}
      {selectedOpp && SOURCE_CONFIGS[selectedOpp.product] &&
        createPortal(
          <ModalOpp
            readOnly
            config={SOURCE_CONFIGS[selectedOpp.product]}
            opp={selectedOpp}
            onClose={() => setSelectedOpp(null)}
          />,
          document.body
        )}
    </div>
  );
}