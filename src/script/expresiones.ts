/**
 * Evaluador de las expresiones del contrato de 8 campos.
 *
 * Acepta exactamente el lenguaje que usan las reglas de
 * `mt5-adversario/motor-reglas/reglas.json`: variables (`close`, `ema30`,
 * `atr14`…), números, `+ - * /`, comparaciones (`> >= < <= == !=`), `&&`, `||`,
 * `!` y `min(a, b)` / `max(a, b)`.
 *
 * No hay evaluación dinámica de JavaScript (`new Function`, `eval`): un script
 * pegado por el usuario no puede ejecutar código arbitrario. Una variable que no
 * existe es un error, nunca un cero silencioso: una regla que no se entiende se
 * descarta, no se simula a ciegas.
 */

export class ErrorExpresion extends Error {
  constructor(
    mensaje: string,
    readonly posicion: number,
  ) {
    super(`${mensaje} (posición ${posicion})`);
    this.name = 'ErrorExpresion';
  }
}

type Token = {
  tipo: 'num' | 'id' | 'op' | '(' | ')' | ',';
  valor: string;
  pos: number;
};

/** De más largo a más corto: `>=` se lee antes que `>`. */
const OPERADORES = ['&&', '||', '>=', '<=', '==', '!=', '>', '<', '+', '-', '*', '/', '!'] as const;

