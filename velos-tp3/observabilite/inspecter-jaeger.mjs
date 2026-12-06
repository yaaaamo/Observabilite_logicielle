/**
 * TP3 D2 — mesure, AVANT et APRÈS un changement du Collector, les deux
 * choses que ce changement est censé modifier :
 *   1. le nombre de traces de bruit « CREATE table » / « DROP table » ;
 *   2. les attributs de ressource que Jaeger a reçus pour chaque service.
 *
 *     node observabilite/inspecter-jaeger.mjs
 *
 * Lit l'API v3 de Jaeger (comme examples/lire-trace.mjs), sans dépendance.
 */
const JAEGER = 'http://localhost:16686';
const SERVICES = ['locations', 'parc'];
const BRUIT = /^(CREATE|DROP) table/;
const SURVEILLES = ['host.name', 'process.command_args', 'process.executable.path'];

const isoDecale = (minutes) =>
  new Date(Date.now() + minutes * 60_000).toISOString().replace(/\.\d+Z$/, 'Z');

/** Les resourceSpans d'un service sur les deux dernières heures (vide si aucune trace). */
async function resourceSpans(service) {
  const url =
    `${JAEGER}/api/v3/traces?query.service_name=${encodeURIComponent(service)}` +
    `&query.num_traces=200&query.start_time_min=${isoDecale(-120)}` +
    `&query.start_time_max=${isoDecale(5)}`;
  const r = await fetch(url, { signal: AbortSignal.timeout(15000) });
  if (r.status === 404) return [];
  if (!r.ok) throw new Error(`Jaeger a répondu ${r.status} pour ${service}`);
  const corps = await r.json();
  const lots = Array.isArray(corps) ? corps : [corps];
  return lots.flatMap((lot) => lot?.result?.resourceSpans ?? []);
}

const nomService = (rs) =>
  (rs.resource?.attributes ?? []).find((a) => a.key === 'service.name')?.value?.stringValue;

for (const service of SERVICES) {
  const lots = (await resourceSpans(service)).filter((rs) => nomService(rs) === service);
  const spans = lots.flatMap((rs) => (rs.scopeSpans ?? []).flatMap((ss) => ss.spans ?? []));
  const traces = new Set(spans.map((s) => s.traceId));
  //  Une trace de bruit = une trace dont la racine (span sans parent) est CREATE/DROP.
  const bruit = new Set(
    spans.filter((s) => !s.parentSpanId && BRUIT.test(s.name)).map((s) => s.traceId),
  );
  const cles = [
    ...new Set(lots.flatMap((rs) => (rs.resource?.attributes ?? []).map((a) => a.key))),
  ].sort();

  console.log(`=== service « ${service} »`);
  console.log(`  traces sur les deux dernières heures : ${traces.size}`);
  console.log(`  dont bruit CREATE/DROP table         : ${bruit.size}`);
  console.log(`  attributs de ressource reçus (${cles.length}) :`);
  for (const cle of cles) console.log(`    ${SURVEILLES.includes(cle) ? '!' : ' '} ${cle}`);
  console.log();
}
console.log("« ! » : attribut lié au poste de travail, visé par resource/minimisation.");
