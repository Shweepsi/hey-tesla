# Mise en service — Hey Tesla

Le serveur est déployé sur `https://tesla.cancelotti.fr` (Worker Cloudflare `hey-tesla`,
base D1 `hey-tesla`, collecte toutes les 15 min). Ces étapes ne peuvent être faites que par toi,
car elles passent par ton compte Tesla ou contiennent des secrets.

## 1. Créer l'application chez Tesla

Sur [developer.tesla.com](https://developer.tesla.com/) (compte Tesla avec e-mail vérifié et
double authentification activée) :

- **Allowed origin** : `https://tesla.cancelotti.fr`
- **Redirect URI** : `https://tesla.cancelotti.fr/auth/callback`
- **Scopes** : *Vehicle Information* (`vehicle_device_data`) et *Vehicle Location*
  (`vehicle_location`). Rien d'autre : l'app n'envoie aucune commande.
- **Fixe une limite de dépense** dans la partie facturation : le crédit gratuit mensuel ne
  plafonne pas la facture à lui seul.

Note le **Client ID** et le **Client Secret**.

## 2. Donner ces identifiants au serveur

Le plus simple : dans hey-kit, *Mes apps* → HeyTesla, saisis `TESLA_CLIENT_ID` et
`TESLA_CLIENT_SECRET` ; le kit les envoie au Worker. À la main : tableau de bord Cloudflare →
*Workers & Pages* → `hey-tesla` → *Settings* → *Variables and Secrets* → *Add* (type **Secret**).

(Ne les colle jamais dans une conversation.)

## 3. Installer l'APK

Installe `app-release.apk` sur ton téléphone Android (autoriser l'installation depuis cette
source si Android le demande). L'app ouvre directement l'interface, la clé d'accès est intégrée.
Version actuelle : **1.2** (look HeyWatchlist, thème clair ou sombre selon le téléphone, icône
rouge). Pour une nouvelle version, installe le nouvel APK par-dessus : tes réglages et ta
connexion restent.

Si l'app affiche « Not found » : la clé intégrée à l'APK n'est pas celle du Worker (`APP_KEY`).
Renvoie `APP_KEY` depuis hey-kit (GitHub et Worker en même temps), recompile l'APK, puis efface
les données de l'app (Réglages → Applications → Hey Tesla → Stockage) : l'ancien cookie `ht` de
l'ancienne clé empêcherait sinon d'envoyer la nouvelle.

## 4. Brancher la voiture

Dans l'app, touche le bouton rond des réglages en haut à droite (Connexion Tesla) :

1. **Enregistrer le domaine chez Tesla** : à faire une seule fois. Le message doit indiquer
   « Domaine enregistré chez Tesla ».
2. **Se connecter à Tesla** : connecte-toi avec ton compte Tesla et accepte les autorisations.
   La page doit ensuite afficher « Connecté ».
3. Si, après la prochaine recharge, la page affiche une erreur d'accès aux données (HTTP 403 ou
   412), ajoute la clé virtuelle depuis ton téléphone : ouvre
   `https://tesla.com/_ak/tesla.cancelotti.fr` et valide dans l'app Tesla.

## 5. Utilisation

- Chaque recharge apparaît automatiquement, en « Lieu inconnu » la première fois.
- Touche **Nommer** pour créer le lieu (« Chez Paul ») et indique le prix du kWh de ton hôte.
  Les recharges suivantes à moins de 150 m y seront rattachées.
- **Le prix change ?** Dans la page du lieu, carte « Prix du kWh », touche **Nouveau prix** et
  choisis la date de début : les recharges d'avant gardent l'ancien prix. Date vide = le prix vaut
  pour toutes les recharges du lieu.
- **Une recharge à un prix exceptionnel** (promo, borne différente) : touche la recharge et
  indique son prix. Vide = retour au prix du lieu.
- Les montants ne sont calculés que pour les recharges qui ont un prix. Les kWh affichés sont ceux
  ajoutés à la batterie, mesurés par la voiture ; le compteur de ton hôte en voit un peu plus
  (pertes de charge).

## 6. Optionnel

- **Historique Tessie** : avant de résilier, tu peux exporter tes recharges depuis Tessie.
  L'import n'est pas encore géré par l'app.
- **Déployer le Worker** : automatique à chaque fusion sur la branche principale (workflow
  *Worker* : tests, migrations D1, déploiement). Il faut une fois, dans hey-kit (*Mes apps* →
  Hey Tesla → Envoyer), le jeton Cloudflare `CLOUDFLARE_API_TOKEN` et `CLOUDFLARE_ACCOUNT_ID`.
  À la main si besoin : depuis `worker/`, `npm run deploy` (répondre `y` aux migrations).
- **Reconstruire l'APK par GitHub Actions** : le plus simple est hey-kit (*Mes apps* → HeyTesla),
  qui crée et envoie les secrets. À la main, ajoute dans le dépôt (*Settings → Secrets and
  variables → Actions*) les secrets `APP_KEY`, `ANDROID_KEYSTORE_B64`, `KEYSTORE_PASSWORD`,
  `KEY_ALIAS`, `KEY_PASSWORD`, puis lance le workflow *Android APK* à la main. Les valeurs
  viennent de la clé d'accès et du keystore générés lors du premier build : garde-les en lieu
  sûr, ce sont eux qui permettent de mettre l'app à jour sans la désinstaller.
- **Changer la clé d'accès** (si l'APK a fuité) : nouveau secret `APP_KEY` dans Cloudflare,
  puis reconstruire l'APK avec la même valeur.
