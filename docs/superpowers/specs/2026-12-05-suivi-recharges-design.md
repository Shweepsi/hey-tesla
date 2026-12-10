# Suivi des recharges de la Model 3 par lieu — Design

Date : 2026-12-05 · Statut : brouillon, à valider

## 1. Intention

Quand je recharge ma Model 3 **chez quelqu'un d'autre** (famille, amis, hôtes), je veux
savoir combien d'électricité j'ai pris et combien ça leur a coûté, pour une période donnée.
Aujourd'hui je fais ça avec Tessie ; je ne veux plus payer cet abonnement.

L'app remplace donc le suivi des recharges de Tessie, en version minimale, hébergée chez moi
(Cloudflare) et sans abonnement tiers.

## 2. Objectifs

- Enregistrer automatiquement chaque recharge : lieu (GPS), début, fin, kWh ajoutés,
  % batterie début/fin.
- Regrouper les recharges par **lieu** nommé par moi (« Chez Paul »), avec un **prix du kWh
  que je saisis** pour ce lieu.
- Afficher, pour une **plage de dates** choisie, le total par lieu : nombre de recharges,
  kWh, montant en €, et le détail des recharges.
- Une app Android installable par **.apk**.

## 3. Non-objectifs (v1)

- Commander la voiture (clim, déverrouillage…).
- Carte interactive, statistiques, graphiques.
- Heures creuses / tarifs multiples par lieu, historique des changements de prix.
- Import de l'historique Tessie (possible plus tard via `GET /{vin}/charges` de l'API Tessie).
- Plusieurs voitures ou plusieurs utilisateurs.
- Publication sur le Play Store.

## 4. Anti-objectifs (échec même si « ça marche »)

- **Aucune donnée inventée** : pas de coefficient de pertes, pas de tarif par défaut, pas
  d'estimation présentée comme une mesure. Ce qui est affiché est soit mesuré par la voiture,
  soit saisi par moi. Un lieu sans prix affiche les kWh sans montant.
- Réveiller la voiture pour collecter des données (vide la batterie, coûte plus cher).
- Dépasser le crédit gratuit mensuel de la Fleet API en usage normal.
- Un serveur ou un abonnement à entretenir en dehors de Cloudflare.

## 5. Contraintes

- **Backend : Cloudflare uniquement** (Workers, Cron Triggers, D1). Compte existant,
  plan Free. Domaine : **`tesla.cancelotti.fr`** (zone `cancelotti.fr` déjà sur Cloudflare).
- **Tesla Fleet API officielle**, région Europe (`fleet-api.prd.eu.vn.cloud.tesla.com`).
  - Clé publique EC (prime256v1) servie à
    `https://tesla.cancelotti.fr/.well-known/appspecific/com.tesla.3p.public-key.pem`,
    accessible publiquement en permanence.
  - Enregistrement partenaire (`POST /api/1/partner_accounts`) pour la région EU.
  - OAuth authorization code ; scopes : `openid offline_access vehicle_device_data vehicle_location`.
  - Refresh token **à usage unique**, valable 3 mois : chaque rafraîchissement remplace
    l'ancien, à stocker immédiatement.
  - Position : passer `location_data` dans la requête `vehicle_data` (firmware ≥ 2023.38).
  - Clé virtuelle : à appairer via `https://tesla.com/_ak/tesla.cancelotti.fr` si la voiture
    l'exige pour fournir ses données. Pas de commandes → **pas besoin du proxy
    vehicle-command**.
- **Étapes que seul le propriétaire peut faire** (compte Tesla) : créer l'app sur
  developer.tesla.com (origine `https://tesla.cancelotti.fr`, redirect
  `https://tesla.cancelotti.fr/auth/callback`), saisir `client_id`/`client_secret` en secrets
  du Worker, se connecter une fois via OAuth, appairer la clé virtuelle.
- Les **kWh affichés sont ceux ajoutés à la batterie** (`charge_energy_added`), mesurés par
  la voiture. L'UI le dit explicitement ; le compteur de l'hôte en voit un peu plus (pertes).

## 6. Approches envisagées

