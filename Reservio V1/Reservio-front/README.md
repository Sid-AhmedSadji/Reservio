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

Pour utiliser les vrais comptes, renseigner la connexion MongoDB et `ADMIN_SETUP_TOKEN` dans le `.env` du backend, démarrer MongoDB puis, dans un autre terminal :

```powershell
cd Reservio
npm install
npm start
```

Le front se connecte directement à l’API. Le proxy Vite transmet `/API` à `http://127.0.0.1:3000`. Pour changer cette adresse, définir `API_TARGET` dans `Reservio-front/.env`, puis redémarrer Vite. Si l’API est indisponible, une erreur est affichée sans données fictives de remplacement.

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
| Partenaire | Réservations | Gestion de ses catalogues et de leurs réservations, paiements et notifications ; pas de gestion des comptes |
| Usager | Mon espace | Catalogue, réservation d’une offre pour son propre compte, consultation de ses réservations et paiements simulés |

L’inscription publique crée **uniquement un usager**. Un rôle `admin` ou `partenaire` envoyé à cette route est refusé. Les accès sont vérifiés dans l’API, y compris pour les appels directs hors du front. Les pages et boutons sont aussi adaptés au rôle.

Un usager connecté peut cliquer sur **Réserver** depuis le catalogue ou créer une réservation depuis **Mes réservations**, en sélectionnant une offre existante. Le serveur fixe automatiquement `usagerId` à son compte et le statut à `en_attente`. Il ne peut pas réserver pour un autre usager ni choisir un autre statut. La modification du statut reste réservée aux partenaires.

Lors de la création d’une réservation sur son catalogue, le partenaire peut sélectionner un **compte usager associé**. L’association est fixée à la création. Une réservation sans compte associé reste accessible au partenaire propriétaire du catalogue et aux administrateurs. Les réservations anciennes sans catalogue attribué restent accessibles aux administrateurs, sans attribution automatique sur la base d’un nom.

Aucun partenaire ne peut modifier les rôles des comptes. L’API refuse également toute modification de rôle d’un compte existant par un administrateur et toute désactivation d’un administrateur.

## Planning et réservation exclusive

Dans **Catalogue → Planning**, le propriétaire ou un administrateur publie des créneaux avec une date de début et une date de fin. Les horaires sont affichés dans le fuseau local du navigateur et conservés en UTC. Les créneaux doivent être futurs et ne peuvent pas se chevaucher pour un même catalogue, même en cas de publication simultanée. Un créneau publié ne peut pas être modifié ou supprimé.

Chaque créneau accueille **une seule réservation pour une seule personne**. L’usager choisit une offre et un créneau disponible ; le partenaire ne peut réserver que sur ses propres offres. Le planning public expose la disponibilité, sans identité des personnes ayant réservé.

Un index MongoDB unique sur `reservation.bookingKey` garantit l’exclusivité du couple catalogue/créneau. En cas de demandes simultanées, une seule création réussit ; les autres reçoivent HTTP 409 et le formulaire actualise les disponibilités. L’index est créé avant le démarrage du serveur HTTP. Le montant en centimes et les dates du créneau sont fixés côté serveur lors de la réservation.

Une réservation impayée bloque le créneau pendant 15 minutes. Après expiration, une nouvelle demande peut récupérer le créneau sans attendre le passage du nettoyage TTL. Un paiement accepté conserve l’occupation. Une annulation libère le créneau et garde l’historique ; une réservation annulée ne peut pas être réactivée.

Le propriétaire `partenaireId` est fixé à la création : automatiquement pour un partenaire, ou par sélection d’un partenaire actif pour un administrateur. Il ne peut pas ensuite être transféré. Pour les anciens catalogues sans propriétaire, un administrateur doit ouvrir **Modifier** et attribuer un partenaire avant de permettre des réservations. Les réservations historiques sans créneau sont conservées sans leur inventer d’horaire ; elles ne sont pas incluses dans l’index d’exclusivité. L’action **Archiver** retire le catalogue des offres disponibles tout en conservant ses réservations.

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
| `GET /auth/partenaires` | Partenaires actifs pour attribuer un catalogue, admin uniquement |
| `GET /catalogue/:id/planning` | Créneaux et disponibilités, sans données personnelles |
| `POST /catalogue/:id/creneaux` | Publication d’un créneau : `debut`, `fin` au format ISO avec fuseau ; propriétaire/admin |

