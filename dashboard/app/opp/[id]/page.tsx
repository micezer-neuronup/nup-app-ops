import { Suspense } from "react";
import { Loader2 } from "lucide-react";
import { EmbeddedOpp } from "@/components/opp-dashboard/embed/EmbeddedOpp";

// ─── Modal de una oportunidad embebido en HubSpot: la tarjeta "Backend Integration" (empresa o negocio) lo abre con
// ─── /opp/<id>?t=<token> (ver components/opp-dashboard/embed/EmbeddedOpp.tsx).
// ─── Suspense: useSearchParams lo necesita en App Router para el prerender.
export default async function OpportunityPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <Suspense
      fallback={
        <div className="flex h-screen items-center justify-center">
          <Loader2 className="h-8 w-8 animate-spin text-primary" />
        </div>
      }
    >
      <EmbeddedOpp id={id} />
    </Suspense>
  );
}