const NUMERO = /^(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?/;
const IDENTIFICADOR = /^[A-Za-z_][A-Za-z0-9_]*/;

/** Las funciones que acepta el motor, con su número exacto de argumentos. */
const FUNCIONES: Record<string, { aridad: number; fn: (...args: number[]) => number }> = {
  min: { aridad: 2, fn: Math.min },
  max: { aridad: 2, fn: Math.max },
  abs: { aridad: 1, fn: Math.abs },
  sqrt: { aridad: 1, fn: Math.sqrt },
  floor: { aridad: 1, fn: Math.floor },
  ceil: { aridad: 1, fn: Math.ceil },
  round: { aridad: 1, fn: Math.round },
};

function tokenizar(texto: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;

  while (i < texto.length) {
    const resto = texto.slice(i);
    const espacio = /^\s+/.exec(resto);
    if (espacio) {
      i += espacio[0].length;
      continue;
    }

    const numero = NUMERO.exec(resto);
    if (numero && numero[0]) {
      tokens.push({ tipo: 'num', valor: numero[0], pos: i });
      i += numero[0].length;
      continue;
    }

    const identificador = IDENTIFICADOR.exec(resto);
    if (identificador && identificador[0]) {
      tokens.push({ tipo: 'id', valor: identificador[0], pos: i });
      i += identificador[0].length;
      continue;
    }

    if (resto.startsWith('(') || resto.startsWith(')') || resto.startsWith(',')) {
      const valor = resto[0]!;
      tokens.push({ tipo: valor as '(' | ')' | ',', valor, pos: i });
      i += 1;
      continue;
    }

    const operador = OPERADORES.find((op) => resto.startsWith(op));
    if (operador) {
      tokens.push({ tipo: 'op', valor: operador, pos: i });
      i += operador.length;
      continue;
    }

    throw new ErrorExpresion(`Carácter inesperado «${resto[0]}»`, i);
  }
  return tokens;
}

class Lector {
  private i = 0;

  constructor(
    private readonly tokens: readonly Token[],
    private readonly vars: Readonly<Record<string, number>>,
  ) {}

  /** or := and ('||' and)* */
  or(): number {
    let valor = this.and();
    while (this.comerOperador('||')) {
      // Se lee siempre la derecha: si se cortocircuitara, quedaría texto sin consumir.
      const derecha = this.and();
      valor = valor || derecha ? 1 : 0;
    }
    return valor;
  }

  /** and := cmp ('&&' cmp)* */
  private and(): number {
    let valor = this.cmp();
    while (this.comerOperador('&&')) {
      const derecha = this.cmp();
      valor = valor && derecha ? 1 : 0;
    }
    return valor;
  }

  /** cmp := suma (('>' '>=' '<' '<=' '==' '!=') suma)* */
  private cmp(): number {
    let valor = this.suma();
    for (;;) {
      const operador = this.operadorDe(['>', '>=', '<', '<=', '==', '!=']);
      if (!operador) return valor;
      const derecha = this.suma();
      if (operador === '>') valor = valor > derecha ? 1 : 0;
      else if (operador === '>=') valor = valor >= derecha ? 1 : 0;
      else if (operador === '<') valor = valor < derecha ? 1 : 0;
      else if (operador === '<=') valor = valor <= derecha ? 1 : 0;
      else if (operador === '==') valor = valor === derecha ? 1 : 0;
      else valor = valor !== derecha ? 1 : 0;
    }
  }

  /** suma := termino (('+' '-') termino)* */
  private suma(): number {
    let valor = this.termino();
    for (;;) {
      if (this.comerOperador('+')) valor += this.termino();
      else if (this.comerOperador('-')) valor -= this.termino();
      else return valor;
    }
  }

  /** termino := unario (('*' '/') unario)* */
  private termino(): number {
    let valor = this.unario();
    for (;;) {
      if (this.comerOperador('*')) valor *= this.unario();
      else if (this.comerOperador('/')) valor /= this.unario();
      else return valor;
    }
  }

  /** unario := ('!' '-') unario | primario */
  private unario(): number {
    if (this.comerOperador('!')) return this.unario() ? 0 : 1;
    if (this.comerOperador('-')) return -this.unario();
    return this.primario();
  }

  /** primario := número | variable | función '(' a ',' b ')' | '(' or ')' */
  private primario(): number {
    const token = this.actual();
    if (!token) throw new ErrorExpresion('Falta un valor al final', this.fin());

    if (token.tipo === 'num') {
      this.i += 1;
      return Number(token.valor);
    }

    if (token.tipo === '(') {
      this.i += 1;
      const valor = this.or();
      this.esperar(')', token.pos);
      return valor;
    }

    if (token.tipo !== 'id') throw new ErrorExpresion(`Se esperaba un valor y hay «${token.valor}»`, token.pos);

    this.i += 1;
    const siguiente = this.actual();
    if (siguiente?.tipo === '(') {
      this.i += 1;
      return this.funcion(token);
    }
    return this.variable(token);
  }

  private funcion(nombre: Token): number {
    const def = FUNCIONES[nombre.valor];
    if (!def) throw new ErrorExpresion(`Función desconocida «${nombre.valor}»`, nombre.pos);

    const args = [this.or()];
    if (def.aridad > 1) {
      this.esperar(',', nombre.pos);
      args.push(this.or());
    }
    this.esperar(')', nombre.pos);
    return def.fn(...args);
  }

  private variable(token: Token): number {
    const valor = this.vars[token.valor];
    if (valor === undefined) throw new ErrorExpresion(`Variable desconocida «${token.valor}»`, token.pos);
    return valor;
  }

  private esperar(tipo: Token['tipo'], pos: number): void {
    const token = this.actual();
    if (!token || token.tipo !== tipo) {
      throw new ErrorExpresion(`Se esperaba «${tipo}»`, token?.pos ?? pos);
    }
    this.i += 1;
  }

  private operadorDe(opciones: readonly string[]): string | null {
    const token = this.actual();
    if (!token || token.tipo !== 'op' || !opciones.includes(token.valor)) return null;
    this.i += 1;
    return token.valor;
  }

  private comerOperador(operador: string): boolean {
    return this.operadorDe([operador]) !== null;
  }

  private actual(): Token | undefined {
    return this.tokens[this.i];
  }

  private fin(): number {
    return this.tokens.at(-1)?.pos ?? 0;
  }

  /** Sobra texto: la expresión no se entiende, así que no se evalúa a medias. */
  comprobarFinal(): void {
    const token = this.actual();
    if (token) throw new ErrorExpresion(`Sobra «${token.valor}»`, token.pos);
  }
}

/** Evalúa una expresión con las variables dadas. Lanza `ErrorExpresion` si no vale. */
export function evaluar(expresion: string, vars: Readonly<Record<string, number>>): number {
  const tokens = tokenizar(expresion);
  if (tokens.length === 0) throw new ErrorExpresion('Expresión vacía', 0);

  const lector = new Lector(tokens, vars);
  const valor = lector.or();
  lector.comprobarFinal();
  return valor;
}

/**
 * Caché de tokens por expresión (R7-4).
 *
 * `simular()` evalúa las mismas expresiones regla a regla sobre cada vela:
 * tokenizar en cada llamada dominaba el coste (200 000 llamadas ≈ 2,2 s solo
 * de parseo). Los tokens no guardan estado (el cursor vive en `Lector`), así
 * que reutilizarlos no cambia la semántica; la caché se acota a las últimas
 * 64 expresiones para no crecer sin límite en sesiones largas.
 */
const TOKENS_CACHE = new Map<string, Token[]>();
const TOKENS_CACHE_MAX = 64;

function tokensDe(expresion: string): Token[] {
  const enCache = TOKENS_CACHE.get(expresion);
  if (enCache) return enCache;
  const tokens = tokenizar(expresion);
  if (TOKENS_CACHE.size >= TOKENS_CACHE_MAX) {
    const primera = TOKENS_CACHE.keys().next().value;
    if (primera !== undefined) TOKENS_CACHE.delete(primera);
  }
  TOKENS_CACHE.set(expresion, tokens);
  return tokens;
}

/**
 * Como `evaluar`, pero reutiliza los tokens de la expresión (R7-4).
 *
 * Pensado para bucles largos sobre muchas velas con las mismas expresiones
 * (`simular`): el parseo se paga una vez por expresión. La gramática, los
 * errores y las posiciones son los mismos que en `evaluar`.
 */
export function evaluarConCache(expresion: string, vars: Readonly<Record<string, number>>): number {
  const tokens = tokensDe(expresion);
  if (tokens.length === 0) throw new ErrorExpresion('Expresión vacía', 0);

  const lector = new Lector(tokens, vars);
  const valor = lector.or();
  lector.comprobarFinal();
  return valor;
}

/** Los nombres que la expresión usa como variables (no como funciones), sin repetir. */
export function identificadoresDe(expresion: string): string[] {
  const tokens = tokenizar(expresion);
  const ids = new Set<string>();
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i]!;
    if (token.tipo !== 'id') continue;
    if (tokens[i + 1]?.tipo === '(') continue;
    ids.add(token.valor);
  }
  return [...ids];
}

/** Las variables `emaN`, `smaN` y `atrN` que una expresión necesita, sin repetir. */
export function indicadoresDe(expresion: string): { tipo: 'ema' | 'sma' | 'atr'; periodo: number }[] {
  const vistos = new Map<string, { tipo: 'ema' | 'sma' | 'atr'; periodo: number }>();
  for (const token of tokenizar(expresion)) {
    if (token.tipo !== 'id') continue;
    const encontrado = /^(ema|sma|atr)(\d+)$/.exec(token.valor);
    if (!encontrado) continue;
    const periodo = Number(encontrado[2]);
    if (periodo >= 1 && !vistos.has(token.valor)) {
      vistos.set(token.valor, { tipo: encontrado[1] as 'ema' | 'sma' | 'atr', periodo });
    }
  }
  return [...vistos.values()];
}
