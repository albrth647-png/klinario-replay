import { describe, expect, test } from 'vitest';

import {
  detectSeparator,
  inferTimeframe,
  parseCsv,
  parseNumber,
  parseTime,
  symbolFromName,
  timeframeFromName,
  toBars,
  type Columns,
} from '../src/data/csv';

const MIN = 60_000;

function columnas(cadaMinutos: number, n: number, desde = Date.UTC(2024, 0, 1)): Columns {
  const time = new Float64Array(n);
  const open = new Float64Array(n);
  const high = new Float64Array(n);
  const low = new Float64Array(n);
  const close = new Float64Array(n);
  const volume = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    time[i] = desde + i * cadaMinutos * MIN;
    open[i] = 100 + i;
    high[i] = 101 + i;
    low[i] = 99 + i;
    close[i] = 100.5 + i;
    volume[i] = 10;
  }
  return { time, open, high, low, close, volume };
}

describe('nombres de archivo', () => {
  test('quita la extensión y el sufijo de temporalidad del símbolo', () => {
    expect(symbolFromName('EURUSD_H1.csv')).toBe('EURUSD');
    expect(symbolFromName('XAUUSD_M15.csv.gz')).toBe('XAUUSD');
    expect(symbolFromName('BTCUSDT-1h.txt')).toBe('BTCUSDT 1H');
    expect(symbolFromName('/datos/EURUSD_D1.csv')).toBe('EURUSD');
  });

  test('traduce el sufijo de MT5 a la temporalidad de la app', () => {
    expect(timeframeFromName('EURUSD_M1.csv')).toBe('1m');
    expect(timeframeFromName('EURUSD_M15.csv')).toBe('15m');
    expect(timeframeFromName('EURUSD_M30.csv')).toBe('30m');
    expect(timeframeFromName('EURUSD_H1.csv')).toBe('1h');
    expect(timeframeFromName('EURUSD_H4.csv')).toBe('4h');
    expect(timeframeFromName('EURUSD_H12.csv')).toBe('12h');
    expect(timeframeFromName('EURUSD_D1.csv')).toBe('1d');
    expect(timeframeFromName('EURUSD_W1.csv')).toBe('1w');
  });

  test('sin sufijo no inventa temporalidad', () => {
    expect(timeframeFromName('EURUSD.csv')).toBe('');
  });
});

describe('detectSeparator', () => {
  test('reconoce los separadores habituales', () => {
    expect(detectSeparator('time,open,high,low,close,volume')).toBe(',');
    expect(detectSeparator('DATE;TIME;OPEN;HIGH;LOW;CLOSE')).toBe(';');
    expect(detectSeparator('time\topen\thigh\tlow\tclose')).toBe('\t');
    expect(detectSeparator('time|open|high|low|close')).toBe('|');
  });

  test('sin separador claro usa punto y coma', () => {
    expect(detectSeparator('una sola columna')).toBe(';');
  });
});

describe('parseNumber', () => {
  test('entiende coma decimal', () => {
    expect(parseNumber('1234,56')).toBe(1234.56);
    expect(parseNumber('0,0001')).toBe(0.0001);
  });

  test('entiende miles con punto y coma decimal', () => {
    expect(parseNumber('1.234,56')).toBe(1234.56);
    expect(parseNumber('1,234.56')).toBe(1234.56);
  });

  test('ignora espacios, espacios finos y apóstrofos de miles', () => {
    expect(parseNumber(' 1 234,5 ')).toBe(1234.5);
    expect(parseNumber("1'234.5")).toBe(1234.5);
    expect(parseNumber('1\u00a0234,5')).toBe(1234.5);
  });

  test('devuelve NaN cuando no hay número', () => {
    expect(Number.isNaN(parseNumber(''))).toBe(true);
    expect(Number.isNaN(parseNumber('n/a'))).toBe(true);
  });
});

describe('parseTime', () => {
  test('formato MT5 con punto', () => {
    expect(parseTime('2024.11.24 10:30')).toBe(Date.UTC(2024, 10, 24, 10, 30));
  });

  test('ISO con y sin segundos', () => {
    expect(parseTime('2024-01-01T08:00:00Z')).toBe(Date.UTC(2024, 0, 1, 8));
    expect(parseTime('2024-01-01 08:00')).toBe(Date.UTC(2024, 0, 1, 8));
  });

  test('formato día primero', () => {
    expect(parseTime('01.02.2024')).toBe(Date.UTC(2024, 1, 1));
  });

  test('epoch en segundos y en milisegundos', () => {
    expect(parseTime('1704067200')).toBe(1704067200_000);
    expect(parseTime('1704067200000')).toBe(1704067200_000);
  });

  test('respeta el offset declarado', () => {
    expect(parseTime('2024-01-01T10:00:00+02:00')).toBe(Date.UTC(2024, 0, 1, 8));
    expect(parseTime('2024-01-01T10:00:00-05:00')).toBe(Date.UTC(2024, 0, 1, 15));
  });

  test('devuelve NaN con texto vacío o basura', () => {
    expect(Number.isNaN(parseTime(''))).toBe(true);
    expect(Number.isNaN(parseTime('ayer'))).toBe(true);
  });
});

