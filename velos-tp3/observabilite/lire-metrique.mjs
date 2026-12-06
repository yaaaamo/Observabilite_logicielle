/**
 * TP3 D3/D4 — lit dans Prometheus la métrique locations.ouvertures et
 * l'imprime en tableau, avec le taux de réussite.
 *
 *     node observabilite/lire-metrique.mjs
 *
 * Le nom exact dépend de la traduction OTLP -> Prometheus (points remplacés
 * par des soulignés, suffixe _total pour un compteur) : on interroge donc
 * par expression régulière sur __name__.
 */
const PROMETHEUS = 'http://localhost:9090';
const REQUETE = '{__name__=~"locations[._]ouvertures(_total)?"}';

const r = await fetch(`${PROMETHEUS}/api/v1/query?query=${encodeURIComponent(REQUETE)}`, {
  signal: AbortSignal.timeout(10000),
});
if (!r.ok) throw new Error(`Prometheus a répondu ${r.status}`);
const series = (await r.json()).data?.result ?? [];

if (!series.length) {
  console.log('aucune série : locations a-t-il été lancé avec -Dotel.metrics.exporter=otlp,');
  console.log('des scénarios ont-ils été joués, et 10 s se sont-elles écoulées ?');
  process.exit(1);
}

const etiquette = (m, ...noms) => noms.map((n) => m[n]).find((v) => v !== undefined) ?? '?';
const lignes = series
  .map((s) => ({
    resultat: etiquette(s.metric, 'resultat'),
    motif: etiquette(s.metric, 'motif'),
    station: etiquette(s.metric, 'station_code', 'station.code'),
    valeur: Number(s.value[1]),
  }))
  .sort((a, b) => (a.resultat + a.motif + a.station).localeCompare(b.resultat + b.motif + b.station));

console.log(`métrique : ${series[0].metric.__name__}   (${series.length} série(s))`);
console.log('-'.repeat(72));
console.log(`${'resultat'.padEnd(10)} ${'motif'.padEnd(20)} ${'station'.padEnd(14)} valeur`);
for (const l of lignes) {
  console.log(`${l.resultat.padEnd(10)} ${l.motif.padEnd(20)} ${l.station.padEnd(14)} ${l.valeur}`);
}
const total = lignes.reduce((n, l) => n + l.valeur, 0);
const ouvertes = lignes.filter((l) => l.resultat === 'ouverte').reduce((n, l) => n + l.valeur, 0);
console.log('-'.repeat(72));
console.log(`tentatives : ${total}   ouvertes : ${ouvertes}   taux de réussite : ${
  total ? Math.round((100 * ouvertes) / total) : 0} %`);
