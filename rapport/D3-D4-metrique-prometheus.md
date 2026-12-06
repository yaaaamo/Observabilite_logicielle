# D3 — Concevoir une métrique · D4 — L'exposer à Prometheus

## D3. La question, et pourquoi une métrique

> Sur une période, quelle part des tentatives d'ouverture aboutit ? Quand
> elles échouent, pour quel motif, et à quelle station ?

Les journaux (`location.ouverte`, `location.refusee`) et les traces
(`location.ouverture`) répondent à « que s'est-il passé pour **cette**
tentative ». Pour un **taux** ou une **tendance**, il faudrait relire et
compter tous les événements après coup ; le coût croît avec le trafic, et les
traces peuvent être échantillonnées. Un compteur agrège à la source : son coût
ne dépend que du nombre de séries, pas du nombre de requêtes.

## La métrique

`locations.ouvertures` — compteur (`LongCounter`), unité `{ouverture}`,
incrémenté une fois par tentative dans `ServiceLocations.ouvrir`, au même
endroit que le span `location.ouverture` et le journal (succès ou `catch`).

| Dimension | Valeurs | Nombre |
|-----------|---------|--------|
| `resultat` | `ouverte`, `refusee` | 2 |
| `motif` | `aucun`, `abonne_refuse`, `station_inconnue`, `aucun_velo`, `parc_indisponible`, `parc_injoignable`, `inattendu` | 7 |
| `station.code` | les 6 codes **reconnus par le parc**, sinon `non_verifiee` | 7 |

### Cardinalité

Le produit brut serait 2 × 7 × 7 = 98, mais les combinaisons sont liées :

| `resultat` / `motif` | `station.code` possibles | Séries |
|----------------------|--------------------------|--------|
| `ouverte` / `aucun` | 6 stations | 6 |
| `refusee` / `aucun_velo` | 6 stations | 6 |
| `refusee` / `parc_indisponible` | 6 stations | 6 |
| `refusee` / `abonne_refuse`, `station_inconnue`, `parc_injoignable`, `inattendu` | `non_verifiee` | 4 |
| **Total, par instance du service** | | **22 au plus** |

**La décision qui borne la métrique** : le code de station envoyé par le
client n'est repris que si le parc l'a **reconnu** (il a retiré un vélo, ou
répondu « aucun vélo » / « hors service »). Sinon — abonné refusé avant tout
appel, station inconnue, parc injoignable — l'étiquette vaut `non_verifiee`.
Sans cette règle, n'importe qui pourrait, avec un mauvais mot de passe et des
codes inventés (`ST-AAA`, `ST-AAB`…), ouvrir une série neuve à chaque requête :
la dimension serait bornée par l'imagination de l'appelant, pas par le parc.

Jamais en dimension : `location.reference` (une valeur par location),
l'identifiant du vélo, l'abonné, ni même son domaine.

Une limite à connaître : Prometheus ajoute l'étiquette `instance`
(`service.instance.id`, un UUID neuf à chaque démarrage). Chaque redémarrage
du service ouvre donc un nouveau jeu de séries ; les anciennes deviennent
obsolètes et sortent de la rétention. Acceptable pour un service qui redémarre
rarement ; en production, on fixerait cet identifiant ou on agrégerait sans
`instance` (`sum without (instance)`).

## Résultat sur nos scénarios

Services fraîchement démarrés ; `resources/scenarios.mjs` (7 scénarios),
`scenarios/scenarios-c1.mjs` (8 et 9), puis `--parc-arrete` (10).
Lecture : `node observabilite/lire-metrique.mjs` (`preuves/d3/metrique.txt`).

| `resultat` | `motif` | `station.code` | valeur |
|------------|---------|----------------|--------|
| ouverte | aucun | ST-ARCEAUX | 1 |
| ouverte | aucun | ST-COMEDIE | 1 |
| ouverte | aucun | ST-MOSSON | 1 |
| refusee | abonne_refuse | non_verifiee | 1 |
| refusee | aucun_velo | ST-GARE | 1 |
| refusee | parc_indisponible | ST-PEYROU | 1 |
| refusee | parc_injoignable | non_verifiee | 1 |

**7 tentatives, 3 ouvertes : 43 % de réussite. 7 séries sur 22 possibles.**

### Interprétation

