# ADR-002 — Passage à MongoDB et expiration des réservations par index TTL

**Statut :** Acceptée  
**Date :** 02/12/2026  
**Projet :** Réservio V1  
**Remplace :** [ADR-001 — PostgreSQL et cron](ADR-001%20PostgreSQL%20et%20cron.md)  
**Périmètre :** Persistance des données et expiration après 15 minutes sans paiement accepté.

## 1. Contexte

L’ADR-001 envisageait PostgreSQL et une tâche cron pour supprimer périodiquement les réservations non payées. Cette solution exigeait de maintenir le modèle SQL ainsi qu’un traitement de nettoyage distinct.

L’API Réservio utilise désormais le pilote MongoDB dans ses modules. Nous souhaitons intégrer le nettoyage à la base tout en conservant la règle métier : **une réservation expire 15 minutes après sa création si aucun paiement n’a été accepté avant son échéance**.

Le changement porte sur la technologie de stockage et le mécanisme de suppression. Il ne modifie ni les droits de réservation ni le rôle du paiement dans la conservation d’une réservation.

## 2. Solutions envisagées

| Solution | Évaluation |
| --- | --- |
| Conserver PostgreSQL et cron | Solution relationnelle viable, mais nécessite le maintien du job prévu par l’ADR-001 |
| Utiliser MongoDB avec un nettoyage applicatif planifié | Compatible avec les documents, mais conserve un ordonnanceur à exploiter |
| Utiliser MongoDB avec un index TTL | Retenue : expiration portée par les documents et nettoyage assuré par la base |

## 3. Décision

Adopter **MongoDB** pour la persistance et un **index TTL** sur `reservations.expiresAt`. Aucun job cron n’est nécessaire pour ce nettoyage.

Les données sont réparties dans les collections `catalogues`, `reservations`, `paiements`, `notifications`, `recherches`, `partenaires` et `sessionsPartenaires`. Les deux derniers noms sont historiques : ils contiennent respectivement les comptes des trois rôles et leurs sessions communes.

### Création d’une réservation

Le serveur définit les champs suivants, sous forme de dates BSON :

```javascript
const createdAt = new Date();
const expiresAt = new Date(createdAt.getTime() + 15 * 60 * 1000);
```

Ces valeurs ne sont pas choisies par le client et ne sont pas modifiables depuis les formulaires. La réservation référence son offre avec `catalogueId` et, lorsqu’il est connu, son propriétaire avec `usagerId`.

### Expiration intégrée à MongoDB

L’API crée l’index suivant à son démarrage, avant d’accepter les requêtes HTTP :

```javascript
db.collection('reservations').createIndex(
    { expiresAt: 1 },
    { name: 'reservation_expiration', expireAfterSeconds: 0 }
);
```

`expireAfterSeconds: 0` signifie que l’échéance est celle contenue dans `expiresAt`. Les 15 minutes sont déjà ajoutées lors de la création : les ajouter également dans l’index doublerait le délai prévu.

Le moniteur TTL supprime les documents arrivés à échéance. Son passage est périodique, généralement toutes les 60 secondes ; la suppression physique n’est donc pas garantie à la seconde exacte et peut prendre davantage de temps sous charge. Un document sans champ `expiresAt` ne subit pas cette expiration. [Documentation MongoDB sur les index TTL](https://www.mongodb.com/docs/manual/core/index-ttl/)

L’API applique la limite métier indépendamment du nettoyage : elle masque les réservations expirées dans les listes et refuse leur paiement avec HTTP 410 tant que le document existe. Après suppression, la référence est introuvable. Le compte à rebours affiché dans le front est calculé à partir de l’échéance reçue du serveur.

### Paiement accepté avant l’échéance

Après une acceptation du paiement simulé, l’API réalise une mise à jour conditionnelle de la réservation :

```javascript
reservations.findOneAndUpdate(
    {
        _id: reservationId,
        $or: [
            { expiresAt: { $gt: now } },
            { expiresAt: { $exists: false } }
        ]
    },
    {
        $unset: { expiresAt: '' },
        $set: { paidAt: now, paiementAccepte: paiement }
    },
    { returnDocument: 'after' }
);
```

Le retrait de `expiresAt` protège la réservation du TTL. Le contrôle conditionnel évite de valider une réservation déjà expirée ou supprimée pendant le traitement. Un paiement refusé ou indisponible ne retire pas l’échéance. Le statut manuel `confirmee` ne remplace pas un paiement accepté.

La preuve `paiementAccepte` est conservée dans la réservation avant l’écriture de l’historique dans `paiements`. Cela protège la réservation si cette seconde écriture échoue, mais **ces deux écritures ne constituent pas une transaction commune** : un rapprochement peut être nécessaire en cas d’échec partiel.

## 4. Justification

La structure documentaire s’intègre aux objets manipulés par les modules Node.js existants. L’index TTL retire le besoin de déployer et surveiller un ordonnanceur distinct pour l’expiration des réservations.

L’échéance reste persistée et le nettoyage continue lorsque Node.js est arrêté, tant que MongoDB fonctionne normalement. Cette décision privilégie la simplicité d’exploitation du projet ; elle ne suppose pas que MongoDB soit systématiquement plus performant ou plus adapté que PostgreSQL.

## 5. Conséquences

| Avantages | Limites et responsabilités |
| --- | --- |
| Nettoyage intégré à la base | Suppression physique potentiellement différée |
| Échéance propre à chaque réservation | Contrôle immédiat de l’expiration maintenu dans l’API |
| Protection du document payé par retrait de l’échéance | Cohérence entre réservation et historique de paiement à surveiller |
| Pas de temporisateur mémoire ni de cron pour ce besoin | Références entre collections vérifiées par l’application |

Les réservations anciennes sans `expiresAt` sont conservées. Aucune échéance n’est déduite automatiquement d’une date incertaine. La suppression d’une réservation ne supprime pas en cascade ses paiements ou notifications historiques. Supprimer un paiement de l’historique ne réactive pas l’expiration de la réservation.

Les paiements actuels sont simulés : aucun débit réel n’est effectué. Une intégration bancaire réelle nécessiterait notamment l’idempotence, les webhooks, la vérification des montants et le traitement des paiements acceptés tardivement ou des écritures partielles.

## 6. Mise en œuvre et vérification

La décision correspond aux fichiers suivants du dépôt :

- [Connexion MongoDB partagée](../Reservio/Modules/db.js).
- [Création de l’index au démarrage](../Reservio/server.js).
- [Calcul de l’échéance et protection après paiement](../Reservio/Modules/Reservation/reservationExpiration.js).
- [Création et consultation des réservations](../Reservio/Modules/Reservation/reservationControlers.js).
- [Traitement des paiements](../Reservio/Modules/Paiement/paiementControlers.js).
- [Tests de la limite des 15 minutes](../Reservio/tests/expiration.test.js).

La règle métier et les appels de création d’index sont couverts par des tests automatisés. Le délai réel de nettoyage du moniteur TTL doit être observé sur une instance MongoDB pour une validation d’intégration complète.

Ce document décrit le changement de décision et l’implémentation actuelle. Il ne constitue pas un script de migration de données PostgreSQL vers MongoDB ; une telle migration nécessiterait un plan distinct si des données PostgreSQL existaient.
