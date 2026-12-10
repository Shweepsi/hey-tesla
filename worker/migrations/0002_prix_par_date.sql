-- Prix d'un lieu par date de début ; une recharge prend le dernier prix commencé avant elle.
-- valid_from = 0 : prix valable depuis le début.
CREATE TABLE place_prices (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  place_id INTEGER NOT NULL REFERENCES places(id) ON DELETE CASCADE,
  valid_from INTEGER NOT NULL,
  price_per_kwh REAL NOT NULL,
  UNIQUE (place_id, valid_from)
);
INSERT INTO place_prices (place_id, valid_from, price_per_kwh)
  SELECT id, 0, price_per_kwh FROM places WHERE price_per_kwh IS NOT NULL;
ALTER TABLE places DROP COLUMN price_per_kwh;

-- Prix corrigé à la main pour une recharge isolée (promo, tarif exceptionnel).
ALTER TABLE sessions ADD COLUMN price_override REAL;
