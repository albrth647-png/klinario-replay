/**
 * Direcciones de cobro del dueño.
 *
 * Son públicas: se muestran en la app y en el README. La regla del plan es que
 * **no cambian nunca**: una dirección nueva es indistinguible de una inyectada
 * por un atacante. Por eso viven en el binario y no son configurables.
 */

import type { Net } from './types';

export const DIRECCIONES: Readonly<Record<Net, string>> = {
  trc20: 'TKfYKV9XQAzNDUBAHPzawYvb9fnTpnoJzi',
  bep20: '0xe44B1391AbbcDF7579265B93AaA024810a5ECdcb',
};
