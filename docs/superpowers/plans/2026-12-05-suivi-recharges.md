# Suivi des recharges par lieu — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Un Worker Cloudflare qui enregistre les recharges de la Model 3 (polling Fleet API), les regroupe par lieu avec un prix saisi, et une app Android (WebView) protégée par une clé injectée.

**Architecture:** Un seul Worker TypeScript sur `tesla.cancelotti.fr` : route publique de la clé Tesla, garde par clé/cookie, OAuth Tesla, API JSON, UI statique (assets), et `scheduled()` toutes les 15 min. Logique métier pure (sessions, ordonnanceur, lieux) séparée des I/O pour être testée sans réseau. D1 pour tout l'état. L'APK est un wrapper WebView construit par GitHub Actions.

**Tech Stack:** TypeScript, Cloudflare Workers + D1 + Cron Triggers + Static Assets, Wrangler 4, Vitest + `@cloudflare/vitest-pool-workers`, HTML/JS sans framework, Android Kotlin (WebView, minSdk 26, Gradle Kotlin DSL), GitHub Actions.

**Spec:** `docs/superpowers/specs/2026-12-05-suivi-recharges-design.md`

## Global Constraints

- Domaine : `tesla.cancelotti.fr` (zone `cancelotti.fr`, compte Cloudflare existant, plan Free).
- Fleet API EU : `https://fleet-api.prd.eu.vn.cloud.tesla.com` ; authorize `https://auth.tesla.com/oauth2/v3/authorize` ; token `https://fleet-auth.prd.vn.cloud.tesla.com/oauth2/v3/token`.
- Scopes : `openid offline_access vehicle_device_data vehicle_location`. Redirect : `https://tesla.cancelotti.fr/auth/callback`.
- Clé publique servie à `/.well-known/appspecific/com.tesla.3p.public-key.pem`, publique, sans auth. La clé privée n'est jamais commitée (aucune commande n'est envoyée, elle n'est pas utilisée par le code).
- **Ne jamais appeler `wake_up`.** Aucune commande véhicule.
- **Aucune donnée inventée** : pas de coefficient de pertes, pas de prix par défaut. Lieu sans prix → montant `null`, affiché « prix ? ».
- Libellé obligatoire dans l'UI : « kWh = énergie ajoutée à la batterie, mesurée par la voiture. »
- Cron `*/15 * * * *` ; lecture `vehicle_data` hors charge au plus toutes les 30 min.
- Budget : crédit 10 $/mois, 0,002 $/appel → 5 000 appels. Tous les appels Fleet API (liste + données + token exclus) sont comptés. ≥ 4 000 → liste seule ; ≥ 4 750 → plus aucun appel. Compteur remis à zéro au changement de mois UTC.
- Rayon par défaut d'un lieu : 150 m. Rattachement au lieu le plus proche dans son rayon.
- Protection : secret Worker `APP_KEY` (≥ 32 octets aléatoires, hex). Cookie `ht` = SHA-256 hex de `APP_KEY`, `HttpOnly; Secure; SameSite=Strict; Max-Age=31536000; Path=/`. Accès refusé → **404**. Seule exception : `/.well-known/*`.
- Secrets Worker : `APP_KEY`, `TESLA_CLIENT_ID`, `TESLA_CLIENT_SECRET` (les deux derniers saisis par le propriétaire). Rien de secret dans le dépôt.
- Horodatages stockés en millisecondes epoch (INTEGER).
- Textes UI en français.

## Review Focus

1. Refresh token refusé (révoqué/expiré) → `tokens.needs_reauth = 1`, le cron s'arrête sans boucle d'erreurs, la page Connexion affiche « Reconnexion nécessaire ». (Test : Task 2.)
2. Voiture endormie en pleine session puis réveillée en charge d'une **nouvelle** session (`charge_energy_added` plus petit que la dernière valeur vue) → l'ancienne est fermée avec la dernière valeur connue, `end_observed = 0`, une nouvelle s'ouvre. (Test : Task 3.)
3. Erreur Fleet API (408 véhicule indisponible, 429, 5xx) → aucune modification de session, l'appel est quand même compté, pas d'exception non gérée dans `scheduled()`. (Test : Task 5.)
4. Deux lieux dont les rayons se chevauchent → la session va au plus proche. (Test : Task 6.)
5. Changement de mois UTC → compteur remis à zéro, collecte reprend. (Test : Task 4.)

