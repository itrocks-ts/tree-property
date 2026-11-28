# Spécification de tree-property
Ce document couvre le modèle, le stockage et la maintenance de l’arborescence. La spécification de
tree-list décrit son affichage, le filtrage et la recette commune.

Les sections numérotées reprennent le cahier initial. La section sur Nested Set consigne l’extension décidée
ensuite et précise le périmètre actuel.

## 1. Objectif

Permettre de représenter et d'afficher sous forme arborescente des objets métier possédant une relation hiérarchique récursive.

Le premier cas d'utilisation est un logiciel de gestion de projet dans lequel il n'existe pas de distinction entre projets et tickets. Chaque ticket peut contenir des sous-tickets, sans limitation fonctionnelle du nombre de niveaux.

La fonctionnalité doit cependant être entièrement générique et indépendante de ce cas d'utilisation.

Elle doit notamment permettre de gérer efficacement des ensembles de plusieurs dizaines de milliers d'objets, par exemple 60 000 tickets.

## 2. Principes de développement

Avant toute implémentation, étudier les packages existants d'IT.rocks, leurs conventions, leurs mécanismes d'extension et leurs interactions.

Respecter les principes suivants :

- Privilégier l'implémentation la plus simple répondant correctement aux besoins.
- Produire un code lisible, solide, maintenable et correctement découpé.
- Utiliser un vocabulaire clair, précis et cohérent avec celui du framework.
- Séparer clairement les responsabilités.
- Minimiser le nombre d'abstractions, d'interfaces et de niveaux d'indirection.
- Réutiliser les fonctionnalités et mécanismes d'extension existants.
- Éviter les généralisations prématurées.
- Ne pas introduire de complexité destinée à répondre à des besoins hypothétiques.
- Minimiser les modifications des packages existants.
- Respecter les conventions de développement, de documentation et de test d'IT.rocks.

La simplicité ne doit pas se faire au détriment de la robustesse, de la lisibilité ou de la cohérence des données.

- Implémenter exclusivement les fonctionnalités explicitement décidées
  dans ces spécifications.
- Ne pas ajouter de fonctionnalités à l'initiative de l'agent,
  même si elles semblent utiles, pertinentes ou faciles à réaliser.
- Ne pas anticiper les besoins futurs.
- Si un besoin fonctionnel supplémentaire apparaît au cours du
  développement, le soumettre à validation avant toute implémentation.
- Distinguer les décisions techniques nécessaires à la réalisation
  des fonctionnalités des décisions fonctionnelles, qui restent
  du ressort du commanditaire.

## 3. Organisation des packages

Créer deux packages distincts :

### @itrocks/tree-property

Responsable de la définition des propriétés arborescentes, du calcul des données associées et de leur maintenance, notamment lors de la persistance des objets.

Ce package ne doit avoir aucune dépendance envers les fonctionnalités d'affichage des listes.

### @itrocks/tree-list

Extension optionnelle de `@itrocks/list`, responsable de la représentation graphique des arborescences dans les listes et de son intégration avec les fonctionnalités existantes.

Ce package exploite les fonctionnalités de `@itrocks/tree-property`.

L'installation de ces packages doit rester facultative.

## 4. Déclaration d'une arborescence dans un objet métier

Une arborescence repose sur deux propriétés explicitement déclarées dans la classe métier :

- Une propriété représentant la relation vers l'objet parent.
- Une propriété contenant les données calculées nécessaires à la représentation et au tri de l'arborescence.

Le package `@itrocks/tree-property` fournit un décorateur `Tree`, appliqué à la propriété contenant les données arborescentes.

Le paramètre du décorateur désigne la propriété représentant la relation parent.

Exemple de principe :

```ts
import type { Binary } from '@itrocks/property-type'

class Ticket
{
    parent?: Ticket

    @Tree('parent')
    tree?: Binary
}
```

La propriété arborescente est optionnelle et de type `Binary`. Le décorateur déclare sa capacité et son unicité.

