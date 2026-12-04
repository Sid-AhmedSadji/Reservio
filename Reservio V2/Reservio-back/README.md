# Backend Réservio V2 événementiel

La V2 conserve Node.js/Express et les routes `/API/V1`, mais sépare les domaines en processus et conteneurs. `event/` contient le backend, avec Kafka, Temporal, Keycloak et un stockage privé par domaine. Un seul `compose.yaml` lance cette version. L’ancien backend et ses tests ont été retirés ; la V1 reste disponible dans son propre dossier comme référence.

## Démarrage Docker

Les fichiers à connaître sont :

- `compose.yaml` : services, connexions et volumes de la V2 actuelle, en YAML modifiable directement. Les blocs `x-...` regroupent les paramètres communs ; `<<: *...` les reprend dans un service.
- `Dockerfile` : image Node.js commune aux services de la V2. `SERVICE_NAME` choisit le service à lancer.
- `../Reservio-front/Dockerfile` : compilation React, puis distribution des fichiers avec Nginx.
- Le profil `monitoring` du même `compose.yaml` ajoute la supervision et l’accès local à Grafana.

Le dossier `docker/` contient seulement les réglages des outils externes. Le code de l’application est dans `event/`. Le routage du site est défini une seule fois dans `../Reservio-front/nginx.conf`, intégré à l’image frontend.

| Fichier dans `docker/` | Utilité |
| --- | --- |
| `waf-proxy.conf.template` | Transmettre les requêtes du pare-feu web au frontend |
| `waf-oidc.conf` | Autoriser les redirections de connexion Keycloak sur localhost |
| `prometheus.yaml` | Collecter les mesures des services, avec le profil `monitoring` |
| `grafana-datasources.yaml` | Connecter Grafana à Prometheus, avec le profil `monitoring` |
| `otel-collector.yaml` | Collecter les traces des requêtes, avec le profil `monitoring` |

L’ancienne pile Docker a été retirée. Il n’y a plus de script de génération du Compose.

Les quatre services métier utilisent le même cluster MongoDB Atlas via `MONGODB_URI` dans `.env`. `MONGODB_DB_NAME=reservio_v2` sert de préfixe : `reservio_v2_partners`, `reservio_v2_reservations`, `reservio_v2_payments` et `reservio_v2_notifications`. La base `reservio` de la V1 reste indépendante. Aucun serveur MongoDB local ni mot de passe `DB_PASSWORD` n'est nécessaire.

Atlas fournit le replica set nécessaire aux transactions des réservations et paiements. Les quatre services accèdent à Internet via le réseau Docker `edge`, sans publier de ports supplémentaires. La connexion Atlas utilise TLS avec les certificats publics standards, sans fichier de certificat local. L'utilisateur Atlas doit pouvoir lire et écrire dans ces quatre bases ; l'adresse IP de sortie doit être autorisée dans Atlas.

Keycloak conserve ses comptes dans H2, dans le volume Docker `keycloak`. PostgreSQL n'est plus utilisé. Kafka, Elasticsearch, Redis et Temporal restent dans Docker.

Prérequis : Docker Desktop démarré en mode Linux, Docker Compose, Node.js 22.14 ou plus récent et accès au cluster Atlas. Prévoir environ 8 Go disponibles pour Docker et plusieurs Go de disque pour les images.

```powershell
cd "Reservio V2/Reservio-back"
npm run docker:up
docker compose ps
```

Cette commande génère les secrets manquants dans `.env`, l’import Keycloak dans `.generated/`, construit les images et démarre les services. Elle conserve les valeurs et volumes existants. Le script `configure-http.js` adapte aussi le realm existant aux adresses HTTP et conserve les comptes.

**Application : http://localhost:8080.** Aucun fichier de certificat local requis. Les identifiants du compte applicatif initial sont `RESERVIO_ADMIN_EMAIL` et `RESERVIO_ADMIN_PASSWORD` dans `.env`. Le compte `bootstrap` est réservé à l’administration technique de Keycloak, accessible seulement sur le réseau interne.

L’application ouvre la connexion Keycloak avec PKCE. L’administrateur crée les partenaires depuis « Administration » ; les voyageurs peuvent s’inscrire. Le frontend conserve les jetons en mémoire et renouvelle leur validité. La désactivation d’un compte bloque le renouvellement, avec au plus la durée restante du JWT (60 secondes) pour un jeton déjà émis.

Le Compose publie uniquement `127.0.0.1:8080` pour l’application. Le profil de supervision ajoute le port local 3300 pour Grafana.

## Architecture implémentée

