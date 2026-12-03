# Vérification de Réservio V2

Vérifications locales du 3 décembre 2026 avec Docker Desktop en mode Linux et Node.js 22.

| Vérification | Résultat |
| --- | --- |
| Tests backend `npm test` | 18 tests réussis, dont invariants de saga, circuits et cloisonnement |
| Tests frontend | 13 tests réussis |
| Compilation React | Réussie |
| Audit npm des dépendances de production | Aucune vulnérabilité signalée au moment du contrôle |
| Docker Compose | Configuration valide, services applicatifs et bases sains |
| Identité | JWT, rôles, adaptateur Keycloak et connexion PKCE dans Chromium vérifiés |
| Projection | Offre MongoDB → outbox → Kafka → Elasticsearch vérifiée |
| Concurrence | Une seule attribution pour cinq demandes simultanées du même créneau |
| Paiement répété | Deux demandes, un seul paiement enregistré |
| Saga réussie | Débit, confirmation partenaire, réservation confirmée, notifications persistées |
| Refus partenaire | Remboursement enregistré avant libération ; nouvelle réservation possible sur le créneau |
| Annulation après confirmation | Annulation partenaire, remboursement et libération vérifiés |
| Pannes | Paiements et Notifications arrêtés, worker Réservations redémarré, reprise avec un broker Kafka arrêté, puis rétablissement des conteneurs |
| Entrée et réseau | HTTPS public, administration Keycloak bloquée, requête XSS de test bloquée par le WAF, appel interne sans certificat client refusé |
| Observabilité | Sept cibles Prometheus à `up=1`, traces reçues par OpenTelemetry Collector |
| Kubernetes | Variantes Paris/Francfort rendues par Kustomize ; 25 ressources de base valides avec kubeconform |

Les scripts reproductibles sont `npm run test:events` et `npm run test:failures` dans le backend. Les tests de panne interrompent brièvement les conteneurs locaux. Les comptes temporaires sont supprimés ; les historiques métier de test restent dans les volumes pour inspection.

Le navigateur a été vérifié avec une exception de certificat de développement, sans installation d’une autorité dans Windows. Le contrôle WAF porte sur une requête de test, pas sur un audit de sécurité exhaustif. Les tests ne mesurent ni une charge ×20 ni un RPO/RTO interrégional.

Kubernetes n’a pas été déployé. Le pipeline GitHub/Trivy est fourni mais n’a pas été exécuté à distance. Paiement et hébergeur sont simulés ; aucun e-mail réel n’est envoyé sans configuration SMTP. La livraison de messages et les compensations sont testées sur la pile locale, sans engagement de disponibilité d’une infrastructure de production.
