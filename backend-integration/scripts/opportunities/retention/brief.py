# ────── Retention AI brief ──────────────────────────────────────────────────────────────────────────────────────────────────────
# ── Only for renewal (Renovación en riesgo): the call CS prepares before the renewal. Adoption has no AI brief: the advice
# ── is always the same (training in sessions), the dashboard shows a fixed guide (cases.ts).
# ── The OpenRouter call and the checks live in shared/ai_brief.py. Only our own data: risk profile, renewal, billing
# ── status and usage (no contact data, no name).
# ────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
from shared.ai_brief import call_brief, context_lines
from shared.scoring import WINDOW_DAYS


# ────── Signature ───────────────────────────────────────────────────────────────────────────────────────────────────────────────
# ── What has to change for the brief to be regenerated: prompt version, priority, band, weak usage, offer and whether the
# ── renewal is already overdue.
# ────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
PROMPT_VERSION = 'v1'


def has_brief(r):
    return r["kind"] == 'renewal'


def signature(r):
    overdue = r["days_to_renewal"] is not None and r["days_to_renewal"] < 0
    return f"{PROMPT_VERSION}|{r['kind']}|{r['priority']}|{r['band']}|{r['weak']}|{r.get('offer') or '-'}|{overdue}"


# ────── Prompt ──────────────────────────────────────────────────────────────────────────────────────────────────────────────────
SYSTEM_PROMPT = """Eres un asistente del equipo de Customer Success de NeuronUP, una plataforma de neurorrehabilitación para centros y profesionales.
Preparas un briefing breve para la persona que va a llamar a un centro de pago antes de su renovación, porque hay riesgo de que no renueve.

Reglas:
- Usa SOLO los datos que te dan. No inventes hechos, cifras ni motivos.
- "summary": 1 frase con cuándo renueva y por qué hay riesgo (factor de riesgo o caída de uso), con una cifra concreta.
- "points": exactamente 2, en este orden:
  1. Qué tratar en la llamada: se apoya en el uso o en el factor de riesgo (cita un dato) y dice qué preguntar.
  2. La renovación: si hay "Plan a ofrecer", proponerlo al renovar (si su plan es legacy, al renovar tiene que pasar a uno
     nuevo); si no lo hay, confirmar que renueva y si su plan sigue encajando con el equipo.
- Solo si aparece el dato "Tiene un pago pendiente", o si la renovación está "vencida", el primer punto empieza por aclararlo.
  Si no aparecen, no hables de pagos ni de vencimientos.
- No hables de precios ni de descuentos. No atribuyas beneficios a ningún plan.
- Los factores de riesgo son rasgos del perfil (país, tamaño, antigüedad…): no se los digas al centro como un problema.
- Un dato a 0 puede ser relevante, pero no lo presentes como un fallo del centro.
- No uses términos internos: score, percentil, prioridad, banda, probabilidad, modelo.
- Tono sugerente y profesional, en español, sin saludos. Cada frase con menos de 25 palabras.
- Responde SOLO con JSON: {"summary": "...", "points": ["...", "..."]}"""


def _renewal_text(r):
    d = r["days_to_renewal"]
    when = f"en {d} días" if d > 0 else ("hoy" if d == 0 else f"vencida hace {-d} días")
    return f"{r['renewal_date']} ({when})"


def build_prompt(r, ctx):
    risk = r["risk"] or {}
    plan = r.get("plan") or {}
    lines = [
        "DATOS DEL CENTRO:",
        f"- Renovación del plan: {_renewal_text(r)}",
        f"- Riesgo de no renovar: {'alto' if r['band'] == 'alto' else 'medio' if r['band'] == 'medio' else 'bajo o sin datos de perfil'}",
    ]
    factors = [f for f in (risk.get("factor1"), risk.get("factor2")) if f and f != "Sin factores de riesgo"]
    if factors:
        lines.append(f"- Rasgos del perfil que suben el riesgo: {'; '.join(factors)}")
    if risk.get("months") is not None:
        lines.append(f"- Meses como cliente: {risk['months']}")
    if r.get("employees"):
        lines.append(f"- Profesionales: {r['employees']}")
    lines.append(f"- Plan actual: {plan.get('label', 'sin identificar')}"
                 + (" (legacy: al renovar tiene que pasar a un plan nuevo)" if plan.get("generation") == 'legacy' else ""))
    if r.get("offer"):
        lines.append(f"- Plan a ofrecer: {r['offer']}")
    if r.get("pending_payment"):
        lines.append("- Tiene un pago pendiente")
    if r["weak"]:
        lines.append(f"- Uso débil: {r['weak_reason']}")
    if r.get("days_since_login") is not None:
        lines.append(f"- Días desde la última conexión: {r['days_since_login']}")
    lines += [
        f"- Días con conexión: {r['days_recent']} en el último mes frente a {r['days_previous']} el anterior",
        f"- En {WINDOW_DAYS} días: {r['activities']} actividades iniciadas, {r['downloads']} descargas, "
        f"{r['sessions_started']} sesiones iniciadas y {r['sessions_finished']} finalizadas, {r['reports']} informes",
    ]
    lines += context_lines(ctx, skip=("sessions_started", "sessions_finished", "activities_started", "reports_created",
                                      "sessions_assigned"))
    return "\n".join(lines)


def generate_brief(center_id, r, ctx):
    return call_brief(center_id, SYSTEM_PROMPT, build_prompt(r, ctx))
