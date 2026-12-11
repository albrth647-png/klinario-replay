/** Red de cobro. Cada una tiene su contrato, sus decimales y su forma de verificar. */
export type Net = 'trc20' | 'bep20';

/** Planes de pago por nivel (docs/plan_suscripcion_pagos.md §4). Esencial es
 * el plan gratis por defecto (sin pago) y no tiene id de compra. */
export type PlanId = 'pulso' | 'precision' | 'arsenal';
