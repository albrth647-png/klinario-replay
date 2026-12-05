/**
 * JSON canónico para firmar licencias.
 *
 * Se firman **los bytes exactos** de esta serialización: claves ordenadas
 * alfabéticamente, sin espacios ni saltos de línea, solo enteros y cadenas
 * ASCII. Si el emisor y el verificador reserializaran a su manera, cualquier
 * diferencia de orden de claves invalidaría una firma correcta.
 */

/** Subconjunto de JSON que puede entrar en un token. */
export type JsonValue = string | number | boolean | null | JsonValue[] | JsonObject;

export type JsonObject = { [key: string]: JsonValue };

/**
 * Serializa un valor con las reglas del token.
 *
 * Lanza `Error` si el valor no se puede representar sin ambigüedad: números no
 * enteros, `undefined`, `NaN` o texto fuera de ASCII.
 */
export function canonicalJson(value: JsonValue): string {
  if (value === null) return 'null';

  switch (typeof value) {
    case 'boolean':
      return value ? 'true' : 'false';
    case 'number':
      if (!Number.isInteger(value)) {
        throw new Error(`canonicalJson: solo enteros, recibido ${value}`);
      }
      return String(value);
    case 'string':
      assertAscii(value);
      return JSON.stringify(value);
    case 'object':
      if (Array.isArray(value)) {
        return `[${value.map(canonicalJson).join(',')}]`;
      }
      return `{${Object.keys(value)
        .sort()
        .map((clave) => {
          const hijo = value[clave];
          if (hijo === undefined) {
            throw new Error(`canonicalJson: campo sin valor «${clave}»`);
          }
          return `${JSON.stringify(clave)}:${canonicalJson(hijo)}`;
        })
        .join(',')}}`;
    default:
      throw new Error(`canonicalJson: tipo no soportado (${typeof value})`);
  }
}

/**
 * El plan exige ASCII para que un carácter se codifique en un solo byte y los
 * bytes firmados no dependan de la normalización Unicode.
 */
function assertAscii(text: string): void {
  for (let i = 0; i < text.length; i += 1) {
    if (text.charCodeAt(i) > 0x7f) {
      throw new Error(`canonicalJson: texto no ASCII en la posición ${i}`);
    }
  }
}