**Collecte**
1. **Polling depuis Cloudflare (retenu).** Un Cron Trigger interroge la liste des véhicules
   (qui donne l'état sans réveiller) ; si la voiture est éveillée, il lit `charge_state` +
   position et met à jour la session. Simple, 100 % Cloudflare. Limite : kWh côté batterie.
2. Fleet Telemetry + petit serveur (Pi/VPS) : énergie côté prise, temps réel, mais un serveur
   à entretenir hors Cloudflare. Écarté (pas « au plus simple »).
3. Fleet Telemetry reçue par un Worker (mTLS via `request.cf.tlsClientAuth`) : non éprouvé,
   le BYO CA est réservé à Enterprise. Écarté.

**App**
1. **Interface web servie par le Worker + APK Android minimal (WebView) (retenu).** L'APK est
   construit par GitHub Actions ; modifier l'interface ne demande pas de réinstaller.
2. App native Kotlin : plus de code, réinstallation à chaque changement, sans gain ici. Écarté.

Choix faits par Claude (le propriétaire a demandé « au plus simple »), validés dans la
conversation.

## 7. Conception

### 7.1 Composants

```
[Model 3] ⇄ Tesla Fleet API (EU)
                 ▲
                 │ cron + appels API
        ┌────────┴─────────┐
        │ Worker Cloudflare │── D1 (sessions, lieux, tokens)
        │ tesla.cancelotti.fr
        └────────┬─────────┘
                 │ HTTPS (clé privée)
           [APK WebView + clé] → UI web
```

Un seul Worker :
- `GET /.well-known/appspecific/com.tesla.3p.public-key.pem` : clé publique (public).
- `GET /auth/login`, `GET /auth/callback` : OAuth Tesla, stockage des tokens.
- `scheduled()` : collecte.
- `GET /` + petite API JSON (`/api/...`) : UI et données.

**Protection : clé privée injectée dans l'APK** (demande du propriétaire ; app strictement
personnelle, pas de Cloudflare Access).
- Une clé aléatoire longue (≥ 32 octets) est stockée en **secret du Worker** (`APP_KEY`) et en
  **secret GitHub Actions**, injectée dans l'APK au build (`BuildConfig`), jamais commitée.
- Au démarrage, l'APK ouvre `https://tesla.cancelotti.fr/?key=<APP_KEY>` ; le Worker compare
  (comparaison à temps constant), pose un cookie `HttpOnly; Secure; SameSite=Strict` longue
  durée et redirige vers `/` sans la clé dans l'URL. Les requêtes suivantes passent par le cookie.
- Toute route sans cookie/clé valide → 404. Seule exception : `/.well-known/*`, public pour Tesla.
- L'OAuth Tesla se fait depuis l'app (cookie présent) ; `/auth/callback` exige aussi le cookie.
- Limite assumée : quiconque obtient l'APK peut en extraire la clé. Changer la clé = changer
  le secret du Worker et reconstruire l'APK.

### 7.2 Collecte (cron)

**Budget (décision de Claude, à confirmer par le propriétaire)** : rester **sous le crédit
gratuit mensuel** (~10 $/compte) est une limite dure ; la complétude passe après.
Tarifs relevés par des sources tierces (à revérifier sur `Billing & Limits`) : requête de
données 0,002 $, réveil 0,02 $, commande 0,001 $. Un tick toutes les 5 min ≈ 8 640 appels/mois
≈ 17 $ si la liste des véhicules est facturée : trop cher. Le constructeur doit aussi
**définir une limite de dépense** dans le compte développeur Tesla (le crédit ne plafonne pas
la facture).

Pourquoi c'est acceptable : `charge_energy_added` est **cumulatif** pendant une session et
reste lisible après la fin. Observer moins souvent ne fausse pas les kWh ; on perd seulement la
précision de l'heure et du % batterie de début (affichés comme « première observation »).

Ordonnanceur adaptatif, état dans D1 :
- Cron toutes les **15 min** (point de départ). Coût de base ≈ 2 880 appels liste/mois ≈ 5,8 $
  dans le pire cas.
- Si `asleep` / `offline` : rien de plus. **Ne jamais appeler `wake_up`.**
- Si `online` et une session est ouverte ou était en charge au tick précédent : lire
  `vehicle_data` à chaque tick.
- Si `online` sans charge en cours : lire `vehicle_data` au plus **une fois toutes les 30 min**
  (point de départ), pour laisser la voiture s'endormir (des appels réguliers l'en empêchent).
- Compter les appels du mois dans D1 ; au-delà d'un seuil (ex. 80 % du crédit), passer à la
  liste seule, puis tout couper. L'UI affiche le compteur.

