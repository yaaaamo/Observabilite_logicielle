---
title: "HAI913I — TP 2 « Compréhension et architectures » — README"
author: "Yagmur AYDEMIR — Master 2 Informatique, parcours GL"
date: "Année universitaire 2026–2027"
lang: fr
---

Ce document suffit pour **reconstruire, exécuter et vérifier** l'outil à partir d'une copie fraîche des sources.

- Dépôt du TP 2 : <https://github.com/yaaaamo/Comprehension-Architectures>
- Dépôt du TP 1 (extracteur utilisé) : <https://github.com/yaaaamo/static-analysis-jdt>
- Vidéo de démonstration : <https://youtu.be/DpeFmeoScRg>

# 1. Projet

## 1.1. Ce que fait l'outil

À partir des faits d'un projet Java (classes, méthodes, graphe d'appel), l'outil :

| Étape | Traitement |
|---|---|
| A0 | charge les faits et affiche les compteurs (classes, méthodes, arcs) |
| A1 | calcule le couplage $C(A,B) = r(A,B) / \lvert E_{\text{inter}} \rvert$ entre classes |
| A2 | construit le graphe de couplage pondéré et l'exporte (CSV relisible + DOT) |
| B1 | regroupe les classes par clustering hiérarchique ascendant, lien moyen, départage déterministe |
| B2 | représente le dendrogramme et l'exporte (arbre indenté, liste des fusions, DOT) |
| B3 | coupe l'arbre selon le seuil `CP`, vérifie la contrainte $M/2$ et signale sa violation |

## 1.2. Chemin d'entrée retenu : chemin 1

Les faits sont produits par **notre extracteur du TP 1** (Eclipse JDT), exécuté sur les **sources Java** du projet
analysé. Le TP 1 est utilisé comme bibliothèque Maven (`fr.umontpellier.hai913i:hai913i-tp1-analyzer:0.1.0`) ;
aucun code du TP 1 n'est recopié.

Le chargeur du **format canonique** (trois CSV) fourni avec le squelette est conservé derrière la même
interface : il sert à la validation croisée et permet d'exécuter l'outil sur tout jeu de faits à ce format.

Un seul point d'entrée (`Main`) ; la source est choisie d'après le dossier passé en argument :

| Le dossier contient… | Source utilisée | Affichage |
|---|---|---|
| un fichier `*-classes.csv` | `Facts.load` (format canonique) | `jeu de données canonique (CSV)` |
| des sources `.java` | `Tp1FactsAdapter` (chemin 1) | `extracteur du TP 1 (JDT)` |

## 1.3. Structure et architecture