### 4.1. Propriétés explicites

Les deux propriétés sont explicitement déclarées dans la classe métier.

Le décorateur `Tree` ne crée pas de propriété supplémentaire, implicite ou virtuelle.

Cette décision permet de conserver les mécanismes existants de réflexion, de déclaration des propriétés et de génération du schéma de base de données.

Il ne faut pas introduire de mécanisme générique de propriétés implicites pour répondre à ce besoin.

### 4.2. Nommage

La propriété représentant l'arborescence peut porter n'importe quel nom valide.

Le nom `tree` est une convention possible, mais n'est pas imposé.

Le paramètre du décorateur `Tree` désigne la propriété parent et non le nom de la propriété arborescente.

### 4.3. Plusieurs arborescences

Une même classe peut déclarer plusieurs arborescences indépendantes.

Exemple de principe :

```ts
import type { Binary } from '@itrocks/property-type'

class Item
{
    functionalParent?: Item

    @Tree('functionalParent')
    functionalTree?: Binary

    organizationalParent?: Item

    @Tree('organizationalParent')
    organizationalTree?: Binary
}
```

Chaque arborescence possède ses propres données calculées, son propre stockage et sa propre maintenance.

Les différentes arborescences ne doivent pas interférer entre elles.

### 4.4. Métadonnées

Utiliser `@itrocks/decorator` et les mécanismes de réflexion existants pour déclarer, stocker et consulter les métadonnées associées au décorateur `Tree`.

Ne pas introduire de mécanisme parallèle de gestion des métadonnées.

## 5. Package @itrocks/tree-property

### 5.1. Responsabilités

Le package est responsable :

- Du décorateur `Tree`.
- De l'association entre une propriété arborescente et sa propriété parent.
- Du calcul des données arborescentes.
- De leur actualisation lors des modifications des objets.
- De la maintenance des données arborescentes des descendants.
- De la prévention des cycles.
- Des transformers nécessaires au stockage MySQL.
- De la reconstruction des données arborescentes existantes.

### 5.2. Modification de la propriété parent

Le décorateur doit permettre la mise en place du comportement nécessaire lors de la modification de la propriété parent, notamment au moyen d'un setter si cela correspond aux mécanismes existants du framework.

Distinguer les modifications réalisées en mémoire des opérations nécessitant un accès à la base de données.

Une affectation de propriété ne doit pas provoquer implicitement une série d'écritures en base.

La maintenance des données persistées doit intervenir dans le cadre des opérations de persistance appropriées.

Veiller à préserver les comportements existants des propriétés concernées.

### 5.3. Intégration avec MySQL

Le package fournit les transformers nécessaires à la persistance et à la maintenance des données arborescentes dans MySQL.

Utiliser les mécanismes de transformation et d'extension existants d'IT.rocks.

La propriété arborescente étant explicitement déclarée dans la classe métier, sa colonne doit être créée par les mécanismes habituels de MySQL Maintainer.

Prévoir une indexation adaptée aux opérations de tri et de recherche nécessaires.

Ne pas introduire de connaissance spécifique des arborescences dans MySQL Maintainer, dans le système de réflexion ou dans les autres packages fondamentaux.

Si une évolution de l'un de ces packages s'avère indispensable, elle doit rester minimale, générique et justifiée.

### 5.4. Cohérence des données

Garantir la cohérence des données arborescentes lors des opérations suivantes :

- Création d'un objet racine.
- Création d'un objet enfant.
- Modification de la relation parent.
- Déplacement d'une branche complète.
- Modification d'une propriété influençant l'ordre de tri.
- Suppression d'un objet.
- Reconstruction d'une arborescence existante.

Les mises à jour portant sur plusieurs objets doivent être réalisées de manière transactionnelle lorsque cela est nécessaire.

Les accès concurrents ne doivent pas produire de chemins incohérents ou de positions incompatibles.

Interdire les relations circulaires, notamment lorsqu'un objet devient son propre parent ou est déplacé sous l'un de ses descendants.

