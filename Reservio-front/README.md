# Réservio — Front et authentification

Interface React modulaire en français pour l’API du dossier voisin `Reservio`. Node.js 22.14 ou supérieur recommandé.

## Démarrage local

Dans un terminal :

```powershell
cd Reservio-front
npm install
npm run dev
```

Ouvrir l’adresse affichée par Vite, habituellement http://127.0.0.1:5173. L’application utilise uniquement l’API et les comptes réels ; le backend et MongoDB doivent être démarrés.

Pour utiliser les vrais comptes, configurer `Reservio/.env` à partir de son `.env.example`, démarrer MongoDB puis, dans un autre terminal :

```powershell
cd Reservio
npm install
npm start
```

Le front se connecte directement à l’API. Le proxy Vite transmet `/API` à `http://127.0.0.1:3000`. Pour changer cette adresse, copier le `.env.example` du front vers `.env`, modifier `API_TARGET`, puis redémarrer Vite. Si l’API est indisponible, une erreur est affichée sans données fictives de remplacement.

## Première installation : créer l’administrateur dans le navigateur

1. Définir `ADMIN_SETUP_TOKEN` dans `Reservio/.env` avec un code secret aléatoire d’au moins 32 caractères. Ne pas utiliser un mot de passe utilisateur ni publier ce code.
2. Démarrer ou redémarrer le backend.
3. Sur la page de connexion commune, cliquer sur **Première installation : créer l’administrateur**.
4. Saisir le nom, l’e-mail, un mot de passe d’au moins 12 caractères et le code d’installation.

Le compte est créé et redirigé vers **Administration**. L’installation est ensuite fermée. Un index unique empêche deux créations simultanées du premier administrateur. Le code peut être retiré du serveur après l’installation.

Il n’y a plus de script de création des partenaires. Depuis **Administration → Créer un compte**, choisir **Partenaire**, **Usager** ou **Administrateur**. Les comptes partenaires et usagers peuvent être désactivés et réactivés depuis ce tableau ; la désactivation révoque leurs sessions. Les administrateurs sont protégés contre la désactivation dans cette interface.

## Connexion commune et permissions

La même page e-mail/mot de passe accueille tous les comptes. Le rôle vient du serveur, jamais d’un choix dans le formulaire réel.

| Rôle | Redirection après connexion | Accès |
| --- | --- | --- |
| Administrateur | Administration | Gestion des comptes et des modules métier ; pas de création ni de changement de statut des réservations |
| Partenaire | Réservations | Création des réservations, changement de statut et gestion des modules métier ; pas de gestion des comptes |
| Usager | Mon espace | Catalogue, réservation d’une offre pour son propre compte, consultation de ses réservations et paiements simulés |

L’inscription publique crée **uniquement un usager**. Un rôle `admin` ou `partenaire` envoyé à cette route est refusé. Les accès sont vérifiés dans l’API, y compris pour les appels directs hors du front. Les pages et boutons sont aussi adaptés au rôle.

Un usager connecté peut cliquer sur **Réserver** depuis le catalogue ou créer une réservation depuis **Mes réservations**, en sélectionnant une offre existante. Le serveur fixe automatiquement `usagerId` à son compte et le statut à `en_attente`. Il ne peut pas réserver pour un autre usager ni choisir un autre statut. La modification du statut reste réservée aux partenaires.

Lors de la création d’une réservation, le partenaire peut sélectionner un **compte usager associé**. Les réservations anciennes ou créées sans compte associé restent accessibles aux partenaires et administrateurs, sans être attribuées automatiquement à une personne sur la base de son nom. L’association est fixée à la création.

Les comptes partenaires existants et leurs mots de passe restent compatibles. Pour éviter une migration destructive, la collection historique `partenaires` contient désormais les trois rôles et `sessionsPartenaires` conserve les sessions communes. Les anciennes routes `/partenaire/connexion`, `/partenaire/session` et `/partenaire/deconnexion` restent disponibles pour les clients partenaires existants ; le nouveau front utilise `/auth`.

## API d’authentification

Toutes les routes sont sous `/API/V1`.

