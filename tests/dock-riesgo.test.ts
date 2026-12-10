import { describe, expect, it } from 'vitest';

import type { InstrumentSpec } from '../src/data/instruments';
import {
  excesoPorMinimo,
  lotesDesdeMargen,
  lotesDesdeRiesgo,
  margenNecesario,
  previewPorNiveles,
  redondearLotes,
  resumenCuenta,
  riesgoDesdeLotes,
  riesgoPorLote,
  avisoMargen,
  trailingDesdeTicks,
} from '../src/features/dock/riesgo';

describe('riesgo de la operación', () => {
  const eurusd = { entry: 1.6, stop: 1.598, contractSize: 100_000, conversion: 1 };

  it('un lote con 20 pips de stop arriesga 200 dólares', () => {
    expect(riesgoPorLote(eurusd)).toBeCloseTo(200, 6);
  });

  it('10 dólares de riesgo con 20 pips son 0.05 lotes', () => {
    expect(lotesDesdeRiesgo(10, eurusd)).toBeCloseTo(0.05, 6);
  });

  it('0.05 lotes con 20 pips arriesgan 10 dólares', () => {
    expect(riesgoDesdeLotes(0.05, eurusd)).toBeCloseTo(10, 6);
  });

  it('redondea al mínimo operable y no inventa lotaje sin stop', () => {
    expect(redondearLotes(0.004)).toBe(0.01);
    expect(redondearLotes(0)).toBe(0);
    expect(lotesDesdeRiesgo(10, { ...eurusd, stop: 1.6 })).toBe(0);
  });

  // Verificado contra fuentes externas (calc.forex, CMC, Fintrix): el sizing
  // redondea SIEMPRE hacia abajo al paso del bróker, para que el riesgo real
  // nunca supere el objetivo. Redondear al alza (Math.round) arriesgaba más
  // de lo elegido: 0,055 → 0,06 son +$2 sobre $10 con stop de 20 pips.
  it('redondea el lotaje HACIA ABAJO para no superar el riesgo objetivo', () => {
    expect(redondearLotes(0.055)).toBe(0.05);
    expect(redondearLotes(0.0599)).toBe(0.05);
    expect(redondearLotes(0.29)).toBe(0.29);
    expect(riesgoDesdeLotes(redondearLotes(0.055), eurusd)).toBeLessThanOrEqual(10 + 1e-9);
  });

  // B6/T4-2/D6-2: el mínimo 0,01 puede forzar más riesgo del buscado. Antes
  // este comportamiento era silencioso; ahora se expone con excesoPorMinimo
  // (política B6-A: avisar sin bloquear). Ejemplo ejecutado en auditoría:
  // buscado $10, stop de 250 pips, contrato 100k → ideal 0,004 → mínimo 0,01
  // → riesgo real $25 (+$15, +150%).
  it('excesoPorMinimo cuantifica el sobre-riesgo del lote mínimo', () => {
    const stop250 = { entry: 1.6, stop: 1.575, contractSize: 100_000, conversion: 1 };
    expect(lotesDesdeRiesgo(10, stop250)).toBeCloseTo(0.004, 6);
    expect(excesoPorMinimo(10, stop250)).toBeCloseTo(15, 6);
    expect(riesgoDesdeLotes(redondearLotes(lotesDesdeRiesgo(10, stop250)), stop250)).toBeCloseTo(25, 6);
    // Sin exceso cuando el lote ideal ya alcanza el mínimo (stop de 20 pips: $10 → 0,05).
    expect(excesoPorMinimo(10, eurusd)).toBe(0);
    // Objetivo cero o sin stop: sin exceso inventado.
    expect(excesoPorMinimo(0, stop250)).toBe(0);
    expect(excesoPorMinimo(10, { ...eurusd, stop: 1.6 })).toBe(0);
  });

  // Paso 2: el trailing se pide en ticks de la ficha y el papel lo quiere
  // como distancia en precio. La conversión es ticks × tickSize, sin inventar
  // spread ni multiplicadores: lo que ve el usuario es lo que recibe el motor.
  it('Paso 2: el trailing en ticks se convierte a distancia en precio', () => {
    expect(trailingDesdeTicks(200, 0.0001)).toBeCloseTo(0.02, 10);
    expect(trailingDesdeTicks(1, 0.01)).toBeCloseTo(0.01, 10);
    expect(trailingDesdeTicks(0, 0.01)).toBe(0);
    expect(trailingDesdeTicks(-5, 0.01)).toBe(0);
    expect(trailingDesdeTicks(10, 0)).toBe(0);
  });

  // Paso 2: el preview neto por nivel usa la misma convención que el diario al
  // cerrar (`applyCosts`): coste cero conserva el bruto; con costes de ficha,
  // riesgo y beneficio se descuentan una sola vez (el papel no cobra comisión).
  it('Paso 2: el preview neto reproduce el bruto a coste cero', () => {
    const base: InstrumentSpec = {
      symbol: 'EURUSD',
      assetClass: 'forex',
      tickSize: 0.0001,
      multiplier: 1,
      minQuantity: 0.01,
      spread: 0,
      commission: 0,
      commissionPerUnit: 0,
      slippageTicks: 0,
      currency: 'USD',
      session: 'forex',
      timezone: 'UTC',
    };
    const preview = previewPorNiveles({
      side: 'buy',
      entry: 1.6,
      stopLoss: 1.598,
      takeProfit: 1.604,
      quantity: 5000, // 0.05 lotes con contrato 100_000
      spec: base,
    });
    expect(preview.riesgoNeto).toBeCloseTo(10, 6);
    expect(preview.beneficioNeto).toBeCloseTo(20, 6);
    expect(preview.rrNeto).toBeCloseTo(2, 6);
  });

  it('Paso 2: el preview neto descuenta spread/slippage/comisión una sola vez', () => {
    const base: InstrumentSpec = {
      symbol: 'EURUSD',
      assetClass: 'forex',
      tickSize: 0.0001,
      multiplier: 1,
      minQuantity: 0.01,
      spread: 0.0002,
      commission: 0,
      commissionPerUnit: 0,
      slippageTicks: 1,
      currency: 'USD',
      session: 'forex',
      timezone: 'UTC',
    };
    const preview = previewPorNiveles({
      side: 'buy',
      entry: 1.6,
      stopLoss: 1.598,
      takeProfit: 1.604,
      quantity: 5000, // 0.05 lotes con contrato 100_000
      spec: base,
    });
    // Coste por lado: ½ spread + 1 tick = 0.0002. Ida y vuelta: 0.0004 en
    // precio × 0.05 lotes × 100_000 de contrato = $2.00 menos en cada nivel.
    expect(preview.riesgoNeto).toBeCloseTo(10 + 2, 6);
    expect(preview.beneficioNeto).toBeCloseTo(20 - 2, 6);
    expect(preview.rrNeto).toBeCloseTo(18 / 12, 6);
  });

  // Paso 3: la sección Cuenta lee el resumen nativo del papel. Sin cuenta
  // refleja el capital del diario en reposo; con cuenta, proyecta los campos
  // del motor sin tocarlos (el papel ya lleva costes fuera).
  it('Paso 3: resumenCuenta sin cuenta refleja el capital en reposo', () => {
    expect(resumenCuenta(null, 1_000)).toEqual({
      saldo: 1_000,
      equity: 1_000,
      pnlAbierto: 0,
      margenUsado: 0,
      margenLibre: 1_000,
      nivelMargen: null,
    });
    expect(resumenCuenta(null, 0).saldo).toBe(0);
    expect(resumenCuenta(null, Number.NaN).saldo).toBe(0);
  });

  it('Paso 3: resumenCuenta proyecta la cuenta del papel', () => {
    const resumen = resumenCuenta(
      {
        balance: 1_050,
        equity: 1_080,
        unrealisedPnl: 30,
        marginUsed: 55,
        freeMargin: 1_025,
        marginLevel: 19.63,
      },
      1_000,
    );
    expect(resumen).toEqual({
      saldo: 1_050,
      equity: 1_080,
      pnlAbierto: 30,
      margenUsado: 55,
      margenLibre: 1_025,
      nivelMargen: 19.63,
    });
    // Sin marginLevel (sin posiciones) el nivel queda en null, no inventado.
    expect(
      resumenCuenta(
        { balance: 900, equity: 900, unrealisedPnl: 0, marginUsed: 0, freeMargin: 900 },
        1_000,
      ).nivelMargen,
    ).toBeNull();
  });

  it('convierte el riesgo de una cotización en yenes a dólares', () => {
    // USDJPY a 150: 20 pips (0.20) por lote son 20.000 JPY ≈ 133.33 USD.
    const usdjpy = { entry: 150, stop: 149.8, contractSize: 100_000, conversion: 1 / 150 };
    expect(riesgoPorLote(usdjpy)).toBeCloseTo(133.333, 2);
  });

  // Decisión del usuario (2026-12-10): el lotaje MANDA, sin recorte ni
  // bloqueo por margen. `avisoMargen` solo informa cuánto necesita el
  // lote pedido frente al libre y lo máximo que cabría; el rechazo, si
  // no cabe, lo da el papel al enviar (como un bróker real). El cálculo
  // del papel: cantidad × precio × multiplicador ÷ leverage (100).
  it('margen: avisoMargen avisa sin recortar — 50 uds de oro necesitan 1.325 con 1.000 libres', () => {
    const oro = { price: 2_650, multiplier: 1, leverage: 100, freeMargin: 1_000 };
    expect(margenNecesario(50, oro)).toBeCloseTo(1_325, 6);
    const aviso = avisoMargen(50, oro);
    expect(aviso.cabe).toBe(false);
    expect(aviso.necesario).toBeCloseTo(1_325, 6);
    expect(aviso.maximo).toBeCloseTo(37.73, 6);
  });

  it('margen: avisoMargen confirma cuando el lote cabe en forex', () => {
    // $10 de riesgo, stop de 20 pips → 0,05 lotes → 5.000 uds × 1,6 ÷ 100 ≈ $80.
    const forex = { price: 1.6, multiplier: 1, leverage: 100, freeMargin: 1_000, contractSize: 100_000 };
    const aviso = avisoMargen(0.05, forex);
    expect(aviso.cabe).toBe(true);
    expect(aviso.necesario).toBeCloseTo(80, 6);
    expect(margenNecesario(0.05 * 100_000, { price: 1.6, multiplier: 1, leverage: 100 })).toBeCloseTo(80, 6);
  });

  it('margen: avisoMargen marca que ni el mínimo cabe, sin bloquear al usuario', () => {
    const caro = { price: 100_000, multiplier: 1, leverage: 100, freeMargin: 5 };
    // Mínimo 0,01 uds × 100.000 ÷ 100 = $10 necesarios > $5 libres.
    const aviso = avisoMargen(0.01, caro);
    expect(aviso.cabe).toBe(false);
    expect(aviso.maximo).toBe(0);
    expect(lotesDesdeMargen({ ...caro, freeMargin: 5 })).toBe(0);
  });

  it('margen: valores inválidos no inventan capacidad de compra', () => {
    expect(margenNecesario(10, { price: 0, multiplier: 1, leverage: 100 })).toBe(0);
    expect(margenNecesario(0, { price: 2_650, multiplier: 1, leverage: 100 })).toBe(0);
    expect(avisoMargen(1, { price: 10, multiplier: 1, leverage: 100, freeMargin: Number.NaN }).maximo).toBe(0);
  });
});
