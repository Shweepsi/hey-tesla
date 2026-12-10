-- Recharge du 9 au 10/12/2026 à la maison, coupée en deux par la mise à jour logicielle de la voiture.
-- La seconde session porte déjà le compteur complet (le compteur de la voiture n'est pas reparti de zéro) :
-- on la fusionne dans la première (début et batterie de départ conservés) puis on la supprime.
-- Une seule fois, depuis worker/ : npx wrangler d1 execute hey-tesla --remote --file=corrections/2026-12-10-recharge-coupee.sql
-- Fenêtres en UTC : première session commencée le 09/12 entre 21 h et minuit, seconde le 10/12 entre 1 h et 3 h.
-- Sans effet si la nuit ne compte pas exactement ces deux sessions ou si le compteur de la seconde est plus petit.

UPDATE sessions SET (ended_at, last_seen_at, battery_end, energy_added_kwh, end_observed) = (
  SELECT b.ended_at, b.last_seen_at, b.battery_end, b.energy_added_kwh, b.end_observed
  FROM sessions b WHERE b.started_at >= 1796864400000 AND b.started_at < 1796871600000
)
WHERE started_at >= 1796850000000 AND started_at < 1796860800000
  AND (SELECT COUNT(*) FROM sessions WHERE started_at >= 1796850000000 AND started_at < 1796871600000) = 2
  AND (SELECT COUNT(*) FROM sessions b WHERE b.started_at >= 1796864400000 AND b.started_at < 1796871600000
       AND b.energy_added_kwh >= sessions.energy_added_kwh) = 1;

-- Supprimée seulement si la fusion a eu lieu (même compteur et même fin dans la première).
DELETE FROM sessions
WHERE started_at >= 1796864400000 AND started_at < 1796871600000
  AND EXISTS (SELECT 1 FROM sessions a WHERE a.started_at >= 1796850000000 AND a.started_at < 1796860800000
              AND a.energy_added_kwh = sessions.energy_added_kwh AND a.last_seen_at = sessions.last_seen_at);
