# ADR-001 — Architecture initiale de Réservio

**Date :** 01/12/2026 — **Statut :** Architecture initiale


## Contexte

Réservio permet de rechercher une offre, de réserver un créneau et de payer. L’architecture prévoit une application web, une application mobile et un portail partenaire.

## Choix retenus

| Choix | Pourquoi ? |
| --- | --- |
| **Une API commune** | Partager les mêmes règles et contrôles entre les trois interfaces. |
| **Un monolithe modulaire** | Garder une seule application backend à déployer, avec des responsabilités séparées. |
| **PostgreSQL** | Stocker durablement les données et gérer leurs relations et leur cohérence. |
| **Redis** | Accélérer les consultations fréquentes du catalogue et les recherches. |
| **Des tâches planifiées (cron)** | Libérer les réservations non payées après 15 minutes. |
| **Des services externes** | Confier le paiement et l’envoi des e-mails/SMS à des fournisseurs spécialisés. |

Le backend comporte six modules : **Catalogue, Recherche, Réservations, Paiements, Notifications et Tâches planifiées**. Les interfaces passent par l’API pour accéder aux données.

## Conséquences

L’ensemble est simple à organiser et à déployer pour une première version. En revanche, il faut surveiller l’API, maintenir le cache à jour et gérer les erreurs des services externes. La disponibilité d’un créneau doit toujours être vérifiée en base, même si l’offre vient du cache.

Cette ADR décrit l’architecture prévue dans le schéma, pas uniquement les composants déjà développés. L’ADR-002 change le stockage et l’expiration, tout en conservant l’organisation en monolithe modulaire.