Les routes protégées utilisent `Authorization: Bearer <token>`. Les sessions durent 8 heures ; seul le condensat du jeton est conservé dans MongoDB. Les mots de passe utilisent scrypt et un sel individuel. Le front conserve le jeton dans le `sessionStorage` de l’onglet. Une erreur 403 de permission ne déconnecte pas un compte valide ; une erreur 401 demande une reconnexion.

Les tentatives de connexion, inscription et installation sont limitées ensemble à 10 par IP sur 15 minutes et par processus. En production, utiliser HTTPS et un limiteur partagé si plusieurs instances de l’API sont déployées. La récupération de mot de passe et la vérification d’adresse e-mail ne sont pas incluses.

## Organisation du front

Dans **Catalogue → Créer / Modifier → Photo de la ville**, six illustrations locales sont proposées : Paris, Lyon, Marseille, Bordeaux, Nice et Toulouse. Le choix est conservé dans `imageVille` ; **Sans photo** rétablit le visuel abstrait. Ces images illustrent la destination, pas l'établissement. Les photos sont dans `public/images/cities`, avec leurs auteurs, sources et licences dans `credits.json`. Les crédits sont aussi affichés sur les cartes. Le script `python scripts/downloadCityImages.py` permet de télécharger à nouveau les fichiers depuis Wikimedia Commons. Les photos conservent leurs licences CC BY / CC BY-SA respectives, y compris pour leur cadrage d'affichage.

`src/Modules` contient `Auth`, `Administration`, `Usager`, `Catalogue`, `Reservation`, `Recherche`, `Paiement` et `Notification`. Les modules métier déclarent leurs champs et colonnes ; `ResourcePage` mutualise listes, filtres, fiches et formulaires. `shared/api.js` isole les échanges HTTP. Les règles de navigation et d’affichage par rôle sont dans `Modules/Auth/permissions.js`.

Les listes, réservations et comptes proviennent exclusivement de l’API. Les anciens profils et données de démonstration ne sont plus utilisés et ne sont pas transférés dans MongoDB.

## Expiration et paiements

Le bouton **Payer** d’une réservation et **Payer par carte** dans le module Paiements ouvrent une fenêtre de simulation de carte bancaire. Le montant vient du prix fixé lors de la réservation, vérifié aussi par l’API ; pour les anciennes réservations sans montant, le front utilise le prix actuel du catalogue. Les réservations déjà payées, annulées ou expirées ne sont pas proposées. Un prix absent ou invalide bloque la simulation.

Saisir un titulaire fictif, une date future au format MM/AA et un cryptogramme fictif de trois chiffres. La section **Cartes de test** permet de remplir automatiquement les champs : `4242 4242 4242 4242` simule une acceptation, `4000 0000 0000 0002` un refus, et `4000 0000 0000 9995` une indisponibilité. Ces correspondances sont propres au simulateur local, sans appel à un prestataire bancaire.

Les champs de carte restent uniquement dans l’état temporaire de la fenêtre. La requête contient l’identifiant de réservation, le montant en centimes, la devise, le libellé, la date et le scénario ; aucun numéro de carte, titulaire, cryptogramme ou date d’expiration n’est envoyé ni enregistré. Une acceptation affiche un reçu simulé ; un refus laisse la possibilité de réessayer pendant le délai restant.

Les nouvelles réservations disposent de 15 minutes pour recevoir un paiement accepté lié à leur identifiant. Le serveur fixe `createdAt` et `expiresAt`. Un paiement accepté supprime atomiquement `expiresAt` et conserve sa preuve dans `paiementAccepte`. Une confirmation manuelle du statut, un refus ou une indisponibilité ne prolonge pas le délai.

L’index MongoDB TTL effectue la suppression physique avec un délai possible après l’échéance. Dès 15 minutes, l’API masque la réservation des listes et refuse le paiement. Le front actualise les données toutes les 15 secondes. Les anciennes réservations sans `expiresAt` et les historiques de paiements ne sont pas supprimés automatiquement.

Les paiements restent **simulés** : aucun débit réel. Les confirmations automatiques par e-mail sont réelles lorsque SMTP est configuré. Les notifications créées manuellement restent simulées. L’intégration d’un prestataire bancaire réel nécessiterait notamment de l’idempotence et des webhooks.

