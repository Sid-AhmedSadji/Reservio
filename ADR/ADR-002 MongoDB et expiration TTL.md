# ADR-002 — MongoDB et expiration automatique

**Date :** 02/12/2026 — **Statut :** Acceptée.

**Modifie :** Les choix PostgreSQL et cron de l’[ADR-001](ADR-001%20initiale.md).

## Contexte

Une réservation non payée doit expirer après **15 minutes**. L’architecture initiale prévoyait PostgreSQL et une tâche cron pour supprimer les réservations expirées.

## Décision

Utiliser **MongoDB** pour stocker les données et un **index TTL** pour supprimer automatiquement les réservations arrivées à échéance. Un index TTL est un mécanisme de nettoyage intégré à MongoDB.

Le fonctionnement est le suivant :

1. À la création, le serveur fixe une date d’expiration à 15 minutes.
2. Si le paiement est accepté avant cette date, le serveur retire l’expiration : la réservation est conservée.
3. Sans paiement accepté, la réservation expire et MongoDB la supprime automatiquement.

Un paiement refusé ou un changement manuel de statut ne prolonge pas le délai.

## Pourquoi ce choix ?

MongoDB s’intègre aux données manipulées par le backend Node.js. Son mécanisme TTL évite de maintenir une tâche cron dédiée au nettoyage. L’API reste organisée en monolithe modulaire.

## Conséquences

- **Moins de traitements à maintenir** : le nettoyage est assuré par la base.
- **Suppression parfois différée** : l’API refuse donc les paiements dès l’échéance, sans attendre la suppression physique.
- **Cohérence à contrôler** : l’application vérifie les liens entre les données et les écritures liées au paiement.

Les paiements restent simulés dans la version actuelle. La preuve du paiement et son historique sont enregistrés séparément ; un échec partiel peut nécessiter une vérification.