Respecter les règles existantes du framework concernant la suppression des objets et de leurs relations. Ne pas introduire arbitrairement une suppression en cascade ou un déplacement automatique des enfants.

## 6. Algorithme de gestion des arborescences

### 6.1. Isolation de l'algorithme

Le calcul et la maintenance des données arborescentes doivent être isolés derrière un port clairement défini, conformément aux principes de l'architecture hexagonale.

Fournir une implémentation concrète de ce port pour la première version.

L'objectif est de pouvoir expérimenter ou remplacer ultérieurement l'algorithme sans remettre en cause le décorateur `Tree`, les classes métier ou le fonctionnement général des listes.

Ne pas introduire de classe nommée `Strategy`, de factory, de registre d'algorithmes ou d'autre abstraction supplémentaire sans nécessité démontrée.

Un port et une implémentation concrète doivent suffire pour la première version.

Le découpage exact des opérations du port doit être déterminé après étude des besoins réels de l'implémentation et des conventions d'IT.rocks.

### 6.2. Algorithme initial : Materialized Path

L'algorithme retenu pour la première version est celui du chemin matérialisé, ou Materialized Path.

Chaque objet contient une donnée représentant son chemin depuis la racine de l'arborescence.

Cette donnée doit permettre :

- De restituer l'ordre arborescent par un tri SQL.
- D'identifier les relations hiérarchiques nécessaires à l'affichage.
- De retrouver efficacement les descendants d'un objet.
- De limiter les mises à jour nécessaires lors des modifications de l'arborescence.

Les identifiants des objets dans IT.rocks sont des entiers.

Cependant, le chemin ne doit pas être construit uniquement à partir des identifiants des objets, car l'ordre des frères doit respecter l'ordre de tri métier de la classe.

### 6.3. Ordre des objets frères

Les objets partageant un même parent doivent être ordonnés selon l'ordre de tri défini pour leur classe.

Utiliser les mécanismes existants d'IT.rocks, notamment le décorateur `Sort` et la fonction `sortOf`.

Cet ordre peut dépendre :

- D'une propriété textuelle.
- D'une date.
- D'une propriété numérique.
- De plusieurs propriétés.
- Des directions de tri définies pour ces propriétés.

Les objets racines sont également ordonnés selon ces règles.

Prévoir un départage déterministe lorsque plusieurs objets possèdent les mêmes valeurs pour les critères de tri.

La donnée arborescente doit refléter cet ordre de telle manière qu'un tri SQL ascendant sur cette donnée restitue l'arborescence complète, chaque parent précédant ses descendants.

### 6.4. Numérotation des positions

Une approche envisagée consiste à attribuer à chaque objet une position parmi ses frères et à construire le chemin matérialisé à partir de ces positions successives.

Une numérotation espacée, par exemple 1000, 2000, 3000, permet d'insérer des objets entre deux positions existantes sans renuméroter systématiquement les autres objets.

Lorsque l'espace disponible est épuisé, une renumérotation des positions concernées peut devenir nécessaire.

Cette technique est une piste d'implémentation privilégiée, mais ne constitue pas une contrainte stricte.

L'agent doit retenir une implémentation simple et robuste, après étude des contraintes de stockage, des opérations SQL et des mécanismes existants.

### 6.5. Format de stockage

Le format exact du chemin matérialisé n'est pas imposé.

Il doit être choisi de manière à garantir :

- Un ordre SQL cohérent avec l'ordre arborescent.
- Une représentation non ambiguë des différents niveaux.
- Une recherche efficace des descendants.
- Une indexation adaptée.
- Une profondeur suffisante pour les usages envisagés.
- Une maintenance efficace des chemins.

Tenir compte des limites MySQL relatives aux types de colonnes, aux longueurs de clés indexées et aux collations.

Ne pas exposer inutilement les détails de cet encodage aux autres packages.

### 6.6. Performances en écriture

