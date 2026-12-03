# ────── Sessions AI brief ───────────────────────────────────────────────────────────────────────────────────────────────────────
# ── The Sessions prompt for the brief (the OpenRouter call and the checks live in shared/ai_brief.py).
# ── Nothing specific is offered: we only detect the case, the sales/CS person decides what to offer.
# ── The session counts go separately (started, finished): centers don't all work the same way.
# ── Assigned sessions are left out of the prompt: many centers start sessions without assigning them, and with the number
# ──   in front of it the model kept suggesting "assign more sessions" even when told not to (prod dry run, 03/11/2026).
# ────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
from shared.ai_brief import call_brief, context_lines, trend_dir, TREND_TEXT, ACCESS_CHECK_TEXT, review_system_prompt, org_lines, plan_lines, with_offer
from shared.scoring import WINDOW_DAYS, TREND_DAYS

PREFIX = 'sessions'


# ────── Signature ───────────────────────────────────────────────────────────────────────────────────────────────────────────────
# ── signature = what has to change for the brief to be regenerated: kind, priority, trend direction and check reasons.
# ────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
# ── PROMPT_VERSION goes first: changing the prompts regenerates every brief.
PROMPT_VERSION = 'v3'


def signature(r):
    return f"{PROMPT_VERSION}|{r['kind']}|{r['priority']}|{trend_dir(r, PREFIX)}|{','.join(sorted(r.get('check_reasons') or []))}"


# ────── Prompt ──────────────────────────────────────────────────────────────────────────────────────────────────────────────────
KIND_TEXT = {
    "high_use": "Es uno de los clientes que más usa las sesiones. No se le ofrece nada concreto: el objetivo es entender "
                "sus necesidades (más profesionales, más pacientes, otro plan…).",
    "adoption": "Inicia muchas sesiones pero termina pocas. Es un caso de adopción: entender si tienen alguna dificultad.",
    "access_review": "Usa las sesiones, pero su suscripción no está verificada.",
}

# ── What each kind is about: the brief only talks about that (high_use and adoption share SYSTEM_PROMPT, access_review
# ──   has its own, see shared/ai_brief.py).
KIND_GOAL = {
    "high_use": "Objetivo: entender sus necesidades (equipo, pacientes, plan). No preguntes por dificultades: terminan casi todas las sesiones.",
    "adoption": "Objetivo: entender por qué terminan pocas de las sesiones que inician (dificultades, formación).",
}

SYSTEM_PROMPT = """Eres un asistente del equipo comercial y de Customer Success de NeuronUP, una plataforma de neurorrehabilitación para centros y profesionales.
Preparas un briefing breve para la persona que va a contactar a un centro por su uso de las sesiones de la plataforma.

Reglas:
- Usa SOLO los datos que te dan. No inventes hechos, cifras ni motivos.
- Si hay "Plan a ofrecer", el segundo punto lo propone; si no, no ofrezcas ningún producto ni plan concreto.
- No atribuyas beneficios a nada: el objetivo es entender al centro.
- "summary": 1 frase que describa cómo usa el centro las sesiones, con al menos una cifra concreta.
- "points": exactamente 2 enfoques para la conversación, ambos al servicio del "Objetivo". Cada uno se apoya en un
  dato concreto distinto (cítalo) y dice qué mencionar o preguntar al centro. Ejemplo de forma:
  "Sus sesiones han subido de 150 a 240 en un mes: preguntar si ha crecido el equipo o el número de pacientes."
- No menciones la suscripción ni pidas verificarla.
- Céntrate en las sesiones. El "Resto de uso" es solo contexto: no lo conviertas en un enfoque salvo que esté
  claramente relacionado con la situación del centro.
- Las sesiones iniciadas y finalizadas son datos distintos: no las sumes.
- No hables de asignar sesiones ni sugieras asignar más: cada centro organiza las sesiones a su manera.
- Un dato a 0 puede ser relevante, pero no lo presentes como un problema del centro.
- No uses términos internos: score, percentil, prioridad, "top X%", track.
- Tono sugerente y profesional, en español, sin saludos. Cada frase con menos de 25 palabras.
- Responde SOLO con JSON: {"summary": "...", "points": ["...", "..."]}"""


def build_prompt(r, ctx):
    lines = [
        "DATOS DEL CENTRO:",
        f"- Situación: {KIND_TEXT.get(r['kind'], r['kind'])}",
        *([KIND_GOAL[r['kind']]] if r['kind'] in KIND_GOAL else []),
        *[f"- A revisar: {ACCESS_CHECK_TEXT[c]}" for c in (r.get('check_reasons') or []) if c in ACCESS_CHECK_TEXT],
        *org_lines(r),
        *plan_lines(r),
        f"- Sesiones finalizadas en {WINDOW_DAYS} días: {r['total_sessions']}, en {r['active_days']} días con sesiones "
        f"(media {r['avg_daily']:.1f} por día activo)",
        f"- Sesiones iniciadas en {WINDOW_DAYS} días: {r['sessions_started']}",
    ]
    if r.get("completion_rate") is not None:
        lines.append(f"- Termina {round(100 * r['completion_rate'])} de cada 100 sesiones que inicia")
    lines.append(f"- Tendencia de sesiones finalizadas: {TREND_TEXT[trend_dir(r, PREFIX)]} "
                 f"({r['sessions_recent']} en los últimos {TREND_DAYS} días frente a {r['sessions_previous']} "
                 f"en los {TREND_DAYS} anteriores)")
    if r.get("sessions_home_finished"):
        lines.append(f"- Sesiones finalizadas en casa (no en el centro): {r['sessions_home_finished']}")
    if r.get("avg_patients"):
        lines.append(f"- Pacientes distintos con sesión, de media por día: {r['avg_patients']}")
    lines += context_lines(ctx, skip=("sessions_assigned", "sessions_started", "sessions_finished"))
    return "\n".join(lines)


REVIEW_PROMPT = review_system_prompt("las sesiones")


def generate_brief(center_id, r, ctx):
    system = REVIEW_PROMPT if r["kind"] == 'access_review' else SYSTEM_PROMPT
    # ── Only adoption is about difficulties: anywhere else the brief is discarded and the fixed guide shows instead
    banned = () if r["kind"] == 'adoption' else ("dificultad",)
    return with_offer(call_brief(center_id, system, build_prompt(r, ctx), banned), r.get("offer"))