## E-mails automatiques après paiement

Les nouvelles confirmations comportent un modèle HTML aux couleurs de Réservio, adapté au client ou au partenaire, avec récapitulatif et horaires de Paris (`Europe/Paris`). Une version texte avec horaires UTC reste jointe pour les lecteurs sans HTML. Depuis `Reservio`, `npm run preview:emails` génère deux exemples fictifs dans `previews/emails/`, sans connexion SMTP ni envoi. Redémarrer le backend pour appliquer les modèles aux nouvelles confirmations ; les messages déjà en file gardent leur contenu initial.

Chaque nouveau paiement accepté sur une réservation déclenche deux confirmations séparées : une au client et une au partenaire propriétaire. Aucun e-mail de confirmation n’est créé pour un paiement refusé ou indisponible. Les messages précisent l’offre, la référence de réservation, le créneau en UTC et le montant, ainsi que le caractère simulé du paiement.

L’adresse du client vient de son compte usager ; pour une réservation créée par un partenaire sans compte usager associé, saisir **E-mail du client pour la confirmation** dans le formulaire. L’adresse du partenaire vient de son compte propriétaire, jamais du compte qui effectue le paiement. Une ancienne réservation sans adresse client produit une notification `adresse_manquante` ; aucune adresse n’est inventée.

Configurer ces variables dans `Reservio/.env`, puis redémarrer le backend :

```dotenv
SMTP_HOST=smtp.votre-fournisseur.fr
SMTP_PORT=587
SMTP_USER=votre-identifiant
SMTP_PASSWORD=votre-mot-de-passe-smtp
SMTP_FROM=Reservio <reservations@votre-domaine.fr>
```

Utiliser une adresse expéditrice autorisée par le fournisseur. Le port 587 utilise STARTTLS obligatoire et le port 465 utilise TLS dès la connexion, conformément à la [documentation Nodemailer](https://nodemailer.com/smtp). Les identifiants restent sur le serveur et ne doivent pas être committés. Sans `SMTP_HOST` ou `SMTP_FROM`, les messages restent en attente ; aucun envoi n’est simulé pour les confirmations automatiques.

La demande de confirmation est enregistrée atomiquement avec l’acceptation du paiement dans la réservation (`confirmationEmailPending`), puis transférée dans la collection existante `notifications`. Le traitement tourne toutes les 10 secondes et reprend après redémarrage. Un index unique sur `autoKey` évite de créer plusieurs tâches pour le même paiement et destinataire. Une erreur SMTP ne remet pas en cause le paiement ; les tentatives sont espacées progressivement, jusqu’à une heure. Les statuts `en_attente`, `en_cours`, `envoye` et `adresse_manquante` sont consultables dans **Notifications**.

`envoye` signifie que le serveur SMTP a accepté le message, pas que le destinataire l’a lu ou reçu dans sa boîte principale. Comme tout envoi SMTP, une coupure après acceptation distante mais avant enregistrement local peut provoquer une nouvelle livraison à la reprise. Un identifiant de message stable est conservé. Les anciens paiements antérieurs à cette fonctionnalité ne déclenchent pas d’envois rétroactifs.

## Validation et production

```powershell
# Depuis Reservio
npm test
npm run test:integration

# Depuis Reservio-front
npm test
npm run build
npm run preview
```

Les tests d’intégration démarrent des instances MongoDB temporaires avec `mongodb-memory-server`, sans utiliser la base configurée dans `.env`. Le premier lancement peut télécharger le binaire MongoDB. Ils vérifient notamment 16 réservations simultanées sur le même créneau, l’expiration, l’annulation, les paiements et les accès entre partenaires, ainsi que les deux destinataires des confirmations, les traitements concurrents et la reprise après erreur SMTP. Le transport mail des tests est remplacé par un faux transport : aucun e-mail réel n’est envoyé pendant les tests.

Le build est généré dans `dist/`. Le proxy Vite n’est pas inclus dans le build : configurer un reverse proxy `/API` vers le backend, ou définir `VITE_API_BASE` au build avec une API autorisant l’origine du front. `npm run preview` sert à consulter le build, pas à l’héberger en production.
