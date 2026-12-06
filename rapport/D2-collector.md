# D2 — Faire travailler le Collector

## Ce qui a été ajouté

Deux processeurs dans `velos-tp3/observabilite/otel-collector-config.yaml`,
avant `batch`, sur le pipeline des traces :

| Processeur | Traitement | Pourquoi |
|------------|------------|----------|
| `filter/bruit-demarrage` | écarte les spans dont le nom correspond à `^(CREATE\|DROP) table` (condition OTTL) | au démarrage, Hibernate crée puis détruit le schéma H2 ; l'agent en fait des traces d'un span qui ne correspondent à aucune requête d'un utilisateur et noient la liste de Jaeger |
| `resource/minimisation` | supprime `host.name`, `process.command_args`, `process.executable.path` | l'agent joint à **chaque** span le nom du poste (`Yagmurs-MacBook-Pro.local`) et la ligne de commande, qui contient le chemin du dossier personnel ; aucune des trois questions n'en a besoin, et la sentinelle ne les détecte pas (elle ne cherche que le secret et l'adresse connus) |

Ordre : `[filter/bruit-demarrage, resource/minimisation, batch]` — écarter
d'abord ce qui sera jeté, puis nettoyer, puis grouper.

## Comparaison avant / après

Même procédure des deux côtés : Jaeger redémarré, services redémarrés avec
l'agent, `node resources/scenarios.mjs`, puis
`node observabilite/inspecter-jaeger.mjs` (API v3 de Jaeger).
Sorties complètes : `preuves/d2/avant.txt`, `preuves/d2/apres.txt`.

| Mesure (service `locations`) | Avant | Après |
|------------------------------|-------|-------|
| traces dans Jaeger | 10 | **8** |
| dont traces de bruit `CREATE/DROP table` | 2 | **0** |
| attributs de ressource par span | 19 | **16** |
| `host.name`, `process.command_args`, `process.executable.path` | présents | **absents** |

Côté `parc` : 4 traces de bruit avant (deux tables, `station` et `velo`),
0 après ; mêmes 3 attributs retirés. Les sept scénarios rendent les mêmes
statuts avant et après : le Collector ne change rien au comportement.

## Ce que ces traitements font gagner

- **Confidentialité, appliquée une fois pour toutes** : trois attributs liés
  au poste disparaissent de chaque span, pour tous les services, sans
  modifier ni recompiler une ligne de leur code.
- **Lisibilité** : la liste des traces de Jaeger ne montre plus que des
  requêtes d'utilisateurs ; `lire-trace --toutes` n'affiche plus de traces
  d'un seul span sans rapport avec les scénarios.
- **Volume** : trois attributs de moins par lot exporté, et quelques traces
  de moins par démarrage.

## Ce qu'ils font perdre

- **Le masquage arrive tard.** Les attributs ont déjà quitté le processus et
  traversé le réseau jusqu'au Collector. Les retirer à la source
  (`-Dotel.resource.disabled.keys=host.name,…` sur l'agent) est plus sûr ;
  le Collector reste utile comme filet commun à tous les émetteurs, y compris
  ceux qu'on ne contrôle pas.
- **Moins de contexte en cas de pluralité.** Avec plusieurs instances d'un
  même service sur plusieurs machines, on ne saurait plus sur quel poste
  tourne une instance ; seul `service.instance.id` (un UUID) les distingue.
- **Le démarrage devient invisible.** Si la création du schéma devenait
  lente ou échouait, aucune trace ne le montrerait plus.
- **Une condition fragile.** Le filtre dépend du nom que l'agent donne aux
  spans DDL. Si une version future le change, le filtre cesse d'agir sans
  aucune erreur : d'où un script de mesure rejouable
  (`inspecter-jaeger.mjs`) plutôt qu'une vérification à l'œil.
- **Un filtre de spans, pas de traces.** Une instruction `CREATE table`
  exécutée à l'intérieur d'une requête serait retirée de sa trace et
  laisserait un trou dans l'arbre. Ce n'est pas le cas ici (le DDL n'a lieu
  qu'au démarrage), mais la règle ne le garantit pas.
- **Le Collector porte désormais de la logique** : sa configuration est
  versionnée avec le code et doit être relue et testée comme lui.

## Pourquoi pas l'échantillonnage

L'échantillonnage réduirait aussi le volume, mais au hasard : il pourrait
écarter précisément la trace d'un échec rare (Q2). Avec quelques dizaines de
traces par session, le volume n'est pas le problème ; le bruit et les
données inutiles le sont.
