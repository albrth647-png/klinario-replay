import { describe, expect, test } from 'vitest';

import {
  LIMITE_TEXTO,
  USUARIO_COBRO,
  enlaceAviso,
  recortar,
  textoAviso,
} from '../src/referidos/aviso';

describe('enlace profundo a Telegram', () => {
  test('apunta al contacto de cobro y codifica el borrador', () => {
    const enlace = enlaceAviso('Hola mundo\nSegunda línea');
    expect(enlace.startsWith(`https://t.me/${USUARIO_COBRO}?text=`)).toBe(true);
    expect(enlace).toContain('Hola%20mundo%0ASegunda%20l%C3%ADnea');
    expect(enlace).not.toContain('\n');
  });

  test('un borrador que empieza por @ lleva un espacio delante', () => {
    // Si no, Telegram abre una consulta inline en vez del chat.
    expect(enlaceAviso('@pepe')).toBe('https://t.me/klinario_admin?text=%20%40pepe');
  });

  test('recorta a los codepoints de Telegram, no a unidades UTF-16', () => {
    expect(recortar('a'.repeat(5000))).toHaveLength(LIMITE_TEXTO);
    // Un emoji son dos unidades UTF-16 pero un solo codepoint: no se parte.
    expect(recortar('😀'.repeat(5000))).toBe('😀'.repeat(4096));
  });
});

describe('textoAviso', () => {
  test('pago: lleva código, plan, red, monto y TXID', () => {
    const texto = textoAviso('pago', {
      codigo: 'KL-00000A-0',
      plan: 'precision',
      red: 'bep20',
      txid: `0x${'a'.repeat(64)}`,
      monto: '9 USDT',
    });

    expect(texto).toContain('quiero activar mi licencia');
    expect(texto).toContain('Código: KL-00000A-0');
    expect(texto).toContain('Plan: precision');
    expect(texto).toContain('Red: BEP-20');
    expect(texto).toContain('Monto: 9 USDT');
    expect(texto).toContain('TXID: 0x');
  });

  test('pago sin TXID pide pasarlo en el mensaje siguiente', () => {
    const texto = textoAviso('pago', { plan: 'pulso', red: 'trc20' });
    expect(texto).toContain('Te paso el TXID en el próximo mensaje.');
    expect(texto).toContain('Red: TRC-20');
    expect(texto).not.toContain('TXID:');
  });

  test('acumulado: lleva el código con el que se reclama', () => {
    expect(textoAviso('acumulado', { codigo: 'KL-00000A-0' })).toContain(
      'Mi código: KL-00000A-0',
    );
    expect(textoAviso('acumulado')).toContain('quiero reclamar mi acumulado');
  });

  test('no mete HWID ni direcciones: solo lo necesario para cobrar', () => {
    const texto = textoAviso('pago', {
      codigo: 'KL-00000A-0',
      plan: 'precision',
      red: 'bep20',
    });
    expect(texto).not.toContain('hwid');
    expect(texto).not.toMatch(/0x[0-9a-f]{40}/i);
  });

  test('no-entra y soporte explican el problema sin inventar datos', () => {
    const entrada = textoAviso('no-entra', { codigo: 'KL-00000A-0' });
    expect(entrada).toContain('no puedo entrar');
    expect(entrada).not.toContain('.lic');
    expect(textoAviso('soporte', { detalle: 'no abre el gráfico' })).toContain(
      'Detalle: no abre el gráfico',
    );
  });
});
