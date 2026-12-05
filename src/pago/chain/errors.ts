/**
 * Errores de la verificación en cadena. Los códigos son estables para que la
 * UI decida qué mensaje mostrar y si conviene reintentar.
 */

export type ChainErrorCode =
  | 'FORMATO'
  | 'RED'
  | 'RESPUESTA'
  | 'NO_ENCONTRADA'
  | 'FALTA_FINALIDAD'
  | 'FALLO'
  | 'CONTRATO_MAL'
  | 'DESTINO_MAL'
  | 'MONTO_BAJO'
  | 'YA_USADO';

export class ChainError extends Error {
  readonly code: ChainErrorCode;

  constructor(code: ChainErrorCode, message: string) {
    super(message);
    this.name = 'ChainError';
    this.code = code;
  }
}
