/**
 * Aviso por Telegram al dueño (`@klinario_admin`).
 *
 * La app no tiene servidor ni token de bot, y ponerlo en el APK/PWA sería
 * regalarlo: cualquiera lo extraería y llenaría el chat de spam. El camino
 * oficial de Telegram es el **enlace profundo con borrador**:
 *
 *     https://t.me/<usuario>?text=<borrador>
 *
 * El texto se pre-carga en el chat y **el usuario toca «Enviar»**; Telegram no
 * envía solo, y eso es una protección suya, no un fallo. El esquema `tg://` se
 * evita a propósito: los navegadores y las WebView lo recortan o lo bloquean.
 *
 * Reglas del enlace, según la documentación de deep links de Telegram:
 * - el borrador va en UTF-8 y codificado (un espacio sin codificar rompe);
 * - si empieza por `@`, se antepone un espacio para no abrir inline;
 * - se recorta a `message_length_max` caracteres (4 096).
 *
 * Módulo puro: no toca DOM, ni red, ni reloj.
 */

/** Único contacto de cobro. Se cambia aquí y cambia en toda la app. */
export const USUARIO_COBRO = 'klinario_admin';

/** Límite del borrador: `message_length_max` de Telegram. */
export const LIMITE_TEXTO = 4_096;

export type TipoAviso = 'pago' | 'acumulado' | 'no-entra' | 'soporte';

export type DatosAviso = {
  codigo?: string;
  plan?: string;
  red?: string;
  txid?: string;
  monto?: string;
  detalle?: string;
};

const REDES: Record<string, string> = { bep20: 'BEP-20', trc20: 'TRC-20' };

/** Recorta a codepoints, no a unidades UTF-16: un emoji no se parte a la mitad. */
export function recortar(texto: string): string {
  const puntos = Array.from(texto);
  if (puntos.length <= LIMITE_TEXTO) return texto;
  return puntos.slice(0, LIMITE_TEXTO).join('');
}

/**
 * Arma el mensaje que el usuario le manda al dueño. No incluye HWID ni la
 * dirección del pago: al dueño le basta el código, el plan, la red y el TXID, y
 * lo demás es dato sensible que no hace falta para cobrar ni para activar.
 */
export function textoAviso(tipo: TipoAviso, datos: DatosAviso = {}): string {
  const codigo = (datos.codigo ?? '').trim();
  const plan = (datos.plan ?? '').trim();
  const red = REDES[(datos.red ?? '').trim()] ?? '';
  const txid = (datos.txid ?? '').trim();
  const monto = (datos.monto ?? '').trim();
  const detalle = (datos.detalle ?? '').trim();
  const lineas: string[] = [];

  if (tipo === 'pago') {
    lineas.push('Hola, quiero activar mi licencia.');
    if (codigo !== '') lineas.push(`Código: ${codigo}`);
    if (plan !== '') lineas.push(`Plan: ${plan}`);
    if (red !== '') lineas.push(`Red: ${red}`);
    if (monto !== '') lineas.push(`Monto: ${monto}`);
    lineas.push(txid !== '' ? `TXID: ${txid}` : 'Te paso el TXID en el próximo mensaje.');
  } else if (tipo === 'acumulado') {
    lineas.push('Hola, quiero reclamar mi acumulado de referidos.');
    if (codigo !== '') lineas.push(`Mi código: ${codigo}`);
  } else if (tipo === 'no-entra') {
    lineas.push('Hola, no puedo entrar a mi cuenta de Klinario Replay.');
    if (codigo !== '') lineas.push(`Mi código: ${codigo}`);
    if (detalle !== '') lineas.push(`Detalle: ${detalle}`);
  } else {
    lineas.push('Hola, necesito ayuda con Klinario Replay.');
    if (codigo !== '') lineas.push(`Mi código: ${codigo}`);
    if (detalle !== '') lineas.push(`Detalle: ${detalle}`);
  }

  return recortar(lineas.join('\n'));
}

/** Enlace profundo oficial (`t.me`), listo para un `href`. */
export function enlaceAviso(texto: string, usuario: string = USUARIO_COBRO): string {
  let borrador = recortar(texto);
  // Telegram: si el borrador empieza por «@», anteponer un espacio para que no
  // se abra una consulta inline en vez del chat.
  if (borrador.startsWith('@')) borrador = ` ${borrador}`;
  return `https://t.me/${encodeURIComponent(usuario)}?text=${encodeURIComponent(borrador)}`;
}
