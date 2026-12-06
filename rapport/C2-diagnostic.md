# C1 / C2 — Scénarios ajoutés et diagnostic

Toutes les durées et tous les identifiants ci-dessous sont **mesurés** : ils
proviennent des fichiers de `preuves/c1/` et `preuves/c2/`, produits par
`velos-tp3/scenarios/scenarios-c1.mjs` puis relus par
`examples/lire-trace.mjs` et `examples/relier-journal-trace.mjs`.

Le script de scénarios envoie lui-même un en-tête W3C `traceparent` : l'agent
Java **continue** cette trace au lieu d'en ouvrir une. Le TraceId est donc
connu avant de consulter Jaeger, et on le retrouve tel quel dans le journal
(par exemple `0832bdd09116d5af42bc47cbaa2f4667` pour l'ouverture du
scénario 8, ligne `location.ouverte` de `journaux/locations.log`).

---

## 1. C1 — Scénarios ajoutés

| # | Scénario | Pourquoi il est utile (but d'observation) | Signaux attendus |
|---|----------|-------------------------------------------|------------------|
| 8 | Rapport d'exploitation demandé **deux fois de suite** sur la même location, services fraîchement démarrés | Q1 : séparer le coût **fixe** de l'échauffement (premier appel après démarrage) | traces : durée de `parc.consolidation_indice` stable ; durée de `LocationJpa.countByCodeDepart` qui chute |
| 9 | **Double restitution** de la même location | Q2 : un échec qui naît dans **locations**, sans que le parc soit appelé | trace : 409, aucun span du parc ; journal : `location.cloturee` pour la 1re, rien pour la 2e |
| 10 | Ouverture de location pendant que **le parc est arrêté** | Q2 : distinguer « l'autre service répond non » de « l'autre service ne répond pas » | journal : `location.refusee` en **ERROR**, motif `parc_injoignable`, pile d'appel ; trace : span client en erreur, aucun span serveur du parc |

Résultats bruts (`preuves/c1/`) :

| Scénario | Étape | Statut | Durée | TraceId |
|----------|-------|--------|-------|---------|
| 8 | ouverture ST-MOSSON | 201 | 430 ms | `0832bdd09116d5af42bc47cbaa2f4667` |
| 8 | rapport L-0001, 1er appel | 200 | 630 ms | `6d6be197fe155607c08b9292d99bbf89` |
| 8 | rapport L-0001, 2e appel | 200 | 524 ms | `ffc12e8a245e2c466c49b75b1908e6f1` |
| 9 | ouverture ST-ARCEAUX | 201 | 23 ms | `18bfcdefc098f5c6057c1c38fb502366` |
| 9 | restitution L-0002, 1re | 200 | 77 ms | `67ba499e12a81742f103036a29bb7a55` |
| 9 | restitution L-0002, 2e | **409** | 10 ms | `0c446fb88e79760f084795dec687c040` |
| 10 | ouverture ST-COMEDIE, parc arrêté | **503** | 17 ms | `8932ac81af53ec6a46d41e19816b4552` |

---

## 2. C2 — Q1 : « Le rapport d'exploitation est lent. Où passe le temps ? »

### Symptôme

Le scénario 6 (A0) le donnait déjà comme l'opération la plus longue
(619 ms à froid, 523 ms à chaud), sans dire pourquoi : aucune ligne de
journal, aucune trace.

### Répartition mesurée (scénario 8)

| Span | 1er appel `6d6be197…` | 2e appel `ffc12e8a…` |
|------|-----------------------|----------------------|
| `GET /locations/{reference}/rapport` (locations) | **628,0 ms** (100 %) | **521,4 ms** (100 %) |
| ↳ `GET` client vers le parc (locations) | 522,7 ms (83 %) | 512,6 ms (98 %) |
| &nbsp;&nbsp;↳ `GET /stations/{code}/indice-rotation` (parc) | 520,4 ms (83 %) | 510,3 ms (98 %) |
| &nbsp;&nbsp;&nbsp;&nbsp;↳ **`parc.consolidation_indice`** (parc, span manuel) | **510,3 ms (81 %)** | **506,8 ms (97 %)** |
| &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;↳ SQL du parc (`SELECT parc.station`, `SELECT parc.velo`) | ≈ 0,2 ms | ≈ 0,1 ms |
| ↳ `LocationJpa.countByCodeDepart` (locations) | 94,0 ms (15 %), dont SQL 6,9 ms | **4,5 ms** (1 %) |

### Lecture

1. **Le temps est dans le service du parc, pas dans celui qu'on appelle.**
   83 à 98 % de la durée totale est passée sous le span serveur du parc.
   Le transport réseau locations → parc coûte ≈ 2 ms (522,7 − 520,4).
2. **Dans le parc, ce n'est ni la base ni le réseau : c'est l'étape de
   consolidation.** Le span `parc.consolidation_indice` reste à
   ≈ 507–510 ms d'un appel à l'autre, alors que le SQL qu'il contient
   ne dépasse pas 0,3 ms. C'est un coût **fixe**, structurel.