| Processus | Données et rôle |
| --- | --- |
| `gateway` | Routage, JWT, compteurs de débit Redis, circuits par destination |
| `identity` | Adaptation de l’API de comptes à Keycloak ; aucune copie de mots de passe |
| `partners` | MongoDB Atlas Partenaires : offres, créneaux, confirmations et outbox embarquée |
| `catalogue` | Elasticsearch : projection des offres et recherches enregistrées |
| `reservations` | MongoDB Atlas Réservations : attribution exclusive, saga, inbox/outbox ; worker Temporal |
| `payments` | MongoDB Atlas Paiements : registre simulé, déduplication et remboursements |
| `notifications` | MongoDB Atlas Notifications : file persistante consommant les événements finaux |

Trois brokers Kafka utilisent une réplication de facteur 3 et `min.insync.replicas=2`. Kafka et les services HTTP communiquent sur le réseau Docker interne. Les appels HTTP internes utilisent `INTERNAL_API_TOKEN`. Cette pile locale n’est pas un déploiement de production.

L’écriture d’une réservation et l’attribution de son créneau sont atomiques. Le paiement répond `202` avec l’identifiant de saga ; le frontend consulte `GET /API/V1/reservation/:id/saga` jusqu’à confirmation ou annulation. Un refus partenaire déclenche un remboursement avant libération. Une annulation après confirmation annule d’abord le séjour partenaire. L’expiration ne supprime pas le registre nécessaire à ces compensations.

Les outbox sont rejouables et les consommateurs dédupliquent. Elasticsearch applique des révisions externes. Le code distingue un refus définitif d’un résultat inconnu : un partenaire muet garde la saga en attente, à surveiller et résoudre. Le paiement `scenario: indisponible` simule une panne temporaire de trente secondes ; `refuse` simule un refus. Le champ d’offre `confirmationSimulation` permet de tester un refus ou une indisponibilité du partenaire.

## Commandes utiles

```powershell
docker compose logs -f reservations payments partners
docker compose restart reservations
docker compose stop
docker compose start
```

Ne pas utiliser `down -v` pour un simple arrêt : cela effacerait les volumes locaux, notamment les comptes Keycloak. Les bases Atlas sont externes à Docker. Une nouvelle image de service se déploie séparément, par exemple `docker compose up -d --build --no-deps catalogue`. Conserver des contrats de messages compatibles pendant les déploiements.

## Observabilité

```powershell
npm run docker:monitoring
```

Le profil `monitoring` du même Compose lance Prometheus, Grafana et le collecteur OpenTelemetry. Prometheus collecte `/metrics` avec le jeton interne ; Grafana possède une source Prometheus préconfigurée. OpenTelemetry instrumente HTTP, Express, Kafka et les appels Undici ; le collecteur local écrit les traces dans ses journaux. Pour une conservation et une recherche des traces en production, raccorder son export à un stockage adapté.

Grafana : `http://localhost:3300`, utilisateur `admin`, mot de passe `GRAFANA_ADMIN_PASSWORD` dans `.env`.

## Vérifications

```powershell
npm ci
npm test
npm run test:integration
npm run test:failures
npm audit --omit=dev
```

`npm test` couvre les invariants de saga, la résilience et les transactions MongoDB sur une base temporaire locale de test. `npm run test:integration` (alias `test:events`) vérifie la pile Docker réelle : rôles, projection, concurrence, saga, compensation, notifications, HTTP, WAF et refus d’un appel interne sans jeton interne. Il crée un client Keycloak temporaire autorisant les mots de passe uniquement pour les tests, puis le supprime. Le client navigateur reste en PKCE sans password grant.

`test:failures` interrompt Paiements et Notifications, redémarre le worker Réservations et arrête un broker Kafka avant la reprise. Il rétablit ensuite les conteneurs. Les tests d’intégration et de panne laissent des traces métier de test dans les bases Atlas de la V2 ; les comptes temporaires sont supprimés.

Le workflow GitHub ajoute audit npm, compilation et scan Trivy de l’image ; sa présence ne signifie pas qu’un pipeline distant a été exécuté. Dependabot propose les mises à jour. [Compte rendu des vérifications](../docs/Validation.md).

## Limites et déploiement cible

Temporal utilise un serveur de développement avec SQLite sur volume ; Keycloak conserve H2 sur volume et Elasticsearch n’est pas en haute disponibilité. Les prestataires sont simulés. Les e-mails restent en file sans SMTP configuré ; SMTP peut répéter un envoi après une réponse perdue.

La migration des données V1 est à planifier explicitement, en particulier les identités, mots de passe et réservations en cours. Les exemples [Kubernetes](k8s/README.md) préparent les applications, le HPA 2–20 et les budgets de perturbation ; ils ne provisionnent ni les deux régions, ni leurs bases, ni le CDN. Le [dossier](../docs/Dossier-V2.md) explique le choix de quorum et les compensations.


