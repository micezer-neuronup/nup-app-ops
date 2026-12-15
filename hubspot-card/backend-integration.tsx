import React, { useEffect, useState } from 'react';
import { hubspot, Flex, Heading, Button, Tile, Tag, Text, Divider, Alert } from "@hubspot/ui-extensions";

// Tarjeta del dashboard general. El botón "ALTA TRIAL / LINK DE PAGO" se ha movido a su propia
// tarjeta (alta-pago.tsx), que va en una pestaña visible solo para el equipo de pruebas.
// ─── Borrador para nup-hubspot-sales/hubspot-card (sustituye a backend-integration.tsx) ────────────────
// ─── Debajo del dashboard general, las oportunidades pendientes del centro: así CS tiene las dos cosas en
// ─── la misma pestaña. Las pide a nuestro servidor con hubspot.fetch (firmado por HubSpot) y "Ver
// ─── oportunidad" abre su modal en un iframe con un token de corta duración: CS ve el modal, nunca la lista
// ─── del tablero. En un negocio, el servidor busca la empresa asociada. Variables: SERVER_URL (en
// ─── permittedUrls.fetch de app-hsmeta.json) y DASHBOARDS_URL.
// ─── Las que se han repartido a CS (tarea de HubSpot) dicen de quién son ("Tuya" si es de quien mira). Solo su owner ve los
// ─── botones del resultado, con confirmación; "Hay interés" en un upsell crea el lead a su nombre.
hubspot.extend(({ context, actions }) => (<CustomCard context={context} actions={actions} />));

const PRIORITY_TAG = { alta: "warning", media: "default" };

const CustomCard = ({ context, actions }) => {
  const objectId = context.crm?.objectId;
  const objectTypeId = context.crm?.objectTypeId;
  const { SERVER_URL, DASHBOARDS_URL } = context.variables;

  const openModal = (dashboardPath, title, width = 2000, height = 2000) => {
    const userEmail = encodeURIComponent(context.user?.email ?? "");
    const modalUrl = `${DASHBOARDS_URL}${dashboardPath}?objectId=${objectId}&objectTypeId=${objectTypeId}&userEmail=${userEmail}`;
    actions.openIframeModal({ uri: modalUrl, height, width, title, flush: true });
  };

  return (
    <Tile>
      <Flex direction="column" gap="small">
        <Flex justify="between" align="center">
          <Heading variant="sectionheader">Información del Backend</Heading>
          <Tag variant="info">Click en botón para abrir →</Tag>
        </Flex>
        <Button onClick={() => openModal("/general", "Dashboard General")} variant="primary">ABRIR DASHBOARD</Button>
        <Opportunities
          serverUrl={SERVER_URL}
          dashboardsUrl={DASHBOARDS_URL}
          objectId={objectId}
          objectTypeId={objectTypeId}
          actions={actions}
        />
      </Flex>
    </Tile>
  );
};

// ── Response of our server as JSON. If something in between answers with an HTML page (proxy error, server restarting),
// ── a readable error with the status instead of "Unexpected token '<'"
const readJson = async (res) => {
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : {}; } catch { data = null; }
  if (!data) throw new Error(`el servidor no ha respondido bien (error ${res.status}). Prueba de nuevo en un rato`);
  if (!res.ok) throw new Error(data.error || `Error ${res.status}`);
  return data;
};