3. **Les ≈ 100 ms supplémentaires du premier appel sont de l'échauffement.**
   `LocationJpa.countByCodeDepart` passe de 94,0 ms à 4,5 ms, alors que
   sa requête SQL ne dure que quelques millisecondes : c'est la première
   exécution d'une requête dérivée par Spring Data / Hibernate dans une JVM
   neuve. Le même phénomène explique le 315 ms → 16 ms de l'ouverture en A0.

### Ce que l'instrumentation automatique seule ne permettait pas

Avant l'étape B2 (trace `981d18256ad3dc269d6bfb00ef8d9543`, B1), le span
serveur `GET /stations/{code}/indice-rotation` durait 515,6 ms mais ses
enfants totalisaient ≈ 3 ms : **≈ 512 ms sans aucun span**. L'agent disait
*où* (le parc, cette route), pas *quoi*. Le span par annotation
`@WithSpan("parc.consolidation_indice")` a fait apparaître l'étape.

### Conclusion Q1

> Le rapport est lent parce que le service du parc consolide l'indice de
> rotation en ≈ 500 ms à chaque appel (`ServiceParc.indiceRotation`,
> span `parc.consolidation_indice`). La base de données et le réseau sont
> négligeables. Optimiser les requêtes SQL ou l'appel HTTP ne changerait
> rien ; c'est la consolidation qu'il faut mettre en cache, calculer à
> l'avance ou rendre asynchrone.

---

## 3. C2 — Q2 : « Une location vient d'échouer. À quelle étape, et à cause de quoi ? »

### Les cinq échecs observés, côte à côte

| Échec | HTTP | Étape (span) | Origine | Journal | TraceId |
|-------|------|--------------|---------|---------|---------|
| abonné refusé | 401 | `location.ouverture`, avant tout appel au parc (2 spans) | **locations** | WARN `location.refusee`, `abonne_refuse` | `299c2b8883cdfb95a89521f639fbbe12` (B2) |
| station sans vélo | 409 | `location.ouverture` → retrait au parc | **parc** (répond non) | WARN `parc.retrait_refuse` `aucun_velo` (parc) **et** WARN `location.refusee` `aucun_velo`, `origine_echec=parc` (locations), **même TraceId** | `c79bd094db9247461eddcfeaa9f9832e` (A2) |
| station hors service | 503 | `location.ouverture` → retrait au parc | **parc** (répond non) | WARN `location.refusee`, `parc_indisponible`, détail « station hors service » | `67d6e35cfd8a387b5c6ea29336729ea9` (B2) |
| **parc arrêté** | **503** | `location.ouverture` → span client **sans span serveur du parc** (3 spans) | **parc** (ne répond pas) | **ERROR** `location.refusee`, `parc_injoignable`, pile `ParcIndisponible ← ResourceAccessException ← ConnectException` | `8932ac81af53ec6a46d41e19816b4552` (C1) |
| double restitution | 409 | restitution, **aucun appel au parc** (5 spans, tous dans locations) | **locations** | aucun | `0c446fb88e79760f084795dec687c040` (C1) |

### Lecture

1. **Le code HTTP ne suffit pas.** « Station hors service » et « parc
   arrêté » renvoient tous deux **503** au navigateur. La télémétrie, elle,
   les sépare : le premier est un refus (WARN, le parc a répondu), le second
   une panne (ERROR avec la pile, le span client n'a aucun enfant côté parc).
2. **L'étape se lit dans la trace, la cause dans le journal, et les deux se
   rejoignent par le TraceId.** Pour le scénario 10, l'unique ligne de
   `journaux/locations.log` portant `8932ac81…`
   (`preuves/c2/q2-journal-trace-parc-injoignable.txt`) porte aussi
   `span_id=3ead1a395fcb7656` : la ligne est écrite **dans** la portée du
   span `location.ouverture` (même mécanisme que la preuve B4,
   `f4d56917d1eb54c7`, identique dans le journal et dans Jaeger).
3. **Qui a dit non** : `location.origine_echec` (`locations` ou `parc`) sur
   le span et dans le journal. Pour le 409 « sans vélo », le parc et le
   service des locations journalisent chacun leur version du refus, reliées
   par le même TraceId.
4. **Avant B2, l'agent seul** marquait le 401 comme un succès (un seul span,
   trace `6cf18aee06e895ac10dc5e9651e6435f`) et ne montrait le 409 qu'à
   travers le span client : un 4xx n'est jamais une erreur sur un span
   serveur, selon les conventions sémantiques.

### Limite constatée (scénario 9)

La double restitution n'est diagnostiquée que **par déduction** : 409, pas
d'appel au parc, donc refus local. Aucun span métier ni journal n'en donne le
motif, parce que la grille A1 n'a instrumenté que l'ouverture (Q2 parle
d'**une location qui échoue**). Étendre `location.refusee` et un span
`location.restitution` à `ServiceLocations.restituer` serait l'étape
suivante ; nous ne l'avons pas fait, pour rester dans le périmètre de la
grille.

### Conclusion Q2

> Pour une ouverture qui échoue, la trace donne l'étape (avant le parc, au
> retrait, ou à la connexion au parc) et le journal donne la cause et
> son niveau ; le TraceId (et le SpanId côté Java) relie les deux. Le cas le
> plus instructif est le 503 : identique pour l'utilisateur, il recouvre un
> refus du parc (WARN) ou un parc injoignable (ERROR), que seule la
> télémétrie distingue.
