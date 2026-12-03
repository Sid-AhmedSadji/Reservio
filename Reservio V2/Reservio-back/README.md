# Backend Réservio V2 événementiel

La V2 conserve Node.js/Express et les routes `/API/V1`, mais sépare les domaines en processus et conteneurs. `event/` contient la nouvelle implémentation, avec Kafka, Temporal, Keycloak et un stockage privé par domaine. L’ancienne étape V2 HTTP/MongoDB reste dans `services/`, `shared/` et `compose.legacy.yaml` pour référence ; elle n’est pas lancée par le Compose par défaut.

## Démarrage Docker

Prérequis : Docker Desktop démarré en mode Linux, Docker Compose, Node.js 22.14 ou plus récent. Prévoir environ 8 Go disponibles pour Docker et plusieurs Go de disque pour les images. Les premiers téléchargements et démarrages prennent quelques minutes.

```powershell
cd "Reservio V2/Reservio-back"
npm run docker:up
docker compose ps
```

Cette commande génère les secrets manquants dans `.env`, l’import Keycloak dans `.generated/`, les certificats dans `.certs/`, construit les images et démarre les services. Elle conserve les valeurs et volumes existants. L’import de realm n’écrase pas une configuration Keycloak déjà initialisée : les changements ultérieurs de comptes se font par l’API d’administration.

**Application : https://localhost:8443.** Le certificat est signé par une autorité de développement locale ; approuver l’exception pour cette adresse dans le navigateur. Aucune autorité n’est installée automatiquement dans Windows. Les identifiants du compte applicatif initial sont `RESERVIO_ADMIN_EMAIL` et `RESERVIO_ADMIN_PASSWORD` dans `.env`. Le compte `bootstrap` est réservé à l’administration technique de Keycloak, accessible seulement sur le réseau interne.

L’application ouvre la connexion Keycloak avec PKCE. L’administrateur crée les partenaires depuis « Administration » ; les voyageurs peuvent s’inscrire. Le frontend conserve les jetons en mémoire et renouvelle leur validité. La désactivation d’un compte bloque le renouvellement, avec au plus la durée restante du JWT (60 secondes) pour un jeton déjà émis.

Le Compose publie uniquement `127.0.0.1:8443`. Les anciens ports 3000/5173 correspondent à l’étape V2 historique, pas à ce lancement. Pour arrêter cette ancienne pile sans supprimer ses données : `docker compose -f compose.legacy.yaml stop`.

## Architecture implémentée

| Processus | Données et rôle |
| --- | --- |
| `gateway` | Routage, JWT, compteurs de débit Redis, circuits par destination |
| `identity` | Adaptation de l’API de comptes à Keycloak ; aucune copie de mots de passe |
| `partners` | MongoDB Partenaires : offres, créneaux, confirmations et outbox embarquée |
| `catalogue` | Elasticsearch : projection des offres et recherches enregistrées |
| `reservations` | PostgreSQL Réservations : attribution exclusive, saga, inbox/outbox ; worker Temporal |
| `payments` | PostgreSQL Paiements : registre simulé, déduplication et remboursements |
| `notifications` | MongoDB Notifications : file persistante consommant les événements finaux |

Trois brokers Kafka utilisent une réplication de facteur 3 et `min.insync.replicas=2`. Les connexions applicatives et inter-brokers sont en TLS avec certificats clients. Les contrôleurs Kafka utilisent le réseau privé. Chaque service HTTP exige un certificat client ; Keycloak utilise HTTPS. Les autres flux d’infrastructure locaux ne sont pas tous chiffrés : cette pile n’est pas un déploiement de production.

L’écriture d’une réservation et l’attribution de son créneau sont atomiques. Le paiement répond `202` avec l’identifiant de saga ; le frontend consulte `GET /API/V1/reservation/:id/saga` jusqu’à confirmation ou annulation. Un refus partenaire déclenche un remboursement avant libération. Une annulation après confirmation annule d’abord le séjour partenaire. L’expiration ne supprime pas le registre nécessaire à ces compensations.

