# Réservio Front

Interface React modulaire en français pour l’API du dossier voisin `Reservio`. Node.js 22.14 ou supérieur recommandé, comme le backend.

## Démarrage

```powershell
cd Reservio-front
npm install
npm run dev
```

Ouvrir l’adresse affichée par Vite (habituellement http://127.0.0.1:5173).

Le front démarre en **Démonstration**, avec des exemples conservés dans le localStorage du navigateur. Les données de démonstration sont indépendantes de MongoDB. Pour les réinitialiser, supprimer la clé `reservio-demo-v1` dans le stockage du navigateur.

Pour utiliser les vraies données, démarrer MongoDB et le backend dans un second terminal, puis sélectionner **API locale** en haut de l’interface :

```powershell
cd Reservio
npm start
```

Le proxy Vite transmet `/API` à `http://127.0.0.1:3000`. Copier `.env.example` vers `.env` pour modifier la cible, puis redémarrer Vite. Les erreurs API sont affichées ; aucun basculement automatique vers des données fictives n’est effectué.

## Organisation

```text
src/
  Modules/
    Catalogue/index.js
    Reservation/index.js
    Recherche/index.js
    Paiement/index.js
    Notification/index.js
    Dashboard.jsx
    ResourcePage.jsx
    index.js
  shared/
    api.js
    components.jsx
    demo.js
    format.js
  App.jsx
  main.jsx
  styles.css
```

Chaque module déclare ses champs, validations, colonnes et droits d’édition. `ResourcePage` mutualise listes, recherche, filtrage, fiches, formulaires et confirmations de suppression. `shared/api.js` isole les échanges HTTP et le stockage de démonstration.

## Fonctionnalités

- Tableau de bord calculé à partir des données, réservations récentes et accès rapides.
- Catalogue : création, modification, suppression, recherche et réservation depuis une offre.
- Réservations : client, téléphone, offre associée, notes et statut.
- Recherches : critères enregistrés et ouverture du catalogue avec le mot-clé.
- Paiements : montants saisis en euros et envoyés en centimes, résultats acceptés/refusés/indisponibles, modification des métadonnées et suppression.
- Notifications : création et consultation, destinataire, message et réservation facultative.
- Navigation par URL, adaptation mobile, fenêtres modales natives, états de chargement, listes vides et erreurs.

Le backend actuel simule les paiements et e-mails : aucun débit ni envoi réel. Il ne propose pas d’authentification ni de date de réservation ; le front n’invente pas ces fonctionnalités. Le tableau de bord présente des totaux globaux, sans statistiques temporelles artificielles. Les suppressions ne sont pas en cascade.

## Vérification et production

```powershell
npm test
npm run build
npm run preview
```

Le build est généré dans `dist/`. Le proxy de développement n’est pas inclus dans le build : configurer un reverse proxy `/API` vers le backend, ou définir `VITE_API_BASE` au build avec une API autorisant l’origine du front. `npm run preview` sert uniquement à consulter le build, pas à héberger l’application en production.

## Expiration des r?servations

Les nouvelles r?servations disposent de 15 minutes pour recevoir un paiement accept? li? ? leur identifiant. Le backend fixe `createdAt` et `expiresAt`, non modifiables depuis les formulaires. Un paiement accept? supprime atomiquement `expiresAt` et conserve une preuve dans `paiementAccepte`. Les refus et indisponibilit?s ne prolongent pas le d?lai ; changer manuellement le statut en ? Confirm?e ? ne vaut pas paiement. Supprimer l'historique d'un paiement ne r?active pas l'expiration.

Au d?marrage, le backend cr?e un index MongoDB TTL sur `expiresAt`. MongoDB continue le nettoyage m?me si Node est arr?t?. La suppression physique peut survenir apr?s l'?ch?ance (passage p?riodique du moniteur TTL, g?n?ralement toutes les 60 secondes, davantage sous charge). D?s 15 minutes, l'API masque la r?servation des listes et refuse le paiement avec HTTP 410, m?me avant sa suppression physique. Une r?servation d?j? supprim?e est introuvable.

Les anciennes r?servations sans `expiresAt` sont conserv?es : aucune migration destructive des donn?es existantes. Les nouvelles r?servations de d?monstration suivent la m?me r?gle dans le navigateur ; les exemples pr?charg?s restent conserv?s. Le front actualise les donn?es toutes les 15 secondes. Les paiements et notifications historiques ne sont pas supprim?s en cascade.

La protection atomique est adapt?e au prestataire **simul?** actuel. Pour un prestataire r?el, pr?voir un workflow de paiement avec idempotence, webhooks et rapprochement de l'historique. Une preuve accept?e est conserv?e dans la r?servation m?me si l'?criture suivante dans l'historique ?choue.
