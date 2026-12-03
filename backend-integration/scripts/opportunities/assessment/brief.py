# ────── Assessment AI brief ─────────────────────────────────────────────────────────────────────────────────────────────────────
# ── The Assessment prompt for the brief (the OpenRouter call and the checks live in shared/ai_brief.py).
# ────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
from shared.ai_brief import call_brief, context_lines, trend_dir, TREND_TEXT, ACCESS_CHECK_TEXT, review_system_prompt, org_lines, plan_lines, with_offer
from assessment.pool import is_review
from shared.scoring import WINDOW_DAYS, TREND_DAYS


# ────── Signature ───────────────────────────────────────────────────────────────────────────────────────────────────────────────
# ── signature = what has to change for the brief to be regenerated: kind, priority, trend direction and check reasons.
# ────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
# ── PROMPT_VERSION goes first: changing the prompts regenerates every brief.
PROMPT_VERSION = 'v3'


def signature(r):
    return f"{PROMPT_VERSION}|{r['kind']}|{r['priority']}|{trend_dir(r)}|{','.join(sorted(r.get('check_reasons') or []))}"


# ────── Prompt ──────────────────────────────────────────────────────────────────────────────────────────────────────────────────
TRACK_TEXT = {
    "upgrade": "Nunca ha tenido Assessment (los tests de evaluación) en su plan. Es una oportunidad de ampliar el plan.",
    "review": "Tuvo Assessment en una suscripción anterior, ya no lo tiene y sigue usando tests. Es una oportunidad de recuperación.",
    "expansion": "Ya tiene Assessment y está entre los centros que más lo usan. El objetivo es entender sus necesidades.",
}

# ── What the person has to check first, by check reason (see assessment/pool.py).
CHECK_TEXT = {
    **ACCESS_CHECK_TEXT,
    "test_all_unverified": "Tiene Assessment en una suscripción que no está verificada.",
    "had_test_all_before": "Tuvo Assessment antes.",
    "plan_mismatch": "Sus features no coinciden con los productos que paga en Stripe.",
}

SYSTEM_PROMPT = """Eres un asistente del equipo comercial y de Customer Success de NeuronUP, una plataforma de neurorrehabilitación para centros y profesionales.
Preparas un briefing breve para la persona que va a contactar a un centro por su uso de los tests de evaluación (Assessment).

Reglas:
- Usa SOLO los datos que te dan. No inventes hechos, cifras ni motivos.
- No atribuyas beneficios a Assessment (nada de "mejorar", "beneficiarse", "optimizar", "potenciar"). No describas el producto.
- "summary": 1 frase que describa cómo usa el centro la plataforma, con al menos una cifra concreta.
- "points": exactamente 2 enfoques para la conversación. Cada uno se apoya en un dato concreto distinto
  (cítalo) y dice qué mencionar o preguntar al centro. Ejemplos de forma:
  "Hacen 5 tests por día activo: preguntar cómo gestionan hoy las evaluaciones."
  "El uso de tests cae a la mitad en el último mes: conviene preguntar si ha cambiado algo en el equipo."
- No menciones la suscripción ni pidas verificarla.
- Si el centro tuvo Assessment antes, uno de los enfoques debe tratar esa recuperación.
- Si hay "Plan a ofrecer", el segundo punto lo propone. Si no lo hay y ya tiene Assessment, no ofrezcas nada: pregunta por sus necesidades.
- No preguntes por dificultades: el centro usa los tests con normalidad.
- Un dato a 0 puede ser relevante, pero no lo presentes como un problema del centro.
- No uses términos internos: score, percentil, prioridad, "top X%", track.
- Tono sugerente y profesional, en español, sin saludos. Cada frase con menos de 25 palabras.
- Responde SOLO con JSON: {"summary": "...", "points": ["...", "..."]}"""


def build_prompt(r, ctx):
    lines = [
        "DATOS DEL CENTRO:",
        f"- Situación: {TRACK_TEXT.get(r['kind'], r['kind'])}",
        *[f"- A revisar: {CHECK_TEXT[c]}" for c in (r.get('check_reasons') or [])
          if c in CHECK_TEXT and (is_review(r) or c == 'had_test_all_before')],
        *org_lines(r),
        *([] if is_review(r) else plan_lines(r)),
        ("- Uso de tests: de los que más usan tests entre los centros con Assessment" if r["kind"] == "expansion"
         else "- Uso de tests: de los que más usan tests entre los centros sin Assessment" if r["priority"] == "alta"
         else "- Uso de tests: constante"),
        f"- Tests completados en {WINDOW_DAYS} días: {r['total_tests']}, repartidos en {r['active_days']} días con tests "
        f"(media {r['avg_daily']:.1f} por día activo)",
        f"- Tendencia de tests: {TREND_TEXT[trend_dir(r)]} "
        f"({r['tests_recent']} en los últimos {TREND_DAYS} días frente a {r['tests_previous']} en los {TREND_DAYS} anteriores)",
    ]
    lines += context_lines(ctx, skip=("tests_finished",))
    return "\n".join(lines)


REVIEW_PROMPT = review_system_prompt("los tests de Assessment")


def generate_brief(center_id, r, ctx):
    system = REVIEW_PROMPT if is_review(r) else SYSTEM_PROMPT
    brief = call_brief(center_id, system, build_prompt(r, ctx), ("dificultad",))
    return brief if is_review(r) else with_offer(brief, r.get("offer"))
