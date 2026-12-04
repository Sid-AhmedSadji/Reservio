# Vérification de Réservio V2

## Version simplifiée — 4 décembre 2026

La configuration actuelle est décrite dans le [README du backend](../Reservio-back/README.md). Les sections suivantes conservent l'historique des versions précédentes.

- Gateway Traefik en YAML ; six services Node.js, frontend, Keycloak et un broker Kafka. Dix conteneurs actifs et un conteneur d'initialisation terminé.
- Redis, Elasticsearch, Temporal, WAF, supervision et exemples Kubernetes retirés. Cinq dépendances npm applicatives restent nécessaires.
- Les 17 offres ont été copiées vers la base Atlas du catalogue ; aucune recherche enregistrée n'était présente dans Elasticsearch. Les 406 messages Kafka ont été sauvegardés puis restaurés avant le redémarrage des consommateurs. Les comptes Keycloak et les autres bases Atlas ont été conservés.
- 18 tests locaux réussis, dont contrôle des anciennes révisions du catalogue et reprise d'un paiement après arrêt du worker. Parcours d'intégration réussi : rôles, catalogue via Kafka/Atlas, concurrence, confirmation, remboursement, annulation et retour de connexion.
- Anciens conteneurs, volumes et images inutilisés supprimés. Les sauvegardes locales de migration restent dans `.generated/`.

## Organisation par service — 4 décembre 2026

Le backend est désormais dans `services/<nom>/`, avec un Dockerfile, un point d'entrée `server.js` et une logique `index.js` pour chacun des sept services applicatifs. La saga Temporal est dans `services/reservations/saga/`. Les fonctions communes sont dans `shared/`. L'initialisation Kafka possède aussi son dossier et son Dockerfile. Le lanceur central et le Dockerfile racine ont été supprimés ; le Compose reste à la racine du backend.

Les huit images backend ont été construites. Dans les sept conteneurs applicatifs, `/app/services` contient uniquement le service concerné et l'ancien dossier `/app/event` est absent. Les 15 tests locaux et le parcours d'intégration sur Atlas passent : authentification, recherche, concurrence, saga, paiement, remboursement, annulation et retour de connexion Keycloak. L'entrée web répond HTTP 200. Les workflows GitHub et les exemples Kubernetes ont été adaptés, sans exécution distante du pipeline.

## Passage à MongoDB Atlas — 4 décembre 2026

- Les quatre services métier utilisent le cluster Atlas configuré dans `.env`, avec les bases `reservio_v2_partners`, `reservio_v2_reservations`, `reservio_v2_payments` et `reservio_v2_notifications`. La base V1 `reservio` est conservée séparément.
- 553 documents transférés depuis MongoDB local, index recopiés et contenu vérifié : 33 pour Partenaires, 339 pour Réservations, 105 pour Paiements et 76 pour Notifications. Sauvegarde BSON Extended JSON dans `.generated/pre-atlas-backup.ejson` ; volumes source conservés pour récupération.
- Conteneurs MongoDB locaux et scripts de replica set retirés. `DB_PASSWORD` retiré du `.env` ; URI Atlas partagée et préfixe de bases configurables. Keycloak reste sur H2.
- `npm test` : 15 tests réussis. `npm run test:integration` : authentification, projection Kafka/Elasticsearch, concurrence, saga, paiement, remboursement, annulation et entrée HTTP/WAF réussis sur Atlas. Site accessible en HTTP 200 après redémarrage.

## Nettoyage de la V2 — 4 décembre 2026

L’ancien backend HTTP (`services/`, `shared/`, `start.js`) et ses deux fichiers de tests ont été supprimés. Les tests restants portent sur le backend actuel dans `event/` : 15 tests backend réussis. Les 13 tests frontend et la compilation React passent également. Les imports locaux du backend et les configurations Compose standard et `monitoring` ont été vérifiés. L’image Docker du backend se construit et `npm run test:integration` valide le parcours complet. La V1 et les sauvegardes de migration sont conservées.

## Migration MongoDB / H2 — 4 décembre 2026

- PostgreSQL retiré du Compose, du code applicatif et des dépendances npm.
- Réservations et Paiements utilisent deux bases MongoDB sur un replica set local à un membre.
- Migration vérifiée : 90 documents Réservations, 15 documents Paiements, inbox/outbox et créneaux occupés copiés intégralement.
- Keycloak utilise H2 persistant ; les deux comptes exportés, leurs identifiants et le mot de passe administrateur ont été conservés. Les anciennes sessions nécessitent une reconnexion.
- `npm test` : 25 tests réussis, dont transactions MongoDB, concurrence sur un créneau, déduplication, débit/remboursement concurrents et reprise de publication.
- `npm run test:events` : parcours Docker complet réussi avec MongoDB et H2.
- Les trois conteneurs PostgreSQL ont été retirés. Les anciens volumes et exports locaux restent des sauvegardes ; ils ne sont plus utilisés par l’application.

## Simplification HTTP — 4 décembre 2026

La pile Docker a été reconstruite et démarrée sans les certificats applicatifs. Les comptes Keycloak et les volumes existants ont été conservés.

- Backend : 18 tests réussis ; frontend : 13 tests réussis.
- `npm run test:events` : identité, rôles, projection Kafka, réservation concurrente, paiement, compensation et annulation validés.
- Entrée `http://localhost:8080` : configuration OIDC et formulaire de connexion PKCE accessibles.
- WAF : requêtes XSS et SSRF de contrôle bloquées ; administration Keycloak inaccessible depuis l’entrée web. L’exception pour les redirections OIDC HTTP est limitée aux paramètres de redirection Keycloak.
- Prometheus : les sept services sont à `up` en HTTP.

Les tests de panne et le déploiement Kubernetes n’ont pas été rejoués pour cette modification.

## Historique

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

Ces observations datent de la version avec certificats, avant la simplification HTTP. Le contrôle WAF porte sur une requête de test, pas sur un audit de sécurité exhaustif. Les tests ne mesurent ni une charge ×20 ni un RPO/RTO interrégional.

Kubernetes n’a pas été déployé. Le pipeline GitHub/Trivy est fourni mais n’a pas été exécuté à distance. Paiement et hébergeur sont simulés ; aucun e-mail réel n’est envoyé sans configuration SMTP. La livraison de messages et les compensations sont testées sur la pile locale, sans engagement de disponibilité d’une infrastructure de production.
