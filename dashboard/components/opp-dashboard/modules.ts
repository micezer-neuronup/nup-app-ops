import {
  ArrowUpCircle, Gauge, AlertTriangle, Layers, ShieldCheck, Inbox, KeyRound, type LucideIcon,
} from "lucide-react";

// Módulos por acción (02/12/2026): mezclan productos y cada oportunidad lleva la etiqueta de su caso (cases.ts).
// assessment y sessions ya no son módulos: sus rutas redirigen a la home y su config se usa en el modal (sources.ts).
// Actividad se quitó (02/12/2026). Gestionadas no sale como tarjeta en la home: es el botón de la cabecera.
export type OppModuleKey = "upsell" | "high_use" | "review" | "adoption" | "retention" | "managed" | "licenses";

export interface OppModule {
  key: OppModuleKey;
  title: string;
  description: string;
  href: string;
  icon: LucideIcon;
  // Imagen opcional (en /public) que sustituye al icono en la home
  image?: string;
  // Color del icono del módulo (el fondo es neutro)
  accent: string;
  status: "active" | "soon";
}

// Configuración única de módulos: la usan la home y el placeholder
export const OPP_MODULES: OppModule[] = [
  {
    key: "upsell",
    title: "Ampliar plan",
    description: "Clientes que usan tests sin tenerlos en su plan, con el plan que hay que ofrecerles.",
    href: "/opp-dashboard/upsell",
    icon: ArrowUpCircle,
    image: "/assesment-logo.webp",
    accent: "text-[#00a4c2]",
    status: "active",
  },
  {
    key: "high_use",
    title: "Uso alto",
    description: "Clientes en el top de uso de Assessment o de sesiones.",
    href: "/opp-dashboard/high-use",
    icon: Gauge,
    accent: "text-violet-500",
    status: "active",
  },
  {
    key: "retention",
    title: "Retención",
    description: "Centros de pago que renuevan pronto con riesgo de baja.",
    href: "/opp-dashboard/retention",
    icon: ShieldCheck,
    accent: "text-emerald-500",
    status: "active",
  },
  {
    key: "adoption",
    title: "Adopción",
    description: "Centros que no sacan partido a las sesiones: no las terminan o trabajan solo con actividades.",
    href: "/opp-dashboard/adoption",
    icon: Layers,
    image: "/sesiones.svg",
    accent: "text-rose-500",
    status: "active",
  },
  {
    key: "review",
    title: "Revisar",
    description: "Centros que usan Assessment o sesiones con dudas sobre su suscripción o su plan.",
    href: "/opp-dashboard/review",
    icon: AlertTriangle,
    accent: "text-amber-500",
    status: "active",
  },
  {
    key: "managed",
    title: "Gestionadas",
    description: "Oportunidades revisadas o asignadas a un comercial, de todos los productos.",
    href: "/opp-dashboard/managed",
    icon: Inbox,
    accent: "text-green-500",
    status: "active",
  },
  {
    key: "licenses",
    title: "Licencias",
    description: "Centros con uso destacado de NUP2GO o que necesitan más licencias de profesional.",
    href: "/opp-dashboard/licenses",
    icon: KeyRound,
    accent: "text-amber-500",
    status: "soon",
  },
];
