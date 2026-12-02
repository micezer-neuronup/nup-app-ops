import { redirect } from "next/navigation";

// El módulo Actividad se quitó de la home (02/12/2026): la ruta lleva a la home de oportunidades.
export default function OppActivityPage() {
  redirect("/opp-dashboard");
}
