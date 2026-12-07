-- Semilla idempotente. Debe coincidir con src/shared/pago/plans.ts.
-- Ejecutar con: npx wrangler d1 execute klinario-db --local --file=./seed.sql

INSERT INTO plans (id, dias, centavos) VALUES
  ('1m',  30,   999),
  ('3m',  90,  2547),
  ('6m', 180,  4496),
  ('12m', 365, 7792)
ON CONFLICT(id) DO UPDATE SET
  dias = excluded.dias,
  centavos = excluded.centavos;
