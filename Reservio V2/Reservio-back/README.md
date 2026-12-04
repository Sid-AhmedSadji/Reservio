# Réservio — backend

## Lancer le site

Avec Docker Desktop et Node.js 22, depuis ce dossier :

```powershell
npm run docker:up
```

Ouvrir **http://localhost:8080**. La connexion Atlas est dans `.env` (`MONGODB_URI`). Les identifiants du compte initial sont `RESERVIO_ADMIN_EMAIL` et `RESERVIO_ADMIN_PASSWORD`.

Les routes de cette version commencent par `/API/V2` : par exemple `/API/V2/catalogue` et `/API/V2/auth/config`. Le frontend et la gateway utilisent ce même préfixe.

## Structure

```text
compose.yaml              # Lance tous les services
.env                      # Configuration locale, non publiée
services/
  gateway/                # Traefik : Dockerfile + configuration YAML
  identity/               # Comptes et rôles Keycloak
  catalogue/              # Recherche et disponibilité des offres
  partners/               # Offres et confirmations partenaires
  reservations/           # Réservations et suivi des paiements
  payments/               # Paiements simulés et remboursements
  notifications/          # Notifications et e-mails
  kafka-init/             # Création des topics, puis arrêt
shared/                   # Connexions, sécurité et messages communs
scripts/                  # Initialisation et test d'intégration
tests/                    # Tests métier
```

Chaque service Node.js possède `index.js`, `server.js` et son Dockerfile. Les dépendances npm sont regroupées dans le `package.json` racine. Chaque image contient seulement son service et `shared/`.

La gateway utilise `services/gateway/traefik.yaml` pour son démarrage et `services/gateway/routes.yaml` pour le routage. Elle transmet les appels aux services ; ceux-ci vérifient les jetons Keycloak et les droits. Les routes internes et l'administration Keycloak ne sont pas publiées. [Format YAML Traefik](https://doc.traefik.io/traefik/reference/dynamic-configuration/file/).

## Stockage

- **MongoDB Atlas** : cinq bases préfixées par `MONGODB_DB_NAME` (par défaut `reservio_v2`) pour catalogue, partenaires, réservations, paiements et notifications. La base V1 reste indépendante.
- **Keycloak** : comptes conservés dans le volume `keycloak`, avec H2.
- **Kafka** : un broker local, avec le volume `kafka-single`.

Le suivi des réservations est enregistré dans Atlas. Le service `reservations` reprend automatiquement les opérations inachevées après redémarrage. Kafka transporte les commandes et événements ; leur déduplication et les transactions évitent les doubles réservations et paiements. La recherche utilise des mots et une zone, sans syntaxe Elasticsearch.

Il n'y a plus de Redis, Elasticsearch, Temporal, WAF séparé, supervision ou configuration Kubernetes. Le frontend reste dans `../Reservio-front`. Dix conteneurs fonctionnent en continu ; `kafka-init` s'arrête normalement après l'initialisation.

Les paramètres Keycloak sont générés dans `.generated/realm.json`. Ce dossier local peut aussi contenir les sauvegardes des migrations. Les paiements sont simulés. Avec `SMTP_HOST` vide, les notifications sont conservées sans envoyer d'e-mail.

## Audit de sécurité V2 — 4 décembre 2026

Revue du code des six services, de l'authentification JWT, des règles de propriété, de la gateway, du frontend et du Compose. Les vérifications portent sur la V2 locale ; ce n'est pas une certification ni un test d'intrusion exhaustif.

