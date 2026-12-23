-- Recharge du 22 au 23/12/2026 à la maison, comptée deux fois après un préchauffage (99 → 98 → 100 %).
-- La session 7 porte déjà le compteur complet (34,26 kWh, dont les 33,8 de la session 6) :
-- on la fusionne dans la session 6 (début et batterie de départ conservés) puis on la supprime.
-- Une seule fois, depuis worker/ : npx wrangler d1 execute hey-tesla --remote --file=corrections/2026-12-23-prechauffage.sql

UPDATE sessions SET (ended_at, last_seen_at, battery_end, energy_added_kwh, end_observed) = (
  SELECT b.ended_at, b.last_seen_at, b.battery_end, b.energy_added_kwh, b.end_observed FROM sessions b WHERE b.id = 7
)
WHERE id = 6 AND started_at = 1797967853347
  AND EXISTS (SELECT 1 FROM sessions b WHERE b.id = 7 AND b.started_at = 1798013753457 AND b.energy_added_kwh >= sessions.energy_added_kwh);

-- Supprimée seulement si la fusion a eu lieu.
DELETE FROM sessions
WHERE id = 7 AND started_at = 1798013753457
  AND EXISTS (SELECT 1 FROM sessions a WHERE a.id = 6 AND a.energy_added_kwh = sessions.energy_added_kwh AND a.last_seen_at = sessions.last_seen_at);
