# Frontend Réservio V2

Interface React pour la V2 événementielle. Le [guide backend](../Reservio-back/README.md) lance l’ensemble avec Docker ; l’application est accessible sur **https://localhost:8443**.

L’authentification utilise Keycloak, Authorization Code et PKCE. Les jetons restent en mémoire et sont renouvelés avant les requêtes. Le frontend affiche l’attente de confirmation ou de remboursement de la saga et charge les modules indépendamment afin qu’une panne n’efface pas tout l’espace. Une disponibilité inconnue ne permet pas de réserver.

```powershell
npm ci
npm test
npm run build
```

Le lancement Vite isolé ne dispose pas automatiquement des redirections OIDC de l’origine HTTPS Docker. Pour développer l’authentification, reconstruire le frontend dans Compose, ou ajouter explicitement une origine et une redirection de développement dans Keycloak et adapter le proxy local. Ne pas élargir les redirections de production à toutes les origines.

La compatibilité avec l’ancienne API locale est conservée lorsque `/auth/config` répond 404 ; le guide et les comptes de la pile historique ne s’appliquent pas à l’authentification Keycloak.
