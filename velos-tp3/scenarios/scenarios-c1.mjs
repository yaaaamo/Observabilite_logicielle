/**
 * TP3 C1 — scénarios ajoutés, chacun avec son BUT D'OBSERVATION écrit.
 *
 *     node scenarios/scenarios-c1.mjs                  scénarios 8 et 9
 *     node scenarios/scenarios-c1.mjs --parc-arrete    scénario 10
 *
 * Chaque requête porte un en-tête `traceparent` (W3C) que ce script fabrique
 * lui-même : l'agent Java CONTINUE cette trace au lieu d'en créer une. On
 * connaît donc le TraceId avant même de regarder Jaeger, et le script
 * l'imprime avec la commande qui permet de relire la trace et le journal.
 *
 * Aucune dépendance : bibliothèque standard de Node et resources/lib.mjs.
 * À lancer depuis la racine velos-tp3/, sur des services démarrés avec
 * l'agent, le Collector et Jaeger.
 */
import { randomBytes } from 'node:crypto';

import { ABONNE, SECRET, URL_LOCATIONS, URL_PARC } from '../resources/lib.mjs';

const abonne = { courriel: ABONNE, motDePasse: SECRET };

/** Un traceparent neuf : version 00, TraceId 32 hex, SpanId 16 hex, échantillonné. */
function nouveauContexte() {
  const traceId = randomBytes(16).toString('hex');
  const spanId = randomBytes(8).toString('hex');
  return { traceId, traceparent: `00-${traceId}-${spanId}-01` };
}

/** Une requête vers le service des locations, dans une trace dont on connaît l'identifiant. */
async function appeler(chemin, { methode = 'GET', corps } = {}) {
  const { traceId, traceparent } = nouveauContexte();
  const debut = performance.now();
  const reponse = await fetch(URL_LOCATIONS + chemin, {
    method: methode,
    headers: {
      traceparent,
      ...(corps ? { 'Content-Type': 'application/json' } : {}),
    },
    body: corps ? JSON.stringify(corps) : undefined,
    signal: AbortSignal.timeout(20000),
  });
  const texte = await reponse.text();
  const duree = Math.round(performance.now() - debut);
  let json = null;
  try {
    json = texte ? JSON.parse(texte) : null;
  } catch {
    json = null;
  }
  return { statut: reponse.status, corps: json, duree, traceId };
}

/**
 * Vrai si le service ÉCOUTE, quel que soit le statut : parc arrêté, le
 * service des locations répond 503 à /stations, mais il est bien démarré.
 */
async function repond(url) {
  try {
    await fetch(url + '/stations', { signal: AbortSignal.timeout(3000) });
    return true;
  } catch {
    return false;
  }
}

function ligne(etape, r) {
  console.log(
    `  ${etape.padEnd(34)} ${String(r.statut).padEnd(4)} ${String(r.duree).padStart(5)} ms   trace ${r.traceId}`,
  );
}

function aRegarder(...lignes) {
  console.log('  à regarder :');
  for (const l of lignes) console.log('    ' + l);
  console.log();
}

// --------------------------------------------------------------------------

const SCENARIOS = {
  8: {
    nom: '8. rapport, deux fois de suite',
    but:
      "Q1 — séparer le coût FIXE de l'échauffement. Dans la trace : " +
      'parc.consolidation_indice reste ≈ 500 ms aux deux appels, ' +
      'alors que LocationJpa.countByCodeDepart chute au second (échauffement de la JVM/Hibernate).',
    async joue() {
      const ouverture = await appeler('/locations', {
        methode: 'POST',
        corps: { codeStation: 'ST-MOSSON', ...abonne },
      });
      ligne('ouverture (ST-MOSSON)', ouverture);
      const ref = ouverture.corps?.reference;
      if (!ref) throw new Error('ouverture refusée : ' + ouverture.statut);
      const r1 = await appeler(`/locations/${ref}/rapport`);
      ligne(`rapport ${ref} — 1er appel`, r1);
      const r2 = await appeler(`/locations/${ref}/rapport`);
      ligne(`rapport ${ref} — 2e appel`, r2);
      aRegarder(
        `node examples/lire-trace.mjs --trace ${r1.traceId}`,
        `node examples/lire-trace.mjs --trace ${r2.traceId}`,
      );
    },
  },

  9: {
    nom: '9. restitution, deux fois',
    but:
      'Q2 — un échec qui vient de LOCATIONS, pas du parc. Dans la trace du 2e appel : ' +
      'statut 409, LocationJpa.findById, et AUCUN appel au parc. ' +
      "Révèle aussi une limite assumée : la restitution n'a ni span métier ni journal de refus.",
    async joue() {
      const ouverture = await appeler('/locations', {
        methode: 'POST',
        corps: { codeStation: 'ST-ARCEAUX', ...abonne },
      });
      ligne('ouverture (ST-ARCEAUX)', ouverture);
      const ref = ouverture.corps?.reference;
      if (!ref) throw new Error('ouverture refusée : ' + ouverture.statut);
      const corps = { codeStation: 'ST-COMEDIE' };
      const r1 = await appeler(`/locations/${ref}/restitution`, { methode: 'POST', corps });
      ligne(`restitution ${ref} — 1re`, r1);
      const r2 = await appeler(`/locations/${ref}/restitution`, { methode: 'POST', corps });
      ligne(`restitution ${ref} — 2e`, r2);
      aRegarder(
        `node examples/lire-trace.mjs --trace ${r2.traceId}`,
        `grep ${r1.traceId} journaux/locations.log     (location.cloturee)`,
      );
    },
  },

  10: {
    nom: '10. location pendant que le parc est arrêté',
    but:
      "Q2 — l'autre service ne répond PAS (≠ il répond non). Dans le journal : " +
      'location.refusee en ERROR, motif parc_injoignable, avec la pile. Dans la trace : ' +
      'location.ouverture en erreur, span client sans span serveur du parc.',
    async joue() {
      const r = await appeler('/locations', {
        methode: 'POST',
        corps: { codeStation: 'ST-COMEDIE', ...abonne },
      });
      ligne('ouverture (ST-COMEDIE), parc arrêté', r);
      aRegarder(
        `node examples/lire-trace.mjs --trace ${r.traceId}`,
        `node examples/relier-journal-trace.mjs --journal journaux/locations.log --trace ${r.traceId}`,
      );
    },
  },
};

// --------------------------------------------------------------------------

const parcArrete = process.argv.includes('--parc-arrete');

if (!(await repond(URL_LOCATIONS))) {
  console.error('Le service des locations doit être démarré (port 8080), avec l agent.');
  process.exit(1);
}
const parcRepond = await repond(URL_PARC);
if (parcArrete && parcRepond) {
  console.error('Scénario 10 : arrêtez d abord le service du parc (Ctrl-C dans son terminal).');
  process.exit(1);
}
if (!parcArrete && !parcRepond) {
  console.error('Scénarios 8 et 9 : le service du parc doit être démarré (port 8081).');
  process.exit(1);
}

const aJouer = parcArrete ? [10] : [8, 9];
for (const n of aJouer) {
  const s = SCENARIOS[n];
  console.log(`=== ${s.nom}`);
  console.log(`  but : ${s.but}`);
  await s.joue();
}
console.log('Laisser 2 à 3 secondes au Collector avant de relire les traces.');