| Route | Usage |
| --- | --- |
| `GET /auth/installation` | État de la première installation |
| `POST /auth/installation` | Premier admin : `nom`, `email`, `motDePasse`, `codeInstallation` |
| `POST /auth/inscription` | Inscription usager : `nom`, `email`, `motDePasse` |
| `POST /auth/connexion` | Connexion commune : `email`, `motDePasse` |
| `GET /auth/session` | Compte connecté |
| `POST /auth/deconnexion` | Révocation de la session |
| `GET /auth/comptes` | Liste des comptes, administrateur uniquement |
| `POST /auth/comptes` | Création d’un compte par l’administrateur |
| `PATCH /auth/comptes/:id` | Activation/désactivation : `{ "actif": false }` |
| `GET /auth/usagers` | Usagers actifs à associer aux réservations, partenaire/admin uniquement |

Les routes protégées utilisent `Authorization: Bearer <token>`. Les sessions durent 8 heures ; seul le condensat du jeton est conservé dans MongoDB. Les mots de passe utilisent scrypt et un sel individuel. Le front conserve le jeton dans le `sessionStorage` de l’onglet. Une erreur 403 de permission ne déconnecte pas un compte valide ; une erreur 401 demande une reconnexion.

Les tentatives de connexion, inscription et installation sont limitées ensemble à 10 par IP sur 15 minutes et par processus. En production, utiliser HTTPS et un limiteur partagé si plusieurs instances de l’API sont déployées. La récupération de mot de passe et la vérification d’adresse e-mail ne sont pas incluses.

## Organisation du front

`src/Modules` contient `Auth`, `Administration`, `Usager`, `Catalogue`, `Reservation`, `Recherche`, `Paiement` et `Notification`. Les modules métier déclarent leurs champs et colonnes ; `ResourcePage` mutualise listes, filtres, fiches et formulaires. `shared/api.js` isole les échanges HTTP et la démonstration. Les règles de navigation et d’affichage par rôle sont dans `Modules/Auth/permissions.js`.

Les listes, réservations et comptes proviennent exclusivement de l’API. Les anciens profils et données de démonstration ne sont plus utilisés et ne sont pas transférés dans MongoDB.

## Expiration et paiements

Le bouton **Payer** d’une réservation et **Payer par carte** dans le module Paiements ouvrent une fenêtre de simulation de carte bancaire. Le montant affiché vient du prix de l’offre du catalogue ; les réservations déjà payées, annulées ou expirées ne sont pas proposées. Un prix absent ou invalide bloque la simulation.

Saisir un titulaire fictif, une date future au format MM/AA et un cryptogramme fictif de trois chiffres. La section **Cartes de test** permet de remplir automatiquement les champs : `4242 4242 4242 4242` simule une acceptation, `4000 0000 0000 0002` un refus, et `4000 0000 0000 9995` une indisponibilité. Ces correspondances sont propres au simulateur local, sans appel à un prestataire bancaire.

Les champs de carte restent uniquement dans l’état temporaire de la fenêtre. La requête contient l’identifiant de réservation, le montant en centimes, la devise, le libellé, la date et le scénario ; aucun numéro de carte, titulaire, cryptogramme ou date d’expiration n’est envoyé ni enregistré. Une acceptation affiche un reçu simulé ; un refus laisse la possibilité de réessayer pendant le délai restant.

Les nouvelles réservations disposent de 15 minutes pour recevoir un paiement accepté lié à leur identifiant. Le serveur fixe `createdAt` et `expiresAt`. Un paiement accepté supprime atomiquement `expiresAt` et conserve sa preuve dans `paiementAccepte`. Une confirmation manuelle du statut, un refus ou une indisponibilité ne prolonge pas le délai.

L’index MongoDB TTL effectue la suppression physique avec un délai possible après l’échéance. Dès 15 minutes, l’API masque la réservation des listes et refuse le paiement. Le front actualise les données toutes les 15 secondes. Les anciennes réservations sans `expiresAt` et les historiques de paiements ne sont pas supprimés automatiquement.

Les paiements et e-mails sont **simulés** : aucun débit ni envoi réel. L’intégration d’un prestataire réel nécessiterait notamment un rapprochement des montants, de l’idempotence et des webhooks. L’application ne gère pas de date de rendez-vous.

## Validation et production

```powershell
# Depuis Reservio
npm test

# Depuis Reservio-front
npm test
npm run build
npm run preview
```

Le build est généré dans `dist/`. Le proxy Vite n’est pas inclus dans le build : configurer un reverse proxy `/API` vers le backend, ou définir `VITE_API_BASE` au build avec une API autorisant l’origine du front. `npm run preview` sert à consulter le build, pas à l’héberger en production.