À chaque lecture :
1. Rafraîchir le token si nécessaire (stocker le nouveau refresh token avant tout autre appel).
2. `GET /api/1/vehicles` → état.
3. Si lecture prévue : `GET /api/1/vehicles/{id}/vehicle_data?endpoints=charge_state;location_data`.
4. Logique de session :
   - `charging_state == "Charging"` et pas de session ouverte → ouvrir (première observation,
     lat/lon, % batterie, type `ac` ou `dc` via `fast_charger_present`).
   - Session ouverte et toujours en charge → mettre à jour kWh ajoutés, % batterie, dernière vue.
   - Session ouverte et débranchée, ou charge terminée (`Complete`) câble encore branché → fermer
     avec les dernières valeurs **lues** ; fin = dernière observation en charge. Une pause
     (`Stopped`) garde la session ouverte.
   - Charge qui reprend avec un compteur `charge_energy_added` non remis à zéro, au même endroit,
     batterie pas plus basse (coupure par une mise à jour logicielle, « Disconnected » passager…)
     → rouvrir la dernière session, pas en ouvrir une seconde : sinon l'énergie déjà comptée
     le serait deux fois.
   - Réponse sans `charging_state` ni `battery_level` → ignorée (erreur notée).
   - Si la voiture s'endort avant qu'on voie la fin, la session reste ouverte et est fermée
     au prochain réveil avec la valeur lue alors. Si une nouvelle charge a commencé entre-temps,
     fermer avec la dernière valeur connue et marquer la session « fin non observée ».

### 7.3 Lieux

- Un lieu = nom, lat, lon, rayon, prix €/kWh (optionnel).
- Une session est rattachée au lieu le plus proche dans son rayon ; sinon elle apparaît en
  « Lieu inconnu » avec un bouton « Nommer ce lieu » qui crée le lieu à sa position.
- Un lieu a des prix datés (« à partir du ») : une session prend le dernier prix commencé avant
  elle. Une session peut recevoir un prix corrigé à la main, prioritaire.
- **Recharges rapides (DC)** : Superchargeurs et bornes rapides tierces sont regroupées sur une
  seule ligne « Recharge rapide » selon `charger_type = dc`, **avant** tout rattachement à un
  lieu. Pas de montant (déjà facturé par l'opérateur). Décision de Claude.
- Pas de lieu spécial « Maison » : c'est un lieu comme un autre, avec ou sans prix.

### 7.4 Interface

```
Période : [01/11/2026] → [30/11/2026]

Chez Paul        3 recharges    58,2 kWh    13,40 €   ›
Chez Maman       1 recharge     22,0 kWh     prix ?   ›
Lieu inconnu     1 recharge      9,4 kWh     [Nommer]
Maison           8 recharges   140,1 kWh     prix ?   ›
Recharge rapide  2 recharges    61,0 kWh       —

kWh = énergie ajoutée à la batterie, mesurée par la voiture.
```

- Détail d'un lieu : liste des recharges (date, durée, kWh, % début → fin, montant), édition
  du nom / rayon / prix.
- Page « Connexion Tesla » : état du token, bouton pour se (re)connecter, compteur d'appels
  API du mois.

### 7.5 Données (D1)

- `tokens` : access token, refresh token, expiration.
- `poller_state` : dernier état vu, dernière lecture `vehicle_data`, compteur d'appels du mois.
- `places` : id, name, lat, lon, radius_m, price_per_kwh (nullable).
- `sessions` : id, vehicle_id, started_at, ended_at, last_seen_at, lat, lon,
  battery_start, battery_end, energy_added_kwh, charger_type (`ac`/`dc`), end_observed (bool),
  place_id (nullable, calculé).

### 7.6 APK

- Projet Android minimal : une activité WebView plein écran sur `https://tesla.cancelotti.fr`
  (avec la clé, cf. 7.1), cookies persistants, bouton retour = historique web.
- Construit par un workflow GitHub Actions ; l'APK est publié en artefact / release GitHub.
  Signature avec une clé stockée en secret du dépôt (même clé à chaque build pour pouvoir
  mettre à jour sans désinstaller).

## 8. Laissé au constructeur

- Valeurs exactes de l'ordonnanceur (15 min, 30 min, seuil 80 %) selon le coût réel constaté.
- Rayon par défaut d'un lieu (point de départ : 150 m).
- Framework de l'UI web (HTML + JS simple suffit), styles, structure du code du Worker.
- Gestion des erreurs API (429, 401, voiture hors ligne), logs.
- Nom de l'app et icône.
- Vérifier sur la doc Tesla si la clé virtuelle est requise pour `vehicle_data` sur cette
  voiture ; sinon sauter l'étape d'appairage.