---

### Task 1: Socle du Worker, schéma D1, garde par clé, clé publique

**Files:**
- Create: `worker/package.json`, `worker/tsconfig.json`, `worker/wrangler.toml`, `worker/vitest.config.ts`
- Create: `worker/migrations/0001_init.sql`
- Create: `worker/src/env.ts`, `worker/src/auth.ts`, `worker/src/index.ts`
- Create: `worker/public/.well-known/appspecific/com.tesla.3p.public-key.pem`, `worker/public/index.html` (placeholder « OK »)
- Create: `.gitignore` (`node_modules`, `.wrangler`, `*.private.pem`, `android/build`, `android/app/build`, `.gradle`)
- Test: `worker/test/auth.test.ts`

**Interfaces:**
- Produces: `interface Env { DB: D1Database; ASSETS: Fetcher; APP_KEY: string; TESLA_CLIENT_ID: string; TESLA_CLIENT_SECRET: string }` dans `env.ts`.
- Produces: `async function cookieValue(appKey: string): Promise<string>` ; `async function checkAccess(req: Request, env: Env): Promise<{ ok: true } | { ok: false } | { ok: true; setCookieAndRedirect: Response }>` dans `auth.ts`.
- Produces: `index.ts` exporte `default { fetch, scheduled }` ; `fetch` route : `/.well-known/*` → `env.ASSETS` sans auth ; sinon `checkAccess` ; puis routes `/auth/*` (Task 2), `/api/*` (Task 6), sinon `env.ASSETS`. `scheduled` appelle `runCollector(env, Date.now())` (Task 5 ; d'ici là, no-op).

- [ ] **Step 1: Scaffold.** `package.json` : devDeps `wrangler@^4`, `vitest`, `@cloudflare/vitest-pool-workers`, `@cloudflare/workers-types`, `typescript` ; scripts `test: vitest run`, `deploy: wrangler deploy`. `wrangler.toml` : `name = "hey-tesla"`, `main = "src/index.ts"`, `compatibility_date = "2026-12-01"`, `[assets] directory = "./public", binding = "ASSETS", run_worker_first = true`, `[[d1_databases]] binding = "DB", database_name = "hey-tesla", migrations_dir = "migrations"` (id renseigné en Task 9), `[triggers] crons = ["*/15 * * * *"]`, `routes = [{ pattern = "tesla.cancelotti.fr", custom_domain = true }]`. `vitest.config.ts` : `defineWorkersConfig` avec `wrangler.configPath`, migrations D1 appliquées via `readD1Migrations` + `applyD1Migrations` dans un setup file, bindings de test `APP_KEY = "test-key"`, `TESLA_CLIENT_ID = "cid"`, `TESLA_CLIENT_SECRET = "csecret"`. Run `npm install` → succès.

- [ ] **Step 2: Schéma `0001_init.sql`.**

```sql
CREATE TABLE tokens (id INTEGER PRIMARY KEY CHECK (id = 1), access_token TEXT, refresh_token TEXT, expires_at INTEGER, needs_reauth INTEGER NOT NULL DEFAULT 0);
CREATE TABLE poller_state (id INTEGER PRIMARY KEY CHECK (id = 1), month TEXT NOT NULL, api_calls INTEGER NOT NULL DEFAULT 0, last_data_read_at INTEGER, last_vehicle_state TEXT, last_error TEXT);
CREATE TABLE places (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, lat REAL NOT NULL, lon REAL NOT NULL, radius_m INTEGER NOT NULL DEFAULT 150, price_per_kwh REAL);
CREATE TABLE sessions (id INTEGER PRIMARY KEY AUTOINCREMENT, vehicle_id TEXT NOT NULL, started_at INTEGER NOT NULL, ended_at INTEGER, last_seen_at INTEGER NOT NULL, lat REAL, lon REAL, battery_start INTEGER, battery_end INTEGER, energy_added_kwh REAL NOT NULL DEFAULT 0, charger_type TEXT NOT NULL CHECK (charger_type IN ('ac','dc')), end_observed INTEGER NOT NULL DEFAULT 1);
CREATE INDEX sessions_started ON sessions(started_at);
```

- [ ] **Step 3: Clé publique.** Générer localement `openssl ecparam -name prime256v1 -genkey -noout -out tesla.private.pem && openssl ec -in tesla.private.pem -pubout -out worker/public/.well-known/appspecific/com.tesla.3p.public-key.pem`. Déplacer `tesla.private.pem` dans le scratchpad (hors dépôt) ; il n'est pas utilisé par le code.

- [ ] **Step 4: Tests qui échouent** (`worker/test/auth.test.ts`, via `SELF.fetch`) :
  - `GET /` sans cookie → `404`.
  - `GET /?key=wrong` → `404`.
  - `GET /?key=test-key` → `302`, `Location: /`, `Set-Cookie` contient `ht=<sha256("test-key")>`, `HttpOnly`, `Secure`, `SameSite=Strict`.
  - `GET /` avec `Cookie: ht=<sha256("test-key")>` → `200`.
  - `GET /.well-known/appspecific/com.tesla.3p.public-key.pem` sans cookie → `200`, corps commence par `-----BEGIN PUBLIC KEY-----`.

- [ ] **Step 5:** `npm test` → FAIL.
- [ ] **Step 6: Implémenter `auth.ts` et `index.ts`.** Comparaison à temps constant (comparer les SHA-256 hex octet par octet sans sortie anticipée).
- [ ] **Step 7:** `npm test` → PASS. `npx tsc --noEmit` → aucune erreur.
- [ ] **Step 8: Commit** `feat(worker): socle, schéma D1, garde par clé, clé publique Tesla`.

---

### Task 2: OAuth Tesla et stockage des tokens

**Files:**
- Create: `worker/src/tesla/config.ts`, `worker/src/tesla/oauth.ts`
- Modify: `worker/src/index.ts` (routes `/auth/login`, `/auth/callback`)
- Test: `worker/test/oauth.test.ts`

**Interfaces:**
- Produces (`config.ts`) : constantes `FLEET_BASE`, `AUTHORIZE_URL`, `TOKEN_URL`, `SCOPES`, `REDIRECT_URI` (valeurs de Global Constraints).
- Produces (`oauth.ts`) :
  - `function authorizeUrl(env: Env, state: string): string` — params `response_type=code`, `client_id`, `redirect_uri`, `scope`, `state`, `prompt_missing_scopes=true`.
  - `async function exchangeCode(env: Env, code: string, now: number): Promise<void>` — POST form `grant_type=authorization_code`, `client_id`, `client_secret`, `code`, `audience=FLEET_BASE`, `redirect_uri` ; upsert `tokens` (id=1), `expires_at = now + expires_in*1000`, `needs_reauth = 0`.
  - `async function getAccessToken(env: Env, now: number): Promise<string | null>` — renvoie l'access token s'il expire dans > 5 min ; sinon POST `grant_type=refresh_token`, `client_id`, `refresh_token` ; **écrit le nouveau refresh token en D1 avant de renvoir** ; sur réponse non-2xx → `needs_reauth = 1`, renvoie `null`. Si `needs_reauth = 1` ou pas de ligne → `null` sans appel réseau.
- Routes : `/auth/login` génère un `state` aléatoire, le pose en cookie `ht_state` (10 min, HttpOnly, Secure, SameSite=Lax), redirige vers `authorizeUrl`. `/auth/callback` vérifie `state` == cookie, appelle `exchangeCode`, redirige vers `/#connexion`. State invalide → `400`.

- [ ] **Step 1: Tests qui échouent** (`fetchMock` de `cloudflare:test`, `fetchMock.activate(); fetchMock.disableNetConnect()`) :
  - `authorizeUrl` contient `scope=openid+offline_access+vehicle_device_data+vehicle_location` (ou `%20`) et `redirect_uri=https%3A%2F%2Ftesla.cancelotti.fr%2Fauth%2Fcallback`.
  - `exchangeCode` : mock token → `{access_token:"a1",refresh_token:"r1",expires_in:28800}` ; ligne `tokens` = `a1`, `r1`, `expires_at = now + 28800000`.
  - `getAccessToken` non expiré → `"a1"`, aucun appel réseau.
  - `getAccessToken` expiré : mock → `{access_token:"a2",refresh_token:"r2",expires_in:28800}` → renvoie `"a2"`, D1 contient `r2`.
  - Refresh en `401` → renvoie `null`, `needs_reauth = 1` ; un second appel ne fait **aucune** requête.
  - `/auth/callback?state=x&code=c` avec cookie `ht_state=y` (et cookie `ht` valide) → `400`.
- [ ] **Step 2:** `npm test` → FAIL.
- [ ] **Step 3: Implémenter.**
- [ ] **Step 4:** `npm test` → PASS.
- [ ] **Step 5: Commit** `feat(worker): OAuth Tesla et rotation du refresh token`.

---

### Task 3: Machine à états des sessions (pure)

**Files:**
- Create: `worker/src/collector/sessions.ts`
- Test: `worker/test/sessions.test.ts`

**Interfaces:**
- Produces :
```ts
export interface Observation { at: number; charging: boolean; energyAddedKwh: number; batteryLevel: number; lat: number | null; lon: number | null; fastCharger: boolean }
export interface OpenSession { id: number; energyAddedKwh: number; batteryEnd: number | null }
export type SessionAction =
  | { kind: 'open'; obs: Observation }
  | { kind: 'update'; id: number; obs: Observation }
  | { kind: 'close'; id: number; obs: Observation | null; endObserved: boolean; at: number };
export function decide(open: OpenSession | null, obs: Observation): SessionAction[]
```
- Règles (spec 7.2) :
  - pas de session, `charging` → `[open]`.
  - pas de session, pas en charge → `[]`.
  - session, `charging`, `energyAddedKwh >= open.energyAddedKwh` → `[update]`.
  - session, `charging`, `energyAddedKwh < open.energyAddedKwh` (nouvelle charge démarrée pendant le sommeil) → `[close(id, obs=null, endObserved=false, at=obs.at), open(obs)]`.
  - session, pas en charge, `energyAddedKwh >= open.energyAddedKwh` → `[close(id, obs, endObserved=true, at=obs.at)]` (valeur lue).
  - session, pas en charge, `energyAddedKwh < open.energyAddedKwh` → `[close(id, null, endObserved=false, at=obs.at)]`.

- [ ] **Step 1: Tests qui échouent** : un test par règle ci-dessus, avec `assert.deepEqual` sur la liste d'actions. Inclure le cas Review Focus 2 : `open={id:7, energyAddedKwh:18.5}`, obs `charging=true, energyAddedKwh=2.1` → `[{kind:'close',id:7,obs:null,endObserved:false,at}, {kind:'open',obs}]`.
- [ ] **Step 2:** `npm test` → FAIL.
- [ ] **Step 3: Implémenter `decide`.**
- [ ] **Step 4:** `npm test` → PASS.
- [ ] **Step 5: Commit** `feat(collector): machine à états des sessions`.

---

### Task 4: Ordonnanceur et budget (pur)

**Files:**
- Create: `worker/src/collector/scheduler.ts`
- Test: `worker/test/scheduler.test.ts`

**Interfaces:**
- Produces :
```ts
export const BUDGET = { listOnlyAt: 4000, stopAt: 4750, idleReadIntervalMs: 30 * 60_000 };
export interface PollerState { month: string; apiCalls: number; lastDataReadAt: number | null }
export function monthKey(now: number): string            // "YYYY-MM" en UTC
export function rollMonth(s: PollerState, now: number): PollerState  // remet apiCalls à 0 si le mois a changé
export function mayCallList(s: PollerState): boolean     // apiCalls < stopAt
export function shouldReadData(s: PollerState, vehicleState: string, hasOpenSession: boolean, now: number): boolean
```
- `shouldReadData` : faux si `vehicleState !== 'online'` ou `apiCalls >= listOnlyAt` ; vrai si `hasOpenSession` ; sinon vrai si `lastDataReadAt === null` ou `now - lastDataReadAt >= idleReadIntervalMs`.

- [ ] **Step 1: Tests qui échouent** :
  - `monthKey(Date.UTC(2026,11,31,23,59))` → `"2026-12"`.
  - `rollMonth({month:"2026-11",apiCalls:4800,lastDataReadAt:1}, Date.UTC(2026,11,1))` → `apiCalls: 0`, `month: "2026-12"` (Review Focus 5).
  - `mayCallList` faux à 4750, vrai à 4749.
  - `shouldReadData` : `asleep` → faux ; `online` + session ouverte → vrai ; `online` sans session, dernière lecture il y a 29 min → faux, 30 min → vrai ; `apiCalls = 4000` + session ouverte → faux.
- [ ] **Step 2:** `npm test` → FAIL.
- [ ] **Step 3: Implémenter.**
- [ ] **Step 4:** `npm test` → PASS.
- [ ] **Step 5: Commit** `feat(collector): ordonnanceur et budget API`.

---

### Task 5: Client Fleet API et collecte (`scheduled`)

**Files:**
- Create: `worker/src/tesla/api.ts`, `worker/src/collector/run.ts`
- Modify: `worker/src/index.ts` (brancher `scheduled`)
- Test: `worker/test/run.test.ts`

**Interfaces:**
- Consumes : `getAccessToken` (Task 2), `decide` (Task 3), `rollMonth`/`mayCallList`/`shouldReadData` (Task 4).
- Produces (`api.ts`) :
  - `async function listVehicles(token: string): Promise<{ ok: true; vehicles: { id: string; state: string }[] } | { ok: false; status: number }>` — `GET {FLEET_BASE}/api/1/vehicles`, `id` = `id_s`.
  - `async function readVehicle(token: string, id: string, now: number): Promise<{ ok: true; obs: Observation } | { ok: false; status: number }>` — `GET {FLEET_BASE}/api/1/vehicles/{id}/vehicle_data?endpoints=charge_state%3Blocation_data`. Mapping : `charging = charge_state.charging_state === 'Charging'`, `energyAddedKwh = charge_state.charge_energy_added`, `batteryLevel = charge_state.battery_level`, `fastCharger = charge_state.fast_charger_present === true`, `lat/lon = drive_state.latitude/longitude ?? null`.
- Produces (`run.ts`) : `async function runCollector(env: Env, now: number): Promise<void>` — charge/crée `poller_state` (id=1), `rollMonth` ; si `!mayCallList` → stop ; `getAccessToken` null → stop ; `listVehicles` (+1 appel) ; premier véhicule ; `shouldReadData` → `readVehicle` (+1 appel) ; `decide` avec la session ouverte (`ended_at IS NULL`) ; applique les actions en D1 (`open` : `started_at = obs.at`, `battery_start = batteryLevel`, `charger_type = fastCharger ? 'dc' : 'ac'`, lat/lon ; `update` : `energy_added_kwh`, `battery_end`, `last_seen_at` ; `close` : `ended_at = at`, `end_observed`, et si `obs` non nul mêmes champs que `update`). Toute réponse `ok:false` → enregistre `last_error = "HTTP <status>"`, ne touche pas aux sessions. Sauvegarde `poller_state` (compteur, `last_data_read_at`, `last_vehicle_state`) **dans tous les cas**, y compris en erreur. `scheduled` enveloppe l'appel dans `ctx.waitUntil` et attrape toute exception (log).

- [ ] **Step 1: Tests qui échouent** (D1 réel du pool, `fetchMock`, token valide pré-inséré) :
  - Voiture `asleep` → 1 appel compté, aucune lecture de données, aucune session.
  - `online` + `Charging`, 3,2 kWh → session ouverte, `charger_type='ac'`, `api_calls = 2`.
  - Tick suivant (now + 15 min) `Charging` 7,9 kWh → même session, `energy_added_kwh = 7.9`.
  - Tick suivant `Complete` 9,4 kWh → session fermée, `energy_added_kwh = 9.4`, `end_observed = 1`.
  - `vehicle_data` en `408` alors qu'une session est ouverte → session inchangée, `last_error = "HTTP 408"`, `api_calls` incrémenté (Review Focus 3).
  - `api_calls = 4750` → aucune requête réseau.
  - `needs_reauth = 1` → aucune requête réseau.
- [ ] **Step 2:** `npm test` → FAIL.
- [ ] **Step 3: Implémenter.**
- [ ] **Step 4:** `npm test` → PASS.
- [ ] **Step 5: Commit** `feat(collector): collecte planifiée via Fleet API`.

---

### Task 6: Lieux, synthèse par période et API JSON

**Files:**
- Create: `worker/src/places.ts`, `worker/src/api.ts`
- Modify: `worker/src/index.ts` (monter `/api/*`)
- Test: `worker/test/places.test.ts`, `worker/test/api.test.ts`

**Interfaces:**
- Produces (`places.ts`) :
  - `function distanceM(aLat: number, aLon: number, bLat: number, bLon: number): number` (haversine, R = 6 371 000 m).
  - `interface Place { id: number; name: string; lat: number; lon: number; radius_m: number; price_per_kwh: number | null }`
  - `function matchPlace(lat: number | null, lon: number | null, places: Place[]): Place | null` — plus proche avec `distance <= radius_m`.
  - `function amount(kwh: number, price: number | null): number | null` — `null` si prix nul, sinon arrondi au centime (`Math.round(kwh*price*100)/100`).
- Produces (`api.ts`), toutes derrière la garde, JSON :
  - `GET /api/summary?from=<ms>&to=<ms>` → `{ groups: Group[] }` avec `Group = { key: string; kind: 'place'|'unknown'|'dc'; placeId: number|null; name: string; count: number; kwh: number; amount: number|null; priceMissing: boolean }`. Sessions filtrées sur `from <= started_at < to`. Sessions `dc` → un groupe `kind:'dc'`, `name:'Recharge rapide'`, `amount:null`, **avant** le rattachement aux lieux. Sessions AC sans lieu → un groupe `unknown` **par session** (`key = "u<sessionId>"`, `name: 'Lieu inconnu'`) pour pouvoir le nommer. Tri : kWh décroissant, `dc` en dernier.
  - `GET /api/sessions?placeId=<id>|unknown=<sessionId>&from&to` → liste `{ id, startedAt, endedAt, kwh, batteryStart, batteryEnd, endObserved, amount }`.
  - `POST /api/places` `{ name, lat, lon, radius_m?, price_per_kwh? }` → `201` + lieu. `PATCH /api/places/:id` (nom, rayon, prix ; `price_per_kwh: null` autorisé). `DELETE /api/places/:id` → `204`.
  - `GET /api/status` → `{ tesla: 'connected'|'reauth'|'none', apiCalls, month, lastVehicleState, lastError, lastDataReadAt }`.
  - Validation : nom non vide, lat ∈ [-90,90], lon ∈ [-180,180], rayon 20–5000, prix ≥ 0 ou null → sinon `400 { error }`.

- [ ] **Step 1: Tests qui échouent** :
  - `distanceM(48.8566, 2.3522, 48.8606, 2.3376)` ≈ 1 150 m (±20).
  - `matchPlace` : deux lieux à 40 m et 120 m, rayons 150 → le plus proche (Review Focus 4) ; à 200 m d'un lieu de rayon 150 → `null` ; lat `null` → `null`.
  - `amount(22, null)` → `null` ; `amount(58.2, 0.2302)` → `13.4`.
  - `/api/summary` : 2 sessions AC chez « Chez Paul » (prix 0,25 ; 10 et 12 kWh), 1 AC inconnue (9,4), 1 DC (30) → groupes `Chez Paul {count:2,kwh:22,amount:5.5}`, `Lieu inconnu {kwh:9.4,amount:null}`, `Recharge rapide {kind:'dc',amount:null}` en dernier ; une session hors période exclue.
  - Lieu sans prix → `amount:null`, `priceMissing:true`.
  - `POST /api/places` avec `lat: 200` → `400`.
  - Toute route `/api/*` sans cookie → `404`.
- [ ] **Step 2:** `npm test` → FAIL.
- [ ] **Step 3: Implémenter.**
- [ ] **Step 4:** `npm test` → PASS.
- [ ] **Step 5: Commit** `feat(api): lieux, synthèse par période, statut`.

---

### Task 7: Interface web

**Files:**
- Modify: `worker/public/index.html`
- Create: `worker/public/app.js`, `worker/public/style.css`

**Interfaces:**
- Consumes : routes de Task 6, `/auth/login` de Task 2.

Écrans (spec 7.4), mobile d'abord, une seule page avec vues par hash :
- `#` (défaut) : sélecteur de période (deux `<input type="date">`, défaut = mois courant ; conversion en minuit local → ms), liste des groupes (nom, nb recharges, kWh avec 1 décimale et virgule, montant `xx,xx €` ou « prix ? » ou « — » pour `dc`), bouton « Nommer » sur un groupe `unknown` (demande nom + prix optionnel, `POST /api/places` avec lat/lon de la session), libellé fixe « kWh = énergie ajoutée à la batterie, mesurée par la voiture. ».
- `#lieu/<id>` : recharges du lieu (date, durée, kWh, % début → fin, montant ; mention « fin non observée » si `endObserved=false` ; « première observation » à côté de l'heure de début), formulaire nom / rayon / prix (champ vide = pas de prix), suppression.
- `#connexion` : état Tesla (« Connecté », « Reconnexion nécessaire », « Non connecté ») avec bouton vers `/auth/login`, appels API du mois `n / 5000`, dernier état véhicule, dernière erreur.

- [ ] **Step 1: Implémenter** (HTML + JS natif, `fetch` avec `credentials: 'same-origin'`, formatage `Intl.NumberFormat('fr-FR')`).
- [ ] **Step 2: Vérifier** : `npx wrangler dev --local` avec `.dev.vars` (`APP_KEY=dev`), insérer des données de test en D1 local (`wrangler d1 execute hey-tesla --local --command ...`), ouvrir `http://localhost:8787/?key=dev` avec Playwright, capture d'écran des trois vues en viewport 390×844 ; aucune erreur console.
- [ ] **Step 3: Commit** `feat(ui): interface web des recharges`.

---

### Task 8: APK Android (WebView) et build GitHub Actions

**Files:**
- Create: `android/settings.gradle.kts`, `android/build.gradle.kts`, `android/gradle.properties`
- Create: `android/app/build.gradle.kts`, `android/app/src/main/AndroidManifest.xml`, `android/app/src/main/java/fr/cancelotti/heytesla/MainActivity.kt`, `android/app/src/main/res/values/strings.xml` (`app_name` = « Hey Tesla »), icône adaptative simple
- Create: `.github/workflows/android.yml`

**Interfaces:**
- `app/build.gradle.kts` : `namespace`/`applicationId = "fr.cancelotti.heytesla"`, `minSdk 26`, `targetSdk`/`compileSdk 35`, `buildFeatures.buildConfig = true`, `buildConfigField("String", "BASE_URL", "\"https://tesla.cancelotti.fr\"")`, `buildConfigField("String", "APP_KEY", "\"${System.getenv("APP_KEY") ?: ""}\"")`. Signature release depuis les variables d'env `KEYSTORE_PATH`, `KEYSTORE_PASSWORD`, `KEY_ALIAS`, `KEY_PASSWORD`.
- `MainActivity` : WebView plein écran, JavaScript + DOM storage activés, `CookieManager.setAcceptCookie(true)`, charge `BASE_URL + "/?key=" + APP_KEY` au premier lancement (puis `BASE_URL` si un cookie existe pour le domaine), navigation hors `tesla.cancelotti.fr` et `auth.tesla.com` ouverte dans le navigateur externe, bouton retour → `goBack()` si possible. Manifest : permission `INTERNET` uniquement, `usesCleartextTraffic="false"`.
- Workflow : déclenché sur `push` (chemins `android/**`, `.github/workflows/android.yml`) et `workflow_dispatch` ; `actions/setup-java` (Temurin 17), `android-actions/setup-android`, `gradle/actions/setup-gradle` avec `gradle-version: "8.10"` ; décode le secret `ANDROID_KEYSTORE_B64` vers un fichier ; `gradle -p android assembleRelease` avec env `APP_KEY`, `KEYSTORE_*`, `KEY_*` depuis les secrets ; échoue si `APP_KEY` est vide ; publie `app-release.apk` en artefact.

- [ ] **Step 1: Implémenter** le projet et le workflow.
- [ ] **Step 2: Créer les secrets du dépôt** : générer un keystore (`keytool -genkeypair -alias heytesla -keyalg RSA -keysize 2048 -validity 10000`) dans le scratchpad ; poser `ANDROID_KEYSTORE_B64`, `KEYSTORE_PASSWORD`, `KEY_ALIAS`, `KEY_PASSWORD`, `APP_KEY` via `gh api repos/shweepsi/hey-tesla/actions/secrets/...` (chiffrement sealed box avec la clé publique du dépôt, PyNaCl). Conserver le keystore hors dépôt et indiquer son emplacement au propriétaire.
- [ ] **Step 3: Commit et push**, puis vérifier le run : `gh api repos/shweepsi/hey-tesla/actions/runs?per_page=1` → `conclusion: success`, artefact `app-release` présent.
- [ ] **Step 4: Commit** (si correctifs) `feat(android): APK WebView et build CI`.

---

### Task 9: Déploiement Cloudflare et mise en service

**Files:**
- Modify: `worker/wrangler.toml` (`database_id`)
- Create: `worker/src/admin.ts`, `docs/mise-en-service.md`
- Modify: `worker/src/index.ts` (route `POST /admin/register-partner`, derrière la garde)
- Test: `worker/test/admin.test.ts`

**Interfaces:**
- Produces : `async function registerPartner(env: Env): Promise<{ ok: boolean; status: number; body: unknown }>` — token partenaire (POST `TOKEN_URL`, `grant_type=client_credentials`, `client_id`, `client_secret`, `scope="openid vehicle_device_data vehicle_location"`, `audience=FLEET_BASE`), puis `POST {FLEET_BASE}/api/1/partner_accounts` `{ "domain": "tesla.cancelotti.fr" }`.

- [ ] **Step 1: Test qui échoue** : `registerPartner` avec `fetchMock` → appelle le token puis `partner_accounts` avec le corps `{"domain":"tesla.cancelotti.fr"}` et `Authorization: Bearer <partner token>` ; renvoie `ok:true`.
- [ ] **Step 2:** `npm test` → FAIL ; **Step 3:** implémenter ; **Step 4:** `npm test` → PASS.
- [ ] **Step 5: Déployer** (`CLOUDFLARE_API_TOKEN` factice, injecté par le proxy ; `CLOUDFLARE_ACCOUNT_ID=5ed16f85af827a8d3c10bc075a66e4fb`) : `npx wrangler d1 create hey-tesla` → reporter l'id ; `npx wrangler d1 migrations apply hey-tesla --remote` ; `echo <APP_KEY> | npx wrangler secret put APP_KEY` (même valeur que le secret GitHub) ; `npx wrangler deploy`.
- [ ] **Step 6: Vérifier** : `curl -s https://tesla.cancelotti.fr/.well-known/appspecific/com.tesla.3p.public-key.pem` → la clé ; `curl -s -o /dev/null -w '%{http_code}' https://tesla.cancelotti.fr/` → `404` ; avec `?key=` → `302`.
- [ ] **Step 7: Écrire `docs/mise-en-service.md`** — étapes du propriétaire, dans l'ordre : (1) créer l'app sur developer.tesla.com (origine `https://tesla.cancelotti.fr`, redirect `https://tesla.cancelotti.fr/auth/callback`, scopes ci-dessus) et **fixer une limite de dépense** ; (2) saisir `TESLA_CLIENT_ID` et `TESLA_CLIENT_SECRET` dans le tableau de bord Cloudflare (Worker `hey-tesla` → Settings → Variables and Secrets) ; (3) installer l'APK (artefact GitHub) ; (4) dans l'app, page Connexion → bouton « Enregistrer le domaine chez Tesla » (`POST /admin/register-partner`) puis « Se connecter à Tesla » ; (5) appairer la clé virtuelle via `https://tesla.com/_ak/tesla.cancelotti.fr` si la page Connexion affiche une erreur d'accès aux données ; (6) exporter l'historique Tessie avant de résilier (optionnel).
- [ ] **Step 8:** Ajouter le bouton « Enregistrer le domaine chez Tesla » à la vue `#connexion` (Task 7), affichant le résultat.
- [ ] **Step 9: Commit et push** `feat: déploiement Cloudflare et guide de mise en service`.
