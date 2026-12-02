**Statut :** Accepté  
**Date :** 01/12/2026  
**Projet :** Réservio V1

## 1. Contexte

Réservio doit permettre le paiement en ligne des réservations, sans stocker les données bancaires des clients.

## 2. Solutions envisagées

- Stripe
- PayPal
- Mangopay

## 3. Décision

Utiliser **Stripe** pour externaliser la gestion des paiements.

## 4. Justification

- Intégration simple grâce à une API documentée.
- Environnement de développement et de test gratuit.
- Aucune donnée de carte bancaire stockée par Réservio.
- Gestion des commissions, remboursements et reversements.
- Réduction du temps de développement et de maintenance.
- Évite la création de compte contrairement à Paypal

## 5. Conséquences

| Avantages | Inconvénients |
|---|---|
| Sécurité des paiements | Dépendance à un service tiers |
| Gain de temps de développement | Frais sur les transactions |
| Capacité à absorber les pics de trafic | Dépendance à la disponibilité de Stripe |
| Réduction de la maintenance | Délais bancaires non entièrement maîtrisables |

