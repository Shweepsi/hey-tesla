# Aligner Hey Tesla sur le design system HeyWatchlist — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Donner à l'interface web de Hey Tesla et à son APK le look HeyWatchlist (verre sur halos, clair/sombre selon le téléphone, bleu `primary`, icône rouge).

**Architecture:** L'interface reste la page HTML/CSS/JS de `worker/public/`, intégrée au Worker par `scripts/embed.mjs`. On ajoute les jetons du design system (`tokens.css`, adaptés à `prefers-color-scheme`), on réécrit `style.css` avec les règles des composants, on remplace symboles et dialogue par icônes SVG et feuille. L'APK change seulement de thème, de barres système et d'icône.

**Tech Stack:** HTML, CSS, JS (modules ES, sans bibliothèque), Worker Cloudflare (TypeScript, vitest), Android (Kotlin, ressources XML).

**Spec:** `docs/superpowers/specs/2026-12-05-design-system-heywatchlist-design.md`. Source des jetons et composants : `/mnt/project-files/heywatchlist/design-system/` (`tokens.css`, `components/bundle.css`, `assets/Icones/*.svg`, `components/*/README.md`).

## Global Constraints

- Aucune dépendance npm ni Gradle ajoutée.
- Textes de l'interface en français, inchangés sauf libellés listés ici.
- Couleur principale : bleu HeyWatchlist (`--primary`, `--primaryFill` → `--primaryFillEnd`). Jamais de texte blanc sur `--primary`.
- Sombre par défaut ; clair sous `@media (prefers-color-scheme: light)` avec les valeurs claires de `tokens.css`.
- Décor : `--background` + halo `--primary` 45 % en haut à gauche + halo `--accent` 35 % en bas à droite, fixe (`background-attachment: fixed` ou pseudo-élément `position: fixed`).
- Flou (`backdrop-filter: blur(24px)`) seulement sur la barre du haut et la feuille ; les cartes de liste : `--glassFill` + filets, sans flou.
- Une seule action pleine par écran ; la couleur ne porte jamais seule une information.
- Icônes : tracés des HeyIcons (grille 24, trait 1,75, `stroke="currentColor"`), en SVG inline.
- Durées : 150 ms au doigt, 300 ms feuille ; `prefers-reduced-motion: reduce` coupe les animations.
- Aucune modification de la collecte, de l'API JSON, de la garde par clé, du schéma D1.
- APK : `versionName` "1.1" ; icône fond `#0C0C0F` + halo radial `#F2555A` (début `#66F2555A`, fin `#00F2555A`, centre 30,24, rayon 84), comme l'icône admin de HeyWatchlist.

## Review Focus

1. Thème clair : tout texte reste lisible (pas de couleur sombre codée en dur, `color-scheme: light dark`, champs date natifs lisibles) → test Task 1 sur `prefers-color-scheme` + captures Task 4.
2. Noms de lieu longs (60 caractères) : la carte passe à la ligne sans pousser le montant hors écran → capture Task 4 avec un nom de 60 caractères.
3. Encoches et barre de gestes (bord à bord) : rien sous la barre d'état ni sous la barre de navigation → `env(safe-area-inset-top/bottom)` dans `style.css`, vérifié Task 3.
4. Feuille « Nommer ce lieu » : Annuler, clic sur le fond et touche retour ferment sans créer de lieu → reste un `<dialog>` (gère Échap/retour) stylé en feuille, test manuel Task 4.
5. Téléphone sans `backdrop-filter` : la barre et la feuille restent opaques et lisibles → `@supports not (backdrop-filter: blur(1px))` utilise `--glassFillFallback`.

---

### Task 1: Jetons, décor et feuille de style

**Files:**
- Create: `worker/public/tokens.css`
- Modify: `worker/public/style.css` (réécriture), `worker/public/index.html`
- Test: `worker/test/static.test.ts`

**Interfaces:**
- Produces : classes CSS utilisées par les tâches 2 et 3 : `.bar`, `.large-title`, `.round` (bouton rond 48), `.card` (carte en verre), `.row` (ligne de lieu/recharge, grille nom|montant / meta|kWh), `.btn.primary`, `.btn.secondary`, `.btn.link`, `.btn.danger-link`, `.pill.success|progress|neutral`, `.status-line.success|error`, `.field` (champ en pilule), `.sheet` (sur `<dialog>`), `.grab`, `.icon`.

- [ ] **Step 1: Tests qui échouent** dans `worker/test/static.test.ts` (via `SELF.fetch` avec le cookie de session des helpers existants, comme `api.test.ts`) :
  - `GET /tokens.css` → 200, `text/css`, contient `--primary: #4f9cf7` et `@media (prefers-color-scheme: light)` et `--primary: #1a66cc`.
  - `GET /` → contient `<link rel="stylesheet" href="/tokens.css">` avant `/style.css`, `<meta name="color-scheme" content="light dark">`, et ne contient plus `theme-color" content="#111418"`.
  - `GET /style.css` → ne contient ni `#111418` ni `#1b2027` ni `#3e8bff`.
