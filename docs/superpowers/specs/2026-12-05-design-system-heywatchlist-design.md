# Aligner Hey Tesla sur le design system HeyWatchlist — Design (court)

Date : 2026-12-05 · Statut : validé par le propriétaire (2026-12-05)

## Intention

Que Hey Tesla ait le même look que les autres apps du propriétaire (HeyWatchlist, HeyPlex),
d'après le design system HeyWatchlist (https://claude.ai/artifact/JdTDYLYXyRSheiTLiG3hdA,
copie : `/mnt/project-files/heywatchlist/design-system/`).

## Objectifs

- **Look complet** (choix du propriétaire) : verre dépoli posé sur le décor à deux halos
  (`primary` 45 % en haut à gauche, `accent` 35 % en bas à droite), coins très arrondis,
  boutons et champs en pilule, icônes HeyWatchlist (SVG, trait 1,75).
- **Thème qui suit le téléphone**, clair ou sombre, soignés au même niveau.
- **Couleur principale : le bleu HeyWatchlist** (`primary`, `primaryFill`), choix du propriétaire.
- **Icône rouge** (règle du propriétaire : toute app privée a une icône rouge, « comme
  HeyWatchlist Admin ») : fond `#0C0C0F` avec halo radial rouge `#F2555A`, éclair en verre rouge.

## Non-objectifs

- Aucun changement de la collecte, de l'API, des données ni de la protection par clé.
- Pas de nouvel écran ni de barre d'onglets.

## Anti-objectifs

- Texte blanc sur `primary` (illisible en sombre) : les aplats sous texte blanc sont
  `primaryFill` → `primaryFillEnd`.
- Information portée par la seule couleur (« prix ? », état de connexion) : toujours un texte.
- Flou sur chaque carte d'une longue liste : le flou est réservé aux surfaces fixes.

## Approches

1. **Reprendre le CSS du design system dans la page web (retenu).** L'interface est déjà une
   page HTML servie par le Worker et affichée par une WebView : les jetons (`tokens.css`) et
   les règles des composants (`bundle.css`) se réutilisent presque tels quels. Seul le thème
   clair/sombre et l'icône demandent de reconstruire l'APK.
2. Réécrire l'app en Compose natif avec les composants HeyWatchlist : beaucoup plus de code,
   réinstallation à chaque changement, contraire au choix initial « au plus simple ». Écarté.
3. Barre d'onglets Recharges / Connexion : trois écrans dont un rarement ouvert, la roue
   dentée suffit. Écarté.

## Conception

- **Structure inchangée** : Recharges (synthèse par lieu sur une période), détail d'un lieu,
  Connexion Tesla.
- **Barre du haut** : pas de titre dans la barre ; grand titre `display` (34) dans la page,
  bouton rond en verre (`HeyIconButton`, icône `Sliders` ou équivalent) pour Connexion, bouton
  retour (`Back`) sur les écrans empilés.
- **Période** : deux champs en pilule (`hw-input`/`hw-field`), « Du » → « Au ».
- **Lignes** : cartes en verre (`radius-card`, sans flou par carte : `glassFill` + filets),
  nom, nombre de recharges, kWh, montant ; chevron SVG.
- **Montant manquant** : pastille `StatusPill` *progress* « prix ? » ; recharge rapide : « — ».
- **Actions** : une seule action pleine (`primary`) par écran (« Nommer », « Enregistrer »,
  « Se connecter à Tesla ») ; le reste en verre (`secondary`) ou en lien (`DangerLink` pour
  « Supprimer le lieu »).
- **« Nommer ce lieu »** : feuille qui monte du bas (`HeySheet`, poignée, coins 28 en haut),
  au lieu de la boîte de dialogue centrée.
- **États** : statut de connexion en `StatusPill` (*success* « Connecté », *progress*
  « Reconnexion nécessaire » / « Non connecté »), résultats en `HeyStatusLine`.
- **Thème** : variables sombres par défaut, claires sous `@media (prefers-color-scheme: light)`.
- **Mouvement** : 150 ms au doigt, 300 ms pour la feuille ; `prefers-reduced-motion` respecté.
- **APK** : thème clair en `values/`, sombre en `values-night/` (la WebView suit le thème de
  l'app pour `prefers-color-scheme`), barres système transparentes (bord à bord, marges
  `env(safe-area-inset-*)`), icône rouge ; `versionName` 1.1.

## Laissé au constructeur

- Choix exact des icônes parmi les 23 HeyIcons (`Sliders` ou `Server` pour Connexion,
  `Back`, chevron) et dessin de l'éclair pour l'icône d'app.
- Remplacement des `alert`/`confirm` par une feuille ou une ligne d'état.
- Vérification visuelle par captures Playwright (clair et sombre, 360 px de large) avant livraison.
