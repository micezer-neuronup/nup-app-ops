import type { CaseKey } from "./cases";

// ---------- CÓMO PROCEDER: guía fija por caso ----------
// La enseña el modal cuando la oportunidad no tiene brief de IA: en los casos que no lo llevan (Retención · Sin sesiones)
// y en los que sí, mientras no se ha generado (el job hace como mucho 300 por ejecución, o el brief se descartó por no ser claro). El texto es el mismo para todas
// las oportunidades del caso. Mismo formato que el brief (una frase y dos puntos) para que el modal, y la tarjeta de
// HubSpot cuando se embeba, se lean igual.

export interface Guide {
  summary: string;
  points: string[];
}

export const GUIDES: Record<CaseKey, Guide> = {
  assessment_upsell: {
    summary: "Cliente verificado que usa tests de evaluación sin tenerlos en su plan.",
    points: [
      "Revisar debajo del nombre su plan actual y el plan a ofrecer: siempre uno de los que se venden.",
      "Contactar con su uso de tests como argumento y proponer el plan que los incluye. A un plan legacy, el plan nuevo que cubre lo que usa.",
    ],
  },
  assessment_review: {
    summary: "Usa los tests de Assessment con acceso, pero sin una suscripción de pago que podamos verificar.",
    points: [
      "Comprobar en HubSpot y en la facturación si la empresa tiene una suscripción o factura vigente, o si la paga otro centro de su organización.",
      "Si usa sin pagar, es un cliente potencial: plantear la regularización con el uso que ya hace. Si paga, avisar a Operaciones para corregir la suscripción.",
    ],
  },
  assessment_high_use: {
    summary: "Ya tiene Assessment y está entre los centros que más tests hacen.",
    points: [
      "Llamar para entender sus necesidades: si ha crecido el equipo, el número de pacientes o las evaluaciones.",
      "Si hay plan a ofrecer (debajo del nombre), proponerlo. Si no, no ofrecer nada concreto.",
    ],
  },
  sessions_high_use: {
    summary: "Cliente entre los que más sesiones terminan.",
    points: [
      "Llamar para entender sus necesidades: si ha crecido el equipo o el número de pacientes.",
      "Si hay plan a ofrecer (debajo del nombre), proponerlo. Si no, no ofrecer nada concreto.",
    ],
  },
  sessions_review: {
    summary: "Usa las sesiones con acceso, pero sin una suscripción de pago que podamos verificar.",
    points: [
      "Comprobar en HubSpot y en la facturación si la empresa tiene una suscripción o factura vigente, o si la paga otro centro de su organización.",
      "Si usa sin pagar, es un cliente potencial: plantear la regularización con el uso que ya hace. Si paga, avisar a Operaciones para corregir la suscripción.",
    ],
  },
  sessions_adoption: {
    summary: "Inicia muchas sesiones pero termina muy pocas.",
    points: [
      "Preguntar si los profesionales o los pacientes encuentran alguna dificultad para terminar las sesiones.",
      "Ofrecer ayuda o una formación en sesiones si la necesitan.",
    ],
  },
  retention_renewal: {
    summary: "Centro de pago que renueva pronto y con riesgo de no renovar.",
    points: [
      "Llamar antes de la renovación: qué usa, qué le falta y si necesita formación. Si la renovación ya venció o hay un pago pendiente, aclararlo primero.",
      "Al renovar, proponer el plan a ofrecer si lo hay: un plan legacy tiene que pasar a uno nuevo.",
    ],
  },
  retention_adoption: {
    summary: "Trabaja con las actividades pero casi no usa las sesiones.",
    points: [
      "Preguntar cómo organiza hoy el trabajo con cada paciente y si conoce las sesiones.",
      "Ofrecer una formación en sesiones: ya trabaja con las actividades, falta llevarlas a sesiones con sus pacientes.",
    ],
  },
};
