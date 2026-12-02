# ADR-001 — Stockage PostgreSQL et expiration des réservations par cron

**Statut :** Remplacée par [ADR-002 — MongoDB et expiration TTL](ADR-002%20MongoDB%20et%20expiration%20TTL.md)  
**Date de la décision initiale :** 01/12/2026  
**Projet :** Réservio V1  
**Périmètre :** Persistance des données et suppression des réservations non payées.

## 1. Contexte

Réservio organise son API en modules : catalogue, réservations, paiements et notifications. Les réservations doivent être persistées et associées à une offre ainsi qu’à un compte usager lorsque celui-ci est identifié.

Une réservation non payée ne doit pas rester active indéfiniment. Le délai de paiement est fixé à **15 minutes après sa création**. Un paiement accepté avant l’échéance conserve la réservation ; un refus ou une indisponibilité du paiement ne prolonge pas le délai. Une confirmation manuelle du statut ne constitue pas un paiement.

Cette ADR formalise l’architecture initialement envisagée. Elle ne signifie pas que PostgreSQL et cron ont été déployés dans le dépôt actuel, dont l’implémentation est décrite dans l’ADR-002.

## 2. Solutions envisagées

| Solution | Intérêt | Limite pour le projet |
| --- | --- | --- |
| PostgreSQL et tâche cron | Modèle relationnel et nettoyage périodique explicite | Un traitement supplémentaire à déployer et surveiller |
| MongoDB et index TTL | Documents et expiration intégrée à la base | Relations et cohérence entre collections à gérer dans l’application |
| Temporisateur en mémoire dans Node.js | Mise en œuvre initiale courte | Perte du temporisateur au redémarrage et coordination entre instances |

## 3. Décision

Retenir **PostgreSQL** pour stocker les données et une **tâche cron exécutée chaque minute** pour supprimer les réservations non payées dont l’échéance est dépassée.

Le modèle prévu comporte notamment les tables `comptes`, `catalogues`, `reservations`, `paiements` et `notifications`. Une réservation porte :

- `created_at` : date de création, définie par le serveur ;
- `expires_at` : date de création augmentée de 15 minutes ;
- `paid_at` : date du paiement accepté, initialement nulle ;
- les références à l’offre et au compte concerné.

Les dates utilisent le type `timestamptz`. La règle de nettoyage envisagée est :

```sql
DELETE FROM reservations
WHERE paid_at IS NULL
  AND expires_at <= CURRENT_TIMESTAMP;
```

Cron déclenche ce nettoyage **toutes les minutes**, et non toutes les 15 minutes. Chaque réservation possède sa propre échéance. Le traitement est réexécutable : une réservation déjà supprimée n’est plus sélectionnée.

L’enregistrement d’un paiement accepté et la mise à jour de `paid_at` doivent se faire dans une transaction qui verrouille la réservation, vérifie son existence et contrôle son échéance. Le nettoyage et le paiement doivent ainsi se coordonner sur la même ligne. PostgreSQL fournit les mécanismes de verrouillage nécessaires à cette coordination. [Documentation PostgreSQL](https://www.postgresql.org/docs/current/explicit-locking.html)

Les historiques de paiements et de notifications doivent être conservés : le schéma doit prévoir leur conservation sans suppression en cascade, par exemple avec une référence nullable et les informations utiles à l’historique.

## 4. Justification

Le modèle relationnel correspond aux liens entre comptes, offres, réservations et paiements. Les contraintes de clés étrangères permettent de vérifier les références, tandis que les transactions permettent de regrouper les écritures liées au paiement.

Cron rend la politique de nettoyage explicite et indépendante de la navigation du client. L’échéance étant persistée en base, le traitement peut reprendre les réservations dépassées après une interruption.

## 5. Conséquences

| Avantages | Inconvénients |
| --- | --- |
| Relations et contraintes explicites | Schéma et migrations SQL à maintenir |
| Possibilité de regrouper paiement et réservation dans une transaction | Coordination entre nettoyage et paiement à implémenter |
| Nettoyage contrôlable et journalisable | Configuration, surveillance et reprise du job cron |
| Échéances conservées après un redémarrage | Suppression différée jusqu’au prochain passage du job, voire davantage en cas d’incident |

L’API doit refuser un paiement à partir de l’échéance, même si cron n’a pas encore supprimé la ligne. Le compte à rebours du front sert à informer l’usager ; il ne décide pas de la validité d’une réservation.

## 6. Évolution

Cette décision est remplacée le **02/12/2026** par l’[ADR-002](ADR-002%20MongoDB%20et%20expiration%20TTL.md), qui retient MongoDB et son index TTL afin de retirer le job de nettoyage de l’architecture cible.

