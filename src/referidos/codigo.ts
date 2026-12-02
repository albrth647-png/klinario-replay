/**
 * Códigos de referido con checksum.
 *
 * Formato: `KL-XXXXXX-Y` (prefijo, 6 caracteres de cuerpo y 1 de control).
 * El código **no otorga nada**: solo identifica quién trajo una venta, para que
 * el dueño aplique el extra al firmar el `.lic`. Por eso no lleva firma.
 *
 * Módulo puro: sin DOM, sin disco, sin reloj. `generar` recibe la fuente de
 * azar para que las pruebas sean reproducibles.
 */

/**
 * Alfabeto Crockford en mayúsculas, sin `I`, `L`, `O` ni `U`: son las letras
 * que se confunden al dictar un código por teléfono.
 */
export const ALFABETO = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

export const PREFIJO = 'KL';
export const LARGO_CUERPO = 6;

/**
 * Primo, no 32: con módulo 31 la suma ponderada por posición detecta **todas**
 * las sustituciones de un carácter y todas las transposiciones adyacentes
 * (con 32, un cambio de 16 en la posición 2 se anularía consigo mismo).
 *
 * Para que esa promesa se cumpla, el cuerpo solo usa los símbolos 0..30: `Z`
 * vale 31 y 31 ≡ 0 (mod 31), así que con `Z` habilitada `00000Z` y `000000`
 * compartían checksum y un código podía validar cambiando una letra.
 */
const MODULO = 31;

/** Símbolos admitidos en el cuerpo: el alfabeto menos `Z`, que queda fuera del módulo. */
const SIMBOLOS_CUERPO = ALFABETO.slice(0, MODULO);

export type MotivoInvalido = 'vacio' | 'formato' | 'caracteres' | 'checksum';

export type Validacion = { ok: true; codigo: string } | { ok: false; motivo: MotivoInvalido };

/** Valor de un carácter del alfabeto, o -1 si no pertenece a él. */
function valorDe(caracter: string): number {
  return ALFABETO.indexOf(caracter);
}

/**
 * Valor canónico del cuerpo: `Z` vale 31 ≡ 0 (mod 31). Antes de excluirla del
 * cuerpo, `Z` era válida en el cuerpo y en el control, así que un `.lic` o un
 * snapshot ya emitido dejaría de validar (N-004). Se lee como `0`, nunca se
 * genera, y el checksum sale igual porque `(i+1)·31 ≡ (i+1)·0 (mod 31)`.
 */
function valorCanonico(caracter: string): number {
  const valor = valorDe(caracter);
  return valor === MODULO && caracter === 'Z' ? 0 : valor;
}

/**
 * Deja el código en forma canónica: mayúsculas, sin separadores y con los
 * confundibles resueltos (`I`/`L` → `1`, `O` → `0`). El prefijo no se toca,
 * porque `KL` contiene una `L` legítima.
 */
export function normalizar(entrada: string): string {
  const limpio = entrada.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (!limpio.startsWith(PREFIJO)) return limpio;
  return PREFIJO + limpio.slice(PREFIJO.length).replace(/[IL]/g, '1').replace(/O/g, '0');
}

/** Carácter de control del cuerpo: suma ponderada por posición, módulo 31. */
export function checksumDe(cuerpo: string): string {
  let suma = 0;
  for (let i = 0; i < cuerpo.length; i += 1) {
    const valor = valorCanonico(cuerpo[i] as string);
    if (valor < 0) throw new Error(`Carácter fuera del alfabeto: ${cuerpo[i]}`);
    suma += (i + 1) * valor;
  }
  return ALFABETO[suma % MODULO] as string;
}

/** Monta el código visible a partir del cuerpo, calculando su control. */
export function formatear(cuerpo: string): string {
  return `${PREFIJO}-${cuerpo}-${checksumDe(cuerpo)}`;
}

/** Genera un código nuevo. `azar` debe devolver un número en [0, 1). */
export function generar(azar: () => number = Math.random): string {
  let cuerpo = '';
  for (let i = 0; i < LARGO_CUERPO; i += 1) {
    const indice = Math.floor(azar() * SIMBOLOS_CUERPO.length);
    cuerpo += SIMBOLOS_CUERPO[Math.min(Math.max(indice, 0), SIMBOLOS_CUERPO.length - 1)] as string;
  }
  return formatear(cuerpo);
}

/** Valida y devuelve el código canónico, o el motivo del rechazo. */
export function validar(entrada: string): Validacion {
  const limpio = normalizar(entrada ?? '');
  if (limpio === '') return { ok: false, motivo: 'vacio' };
  if (!limpio.startsWith(PREFIJO)) return { ok: false, motivo: 'formato' };

  const resto = limpio.slice(PREFIJO.length);
  if (resto.length !== LARGO_CUERPO + 1) return { ok: false, motivo: 'formato' };

  const cuerpo = resto.slice(0, LARGO_CUERPO);
  const control = resto.slice(LARGO_CUERPO);

  for (const caracter of cuerpo) {
    if (valorCanonico(caracter) < 0) return { ok: false, motivo: 'caracteres' };
  }
  if (valorCanonico(control) < 0) return { ok: false, motivo: 'caracteres' };

  if (checksumDe(cuerpo) !== control) return { ok: false, motivo: 'checksum' };

  return { ok: true, codigo: `${PREFIJO}-${cuerpo}-${control}` };
}

/** Atajo booleano para el arranque de la app. */
export function esValido(entrada: string): boolean {
  return validar(entrada).ok;
}
