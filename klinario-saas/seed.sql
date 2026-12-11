-- Semilla idempotente. Debe coincidir con src/shared/pago/plans.ts (cliente).
-- Planes por nivel (docs/plan_suscripcion_pagos.md §4): 30 días cada uno.
-- Ojo: ON CONFLICT no borra filas viejas (1m/3m/6m/12m) en una BD ya sembrada;
-- en despliegue real hay que borrarlas de D1 con orden expresa aparte.
-- Ejecutar con: npx wrangler d1 execute klinario-db --local --file=./seed.sql

INSERT INTO plans (id, dias, centavos) VALUES
  ('pulso',     30,  999),
  ('precision', 30, 1999),
  ('arsenal',   30, 2999)
ON CONFLICT(id) DO UPDATE SET
  dias = excluded.dias,
  centavos = excluded.centavos;
