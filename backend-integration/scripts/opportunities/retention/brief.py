# ────── Retention AI brief ──────────────────────────────────────────────────────────────────────────────────────────────────────
# ── Only for renewal (Renovación en riesgo): the call CS prepares before the renewal. Adoption has no AI brief: the advice
# ── is always the same (training in sessions), the dashboard shows a fixed guide (cases.ts).
# ── The OpenRouter call and the checks live in shared/ai_brief.py. Only our own data: risk profile, renewal, billing
# ── status and usage (no contact data, no name).
# ────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
from shared.scoring import WINDOW_DAYS
from shared.ai_brief import call_brief, with_offer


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
- "summary": 1 frase natural con cuándo renueva (la fecha tal cual) y el "Motivo del riesgo" en minúscula.
- El riesgo viene SOLO del "Motivo del riesgo". No lo atribuyas a ningún dato de uso ("debido a 1 usuario activo" está mal).
- "points": exactamente 2, en este orden:
  1. Sigue el "Enfoque de la llamada" y empieza por una cifra concreta del "Uso". Ejemplos de forma:
     "Iniciaron 820 actividades en 60 días: preguntar qué es lo que más usan y qué les falta."
     "Se conectaron 2 días el último mes frente a 7 el anterior: preguntar qué ha cambiado en el equipo."
  2. La renovación: si hay "Plan a ofrecer", proponerlo al renovar (si su plan es legacy, al renovar tiene que pasar a uno
     nuevo); si no lo hay, confirmar que renueva y si su plan sigue encajando con el equipo.
- No hables de pagos ni de vencimientos salvo que el "Enfoque de la llamada" lo diga.
- No hables de precios ni de descuentos. No atribuyas beneficios a ningún plan.
- Los factores de riesgo son rasgos del perfil (país, tamaño, antigüedad…): no se los digas al centro como un problema.
- Un dato a 0 no es un problema: muchos centros no usan sesiones o informes. No preguntes por algo que no aparece en el "Uso".
- No uses términos internos: score, percentil, prioridad, banda, probabilidad, modelo.
- Cada punto es una indicación para quien llama ("Preguntar…", "Proponer…"), no una pregunta dirigida al centro.
- Tono sugerente y profesional, en español, sin saludos. Cada frase con menos de 25 palabras.
- Responde SOLO con JSON: {"summary": "...", "points": ["...", "..."]}"""


# ── Only what the call needs. Left out on purpose (prod dry run 03/12/2026): tests (a Rehab plan has none, the model
# ──   asked about "difficulties with tests"), active users per day (1 in a centre of 1 professional read as "low use")
# ──   and days since the last login when usage is not weak (6 days read as a problem). The risk reason is given already
# ──   written, so the model doesn't make one up from the usage.
def _renewal_text(r):
    d = r["days_to_renewal"]
    date = r["renewal_date"].strftime("%d/%m/%Y")
    return f"{date} (en {d} días)" if d > 0 else (f"{date} (hoy)" if d == 0 else f"{date} (vencida hace {-d} días)")


def _risk_reason(r):
    risk = r["risk"] or {}
    parts = [f for f in (risk.get("factor1"), risk.get("factor2")) if f and f != "Sin factores de riesgo"]
    if r["weak"]:
        parts.append(r["weak_reason"])
    return "; ".join(parts) or "uso débil"


def build_prompt(r, ctx=None):
    plan = r.get("plan") or {}
    lines = [
        "DATOS DEL CENTRO:",
        f"- Renovación del plan: {_renewal_text(r)}",
        f"- Motivo del riesgo: {_risk_reason(r)}",
    ]
    if r.get("employees"):
        lines.append(f"- Profesionales: {r['employees']}")
    lines.append(f"- Plan actual: {plan.get('label', 'sin identificar')}"
                 + (" (legacy: al renovar tiene que pasar a un plan nuevo)" if plan.get("generation") == 'legacy' else ""))
    if r.get("offer"):
        lines.append(f"- Plan a ofrecer: {r['offer']}")
    if r.get("pending_payment"):
        lines.append("- Tiene un pago pendiente")
    usage = [f"{r['days_recent']} días con conexión en el último mes frente a {r['days_previous']} el anterior"]
    if r["weak"] and r.get("days_since_login") is not None:
        usage.append(f"{r['days_since_login']} días desde la última conexión")
    for value, text in ((r["activities"], "actividades iniciadas"), (r["downloads"], "materiales descargados"),
                        (r["sessions_started"], "sesiones iniciadas"), (r["reports"], "informes creados")):
        if value:
            usage.append(f"{value} {text}")
    lines.append(f"- Uso ({'débil' if r['weak'] else 'estable'}) en {WINDOW_DAYS} días: " + ", ".join(usage))
    first = []
    if r["days_to_renewal"] < 0:
        first.append(f"la renovación venció hace {-r['days_to_renewal']} días")
    if r.get("pending_payment"):
        first.append("tiene un pago pendiente")
    lines.append("- Enfoque de la llamada: "
                 + (f"primero aclarar que {' y '.join(first)}; después, " if first else "")
                 + ("su uso ha bajado: preguntar qué ha cambiado (equipo, pacientes, forma de trabajar)." if r["weak"]
                    else "su uso es estable: preguntar qué es lo que más usan y qué les falta. No preguntar qué ha cambiado ni por dificultades."))
    return "\n".join(lines)


# ── The model doesn't always put the overdue renewal or the pending payment first (prod dry run 03/12/2026), so when it
# ──   leaves it out we add it in front of the first point ourselves.
def _must_clarify(r):
    first = []
    if r["days_to_renewal"] < 0:
        first.append(f"La renovación venció hace {-r['days_to_renewal']} días")
    if r.get("pending_payment"):
        first.append("tiene un pago pendiente" if first else "Tiene un pago pendiente")
    return (" y ".join(first) + ": aclararlo primero. ") if first else ""


def generate_brief(center_id, r, ctx):
    # ── The prompt has no test data: a brief that talks about tests or difficulties made it up
    brief = call_brief(center_id, SYSTEM_PROMPT, build_prompt(r, ctx), ("dificultad", "test"))
    brief = with_offer(brief, r.get("offer"))
    prefix = _must_clarify(r)
    if brief and prefix:
        point = brief["points"][0]
        if "venc" not in point.lower() and "pago" not in point.lower():
            brief["points"][0] = prefix + point
    return brief