- Les quatre échecs ne relèvent pas de la même action :
  - **deux viennent de l'état d'une station** (`aucun_velo` à ST-GARE,
    `parc_indisponible` à ST-PEYROU) : ce sont des problèmes **d'exploitation**,
    qu'on traite en rééquilibrant les vélos ou en réparant la station, et la
    dimension `station.code` dit **où** agir ;
  - **un vient de l'utilisateur** (`abonne_refuse`) : rien à réparer côté
    service ;
  - **un vient de l'infrastructure** (`parc_injoignable`) : c'est le seul qui
    justifierait une alerte immédiate.
- Le taux de 43 % n'a pas de sens métier ici : nos scénarios ont été écrits
  pour provoquer des échecs. Sur un vrai trafic, c'est l'**évolution** qui
  compte, avec une requête du type
  `sum by (motif) (increase(locations_ouvertures_total[15m]))`.
- La métrique ne dit **pas** pourquoi une tentative précise a échoué ni
  combien de temps elle a pris : pour cela, on revient au journal et à la trace
  par le TraceId. Les trois signaux sont complémentaires.

---

## D4. Exposer la métrique à Prometheus

### Ce qui a été ajouté

- `locations` est lancé avec `-Dotel.metrics.exporter=otlp
  -Dotel.metric.export.interval=5000` : l'agent pousse ses métriques au
  Collector toutes les 5 s (`parc` garde `none`).
- Collector : un second pipeline, `metrics`, avec
  `filter/metriques-metier` (seule `locations.ouvertures` passe : l'agent
  envoie aussi des dizaines de métriques de la JVM et de HTTP),
  `resource/minimisation` et `batch`, vers l'exportateur `prometheus`
  (`:8889`).
- `prom/prometheus:v3.13.3` dans `docker-compose.yml` (port 9090), qui lit
  `collector:8889` toutes les 5 s (`observabilite/prometheus.yml`).
- Série obtenue : `locations_ouvertures_total{resultat, motif, station_code}`
  — la traduction OTLP → Prometheus remplace les points par des soulignés et
  ajoute `_total` à un compteur. Prometheus y ajoute `job="locations"`
  (`service.name`, conservé grâce à `honor_labels: true`), `instance`
  (`service.instance.id`) et `otel_scope_name="hai913i.tp3.locations"` :
  trois étiquettes à valeur unique par processus, qui ne multiplient pas les
  séries (capture : `preuves/d3/prometheus-table.png`, « Result series: 7 »).

### Topologie : avant et après

```
B1 :  agent (traces) ── OTLP push ──► Collector ──► Jaeger
                                         ▲
      navigateur (traces) ── OTLP ───────┘

D4 :  agent locations (traces + métriques) ── OTLP push ──► Collector
      agent parc (traces) ────────────────── OTLP push ──►    │   │
      navigateur (traces) ────────────────── OTLP push ──►    │   │
                                    pipeline traces  ─────────┘   └── pipeline metrics
                                          │                              │
                                          ▼                              ▼ :8889
                                        Jaeger                    Prometheus (PULL)
```

Ce qui change :

- **Le Collector devient un aiguillage** : un même récepteur OTLP alimente
  deux pipelines, chacun avec ses traitements et son backend. Les services ne
  savent pas où vont leurs données ; ajouter Prometheus n'a demandé **aucune
  modification de leur code**, seulement une option de l'agent.
- **Deux modèles de transport cohabitent** : les services *poussent* (OTLP)
  vers le Collector, Prometheus *tire* (scrape) depuis le Collector. Le
  Collector expose donc un point de lecture de plus (8889).
- **Le Collector est désormais un point de passage unique** pour les deux
  signaux : s'il s'arrête, on perd les traces *et* les métriques.

### Pourquoi un second backend a un sens

Jaeger stocke des **événements** (des spans) et répond à « que s'est-il passé
dans cette requête ». Prometheus stocke des **séries temporelles** et répond à
« combien, à quel rythme, depuis quand » : `rate`, `increase`, agrégations par
étiquette, rétention longue pour un coût fixe, et des alertes (par exemple sur
`increase(locations_ouvertures_total{motif="parc_injoignable"}[5m]) > 0`).
Demander un taux à Jaeger obligerait à compter des traces une à une, et le
résultat deviendrait faux dès qu'on échantillonne. Chaque backend est
spécialisé dans un signal ; OTLP et le Collector évitent d'instrumenter deux
fois.
