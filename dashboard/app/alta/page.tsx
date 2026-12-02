import { Suspense } from "react";
import { Loader2 } from "lucide-react";
import { AltaPanel } from "@/components/alta/AltaPanel";

// ─── Panel de altas (trial / venta) embebido en el negocio de HubSpot.
// ─── HubSpot abre el iframe con ?objectId=<deal_id>&objectTypeId=0-3
// ─── Suspense: useSearchParams lo necesita en App Router para el prerender.
export default function AltaPage() {
  return (
    <Suspense
      fallback={
        <div className="flex h-screen items-center justify-center">
          <Loader2 className="h-8 w-8 animate-spin text-primary" />
        </div>
      }
    >
      <AltaPanel />
    </Suspense>
  );
}