Une création ou une modification ordinaire ne doit pas entraîner une reconstruction complète de l'arborescence.

Une modification n'ayant aucune incidence sur la relation parent ou l'ordre des objets ne doit pas provoquer de recalcul inutile.

Lorsqu'un objet change de position ou de parent, limiter les mises à jour aux objets effectivement concernés.

Privilégier, lorsque cela est pertinent, les opérations SQL ensemblistes plutôt que le chargement et la sauvegarde individuels de tous les descendants.

Le déplacement d'une branche importante peut nécessiter la mise à jour de nombreux objets. Ce coût doit rester proportionné à l'opération réalisée.

### 6.7. Reconstruction

Prévoir un mécanisme permettant de reconstruire intégralement les données arborescentes à partir des relations parent et de l'ordre de tri métier.

Ce mécanisme doit notamment permettre :

- L'initialisation des données arborescentes d'objets existants.
- La réparation de données incohérentes.
- La reconstruction après modification de l'ordre de tri de la classe.
- Une éventuelle migration vers un autre algorithme ou format de stockage.

Ne pas imposer dès maintenant un mécanisme complexe de migration automatique entre algorithmes.

## Précisions convenues pendant le développement

- La colonne arborescente provient de la propriété `Binary` déclarée par la classe métier. La réflexion de
  schéma reconnaît ce type, la capacité et l’unicité déclarées par `@Tree`.
- L’adaptateur utilise les transactions génériques empilées de `@itrocks/mysql`, selon le principe étudié dans
  Boust. Le code de transaction et de verrouillage appartient à des modules distincts de `@itrocks/mysql`. Les
  appels imbriqués partagent la connexion et la transaction. Un échec imbriqué invalide la transaction englobante.
- Le verrou nommé est pris pour la table issue de la classe `@Store` dans la base concernée. Lorsqu’une
  renumérotation est en cours, la suivante attend la fin de cette opération avant de modifier les rangs. Le verrou
  est conservé le temps de l’opération ou de sa transaction englobante et borne l’attente avec un délai.
- Le choix actuel privilégie une transaction courte pour les écritures usuelles. La renumérotation et les
  changements de chemins qu’elle entraîne sont validés ensemble. Le commit publie le nouvel ordre en une fois,
  ce qui garde les lecteurs sur les chemins précédemment validés pendant l’opération.
- Un `VARBINARY(3000)` stocke les segments. Un segment occupe un ou trois octets, selon le rang. Le pas visé
  de 256 n’élargit pas un segment, et cède la place à l’espace effectivement disponible lors d’une insertion entre
  deux voisins. Le calcul du parent et de la profondeur est encapsulé dans le package.
  [Chemin matérialisé](../src/materialized-path.ts) · [Transformers SQL](../src/transformers.ts)

## Ajout de Nested Set à intervalles espacés

Le périmètre actuel comprend deux implémentations du stockage. Materialized Path reste disponible. Nested Set
attribue à chaque objet des bornes gauche et droite. La borne gauche pilote l’ordre SQL des lignes, et les bornes
d’un descendant se trouvent à l’intérieur de celles de son ancêtre. Des intervalles espacés conservent une réserve
pour les insertions et les déplacements. Le résultat attendu présente les mêmes parents et le même ordre métier
dans les deux formats.

Le choix de l’algorithme se fait en activant son import et son export dans `algorithm.ts`. Les deux
implémentations passent par le même port de persistance et utilisent la propriété arborescente explicite et la
colonne générée par MySQL Maintainer. Le paramétrage de chaque modèle métier et la configuration de List restent
identiques. Après un changement d’implémentation, reconstruire à partir des relations parent et de l’ordre métier
via `rebuildTrees`. Coordonner l’arrêt des écritures sur l’ancien format, le déploiement et la reconstruction
avant la reprise des écritures. [Point de sélection](../src/algorithm.ts)

