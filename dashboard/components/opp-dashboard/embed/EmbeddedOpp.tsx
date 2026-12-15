"use client";

import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useTheme } from "next-themes";
import { Loader2 } from "lucide-react";
import { ModalOpp } from "../shared/ModalOpp";
import { normalizeOpportunity } from "../shared/OppBoard";
import { SOURCE_CONFIGS } from "../sources";
import type { Opportunity } from "../shared/types";

// ---------- MODAL DE UNA OPORTUNIDAD, EMBEBIDO EN HUBSPOT ----------
// Lo abre la tarjeta "Backend Integration" de la empresa o el negocio (openIframeModal) con /opp/<id>?t=<token>. El token lo da el servidor en
// la llamada firmada de la tarjeta y caduca en unas horas: sin él no hay datos. CS solo ve esto, nunca la lista.
// Es el mismo ModalOpp del tablero, en modo página y solo lectura, con la config del producto de la oportunidad.

const SERVER_URL = process.env.NEXT_PUBLIC_SERVER_URL || "";

export function EmbeddedOpp({ id }: { id: string }) {
  const token = useSearchParams().get("t") ?? "";
  const [opp, setOpp] = useState<Opportunity | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { setTheme } = useTheme();

  // ── HubSpot es claro: aquí el tema empieza en claro (no el del sistema) salvo que ya se haya elegido con el botón
  useEffect(() => {
    try {
      if (!localStorage.getItem("theme")) setTheme("light");
    } catch {
      setTheme("light");
    }
  }, [setTheme]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(`${SERVER_URL}/api/opportunities/${encodeURIComponent(id)}/embed?t=${encodeURIComponent(token)}`, {
          headers: { "ngrok-skip-browser-warning": "true" },
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || `Error ${res.status}`);
        if (!cancelled) setOpp(normalizeOpportunity(data));
      } catch (e: any) {
        if (!cancelled) setError(e.message || "No se pudo cargar la oportunidad");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [id, token]);

  if (error) {
    return (
      <div className="flex h-screen items-center justify-center p-6 text-center">
        <p className="text-sm text-foreground/70">{error}</p>
      </div>
    );
  }

  if (!opp) {
    return (
      <div className="flex h-screen items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin text-primary" aria-label="Cargando" />
      </div>
    );
  }

  const config = SOURCE_CONFIGS[opp.product];
  if (!config) {
    return (
      <div className="flex h-screen items-center justify-center p-6 text-center">
        <p className="text-sm text-foreground/70">Tipo de oportunidad no reconocido.</p>
      </div>
    );
  }

  return <ModalOpp embedded config={config} opp={opp} onClose={() => {}} />;
}
