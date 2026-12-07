import { describe, expect, test } from 'vitest';
import { ErrorScript, SCRIPT_EJEMPLO, parsearScript } from '../src/script/contrato';

describe('script · contrato de 8 campos', () => {
  test('el script de ejemplo es válido', () => {
    const script = parsearScript(JSON.stringify(SCRIPT_EJEMPLO));
    expect(script.reglas.length).toBeGreaterThanOrEqual(2);
    expect(script.config.spread_frac).toBeGreaterThanOrEqual(0);
  });

  test('acepta el archivo de reglas del motor tal cual', () => {
    const texto = JSON.stringify({
      _nota: 'metadatos que no se firman',
      config: { spread_frac: 0.0002, slippage_frac: 0.0001 },
      reglas: [
        {
          id: 'rebote_ema30_long',
          descripcion: 'Rebote en EMA30 dentro de tendencia alcista H1',
          tf_disparo: 'M5',
          tf_contexto: 'H1',
          contexto: 'ema30 > ema50 && ema50 > ema100',
          disparador: 'low <= ema30*1.0005 && close > ema30 && close > open',
          direccion: 'long',
          entrada: 'next_open',
          stop: 'min(low, entrada - 1.2*atr14)',
          objetivo: 'entrada + 2*(entrada - stop)',
          caducidad: 12,
          dedupe_velas: 3,
          vetos: [
            { tipo: 'rango_atr', mult: 2.5 },
            { tipo: 'hora', desde: 22, hasta: 1 },
          ],
        },
      ],
    });
    expect(() => parsearScript(texto)).not.toThrow();
  });

  test('un JSON roto no se acepta a medias', () => {
    expect(() => parsearScript('{config:')).toThrow(ErrorScript);
    expect(() => parsearScript('[]')).toThrow(ErrorScript);
    expect(() => parsearScript('{}')).toThrow(ErrorScript);
  });

  test('rechaza una regla sin disparador o con dirección inválida', () => {
    const base = SCRIPT_EJEMPLO.reglas[0]!;
    const sinDisparador = { ...SCRIPT_EJEMPLO, reglas: [{ ...base, disparador: '' }] };
    const malaDireccion = { ...SCRIPT_EJEMPLO, reglas: [{ ...base, direccion: 'largo' }] };
    expect(() => parsearScript(JSON.stringify(sinDisparador))).toThrow(/disparador/);
    expect(() => parsearScript(JSON.stringify(malaDireccion))).toThrow(/direccion/);
  });

  test('rechaza la entrada que no sea next_open', () => {
    const base = SCRIPT_EJEMPLO.reglas[0]!;
    const texto = JSON.stringify({ ...SCRIPT_EJEMPLO, reglas: [{ ...base, entrada: 'market' }] });
    expect(() => parsearScript(texto)).toThrow(/next_open/);
  });

  test('rechaza una variable desconocida: no es un cero silencioso', () => {
    const base = SCRIPT_EJEMPLO.reglas[0]!;
    const texto = JSON.stringify({
      ...SCRIPT_EJEMPLO,
      reglas: [{ ...base, disparador: 'close > foo' }],
    });
    expect(() => parsearScript(texto)).toThrow(/foo/);
  });

  test('rechaza una función desconocida', () => {
    const base = SCRIPT_EJEMPLO.reglas[0]!;
    const texto = JSON.stringify({
      ...SCRIPT_EJEMPLO,
      reglas: [{ ...base, stop: 'hacer(low)' }],
    });
    expect(() => parsearScript(texto)).toThrow(ErrorScript);
  });

  test('rechaza un campo fuera del contrato', () => {
    const base = SCRIPT_EJEMPLO.reglas[0]!;
    const texto = JSON.stringify({
      ...SCRIPT_EJEMPLO,
      reglas: [{ ...base, magia: 1 }],
    });
    expect(() => parsearScript(texto)).toThrow(/magia/);
  });

  test('rechaza una temporalidad desconocida y un coste negativo', () => {
    const base = SCRIPT_EJEMPLO.reglas[0]!;
    const tf = JSON.stringify({ ...SCRIPT_EJEMPLO, reglas: [{ ...base, tf_disparo: 'M2' }] });
    const coste = JSON.stringify({
      config: { spread_frac: -0.1, slippage_frac: 0 },
      reglas: SCRIPT_EJEMPLO.reglas,
    });
    expect(() => parsearScript(tf)).toThrow(/M2/);
    expect(() => parsearScript(coste)).toThrow(ErrorScript);
  });

  test('rechaza dos reglas con el mismo id', () => {
    const base = SCRIPT_EJEMPLO.reglas[0]!;
    const texto = JSON.stringify({ ...SCRIPT_EJEMPLO, reglas: [base, base] });
    expect(() => parsearScript(texto)).toThrow(/repetid/);
  });
});