describe('inferTimeframe', () => {
  test('deduce 1m, 4h y 1d por la separación entre velas', () => {
    expect(inferTimeframe(columnas(1, 100))).toBe('1m');
    expect(inferTimeframe(columnas(240, 100))).toBe('4h');
    expect(inferTimeframe(columnas(1440, 100))).toBe('1d');
  });

  test('con muy pocas velas no adivina: asume 1m', () => {
    expect(inferTimeframe(columnas(240, 2))).toBe('1m');
  });

  test('con tiempos repetidos no se rompe', () => {
    const c = columnas(1, 10);
    c.time.fill(c.time[0]);
    expect(inferTimeframe(c)).toBe('1m');
  });
});

describe('parseCsv', () => {
  const mt5 = [
    '<DATE>;<TIME>;<OPEN>;<HIGH>;<LOW>;<CLOSE>;<TICKVOL>',
    '2024.01.01;00:00;1.1000;1.1010;1.0990;1.1005;100',
    '2024.01.01;00:01;1.1005;1.1020;1.1000;1.1015;120',
    '2024.01.01;00:02;1.1015;1.1030;1.1010;1.1025;90',
  ].join('\n');

  test('lee un archivo de MT5 y lo identifica', () => {
    const p = parseCsv(mt5, 'EURUSD_M1.csv');
    expect(p.count).toBe(3);
    expect(p.meta.source).toBe('MT5');
    expect(p.meta.delimiter).toBe(';');
    expect(p.meta.hasHeader).toBe(true);
    expect(p.columns.open[0]).toBeCloseTo(1.1, 10);
    expect(p.columns.volume[0]).toBe(100);
  });

  test('junta fecha y hora de columnas separadas', () => {
    const p = parseCsv(mt5, 'EURUSD.csv');
    expect(p.from).toBe(Date.UTC(2024, 0, 1, 0, 0));
    expect(p.to).toBe(Date.UTC(2024, 0, 1, 0, 2));
  });

  test('lee el formato de TradingView', () => {
    const texto = [
      'time,open,high,low,close,volume',
      '2024-01-01T00:00:00Z,1,2,0.5,1.5,10',
      '2024-01-01T00:01:00Z,1.5,2.5,1,2,20',
    ].join('\n');
    const p = parseCsv(texto, 'DATOS.csv');
    expect(p.meta.source).toBe('TradingView');
    expect(p.meta.timezone).toBe('UTC');
    expect(p.count).toBe(2);
  });

  test('acepta archivos sin cabecera', () => {
    const texto = ['2024.01.01 00:00;1;2;0.5;1.5;10', '2024.01.01 00:01;1.5;2.5;1;2;20'].join('\n');
    const p = parseCsv(texto, 'SIN-CABECERA.csv');
    expect(p.meta.hasHeader).toBe(false);
    expect(p.count).toBe(2);
    expect(p.columns.close[1]).toBe(2);
  });

  test('cuenta duplicados y se queda con uno', () => {
    const texto = [
      'time,open,high,low,close,volume',
      '2024-01-01T00:00:00Z,1,2,0.5,1.5,10',
      '2024-01-01T00:00:00Z,1,2,0.5,1.5,10',
      '2024-01-01T00:01:00Z,1.5,2.5,1,2,20',
    ].join('\n');
    const p = parseCsv(texto, 'DUP.csv');
    expect(p.count).toBe(2);
    expect(p.quality.duplicates).toBe(1);
  });

  test('marca velas imposibles', () => {
    const texto = [
      'time,open,high,low,close,volume',
      '2024-01-01T00:00:00Z,1,0.5,2,1.5,10', // high por debajo de low
      '2024-01-01T00:01:00Z,1,2,0.5,1.5,10',
    ].join('\n');
    const p = parseCsv(texto, 'INV.csv');
    expect(p.quality.invalid).toBe(1);
  });

  test('ordena una serie que llega al revés y lo informa', () => {
    const texto = [
      'time,open,high,low,close,volume',
      '2024-01-01T00:02:00Z,1,2,0.5,1.5,10',
      '2024-01-01T00:01:00Z,1,2,0.5,1.5,10',
      '2024-01-01T00:00:00Z,1,2,0.5,1.5,10',
    ].join('\n');
    const p = parseCsv(texto, 'ORDEN.csv');
    expect(p.quality.outOfOrder).toBe(true);
    expect(p.from).toBeLessThan(p.to);
  });

  test('descarta líneas incompletas y las cuenta', () => {
    const texto = ['time,open,high,low,close,volume', '2024-01-01T00:00:00Z,1,2', '2024-01-01T00:01:00Z,1,2,0.5,1.5,10'].join(
      '\n',
    );
    const p = parseCsv(texto, 'CORTO.csv');
    expect(p.count).toBe(1);
    expect(p.quality.skipped).toBe(1);
  });

  test('detecta huecos en series intradía', () => {
    const lineas = ['time,open,high,low,close,volume'];
    for (let i = 0; i < 20; i++) {
      const t = i < 10 ? i : i + 30; // 30 minutos de hueco
      const iso = new Date(Date.UTC(2024, 0, 1, 0, t)).toISOString();
      lineas.push(`${iso},1,2,0.5,1.5,10`);
    }
    const p = parseCsv(lineas.join('\n'), 'HUECO.csv');
    expect(p.quality.gaps).toBeGreaterThanOrEqual(1);
  });

  test('no cuenta fines de semana en diario', () => {
    const lineas = ['time,open,high,low,close,volume'];
    for (let i = 0; i < 20; i++) {
      const iso = new Date(Date.UTC(2024, 0, 1 + i * 3)).toISOString(); // cada 3 días
      lineas.push(`${iso},1,2,0.5,1.5,10`);
    }
    expect(parseCsv(lineas.join('\n'), 'DIARIO.csv').quality.gaps).toBe(0);
  });

  test('describe la zona que declara el archivo', () => {
    const sinZona = parseCsv('time,open,high,low,close,volume\n2024.01.01 00:00,1,2,0.5,1.5,10', 'Z.csv');
    expect(sinZona.meta.timezone).toBe('sin zona (UTC asumido)');

    const conOffset = parseCsv('time,open,high,low,close,volume\n2024-01-01T10:00:00+02:00,1,2,0.5,1.5,10', 'Z2.csv');
    expect(conOffset.meta.timezone).toBe('UTC+02:00');

    const epoch = parseCsv('time,open,high,low,close,volume\n1704067200,1,2,0.5,1.5,10', 'Z3.csv');
    expect(epoch.meta.timezone).toBe('epoch (UTC)');
  });

  test('falla con mensaje claro en archivos inservibles', () => {
    expect(() => parseCsv('', 'VACIO.csv')).toThrow(/vacío/i);
    expect(() => parseCsv('solo;una;linea', 'RARO.csv')).toThrow(/columnas|fecha/i);
    expect(() => parseCsv('time,open,high,low,close,volume\na,b,c,d,e,f', 'BASURA.csv')).toThrow(/velas válidas/i);
  });

  test('usa la temporalidad del nombre y, si no hay, la deduce', () => {
    const cuerpo = 'time,open,high,low,close,volume\n2024.01.01 00:00,1,2,0.5,1.5,10';
    expect(parseCsv(cuerpo, 'EURUSD_H4.csv').timeframe).toBe('4h');
    const deducida = parseCsv(
      ['time,open,high,low,close,volume', '2024-01-01T00:00:00Z,1,2,0.5,1.5,10', '2024-01-01T04:00:00Z,1,2,0.5,1.5,10', '2024-01-01T08:00:00Z,1,2,0.5,1.5,10'].join('\n'),
      'SINTF.csv',
    );
    expect(deducida.timeframe).toBe('4h');
  });
});

describe('toBars', () => {
  test('convierte columnas en velas con los mismos valores', () => {
    const p = parseCsv(
      ['time,open,high,low,close,volume', '2024-01-01T00:00:00Z,1,2,0.5,1.5,10', '2024-01-01T00:01:00Z,2,3,1.5,2.5,20'].join('\n'),
      'BARS.csv',
    );
    const bars = toBars(p.columns);
    expect(bars).toHaveLength(2);
    expect(bars[1]).toEqual({ time: p.columns.time[1], open: 2, high: 3, low: 1.5, close: 2.5, volume: 20 });
  });
});