- [ ] **Step 2:** `cd worker && npm test -- static` → FAIL.
- [ ] **Step 3: `tokens.css`** : copier les blocs de `tokens.css` du design system ; bloc sombre sur `:root`, bloc clair dans `@media (prefers-color-scheme: light) { :root { … } }` ; garder espacements, rayons, tailles ; retirer `@font-face` et les classes iOS / `wordmark` / `aiMark`.
- [ ] **Step 4: `style.css`** : réécrire avec les classes de l'Interfaces block, d'après `bundle.css` (`.hw-glass`, `.hw-btn.*`, `.hw-round`, `.hw-pill.*`, `.hw-sheet`, `.hw-grab`, `.hw-input`) ; décor à deux halos fixe sur `body` ; `.large-title` = 34/40 gras ; marge d'écran 16 px ; cartes `--radius-card` 28 ; champs, boutons, pastilles `--radius-pill` ; `dialog.sheet` collé en bas, largeur 100 % (max 560), coins 28 en haut, animation montée 300 ms ; fallback `@supports not (backdrop-filter…)`. `index.html` : liens CSS, `color-scheme`, deux `theme-color` (`media="(prefers-color-scheme: dark)"` `#0c0c0f`, light `#f3f5fa`).
- [ ] **Step 5:** `npm test` → PASS ; `npm run typecheck` → aucune erreur.
- [ ] **Step 6: Commit** `feat(ui): jetons et styles du design system HeyWatchlist`.

### Task 2: Icônes et écrans

**Files:**
- Create: `worker/public/icons.js`
- Modify: `worker/public/app.js`, `worker/public/index.html`
- Test: `worker/test/static.test.ts`

**Interfaces:**
- Consumes : classes de Task 1.
- Produces : `export function icon(name: "Back"|"ChevronRight"|"Sliders"|"Check"|"Alert"|"Close", size = 20): string` (SVG inline, `aria-hidden="true"`, `stroke="currentColor"`, `stroke-width="1.75"`, `fill="none"`).

