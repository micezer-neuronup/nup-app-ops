export interface Detection {
  detected_at: string;
  total_tests_day: number;
}

export interface Opportunity {
  id: number;
  center_id: string;
  product: string;
  status: 'pending' | 'completed' | 'converted' | 'expired';
  created_at: string;
  total_tests_60d: number;
  active_days_60d: number;
  avg_daily_60d: number;
  ai_justification: string;
  // Brief de IA del job semanal (ai_brief.py); null si aún no hay
  ai_brief?: { summary: string; points: string[] } | null;
  ai_brief_at?: string | null;
  score: number;
  detections: Detection[];
  trigger_details?: any;
  hubspot_company_id?: string;
  hubspot_portal_id?: string;
  hubspot_ui_domain?: string;
  center_name?: string;
  email?: string;
  phone?: string;
  segment?: string;
  market?: string;
  hubspot_task_id?: string | null;
  upsell_object?: string | null;
  upsell_owner_id?: string | null;
  upsell_owner_name?: string | null;
  // Repartida a CS como tarea de HubSpot (opportunities.assignments): owner, tarea, contactos y resultado
  assignment?: OppAssignment | null;
  // Assessment: upgrade, review, expansion (ya tiene test_all y uso alto, pestaña "Uso alto").
  // Sesiones: access_review, adoption, high_use. Retención: renewal, adoption.
  opportunity_kind?: string;
}

export interface OppAssignment {
  track: "churn" | "upsell";
  owner_name: string | null;
  created_at: string;
  task_status: string | null;
  task_completed_at: string | null;
  outcome: "positive" | "negative" | "no_answer" | null;
  outcome_at: string | null;
  calls: number;
  emails: number;
  meetings: number;
  notes: number;
  activity_at: string | null;
  last_activity_at: string | null;
  lead: boolean;
  closed_at: string | null;
  close_reason: string | null;
}

// trigger_details como objeto (a veces llega como texto JSON)
export const parseTrigger = (trigger: any): Record<string, any> | null => {
  if (!trigger) return null;
  if (typeof trigger === "string") {
    try {
      return JSON.parse(trigger);
    } catch {
      return null;
    }
  }
  return trigger;
};
