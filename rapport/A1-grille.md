# A1 — Objectifs d'observation : grille Où / Quoi / Comment

Grille établie **après** l'inventaire B1 : la colonne « agent » s'appuie sur des traces réelles
(identifiants cités), et non sur une supposition.

Conventions de nommage retenues :
- spans et événements : `domaine.operation` en snake_case, d'après l'opération **du métier**
  (jamais d'après la méthode Java ni la route HTTP) ;
- attributs : `station.code`, `location.reference`, `location.montant_eur`, etc.

---

## 1. Q1 — « Le rapport d'exploitation est lent. Où passe le temps ? »

| # | Où | Quoi | Comment | Ce que l'agent fournit déjà | Risque et traitement |
|---|----|------|---------|-----------------------------|----------------------|
| 1 | `parc` · `service/ServiceParc.indiceRotation` — c'est là que se trouve l'attente ; au-dessus (`ParcController`), le span engloberait aussi la sérialisation ; en dessous (`ParcDepotJpa`), l'attente n'y est pas | span `parc.consolidation_indice`, attribut `station.code` | **annotation** `@WithSpan` + `@SpanAttribute` : il suffit de faire apparaître une étape | le span serveur `GET /stations/{code}/indice-rotation` (515,6 ms, trace `981d18256ad3dc269d6bfb00ef8d9543`), mais ses enfants totalisent ≈ 3 ms : **≈ 512 ms sans aucun span**. L'agent dit *où* (parc), pas *quoi* | `station.code` : 6 valeurs, aucune donnée personnelle |
| 2 | `locations` · `parc/ClientParcHttp.indiceRotation` | — | **rien** | **déjà fourni par l'agent (ne pas réémettre)** : span client `GET` (tracer `java-http-client`) avec durée, URL et statut | — |
| 3 | `locations` · `service/ServiceLocations.rapport` | — | **rien** | **déjà fourni par l'agent (ne pas réémettre)** : span serveur `GET /locations/{reference}/rapport` + `LocationJpa.countByCodeDepart` | — |

## 2. Q2 — « Une location vient d'échouer. À quelle étape, et à cause de quoi ? »

| # | Où | Quoi | Comment | Ce que l'agent fournit déjà | Risque et traitement |
|---|----|------|---------|-----------------------------|----------------------|
| 4 | `locations` · `service/ServiceLocations.ouvrir` — seule couche qui voit l'enchaînement *vérifier l'abonné → retirer au parc → enregistrer* ; le contrôleur ne voit qu'une exception, `ClientParcHttp` ne voit que du HTTP | span `location.ouverture` ; attributs `station.code`, `location.reference` (si succès) ; événements `abonne.verifie`, `velo.retire` ; en cas d'échec : statut **ERROR**, `recordException`, attributs `location.motif_refus` (`abonne_refuse`, `station_inconnue`, `aucun_velo`, `parc_indisponible` — le parc a répondu 503, par exemple station hors service —, `parc_injoignable` — le parc n'a pas répondu du tout) et `location.origine_echec` (`locations` ou `parc`) | **span explicite** (porte des attributs du métier) | 401 → **un seul span, sans erreur** (trace `6cf18aee06e895ac10dc5e9651e6435f`) ; 409 → seul le span client est en erreur (trace `18bc5d8ab23fb880b237f4ab2f3c53c7`) ; 503 → erreur sur trois niveaux (trace `e74bfbc622bfe9d3202074d6d38be714`). **Aucun motif nulle part**, et un 4xx serveur n'est jamais marqué en erreur | `courriel` et `motDePasse` sont des paramètres de la méthode : **jamais** mis en attribut. Message de `AbonneRefuse` vérifié : constant, ne reprend ni l'adresse ni le secret |
| 5 | idem, dans le `catch` à l'**intérieur** de la portée du span | événement de journal `location.refusee` {`station.code`, `location.motif_refus`, `location.origine_echec`, `detail` (message du parc, codes de station seulement)} | journal structuré, **WARN** pour un refus du métier (le service continue, la faute est traduite en 4xx) ; **ERROR** pour `parc_injoignable`, avec l'exception en dernier argument (une dépendance a échoué : l'opération ne peut pas aboutir) | aucun journal | même règle : jamais la demande entière |
| 6 | `parc` · `service/ServiceParc.retirer` | événement de journal `parc.retrait_refuse` {`station.code`, `motif`} | journal structuré, **WARN** | span serveur `POST /stations/{code}/retrait` avec le code 409/503, sans le motif | aucune donnée personnelle côté parc |
| 7 | `locations` et `parc` · `api/GestionErreurs` | — | **rien** | **déjà fourni par l'agent (ne pas réémettre)** : `http.response.status_code` sur le span serveur | journaliser ici dupliquerait chaque refus |

## 3. Q3 — « Combien de locations ouvertes, depuis quelles stations, pour quels montants ? »

| # | Où | Quoi | Comment | Ce que l'agent fournit déjà | Risque et traitement |
|---|----|------|---------|-----------------------------|----------------------|
| 8 | `locations` · `service/ServiceLocations.ouvrir`, après l'enregistrement | événement `location.ouverte` {`location.reference`, `station.code`, `velo.id`, `abonne.domaine`} | journal structuré, **INFO**, émis **une seule fois** | rien : l'agent voit un `POST /locations` → 201, pas une location (route généralisée en `{code}`, trace `665b8b3f5f847226c957bfcc08420556`) | `abonne.domaine` seulement (2 valeurs, ne singularise personne). `location.reference` : forte cardinalité, **acceptable** dans un journal ou un span (une valeur par événement, nécessaire à la corrélation), **interdite** comme dimension de métrique |
| 9 | `locations` · `service/ServiceLocations.restituer`, après la clôture | événement `location.cloturee` {`location.reference`, `station.depart`, `station.arrivee`, `location.duree_minutes`, `location.montant_eur`} | journal structuré, **INFO**, une seule fois | rien : **le montant n'apparaît dans aucun span** | le montant n'est pas une donnée personnelle |

## 4. Frontal

| # | Où | Quoi | Comment | Ce que l'instrumentation automatique fournit déjà | Risque et traitement |
|---|----|------|---------|---------------------------------------------------|----------------------|
| 10 | `frontend` · `parc/parc-store.ts`, méthode `geste()` — frontière du cas d'usage, un span par **geste** et non par requête | spans `geste.rafraichir`, `geste.louer`, `geste.rendre`, `geste.voir_rapport` ; attribut `station.code` ; statut ERROR et catégorie d'échec en cas d'échec ; journal console structuré (`JournalNavigateur`) : `geste.reussi` en INFO, `geste.echoue` en WARN (`refus-du-service`) ou ERROR (`injoignable`, `inattendu`), portant `trace_id` à partir de B4. Les jalons `location.ouverte` / `location.cloturee` ne sont **pas** répétés au navigateur : le service les émet déjà une fois | span manuel + journal navigateur | l'instrumentation `fetch` produit un span par requête HTTP, sans savoir qu'un clic « Louer » en déclenche trois (ouverture + rechargement) | `parc-api.ts` envoie `ABONNE` et `MOT_DE_PASSE` : ils ne doivent jamais entrer dans un attribut ni un journal du navigateur |
| 11 | `frontend` · `parc/parc-api.ts` | — | **rien** | **déjà fourni (ne pas réémettre)** : span `fetch` + en-tête `traceparent` | — |

---

## 5. Ce que nous avons décidé de **ne pas** observer

| Donnée / point | Raison |
|----------------|--------|
| mot de passe, adresse électronique complète | interdits (§ 5.3) ; le domaine suffit à la seule question qui en dépend |
| l'objet `DemandeLocation` journalisé en entier | c'est un `record` : son `toString()` contient `motDePasse` |
| corps des requêtes et réponses HTTP | contiennent les identifiants ; l'agent ne les capture pas par défaut, nous ne l'activons pas |
| contrôleurs (`api/`) et `GestionErreurs` | route, statut et durée sont déjà sur le span serveur de l'agent |
| dépôts (`depot/jpa/`) | spans Spring Data, Hibernate et JDBC déjà produits par l'agent |
| `ServiceParc.deposer`, `stations()`, `locations()` | ne répondent à aucune des trois questions |
| une métrique de comptage | hors du socle obligatoire (bonus D3) ; Q3 se répond par les événements de journal |
| traces de démarrage `CREATE table` / `DROP table` | bruit connu, laissé tel quel ; candidat au filtrage par le Collector (bonus D2) |

## 6. Ce à quoi la télémétrie ne permettra **pas** de répondre

- Le montant **par abonné** : volontairement impossible (seul le domaine est conservé).
- Un historique au-delà de la durée de vie des fichiers de journal et du stockage en mémoire de Jaeger.
- Des agrégats en temps réel (débit, percentiles) sans la métrique du bonus D3.