Les deux dépôts sont placés **côte à côte** dans un même dossier (c'est aussi la structure de `source/` dans
l'archive) :

```text
<racine>/
|-- static-analysis-jdt/                        TP 1 (dépendance, non modifié)
|   `-- static-analysis/
|       |-- starter/                            projet Maven du TP 1 (hai913i-tp1-analyzer)
|       `-- resources/validation/               sources Java du projet de validation
`-- Comprehension-Architectures/                TP 2
    |-- diagrammes/                             sources DOT et images des diagrammes du rapport
    |-- resources/                              faits canoniques (CSV)
    |-- sorties/                                exports produits par l'outil
    `-- starter/                                projet Maven du TP 2 (hai913i-tp2)
        |-- pom.xml
        `-- src/
            |-- main/java/hai913i/tp2/
            |   |-- Main.java                   point d'entrée unique, choix de la source
            |   |-- Facts.java                  interface d'entrée : classes, propriétaires, arcs
            |   |-- input/Tp1FactsAdapter       chemin 1 : seule classe qui connaît le TP 1
            |   |-- coupling/CouplingMatrix     A1
            |   |-- graph/WeightedGraph         A2
            |   |-- clustering/                 B1, B2 : Similarity, Cluster, Merge,
            |   |                               AgglomerativeClustering
            |   |-- cut/                        B3 : ModuleCutter, ClassModule, CutResult
            |   `-- output/                     GraphExporter, DendrogramExporter
            `-- test/
                |-- java/hai913i/tp2/...        tests JUnit (points de contrôle + invariants)
                `-- resources/facts-mini-*.csv  micro jeu de données (3 classes)
```

Chaîne de traitement : `Facts` → `CouplingMatrix` → `WeightedGraph` → `AgglomerativeClustering` (arbre de
`Cluster`) → `ModuleCutter`. Chaque étape ne reçoit que la sortie de la précédente ; le regroupement ne connaît
que des noms de classes et une fonction de similarité.

## 1.4. Entrées attendues

- **Chemin 1** : un dossier de projet Java. La racine des sources est détectée comme dans le TP 1
  (par exemple `validation/src`). Le code analysé est en Java 17.
- **Format canonique** : un dossier contenant exactement un jeu `<préfixe>-classes.csv`, `<préfixe>-methods.csv`,
  `<préfixe>-calls.csv` (séparateur `;`, en-tête, UTF-8). Format décrit dans `resources/README.txt`.

## 1.5. Sorties produites

À l'écran : les compteurs A0, le couplage (A1), le graphe (A2), la suite des fusions (B1), l'arbre (B2) et les
modules (B3). Dans le dossier `--out` (par défaut `sorties`) :

| Fichier | Contenu | Étape |
|---|---|---|
| `graphe.csv` | nœuds et arêtes pondérées, relisible par l'outil (`GraphExporter.readCsv`) | A2 |
| `graphe.dot` | graphe de couplage pour Graphviz | A2 |
| `dendrogramme.txt` | arbre indenté : identifiant, n° de fusion, similarité, membres | B2 |
| `fusions.csv` | une ligne par fusion : étape, similarité, groupes A et B | B2 |
| `dendrogramme.dot` | dendrogramme pour Graphviz (ordonnée = ordre des fusions) | B2 |
| `modules-cp<CP>.txt` | modules, taille, $C(G)$, verdict sur $M/2$ | B3 |

**Codes de sortie** : `0` exécution terminée (y compris quand $M/2$ est violée : la violation est signalée, pas
traitée comme une erreur) ; `1` arguments invalides ; `2` faits illisibles ou exports impossibles à écrire.

## 1.6. Dépendances

| Dépendance | Version | Portée |
|---|---|---|
| `hai913i-tp1-analyzer` (notre TP 1) | 0.1.0 | compilation et exécution |
| Eclipse JDT Core (via le TP 1) | 3.46.0 | compilation et exécution |
| JUnit Jupiter | 5.14.4 | tests |
| `maven-shade-plugin` | 3.6.1 | JAR exécutable autonome |

## 1.7. Limites connues

- Une seule relation est comptée : **l'appel de méthode**. Héritage, types d'attributs, de paramètres et de
  retour, instanciations et exceptions sont ignorés (§ 5.1 du sujet). D'où les classes isolées `Dvd` et
  `LoanException`.
- Héritées du TP 1 : les appels situés dans un initialiseur de champ sont ignorés ; les appels d'une classe
  anonyme sont rattachés à la méthode englobante ; les appels vers le JDK ou des bibliothèques ne créent pas
  d'arc.
- Une classe imbriquée est une classe à part entière (`library.service.LoanService.Loan`).
- L'outil produit des **modules**, pas des composants : aucune interface fournie ou requise n'est calculée.
- Une coupe qui viole $M/2$ est **rejetée et signalée**, jamais « réparée ».
- Les tests du chemin 1 supposent la structure côte à côte du § 1.3.

# 2. Environnement

| Élément | Version |
|---|---|
| JDK | Microsoft Build of OpenJDK **17.0.16** (arm64) — minimum requis : 17 |
| Maven | Apache Maven **3.9.12** |
| Bibliothèques | voir § 1.6 (Eclipse JDT Core 3.46.0, JUnit Jupiter 5.14.4) |
| Graphviz | **16.1.0** (20260904.0139) |
| Système | macOS Sonoma 14.6.1 (Apple Silicon, arm64) |
| IDE | IntelliJ IDEA (runtime JetBrains 21.0.8+9-b1038.72, aarch64), SDK du projet : JDK 17.0.16 ; Terminal (zsh) |
| Encodage | UTF-8 partout (sources, données, sortie console) |

Le JDK utilisé par le terminal **et** par Maven doit être le 17. Sous macOS :

```bash
export JAVA_HOME=$(/usr/libexec/java_home -v 17)
export PATH="$JAVA_HOME/bin:$PATH"
java -version     # openjdk version "17.0.16"
mvn -v            # Java version: 17.0.16
```

# 3. Construction

Depuis une copie fraîche, **dans cet ordre** : le TP 1 d'abord (installé dans le dépôt Maven local), puis le TP 2.

```bash
# 0. Récupérer les deux dépôts côte à côte
#    (ou décompresser source/ de l'archive : même structure)
mkdir AYDEMIR_Yagmur_HAI913I_TP2 && cd AYDEMIR_Yagmur_HAI913I_TP2
git clone https://github.com/yaaaamo/static-analysis-jdt.git
git clone https://github.com/yaaaamo/Comprehension-Architectures.git

# 1. Installer le TP 1 dans ~/.m2 (à refaire après toute modification du TP 1)
cd static-analysis-jdt/static-analysis/starter
mvn clean install -DskipTests

# 2. Construire le TP 2 : compile, exécute les tests, produit le JAR
cd ../../../Comprehension-Architectures/starter
mvn clean package
```

Résultat attendu : `BUILD SUCCESS` et `target/hai913i-tp2.jar`. Pour lancer seulement les tests :
`mvn clean test` (attention : cette commande ne produit pas le JAR).

# 4. Exécution

Toutes les commandes se lancent depuis `Comprehension-Architectures/starter`.

```text
java -jar target/hai913i-tp2.jar <dossier> [--cp <valeur>] [--out <dossier>] [--prefix <préfixe>]
```

| Argument | Rôle | Défaut |
|---|---|---|
| `<dossier>` | sources Java (chemin 1) ou dossier de faits CSV | obligatoire |
| `--cp <valeur>` | seuil de couplage interne moyen pour la coupe (B3), $\geq 0$ | `0.025` |
| `--out <dossier>` | dossier des exports | `sorties` |
| `--prefix <préfixe>` | impose le préfixe d'un jeu CSV (si le dossier en contient plusieurs) | déduit |

**Valeur de CP retenue : `0.025`.** C'est la coupe la plus fine qui respecte $M/2$ sur le projet de
validation : 7 modules pour un plafond de 7 ; dès `0.030`, la contrainte est violée.

## Exemples complets

```bash
V=../../static-analysis-jdt/static-analysis/resources/validation

# Chemin 1 (retenu) : nos faits du TP 1, CP retenu
java -jar target/hai913i-tp2.jar $V --out ../sorties --cp 0.025

# Deux autres valeurs de CP : trop grossière, puis violation de M/2
java -jar target/hai913i-tp2.jar $V --out ../sorties --cp 0.015
java -jar target/hai913i-tp2.jar $V --out ../sorties --cp 0.045

# Même chaîne depuis le jeu de faits canonique (CSV)
java -jar target/hai913i-tp2.jar ../resources --out ../sorties/csv --cp 0.025

# Images Graphviz
dot -Tpng ../sorties/graphe.dot        -o ../sorties/graphe.png
dot -Tpng ../sorties/dendrogramme.dot  -o ../sorties/dendrogramme.png
```

Extrait de la sortie (chemin 1, `--cp 0.025`) :

```text
Source des faits    : extracteur du TP 1 (JDT)
Classes             : 15
Méthodes            : 59
Arcs du graphe      : 44
...
== B3 : modules pour CP = 0.0250 ==
Module 1 : 2 classe(s), C(G) = 0.0541  {Statistics, TextUtils}
Module 2 : 1 classe(s), C(G) = sans objet  {Loanable}
Module 3 : 1 classe(s), C(G) = sans objet  {Category}
Module 4 : 2 classe(s), C(G) = 0.0270  {Member, ConsoleNotifier}
Module 5 : 7 classe(s), C(G) = 0.0335  {LibraryApp, Book, Item, Catalog, LoanService, Loan, Notifier}
Module 6 : 1 classe(s), C(G) = sans objet  {Dvd}
Module 7 : 1 classe(s), C(G) = sans objet  {LoanException}
Modules : 7   plafond M/2 = 7
Contrainte M/2 : respectée
```

# 5. Validation

**Jeux de données.** Le projet de validation du TP 1 (`static-analysis/resources/validation`, 15 classes) par
le chemin 1 ; le jeu canonique `resources/facts-validation-*.csv` ; le micro jeu
`src/test/resources/facts-mini-*.csv` (3 classes, valeurs calculées à la main dans l'annexe 1, § 2.1).

**Points de contrôle du sujet, tous atteints :**

| Point | Attendu |
|---|---|
| A0 | 15 classes, 59 méthodes, 44 arcs (chemin 1 et CSV) ; 3 / 5 / 4 sur le micro jeu |
| A1 | 7 arcs internes écartés ; $\lvert E_{\text{inter}} \rvert = 37$ ; 19 couples non nuls ; maximum Item–LoanService $= 4/37 = 0{,}1081$ ; somme des couplages $= 1$ |
| A2 | 15 nœuds, 19 arêtes ; isolées : Dvd, LoanException ; l'export se recharge à l'identique |
| B1 | 14 fusions, similarités non croissantes ; fusions 1–3 : {Item}+{LoanService} à 0,1081, {LibraryApp}+{Catalog} à 0,0811, {Item, LoanService}+{LibraryApp, Catalog} à 0,0608 ; deux dernières à 0 |
| B2 | 15 feuilles, 14 nœuds internes ; racine = les 15 classes, chacune une fois |
| B3 | `CP = 0.015` : 4 modules ; `0.025` : 7 modules (respectée) ; `0.045` : 10 modules (violée, coupe rejetée) |

**Tests automatisés** (`mvn clean test`) :

| Classe de test | Ce qu'elle vérifie |
|---|---|
| `FactsTest` | chargeur canonique sur le micro jeu (3 / 5 / 4) |
| `Tp1FactsAdapterTest` | A0 par le chemin 1 ; mêmes classes et mêmes arcs que le jeu canonique |
| `CouplingMatrixTest` | A1 ; symétrie, diagonale nulle, bornes, somme $= 1$ |
| `WeightedGraphTest` | A2 ; top 5, isolées, rechargement de l'export |
| `AgglomerativeClusteringTest` | B1 ; micro jeu, 3 premières fusions, monotonie, partition, déterminisme, formule incrémentale |
| `DendrogramTest` | B2 ; feuilles / nœuds, union disjointe des fils, racine |
| `ModuleCutterTest` | B3 ; les trois valeurs de CP, $C(G)=0{,}0335$, partition, branches, $C(G) > CP$ |

**Vérifications manuelles :**

```bash
# Déterminisme : deux exécutions identiques octet par octet
java -jar target/hai913i-tp2.jar $V --out ../sorties > ../sorties/run1.txt
java -jar target/hai913i-tp2.jar $V --out ../sorties > ../sorties/run2.txt
cmp ../sorties/run1.txt ../sorties/run2.txt && echo IDENTIQUES

# Validation croisée : chemin 1 et jeu canonique donnent les mêmes exports
cmp ../sorties/graphe.csv       ../sorties/csv/graphe.csv       && echo graphe IDENTIQUE
cmp ../sorties/fusions.csv      ../sorties/csv/fusions.csv      && echo fusions IDENTIQUES
cmp ../sorties/dendrogramme.txt ../sorties/csv/dendrogramme.txt && echo arbre IDENTIQUE
```

# 6. Dépannage

| Symptôme | Cause | Remède |
|------------------|------------|------------------|
| *Could not find artifact* `hai913i-tp1-analyzer:0.1.0` | le TP 1 n'est pas installé dans `~/.m2` | `mvn clean install -DskipTests` dans `static-analysis-jdt/static-analysis/starter`, puis relancer |
| *Unable to access jarfile* | JAR absent (`mvn clean test` supprime `target/` sans reconstruire) | `mvn clean package` |
| `SecurityException:` *Invalid signature file digest* | les JAR d'Eclipse sont signés et leurs signatures ne valent plus dans le JAR fusionné | filtre `shade` qui exclut `META-INF/*.SF`, `*.DSA`, `*.RSA`, `*.EC` (déjà présent dans `pom.xml`) |
| *release version 17 not supported*, ou `UnsupportedClassVersionError` | Maven ou `java` utilisent un autre JDK | fixer `JAVA_HOME` sur le JDK 17 (§ 2), vérifier `java -version` et `mvn -v` |
| Tests du chemin 1 en échec : dossier introuvable | les deux dépôts ne sont pas côte à côte | respecter la structure du § 1.3 |
| Dans IntelliJ, les classes du TP 1 sont en rouge | projet Maven non rechargé | Maven → *Reload All Maven Projects* ; SDK du projet = 17 |
| *Lecture des faits impossible : aucun fichier .java* (code 2) | le dossier ne contient ni sources Java ni `*-classes.csv` | passer la racine du projet Java ou le dossier des CSV |
| *plusieurs jeux de données dans …* (code 2) | plusieurs `*-classes.csv` dans le même dossier | ajouter `--prefix <préfixe>` |
| *argument inconnu* ou *valeur de* `--cp` *invalide* (code 1) | argument mal écrit | voir l'usage affiché ; `--cp` attend un nombre avec un point (`0.025`) |
| *dot: command not found* | Graphviz absent | `brew install graphviz` (macOS), ou coller le `.dot` dans un outil Graphviz en ligne |
| Accents illisibles dans la console Windows | page de codes non UTF-8 | `chcp 65001` avant l'exécution (la sortie de l'outil est en UTF-8) |