Les outbox sont rejouables et les consommateurs dédupliquent. Elasticsearch applique des révisions externes. Le code distingue un refus définitif d’un résultat inconnu : un partenaire muet garde la saga en attente, à surveiller et résoudre. Le paiement `scenario: indisponible` simule une panne temporaire de trente secondes ; `refuse` simule un refus. Le champ d’offre `confirmationSimulation` permet de tester un refus ou une indisponibilité du partenaire.

## Commandes utiles

```powershell
docker compose logs -f reservations payments partners
docker compose restart reservations
docker compose stop
docker compose start
```

Ne pas utiliser `down -v` pour un simple arrêt : cela effacerait les volumes. Une nouvelle image de service se déploie séparément, par exemple `docker compose up -d --build --no-deps catalogue`. Conserver des contrats de messages compatibles pendant les déploiements.

## Observabilité

```powershell
node scripts/setup-events.js
docker compose -f compose.yaml -f compose.observability.yaml up -d
```

Prometheus collecte `/metrics` avec mTLS ; Grafana possède une source Prometheus préconfigurée. OpenTelemetry instrumente HTTP, Express, PostgreSQL, Kafka et les appels Undici ; le collecteur local écrit les traces dans ses journaux. Pour une conservation et une recherche des traces en production, raccorder son export à un stockage adapté.

Les interfaces restent privées. Pour ouvrir **explicitement** Grafana sur la boucle locale uniquement :

```powershell
docker compose -f compose.yaml -f compose.observability.yaml -f compose.monitoring-local.yaml up -d
```

Grafana : `http://localhost:3300`, utilisateur `admin`, mot de passe `GRAFANA_ADMIN_PASSWORD` dans `.env`. Cet override d’administration ajoute un port local ; il ne fait pas partie de l’entrée publique de l’application.

## Vérifications

```powershell
npm ci
npm test
npm run test:events
npm run test:failures
npm audit --omit=dev
```

`npm test` couvre les invariants de saga, la résilience et les tests de l’étape HTTP historique. `test:events` vérifie la pile Docker réelle : rôles, projection, concurrence, saga, compensation, notifications, HTTPS, WAF et refus d’un appel interne sans certificat client. Il crée un client Keycloak temporaire autorisant les mots de passe uniquement pour les tests, puis le supprime. Le client navigateur reste en PKCE sans password grant.

`test:failures` interrompt Paiements et Notifications, redémarre le worker Réservations et arrête un broker Kafka avant la reprise. Il rétablit ensuite les conteneurs. Ces tests sont destinés à cette pile locale et laissent des traces métier de test dans les volumes pour vérifier l’historique ; les comptes temporaires sont supprimés.

Le workflow GitHub ajoute audit npm, compilation et scan Trivy de l’image ; sa présence ne signifie pas qu’un pipeline distant a été exécuté. Dependabot propose les mises à jour. [Compte rendu des vérifications](../docs/Validation.md).

## Limites et déploiement cible

Temporal utilise un serveur de développement avec SQLite sur volume ; les bases et Elasticsearch ne sont pas en haute disponibilité. Les prestataires sont simulés. Les e-mails restent en file sans SMTP configuré ; activer SMTP nécessite de transmettre les variables `SMTP_*` au conteneur et d’autoriser une sortie réseau vers ce prestataire. SMTP peut répéter un envoi après une réponse perdue.

La migration des données V1 est à planifier explicitement, en particulier les identités, mots de passe et réservations en cours. Les exemples [Kubernetes](k8s/README.md) préparent les applications, le HPA 2–20 et les budgets de perturbation ; ils ne provisionnent ni les deux régions, ni leurs bases, ni le CDN. Le [dossier](../docs/Dossier-V2.md) explique le choix de quorum et les compensations. L’[ancien guide](README.legacy.md) s’applique uniquement à `compose.legacy.yaml`.
