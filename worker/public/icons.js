// Icônes HeyWatchlist (HeyIcons.kt) : grille 24, trait 1,75, teinte héritée du texte.
const PATHS = {
  Back: "M19 12 L5 12 M12 5 L5 12 L12 19",
  ChevronRight: "M9 6 L15 12 L9 18", // ChevronDown tourné d'un quart de tour
  Sliders: "M4 7 L7 7 M11 7 A2 2 0 0 1 7 7 A2 2 0 0 1 11 7 M11 7 L20 7 M4 12 L13 12 M17 12 A2 2 0 0 1 13 12 A2 2 0 0 1 17 12 M17 12 L20 12 M4 17 L6 17 M10 17 A2 2 0 0 1 6 17 A2 2 0 0 1 10 17 M10 17 L20 17",
  Check: "M5 12.5 L10 17.5 L19 7",
  Alert: "M21 12 A9 9 0 1 1 3 12 A9 9 0 1 1 21 12 M12 7.5 L12 13 M12 16.5 L12 16.6",
  Close: "M6 6 L18 18 M18 6 L6 18",
};

export function icon(name, size = 20) {
  return `<svg class="icon" width="${size}" height="${size}" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="${PATHS[name]}"/></svg>`;
}