Dans le format retenu, Nested Set utilise un enregistrement binaire de 24 octets qui contient l’intervalle et les
informations nécessaires à la lecture. Le codec réserve 48 bits à chaque borne, 32 bits à chaque identifiant et
24 bits à la profondeur. La présentation reçoit la clé stable de l’objet, la clé de son parent et
sa profondeur par les fonctions d’accès du package. Materialized Path fournit les mêmes informations avec ses
clés dérivées de préfixes. Le tri, la maintenance et l’encodage appartiennent à tree-property.
[Codec Nested Set](../src/nested-set.ts) · [Adaptateur Nested Set](../src/mysql-nested-tree.ts)

### Comparaison à vérifier sur le même arbre

| Cas | Materialized Path | Nested Set espacé | Mesure |
| --- | --- | --- | --- |
| Lecture d’une liste | Tri de la colonne binaire par chemin | Tri de la même colonne par borne gauche | Premier lot, lot à grand décalage, plan d’index avec et sans filtre |
| Recherche des descendants | Plage de préfixe | Plage de bornes gauches dans l’intervalle de l’ancêtre | Plan SQL et nombre de lignes examinées pour des branches de tailles différentes |
| Insertion et reclassement de frères | Calcul de rang entre voisins, puis renumérotation de la fratrie quand l’espace manque | Allocation dans un intervalle libre, puis réallocation du périmètre nécessaire quand l’espace manque | Lectures, lignes modifiées, nombre de requêtes et temps de verrouillage jusqu’au commit |
| Déplacement d’un sous-arbre | Réécriture du préfixe de la branche | Attribution des nouvelles bornes aux nœuds déplacés et validation de la réserve des zones touchées | Déplacement dans une réserve suffisante, puis cas qui impose une redistribution |
| Reconstruction | Calcul des rangs et chemins depuis les liens métier | Calcul des bornes et métadonnées depuis les mêmes liens métier | Durée, volume des écritures et identité de l’ordre obtenu |
| Taille et profondeur | Un à trois octets par niveau, jusqu’à la limite du champ | 24 octets par objet, avec une réserve et des bornes de taille finie | Longueur réelle sur un arbre équilibré, une chaîne profonde et une fratrie large |

Le test compare environ 60 000 objets issus des mêmes relations parent, dans la même base et avec les mêmes
clés de tri. Il reconstruit chaque variante avant de mesurer. Répéter l’essai sur une structure équilibrée, une
fratrie très large, une branche profonde et une suite de déplacements réels. Relever aussi la durée de blocage
d’un second écrivain et vérifier les invariants après une annulation. Pour chaque déplacement, comparer les lignes
modifiées dans la branche et hors de celle-ci. Les réserves réduisent certaines réallocations, et le résultat
dépend de la forme de l’arbre et du profil des écritures.

## 11. Tests

Prévoir des tests automatisés conformes aux pratiques existantes d'IT.rocks.

### 11.1. Tests de tree-property

Couvrir notamment :

- Une arborescence vide.
- Un objet racine unique.
- Plusieurs objets racines.
- Plusieurs niveaux de profondeur.
- L'ordre des frères défini par `Sort` et `sortOf`.
- Les critères de tri multiples.
- Les égalités entre critères de tri.
- L'insertion avant, après et entre des frères existants.
- La modification d'une propriété intervenant dans le tri.
- La modification d'une propriété sans incidence sur le tri.
- Le déplacement d'un objet sans descendant.
- Le déplacement d'une branche complète.
- Le déplacement d'un enfant vers la racine.
- Le déplacement d'une racine sous un autre objet.
- La prévention des cycles.
- La suppression selon les règles de persistance existantes.
- La reconstruction complète des données arborescentes.
- La cohérence transactionnelle.
- Plusieurs arborescences indépendantes dans une même classe.

### 11.3. Performances

Évaluer le comportement sur un jeu de données représentatif d'environ 60 000 objets.

Vérifier notamment :