// ── Oportunidades pendientes del centro: caso, motivo, plan a ofrecer y botón al modal
const Opportunities = ({ serverUrl, dashboardsUrl, objectId, objectTypeId, actions }) => {
  const [state, setState] = useState({ loading: true, error: null, items: [] });
  const [saving, setSaving] = useState(null);
  // ── Result of the last click, shown under that opportunity's buttons: { id, ok, text }
  const [feedback, setFeedback] = useState(null);

  useEffect(() => {
    if (!serverUrl || !dashboardsUrl) {
      setState({ loading: false, error: "faltan las variables SERVER_URL o DASHBOARDS_URL del proyecto", items: [] });
      return;
    }
    hubspot
      .fetch(`${serverUrl}/api/hubspot/opportunities?objectId=${objectId}&objectTypeId=${objectTypeId}`, { timeout: 20000 })
      .then(async (res) => {
        const data = await readJson(res);
        setState({ loading: false, error: null, items: data.opportunities || [] });
      })
      .catch((err) => setState({ loading: false, error: err.message, items: [] }));
  }, [objectId, objectTypeId]);

  const open = (opp) =>
    actions.openIframeModal({
      uri: `${dashboardsUrl}/opp/${opp.id}?t=${encodeURIComponent(opp.token)}`,
      title: opp.label,
      width: 2000,
      height: 2000,
      flush: true,
    });

  // ── Outcome picked by whoever is looking (the server knows who from the signed userId)
  const mark = (opp, outcome) => {
    setSaving(opp.id);
    setFeedback(null);
    hubspot
      .fetch(`${serverUrl}/api/hubspot/opportunities/${opp.id}/outcome`, { method: "POST", body: { outcome }, timeout: 20000 })
      .then(async (res) => {
        const data = await readJson(res);
        setState((s) => ({ ...s, items: s.items.map((o) => (o.id === opp.id ? { ...o, assignment: data.assignment } : o)) }));
        setFeedback({ id: opp.id, ok: true, text: `Resultado guardado: ${data.assignment?.outcome_label || ""}` });
      })
      .catch((err) => setFeedback({ id: opp.id, ok: false, text: `No se pudo guardar el resultado: ${err.message}` }))
      .finally(() => setSaving(null));
  };

  // ── The section only shows when the centre has pending opportunities (or the call failed, so it doesn't fail silently)
  if (state.loading || (!state.error && state.items.length === 0)) return null;

  return (
    <Flex direction="column" gap="small">
      <Divider />
      <Heading variant="sectionheader">Oportunidades</Heading>
      {state.error && <Text>No se pudieron cargar las oportunidades: {state.error}</Text>}
      {state.items.map((opp, i) => (
        <Flex key={opp.id} direction="column" gap="extra-small">
          {i > 0 && <Divider />}
          <Flex justify="between" align="center" gap="small">
            <Text format={{ fontWeight: "bold" }}>{opp.label}</Text>
            <Flex gap="extra-small">
              {opp.assignment?.mine && <Tag variant="success">Tuya</Tag>}
              {opp.priority && <Tag variant={PRIORITY_TAG[opp.priority] || "default"}>Prioridad {opp.priority}</Tag>}
            </Flex>
          </Flex>
          {opp.assignment && !opp.assignment.mine && <Text variant="microcopy">Asignada a {opp.assignment.owner_name}</Text>}
          {opp.reason && <Text>{opp.reason}</Text>}
          {opp.offer && <Text>Plan a ofrecer: {opp.offer}</Text>}
          <Button onClick={() => open(opp)} variant="secondary">Ver oportunidad</Button>
          {opp.assignment && <Outcome opp={opp} saving={saving === opp.id} onMark={(outcome) => mark(opp, outcome)} />}
          {feedback?.id === opp.id && (
            <Alert title={feedback.ok ? "Hecho" : "Error"} variant={feedback.ok ? "success" : "error"}>
              {feedback.text}
            </Alert>
          )}
        </Flex>
      ))}
    </Flex>
  );
};

// ── Outcome of an assigned opportunity. Only the owner of the task marks it (the server checks it too), only after contacting
// ── the centre, and with a second click to confirm. Done (positive / negative) shows the result
const Outcome = ({ opp, saving, onMark }) => {
  const [confirming, setConfirming] = useState(null);
  const a = opp.assignment;
  const done = a.outcome === "positive" || a.outcome === "negative";
  if (done) {
    return (
      <Text>
        <Text inline format={{ fontWeight: "bold" }}>Resultado:</Text> {a.outcome_label}
        {a.lead ? " · lead creado" : ""}
      </Text>
    );
  }
  if (!a.can_mark) {
    return (
      <Text variant="microcopy">
        {a.outcome === "no_answer" ? "Último intento: no contesta. " : ""}El resultado lo marca {a.owner_name}.
      </Text>
    );
  }
  if (confirming) {
    return (
      <Flex direction="column" gap="extra-small">
        <Text>
          ¿Confirmas <Text inline format={{ fontWeight: "bold" }}>{a.outcomes[confirming]}</Text>? Márcalo solo si has hablado con el
          centro (o lo has intentado, en "No contesta").
          {confirming === "positive" && a.track === "upsell" ? " Se creará un lead a tu nombre." : ""}
        </Text>
        <Flex gap="small">
          <Button size="small" variant="primary" disabled={saving} onClick={() => { onMark(confirming); setConfirming(null); }}>
            Sí, confirmar
          </Button>
          <Button size="small" variant="secondary" disabled={saving} onClick={() => setConfirming(null)}>
            Cancelar
          </Button>
        </Flex>
      </Flex>
    );
  }
  return (
    <Flex direction="column" gap="extra-small">
      <Text variant="microcopy">
        {a.outcome === "no_answer" ? "Último intento: no contesta. " : ""}Solo cuando hayas contactado con el centro: ¿qué ha pasado?
      </Text>
      <Flex gap="small" wrap="wrap">
        {["positive", "negative", "no_answer"].map((key) => (
          <Button key={key} size="small" variant="secondary" disabled={saving} onClick={() => setConfirming(key)}>
            {a.outcomes[key]}
          </Button>
        ))}
      </Flex>
    </Flex>
  );
};