- [ ] **Step 1: Tests qui échouent** : `GET /icons.js` → 200, `text/javascript`, contient `export function icon` et `stroke-width="1.75"` ; `GET /app.js` → contient `import { icon } from "/icons.js"` et ne contient plus `alert(` ni `confirm(` ; `GET /` → ne contient plus `⚙︎`.
- [ ] **Step 2:** `npm test -- static` → FAIL.
- [ ] **Step 3: `icons.js`** : tracés repris de `assets/Icones/Back.svg`, `Sliders.svg`, `Check.svg`, `Alert.svg`, `Close.svg` (garder seulement les `path`, retirer l'encre `#121317`) ; `ChevronRight` = `Back` retourné horizontalement (`transform="scale(-1,1) translate(-24,0)"`).
- [ ] **Step 4: `index.html`** : barre `.bar` (fixe, flou, `env(safe-area-inset-top)`) contenant à droite un `a.round` vers `#connexion` (`aria-label="Connexion Tesla"`, icône `Sliders`) et, sur les écrans empilés, un `a.round` retour à gauche ; le titre n'est plus dans la barre. Dialogue : `<dialog class="sheet">` avec `.grab`, titre `.title`, champs `.field`, boutons « Annuler » (`.btn.secondary`) et « Enregistrer » (`.btn.primary`).
- [ ] **Step 5: `app.js`** :
  - Synthèse : `<h1 class="large-title">Recharges</h1>`, période en deux `.field` (« Du », « Au ») ; chaque groupe en `.card.row` avec chevron pour les lieux ; « prix ? » en `.pill.progress` ; « Nommer » en `.btn.primary` compact ; total en dessous ; note kWh en `caption` muette.
  - Détail : retour dans la barre, `h1.large-title` = nom du lieu ; recharges en `.card.row` ; « Réglages du lieu » en `.card` avec « Enregistrer » `.btn.primary` et « Supprimer le lieu » `.btn.danger-link`.
  - Connexion : `h1.large-title` « Connexion Tesla » ; état en `.pill.success` « Connecté » ou `.pill.progress` « Reconnexion nécessaire » / « Non connecté » ; « Se connecter à Tesla » / « Se reconnecter » `.btn.primary` ; « Enregistrer le domaine chez Tesla » `.btn.secondary` ; résultat en `.status-line.success|error` avec icône `Check`/`Alert`.
  - Remplacer `alert` par une `.status-line.error` sous la liste ; remplacer `confirm` de suppression par la même feuille `<dialog class="sheet">` en mode confirmation (titre « Supprimer « nom » ? », texte « Ses recharges redeviendront « Lieu inconnu ». », bouton « Supprimer » rouge plein en `--error`… non : `.btn.danger` en verre, « Annuler » `.btn.secondary`). Ajouter `askConfirm(title: string, text: string, okLabel: string): Promise<boolean>` à côté de `askPlace`, sur le même `<dialog>` (champs masqués).
- [ ] **Step 6:** `npm test` → PASS.
- [ ] **Step 7: Commit** `feat(ui): icônes HeyWatchlist, cartes en verre et feuille`.

### Task 3: APK — thème clair/sombre, bord à bord, icône rouge

**Files:**
- Create: `android/app/src/main/res/values/themes.xml`, `android/app/src/main/res/values-night/themes.xml`, `android/app/src/main/res/drawable/ic_bg.xml`
- Modify: `android/app/src/main/AndroidManifest.xml`, `android/app/src/main/res/drawable/ic_fg.xml`, `android/app/src/main/res/mipmap-anydpi-v26/ic_launcher.xml`, `android/app/src/main/res/mipmap-anydpi-v26/ic_launcher_round.xml`, `android/app/src/main/res/values/colors.xml`, `android/app/src/main/java/fr/cancelotti/heytesla/MainActivity.kt`, `android/app/build.gradle.kts`

- [ ] **Step 1:** Thème `Theme.HeyTesla` : `values/` parent `@android:style/Theme.DeviceDefault.Light.NoActionBar`, `values-night/` parent `@android:style/Theme.DeviceDefault.NoActionBar` ; `android:windowBackground` `#f3f5fa` / `#0c0c0f`, barres d'état et de navigation transparentes, `windowLightStatusBar`/`windowLightNavigationBar` vrais en clair (API 27+ pour la navigation : mettre ce dernier dans `values-v27/`… ou accepter sur 26 une barre sans icônes claires). Manifest : `android:theme="@style/Theme.HeyTesla"`.
- [ ] **Step 2:** `MainActivity` : `window.setDecorFitsSystemWindows(false)` sur API 30+ (sinon drapeaux `SYSTEM_UI_FLAG_LAYOUT_*`), WebView fond transparent (`setBackgroundColor(Color.TRANSPARENT)`). Vérifier que `env(safe-area-inset-*)` reçoit les encarts ; sinon injecter les encarts comme variables CSS (`--inset-top`, `--inset-bottom`) via `evaluateJavascript` dans `onPageFinished` et `setOnApplyWindowInsetsListener`, et les utiliser dans `style.css` avec `max(env(...), var(--inset-…, 0px))`.
- [ ] **Step 3:** Icône : `ic_bg.xml` = fond `#0C0C0F` + dégradé radial de la contrainte globale ; `ic_fg.xml` = éclair en verre rouge, construit comme le signet de `hey-torrent-native` `android/app/src/admin/res/drawable/ic_launcher_foreground.xml` (verre translucide, filet clair, glyphe rouge `#F2555A`), réduit à 90 % pour rester dans la zone sûre de 66 dp. `ic_launcher*.xml` → `@drawable/ic_bg`. Retirer `ic_bg` de `colors.xml` (supprimer le fichier s'il devient vide).
- [ ] **Step 4:** `versionName = "1.1"`.
- [ ] **Step 5: Vérification** : lancer le workflow « Android APK » (dispatch sur la branche) → build vert. Pas d'émulateur ici : le rendu de l'icône est vérifié par une capture de l'aperçu (rendu SVG équivalent dans Playwright) et par le propriétaire sur son téléphone.
- [ ] **Step 6: Commit** `feat(android): thème clair et sombre, bord à bord, icône rouge`.

### Task 4: Vérification visuelle et livraison

**Files:**
- Create (hors dépôt) : script Playwright dans le scratchpad, captures dans `/mnt/project-files/hey-tesla/design-system/`.

- [ ] **Step 1:** Servir `worker/public/` en local avec une petite API simulée (réponses JSON fixes pour `/api/summary`, `/api/sessions`, `/api/status`, dont un lieu au nom de 60 caractères, un lieu sans prix, un « Lieu inconnu », une « Recharge rapide »). Aucun appel à Tesla ni au Worker de production.
- [ ] **Step 2:** Captures Playwright à 360×780, `deviceScaleFactor: 2`, en `colorScheme: 'dark'` et `'light'` : synthèse, détail d'un lieu, connexion, feuille « Nommer ce lieu » ouverte. Vérifier : textes lisibles, montant jamais coupé, rien sous la barre du haut, feuille ferme sur Annuler et Échap.
- [ ] **Step 3:** `cd worker && npm test && npm run typecheck` → PASS.
- [ ] **Step 4:** Mettre à jour `docs/mise-en-service.md` (« ⚙︎ » → bouton réglages en haut à droite ; réinstaller l'APK 1.1 pour le thème clair et l'icône).
- [ ] **Step 5: Commit** `docs: mise en service à jour du nouveau look`, push, PR, captures montrées au propriétaire. Le déploiement du Worker se fait après fusion, comme aujourd'hui.