| Constat | Correction |
| --- | --- |
| Le catalogue public renvoyait `emailPartenaire` et les paramètres internes de simulation. | Liste explicite des champs publics, appliquée à la liste et au détail, y compris pour les données existantes. |
| Un administrateur pouvait désactiver le compte technique par PATCH alors que DELETE était protégé. | Refus explicite de modifier les comptes techniques ; test sur le compte de service réel sans le modifier. |
| Les erreurs du parseur JSON, de MongoDB et des services distants pouvaient révéler des détails internes. | Réponses génériques ; seuls les messages de validation explicitement marqués sont affichés. Les journaux HTTP conservent le statut et l'identifiant de corrélation sans le contenu de l'erreur. |
| Certaines entrées de réservation/paiement n'étaient pas validées avant les traitements. | Validation du type et de la longueur du nom et de l'adresse e-mail, refus des destinataires multiples et validation de l'identifiant de réservation. |
| Absence de protection globale du débit et de plusieurs en-têtes navigateur. | Limite Traefik de 200 requêtes/s par adresse source, rafale de 400 ; nosniff, cadrage same-origin, politique de référent et restrictions caméra/micro/localisation. CSP sur le frontend uniquement pour préserver les pages Keycloak. |
| Les réglages de sécurité de l'import Keycloak n'étaient pas réappliqués aux royaumes existants. | Le script de configuration applique aussi la protection contre les essais répétés, le minimum de 12 caractères, les jetons de 60 s et PKCE S256 ; le flux mot de passe du client navigateur reste désactivé. |

Autres protections ajoutées : `Cache-Control: no-store` sur les réponses API, délais HTTP bornés et limite de 3 secondes sur la recherche MongoDB. Les recherches échappent déjà les expressions régulières ; les écritures sélectionnent leurs champs et les routes métier vérifient les rôles/propriétaires. Les conteneurs Node tournent déjà sous l'utilisateur `node` ; seul le port de la gateway est publié sur `127.0.0.1`. Aucun `.env` ou fichier `.generated` V2 n'est suivi dans Git.

Validation : 22 tests backend réussis, tests d'intégration des comptes réussis (comptes temporaires supprimés, aucune écriture métier Atlas), contrôles HTTP des en-têtes, des champs publics, des routes privées et des JSON malformés réussis. Une première exécution pendant le redémarrage a reçu un 502 ; la relance après disponibilité des services a réussi. `npm audit --omit=dev` backend et `npm audit` frontend : zéro vulnérabilité connue signalée à la date du contrôle. Cela ne couvre pas les images Docker ni les vulnérabilités inconnues.

Limites restantes :

- HTTP local, Keycloak `start-dev` avec H2 et Kafka sans authentification sont conservés pour le cours. Ne pas exposer cette configuration telle quelle sur Internet ; une mise en production demande HTTPS, une configuration Keycloak de production et une séparation des accès réseau.
- Les JWT sont vérifiés localement : un jeton déjà émis peut rester utilisable jusqu'à son expiration (60 secondes) après désactivation/suppression du compte. Il n'y a pas de révocation immédiate par introspection.
- Le jeton interne et l'accès Atlas sont partagés entre services. Un service compromis peut donc affecter les autres. Les rôles Atlas et sa liste d'accès réseau n'ont pas été audités depuis la console Atlas.
- L'annuaire des usagers reste consultable par les partenaires pour créer une réservation pour un client. Ce choix métier doit être restreint si les partenaires ne doivent pas connaître tous les clients.
- La limitation de débit est locale à la gateway et ne constitue pas une protection complète contre un déni de service. Les 3 000 requêtes de présentation restent soumises à cette limite.
- Pas d'audit complet de l'historique Git, de scan CVE des images Docker, ni de validation navigateur complète du parcours OIDC après CSP. Les fichiers V1 n'ont pas été modifiés.

Références : [en-têtes Traefik](https://doc.traefik.io/traefik/reference/routing-configuration/http/middlewares/headers/) et [limitation de débit](https://doc.traefik.io/traefik/middlewares/http/ratelimit/).

## Commandes utiles

```powershell
docker compose ps
docker compose logs -f reservations
docker compose up -d --build --no-deps partners
docker compose down
npm test
npm run test:integration
npm run test:load
npm run test:load:demo
```

Les tests de charge consultent et recherchent le catalogue sans modifier les données. Le profil `demo` monte progressivement à 25 utilisateurs simultanés pendant deux minutes et produit un rapport HTML. Voir le [guide des tests de charge](tests/load/README.md).

`docker compose down` conserve les données. Ne pas ajouter `-v` pour un simple arrêt. Les tests d'intégration ajoutent des données de test dans les bases Atlas V2 et suppriment leurs comptes temporaires.
