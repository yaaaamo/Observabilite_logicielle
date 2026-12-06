# Vélos en libre-service — rendu observable (HAI913I · TP 3)

Yagmur AYDEMIR — Master 2 Informatique, Génie Logiciel — Université de Montpellier

Ce dépôt contient l'application du TP 3, **rendue observable** : journaux
structurés, traces distribuées du navigateur jusqu'à la requête SQL, et
corrélation entre les deux. Ce README suffit pour reconstruire, lancer et
vérifier l'ensemble depuis une copie fraîche.

**Toutes les commandes se lancent depuis `velos-tp3/`** (le dossier `source/`
dans l'archive de rendu), sauf mention contraire.

---

## 1. Projet

### Les composants

| Processus | Port | Rôle |
|-----------|------|------|
| `frontend` | 4200 | interface web Angular ; ne parle qu'au service des locations |
| `locations` | 8080 | locations, abonnement, facturation ; seul point d'entrée du navigateur |
| `parc` | 8081 | stations et vélos ; appelé uniquement par `locations` |
| Collector OpenTelemetry | 4317 (gRPC), 4318 (HTTP) | reçoit toute la télémétrie (Docker) |
| Jaeger | 16686 | stocke et affiche les traces (Docker) |
| Prometheus | 9090 | stocke les métriques, lues sur le Collector (`:8889`) — bonus D4 (Docker) |

```
navigateur ──► locations ──► parc ──► H2          (requêtes HTTP)
    │              │           │
    └──── OTLP ────┴─── OTLP ──┴──► Collector ──► Jaeger       (traces)
         (4318)        (4317)          │
                                       └── :8889 ◄── Prometheus (métriques, pull)
```

Chaque service a sa base H2 en mémoire, recréée à chaque démarrage. Les
journaux des deux services sont écrits dans `velos-tp3/journaux/`.

### Ce qui a été modifié

| Où | Quoi |
|----|------|
| `observabilite/` | `docker-compose.yml` (Collector 0.162.0, Jaeger 2.22.0, Prometheus 3.13.3, versions épinglées), `otel-collector-config.yaml` (pipelines traces et métriques), `prometheus.yml`, outils de mesure `inspecter-jaeger.mjs` (D2) et `lire-metrique.mjs` (D3/D4) |
| `parc/` et `locations/` — `pom.xml` | BOM OpenTelemetry 1.66.0, `opentelemetry-api`, `opentelemetry-instrumentation-annotations` 2.32.0 (pour l'instrumentation manuelle seulement) |
| `*/application.properties` | journal de l'application en INFO ; console avec `trace_id`/`span_id` ; fichier `journaux/<service>.log` en JSON (format ECS) |
| `parc/…/service/ServiceParc.java` | span par annotation `parc.consolidation_indice` (Q1) ; journal WARN `parc.retrait_refuse` |
| `locations/…/service/ServiceLocations.java` | span explicite `location.ouverture` (attributs, événements, statut ERROR) ; journaux `location.ouverte`, `location.cloturee`, `location.refusee` ; compteur `locations.ouvertures` (bonus D3) |
| `locations/…/configuration/ConfigurationCors.java` | en-têtes `traceparent` et `tracestate` autorisés (propagation depuis le navigateur) |
| `frontend/src/app/core/observability/` | `telemetry-bootstrap.ts` (le seul fichier qui configure le SDK navigateur, expérimental), `observability.ts` (un span par geste), `journal-navigateur.ts` (journal JSON portant `trace_id`) |
| `frontend/src/app/parc/` | `parc-store.ts` (gestes instrumentés), `parc-page.*` (TraceId du dernier geste affiché) |
| `scenarios/scenarios-c1.mjs` | trois scénarios ajoutés (§ 5) |

Aucun comportement fonctionnel n'a changé : les 21 contrôles et les 39 tests
passent, avec et sans instrumentation.

### Limites connues

- La **restitution** n'a ni span métier ni journal de refus : un échec de
  restitution (409) se diagnostique par déduction seulement (scénario 9).
- Les traces sont stockées **en mémoire** par Jaeger : elles disparaissent à
  son redémarrage.
- L'agent ajoute à chaque span des attributs de ressource comme `host.name`
  et `process.command_args` (nom de la machine, chemin du dossier
  personnel). Le Collector les retire (bonus D2) ; ils ont toutefois déjà
  quitté le processus (voir § 9 pour les retirer à la source).
- L'instrumentation du navigateur est **expérimentale** : paquets épinglés,
  configuration isolée dans un seul fichier.

---

## 2. Environnement

Testé sur :

| Outil | Version |
|-------|---------|
| Système | macOS 14.6.1 (23G93), Apple Silicon (aarch64) |
| JDK | OpenJDK 17.0.16 (Microsoft build 17.0.16+8-LTS) |
| Maven | 3.9.12 |
| Node · npm | 20.20.2 · 10.8.2 |
| Docker · Docker Compose | 29.9.3 · v5.7.0 |
| IDE | IntelliJ IDEA 2025.2.3 Ultimate (build IU-252.26830.84) |
| Spring Boot | 4.1.1 |
| Angular | 21.2 |
| Agent Java OpenTelemetry | 2.32.0 |
| OpenTelemetry Collector | 0.162.0 (`otel/opentelemetry-collector`) |
| Jaeger | 2.22.0 (`jaegertracing/jaeger`) |
| Prometheus | 3.13.3 (`prom/prometheus`) — bonus D4 |
| API OpenTelemetry Java | 1.66.0 · annotations 2.32.0 |
| Bibliothèques navigateur | `@opentelemetry/api` 1.9.1, `browser-instrumentation` 0.8.1, `exporter-trace-otlp-http` 0.223.0, `instrumentation` 0.223.0, `resources` 2.12.0, `sdk-trace-base` 2.12.0, `sdk-trace-web` 2.12.0, `semantic-conventions` 1.43.0 |

Minimum : Java 17, Node `^20.19.0 || ^22.12.0 || ^24.0.0`, Docker en marche.

---

## 3. Construction (copie fraîche)

```bash
cd velos-tp3
mvn -f parc/pom.xml clean package          # 9 tests
mvn -f locations/pom.xml clean package     # 15 tests
cd frontend && npm ci && cd ..
node resources/telecharger-agent.mjs       # opentelemetry-javaagent.jar (non versionné)
```

`npm ci` (et non `npm install`) reconstruit exactement l'arbre de
`package-lock.json`.

---

## 4. Démarrage

L'ordre compte : l'infrastructure d'abord, puis le parc, puis les locations
(qui appellent le parc), puis le frontal.

```bash
# 0. infrastructure d'observabilité (Docker Desktop lancé)
docker compose -f observabilite/docker-compose.yml up -d

# terminal 1 — le parc, avec l'agent
node scripts/demarrer.mjs parc -javaagent:opentelemetry-javaagent.jar -Dotel.service.name=parc -Dotel.metrics.exporter=none -Dotel.logs.exporter=none

# terminal 2 — les locations, avec l'agent (traces + la métrique du bonus D3)
node scripts/demarrer.mjs locations -javaagent:opentelemetry-javaagent.jar -Dotel.service.name=locations -Dotel.metrics.exporter=otlp -Dotel.metric.export.interval=5000 -Dotel.logs.exporter=none

# terminal 3 — l'interface web
cd frontend && npm start
```

- Interface : http://localhost:4200 — Jaeger : http://localhost:16686 —
  Prometheus : http://localhost:9090
- Le démarrage est correct quand chaque service affiche
  `opentelemetry-javaagent - version: 2.32.0`.
- `-Dotel.logs.exporter=none` : les journaux restent dans des fichiers.
  `parc` n'exporte pas de métriques (`-Dotel.metrics.exporter=none`) ;
  `locations` exporte les siennes toutes les 5 s, et le Collector ne laisse
  passer vers Prometheus que `locations.ouvertures`.
- Arrêt : `Ctrl-C` dans chaque terminal, puis
  `docker compose -f observabilite/docker-compose.yml down`.

---

## 5. Scénarios

```bash
node resources/scenarios.mjs                       # les 7 scénarios fournis
node scenarios/scenarios-c1.mjs                    # scénarios ajoutés 8 et 9
node scenarios/scenarios-c1.mjs --parc-arrete      # scénario ajouté 10 (arrêter le parc avant)
```

| # | Scénario ajouté | But d'observation |
|---|-----------------|-------------------|
| 8 | rapport demandé deux fois de suite | Q1 : séparer le coût fixe (`parc.consolidation_indice` ≈ 500 ms) de l'échauffement du premier appel |
| 9 | double restitution | Q2 : un échec né dans `locations` (409), sans appel au parc |
| 10 | ouverture avec le parc arrêté | Q2 : « l'autre service ne répond pas » (ERROR, `parc_injoignable`) ≠ « il répond non » (WARN) |

`scenarios-c1.mjs` envoie lui-même un en-tête `traceparent` : il **imprime le
TraceId** de chaque requête et la commande qui relit la trace.

Pour le scénario 8, démarrer les services juste avant (sans autre appel),
sinon le premier appel n'est plus « à froid ».

---

## 6. Observabilité

### Où sont les journaux

| Source | Où | Format |
|--------|----|--------|
| `locations`, `parc` | console | lisible, avec `{trace_id=… span_id=…}` |
| `locations`, `parc` | `velos-tp3/journaux/locations.log`, `parc.log` | JSON (ECS), une ligne par événement |
| navigateur | console des outils de développement (F12) | JSON, avec `trace_id` |

Événements du métier : `location.ouverte`, `location.cloturee` (INFO),
`location.refusee` (WARN, ou ERROR si le parc est injoignable),
`parc.retrait_refuse` (WARN), `geste.reussi` / `geste.echoue` (navigateur).

### Retrouver une trace

- depuis l'interface : la page affiche « trace du dernier geste : <TraceId> » ;
- depuis un journal : le champ `trace_id` de la ligne ;
- depuis les scénarios ajoutés : le TraceId imprimé ;
- puis Jaeger → *Lookup by Trace ID*, ou en ligne de commande :

```bash
node examples/lire-trace.mjs --trace <TraceId>
node examples/lire-trace.mjs --service locations --toutes
```

### Rejouer la corrélation journal ↔ trace

```bash
node examples/relier-journal-trace.mjs --journal journaux/locations.log --trace <TraceId>
grep <SpanId> journaux/locations.log
```

Côté Java, une ligne écrite pendant `location.ouverture` porte le même
`trace_id` **et** le même `span_id` que ce span.

### Rejouer les deux diagnostics

- **Q1 (lenteur)** : redémarrer les services, lancer
  `node scenarios/scenarios-c1.mjs`, puis `lire-trace` sur les deux TraceId
  du rapport : `parc.consolidation_indice` ≈ 507–510 ms aux deux appels.
- **Q2 (échec)** : arrêter le parc, lancer
  `node scenarios/scenarios-c1.mjs --parc-arrete`, puis `lire-trace` et
  `relier-journal-trace` sur le TraceId imprimé ; comparer avec le scénario 4
  de `resources/scenarios.mjs` (même 503, mais WARN `parc_indisponible`).

Le raisonnement complet et les valeurs mesurées sont dans le compte-rendu.

---

## 7. Validation

```bash
# tests (sans service)
mvn -f parc/pom.xml test                         # 9 tests
mvn -f locations/pom.xml test                    # 15 tests
cd frontend && npm test -- --watch=false && cd ..  # 15 tests

# contrôles fonctionnels : services FRAÎCHEMENT démarrés, avec l'agent
node resources/verifier-fonctionnel.mjs         # 21 contrôles

# sentinelle de confidentialité : après des scénarios, Jaeger en marche
node resources/verifier-confidentialite.mjs --journaux journaux
```

Résultats obtenus (dossier `preuves/c3/`) : 9 + 15 + 15 tests passent,
21/21 contrôles, sentinelle OK sur 5 sources (2 fichiers de journal, spans
de `locations`, `parc` et `velos-frontend`).

Dans les tests du frontal, `trace_id` vaut `000…0` : aucun SDK n'y est
démarré, l'API OpenTelemetry est alors sans effet, ce qui est attendu.

---

## 8. Dépannage

| Symptôme | Cause | Remède |
|----------|-------|--------|
| `Cannot connect to the Docker daemon` | Docker Desktop arrêté | le lancer (`open -a Docker`), attendre, relancer `docker compose … up -d` |
| `Les deux services doivent etre demarres` | un service n'écoute pas | démarrer `parc` puis `locations` (§ 4) |
| `verifier-fonctionnel` échoue après des scénarios | l'état du parc a changé | redémarrer les deux services, relancer le contrôle en premier |
| aucun service dans Jaeger | agent absent, ou Collector arrêté | `node resources/telecharger-agent.mjs` ; vérifier `docker ps` |
| `trace_id=` vide dans la console | service lancé sans `-javaagent` | relancer avec la commande du § 4 |
| le navigateur et `locations` dans **deux** traces | `traceparent` refusé par CORS, ou navigateur non rafraîchi | vérifier `ConfigurationCors` ; recharger la page ; F12 → Network : l'en-tête `traceparent` doit partir vers 8080 |
| `lire-trace` ne trouve pas la trace | export par lots, ou Jaeger redémarré | attendre 2–3 s ; Jaeger garde ses traces en mémoire seulement |
| Collector : `references processor … which is not configured` | un processeur cité dans un pipeline n'est pas défini | comparer `service.pipelines` et `processors` dans `otel-collector-config.yaml` |
| `lire-metrique` : « aucune série » | `locations` lancé avec `metrics.exporter=none`, ou export pas encore fait | relancer avec la commande du § 4 ; attendre ≈ 10 s (export 5 s + lecture 5 s) |
| `zsh: command not found: #` | ligne de commentaire collée dans zsh | sans effet ; ne copier que les commandes |
| port 8080 ou 8081 déjà pris | ancien processus encore actif | `lsof -i :8080` puis arrêter le processus |

---

## 9. Ce qui n'est délibérément pas collecté

- mot de passe, adresse électronique complète, objet `DemandeLocation`
  entier (son `toString()` contient le mot de passe), corps HTTP ;
- seul le **domaine** de l'abonné est journalisé (`location.ouverte`) ;
- aucun journal dans les contrôleurs, les dépôts ni `GestionErreurs` :
  l'agent décrit déjà route, statut, durée et SQL (paramètres SQL masqués
  par `?`) ;
- une seule métrique, `locations.ouvertures`, aux dimensions bornées
  (bonus D3) ; les autres métriques de l'agent sont écartées par le Collector.

Pour retirer aussi les attributs de ressource liés au poste, ajouter aux deux
commandes Java :
`-Dotel.resource.disabled.keys=host.name,process.command_args,process.executable.path`.

---

## 10. Bonus

Traités : **D2, D3, D4**. Non traité : D1 (Spoon). Analyses complètes dans
`rapport/D2-collector.md` et `rapport/D3-D4-metrique-prometheus.md`.

### D2 — Faire travailler le Collector

Deux processeurs sur le pipeline des traces : `filter/bruit-demarrage`
(écarte les spans `CREATE table` / `DROP table` du démarrage) et
`resource/minimisation` (retire `host.name`, `process.command_args`,
`process.executable.path`). Rejouer la comparaison :

```bash
docker restart velos-jaeger
# redémarrer parc et locations (§ 4), puis :
node resources/scenarios.mjs
node observabilite/inspecter-jaeger.mjs     # bruit CREATE/DROP et attributs de ressource
```

Mesuré (`preuves/d2/`) : `locations` 10 → 8 traces, bruit 2 → 0, attributs de
ressource 19 → 16. Pour l'état « avant », remplacer la liste `processors` du
pipeline `traces` par `[batch]` et redémarrer le Collector.

### D3 — Une métrique

`locations.ouvertures` (compteur), dimensions `resultat` (2), `motif` (7),
`station.code` (6 codes reconnus par le parc + `non_verifiee`) : 22 séries au
plus. Le code envoyé par le client n'est repris que si le parc l'a reconnu.

### D4 — Prometheus

```bash
# services démarrés comme au § 4 (locations avec -Dotel.metrics.exporter=otlp)
node resources/scenarios.mjs
node scenarios/scenarios-c1.mjs
# arrêter le parc, puis :
node scenarios/scenarios-c1.mjs --parc-arrete
sleep 12
node observabilite/lire-metrique.mjs
```

Ou, dans http://localhost:9090 : `locations_ouvertures_total`.
Mesuré (`preuves/d3/`) : 7 tentatives, 3 ouvertes (43 %), 7 séries sur 22.

---

## 11. Structure du rendu

```
velos-tp3/        le code (source/ dans l'archive) : parc, locations, frontend,
                  observabilite, scenarios, resources, examples, scripts
preuves/          journaux, arbres de traces, captures, sorties des contrôles (a0 … c3)
rapport/          grille A1 et diagnostic C2 (sources du compte-rendu)
```

La vidéo de démonstration est référencée dans `liens.txt` et dans le
compte-rendu.