- Le temps de chargement initial d'une liste arborescente.
- Le chargement progressif des résultats.
- L'insertion d'un objet.
- La modification d'une propriété de tri.
- Le déplacement d'une branche.
- La reconstruction complète.
- L'utilisation effective des index MySQL.
- L'absence de parcours intégral inutile de l'arborescence lors des opérations courantes.

Aucun objectif chiffré de temps d'exécution n'est imposé à ce stade.

L'objectif est de vérifier que l'algorithme choisi reste adapté à des volumes importants et d'identifier ses éventuelles limites avant d'envisager des optimisations supplémentaires.

## 12. Déroulement du développement

Procéder dans l'ordre suivant :

1. Étudier l'architecture et les mécanismes d'extension existants d'IT.rocks.
2. Identifier les packages et les fonctionnalités réutilisables.
3. Déterminer le contrat minimal du port de calcul et de maintenance des données arborescentes.
4. Implémenter `@itrocks/tree-property`.
5. Implémenter et tester le stockage MySQL et la maintenance des chemins.
6. Valider le comportement et les performances de l'algorithme.
7. Implémenter `@itrocks/tree-list` en exploitant les mécanismes d'extension de List.
8. Tester le rendu, les tris, les filtres et le défilement continu.
9. Vérifier l'absence de régressions dans les packages existants.
10. Documenter les deux packages conformément aux conventions d'IT.rocks.

En cas de difficulté nécessitant une modification significative d'un package fondamental, une nouvelle abstraction importante ou une remise en cause des décisions fonctionnelles, exposer le problème et les alternatives avant d'engager cette modification.

## Relecture critique

### Priorité haute

- **Renumérotation de frères aux chemins courts.** Une version de travail choisissait le même préfixe temporaire
  pour tous les anciens chemins de même longueur inférieure à cinq octets. Deux frères à chemin de trois octets
  pouvaient ainsi entrer en conflit sur l’index unique. La recette doit forcer ce cas, y compris avec des descendants,
  puis comparer les chemins et l’ordre métier après la renumérotation. [Adaptateur MySQL](../src/mysql-tree.ts)
- **Écritures parallèles dans la même transaction.** Deux appels métier parallèles partageant le même contexte
  peuvent réutiliser l’acquisition du verrou nommé. L’isolation entre connexions ne suffit donc pas à démontrer
  l’ordre de leurs lectures et écritures sur cette connexion. Tester deux insertions ou déplacements simultanés
  dans une transaction existante, ainsi que leur enchaînement après un échec.
- **Annulation de la transaction englobante.** Tester la cohérence en mémoire quand une écriture réussie est suivie
  d’une exception dans la transaction qui l’appelle. Un identifiant ou un chemin conservé sur un objet dont
  l’insertion a été annulée peut faire échouer sa prochaine sauvegarde. [Adaptateur](../src/mysql.ts)

La recette finale MySQL vérifie le rééquilibrage, deux sauvegardes concurrentes à l’intérieur d’un même verrou
de classe et la restauration d’identifiant et de chemin après annulation externe. Elle passe avec les deux
algorithmes. [Test d’intégration](../test/mysql-tree.test.js)

### Limites d’exploitation à caractériser

