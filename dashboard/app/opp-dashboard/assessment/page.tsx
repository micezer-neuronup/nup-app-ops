import { redirect } from "next/navigation";

// Assessment y Sesiones ya no son módulos: el tablero va por acción (Ampliar plan, Uso alto, Revisar, Adopción…).
// La ruta antigua lleva a la home de oportunidades.
export default function OppAssessmentPage() {
  redirect("/opp-dashboard");
}