- **Index et profondeur.** En Materialized Path, les 3 000 octets permettent entre 1 000 et 3 000 niveaux selon la
  longueur des segments. Dans Nested Set, la profondeur occupe une taille fixe dans l’enregistrement d’un nœud.
  La capacité de son espace d’intervalles et la réserve par branche constituent des limites distinctes à vérifier.
  Un déplacement peut augmenter la longueur de tous les chemins d’une branche. Il faut tester une chaîne proche
  de la limite et la réponse lorsqu’un déplacement la dépasse. L’index intégral demande un environnement InnoDB
  compatible. MySQL indique 3 072 octets pour les pages de 16 Kio avec format `DYNAMIC` ou `COMPRESSED`,
  1 536 ou 768 octets sur des configurations à pages plus petites, et 767 octets en format `COMPACT` ou
  `REDUNDANT`. [Limites InnoDB](https://dev.mysql.com/doc/refman/8.0/en/innodb-limits.html)
- **Coût d’une forte contention.** Dans l’adaptateur, un déplacement courant réécrit les descendants par plage de
  préfixes. Une renumérotation peut lire la fratrie entière, puis déplacer deux fois chaque préfixe modifié. La
  reconstruction travaille sur toute la table avec des écritures par lots. Mesurer la pire fratrie attendue, la durée
  du verrou, l’attente du second rédacteur et les plans `EXPLAIN` en plus d’un arbre équilibré. [Adaptateur MySQL](../src/mysql-tree.ts)
- **Comparaison des formats.** Avec Nested Set et une réserve suffisante, les intervalles extérieurs peuvent rester
  en place. Une branche déplacée peut toutefois demander de modifier chacun de ses descendants. Une réserve saturée
  peut élargir le périmètre réécrit. L’adaptateur remonte jusqu’à un ancêtre disposant de place et peut reconstruire
  toute la forêt au niveau racine. La taille constante de 24 octets est avantageuse au-delà de 24 octets de chemin
  matérialisé. Les chemins courts occupent souvent moins d’espace. [Adaptateur Nested Set](../src/mysql-nested-tree.ts)
- **Intégrité des intervalles.** L’index unique couvre l’enregistrement binaire complet. En Nested Set, deux objets
  avec une même borne gauche auraient des enregistrements distincts si leurs identifiants diffèrent. La recette doit
  vérifier l’unicité des bornes, l’inclusion des descendants et la disjonction des branches voisines après les
  écritures concurrentes et après les reprises. [Codec Nested Set](../src/nested-set.ts)
- **Ordre dépendant d’autres objets.** Les clés de tri sont relues lors de la sauvegarde de l’objet arborescent.
  Si une clé traverse une relation et que la cible change dans une opération indépendante, l’adaptateur de l’arbre
  ne reçoit pas cette sauvegarde. Cadrer les clés relationnelles prises en charge et valider ce cas ou documenter
  le moment où une reconstruction est nécessaire. [Écriture d’un objet arborescent](../src/mysql.ts)
- **Initialisation.** Les objets antérieurs à la déclaration de `@Tree` ont besoin d’une reconstruction. Un changement
  de l’ordre métier ou du format de chemin a le même effet. Une opération démarrée dans une transaction externe
  suppose le schéma disponible avant cette transaction pour préserver les garanties de validation et d’annulation.

## Comparaison sur 60 000 tickets

Les deux essais utilisent le même jeu synthétique de 60 000 tickets, avec 107 niveaux au maximum, sur
MySQL 8.0.46 et InnoDB. Une exécution par méthode donne les ordres de grandeur suivants. Le stockage
mesuré est celui des chemins seuls, hors index.

| Mesure | Materialized Path | Nested Set espacé |
| --- | ---: | ---: |
| Première liste HTTP | 57 ms | 59 ms |
| Lecture de 7 999 descendants | 3,47 ms | 3,38 ms |
| Déplacement de cette branche | 103 ms | 798 ms |
| Chemins réécrits dans la branche | 7 999 | 7 999 |
| Chemins réécrits hors de la branche | 0 | 9 999 |
| Reconstruction complète | 1,77 s | 2,68 s |
| Taille moyenne du chemin | 14,1 octets | 24 octets |
| Taille maximale du chemin | 121 octets | 24 octets |

Le test a déplacé la même branche dans une destination déjà occupée. Nested Set a relabellisé la destination
faute d’intervalle suffisant. La lecture de la branche et le premier lot ont utilisé l’index pour les deux méthodes.
Le dernier lot garde le coût du mécanisme List à grand décalage. Le navigateur a validé la continuité du dessin
et la recette MySQL a vérifié les cycles et la concurrence.

Materialized Path est le défaut retenu pour Ticket. Nested Set conserve un intérêt quand la profondeur fait
dépasser fréquemment 24 octets et que les destinations disposent d’intervalles suffisants.
