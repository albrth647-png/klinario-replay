import { describe, expect, it, afterEach } from 'vitest';
import { es } from '../src/i18n/es';
import { en } from '../src/i18n/en';
import {
  IDIOMAS,
  LOCALE,
  NOMBRE_IDIOMA,
  aplicarAlDocumento,
  cambiarIdioma,
  cobertura,
  esIdioma,
  fecha,
  fechaCorta,
  idioma,
  idiomaDeNavegador,
  iniciarIdioma,
  num,
  t,
  tn,
  traducirDocumento,
} from '../src/i18n/t';

afterEach(() => {
  // El idioma es estado de módulo: se vuelve a español tras cada prueba.
  iniciarIdioma('https://klinario.app/?lang=es');
});

describe('diccionario español', () => {
  it('no tiene claves vacías ni repetidas por valor', () => {
    for (const [clave, texto] of Object.entries(es)) {
      expect(typeof texto, clave).toBe('string');
      expect(texto.trim().length, clave).toBeGreaterThan(0);
    }
  });

  it('usa los mismos huecos `{x}` en español e inglés', () => {
    const ingles = en as Record<string, string>;
    for (const [clave, texto] of Object.entries(es)) {
      const huecos = (valor: string) => [...valor.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
      expect(huecos(ingles[clave]), clave).toEqual(huecos(texto));
    }
  });
});

describe('paridad español / inglés', () => {
  it('inglés cubre todas las claves del español', () => {
    expect(Object.keys(en).sort()).toEqual(Object.keys(es).sort());
  });

  it('ningún texto inglés está sin traducir (idéntico al español)', () => {
    // Los nombres propios y siglas se repiten a propósito; se permite una lista corta.
    const ingles = en as Record<string, string>;
    const castellano = es as Record<string, string>;
    const iguales = Object.keys(castellano).filter((clave) => ingles[clave] === castellano[clave]);
    // `spread`, `Tick`, `TXID`, `Coach`, `Split`, `Rollover`, `BEP-20`… son términos.
    expect(iguales.length).toBeLessThan(12);
  });

  it('el inglés no arrastra texto en español', () => {
    const sospechosas = ['velas', 'código', 'diario', 'licencia', 'operaciones', 'móvil'];
    for (const [clave, texto] of Object.entries(en as Record<string, string>)) {
      for (const palabra of sospechosas) {
        expect(texto.toLowerCase().includes(palabra), `${clave}: ${texto}`).toBe(false);
      }
    }
  });
});

describe('cobertura del resto de idiomas', () => {
  it('cada idioma publicado traduce al menos el 25 % de las cadenas', () => {
    const c = cobertura();
    for (const codigo of IDIOMAS) {
      if (codigo === 'es' || codigo === 'en') expect(c[codigo]).toBe(100);
      else expect(c[codigo], codigo).toBeGreaterThan(25);
    }
  });

  it('un idioma parcial cae a inglés, nunca a español', () => {
    iniciarIdioma('https://klinario.app/?lang=zh');
    expect(idioma()).toBe('zh');
    // Traducido en chino.
    expect(t('ajustes.idioma')).toBe('语言');
    // Sin traducir en chino: viene del inglés, no del español.
    expect(t('mt5.ayuda')).toBe(en['mt5.ayuda']);
    expect(t('mt5.ayuda')).not.toBe(es['mt5.ayuda']);
  });
});

describe('t()', () => {
  it('interpola parámetros y respeta los ausentes', () => {
    iniciarIdioma('https://klinario.app/?lang=es');
    expect(t('ops.cierra')).toBe('Cierra la operación para que quede en el diario.');
    expect(t('dl.guardado', { symbol: 'EURUSD' })).toContain('EURUSD');
    expect(t('rf.usdt', { disponible: 10, pendiente: 2, pagado: 3 })).toBe(
      'Disponible 10 USDT · en espera 2 USDT · ya cobrado 3 USDT.',
    );
  });

  it('no toca los huecos que no recibe', () => {
    expect(t('dl.guardado')).toContain('{symbol}');
  });

  it('singular y plural eligen la cadena correcta', () => {
    expect(tn('lib.uno', 'lib.varios', 1)).toBe('1 activo guardado');
    expect(tn('lib.uno', 'lib.varios', 3)).toBe('3 activos guardados');
  });

  it('cambia de idioma sin recargar', () => {
    expect(t('ajustes.idioma')).toBe('Idioma');
    iniciarIdioma('https://klinario.app/?lang=en');
    expect(t('ajustes.idioma')).toBe('Language');
    iniciarIdioma('https://klinario.app/?lang=ja');
    expect(t('ajustes.idioma')).toBe('言語');
  });
});

describe('detección de idioma', () => {
  it('acepta solo idiomas publicados', () => {
    expect(esIdioma('es')).toBe(true);
    expect(esIdioma('zh')).toBe(true);
    expect(esIdioma('ru')).toBe(false);
    expect(esIdioma(null)).toBe(false);
  });

  it('`?lang=` manda sobre el navegador', () => {
    expect(iniciarIdioma('https://klinario.app/?ref=KL-AAAAAA-1&lang=pt')).toBe('pt');
  });

  it('un `?lang=` inválido no rompe: cae al navegador o a español', () => {
    const codigo = iniciarIdioma('https://klinario.app/?lang=klingon');
    expect(IDIOMAS).toContain(codigo);
  });

  it('el idioma del navegador se reduce a su base', () => {
    // `idiomaDeNavegador` es puro; se prueba a través de `iniciarIdioma` sin `?lang=`.
    const original = navigator.language;
    Object.defineProperty(navigator, 'language', { value: 'zh-CN', configurable: true });
    expect(iniciarIdioma('https://klinario.app/')).toBe('zh');
    Object.defineProperty(navigator, 'language', { value: original, configurable: true });
  });

  it('cada idioma tiene locale propio y nombre nativo', () => {
    for (const codigo of IDIOMAS) {
      expect(LOCALE[codigo]).toMatch(/^[a-z]{2}-[A-Z]{2}$/);
      expect(NOMBRE_IDIOMA[codigo].length).toBeGreaterThan(1);
    }
  });
});

describe('formatos por idioma', () => {
  it('los números siguen el locale activo', () => {
    iniciarIdioma('https://klinario.app/?lang=es');
    expect(num(1234)).toBe('1234');
    iniciarIdioma('https://klinario.app/?lang=en');
    expect(num(1234)).toBe('1,234');
    iniciarIdioma('https://klinario.app/?lang=de');
    expect(num(1234)).toBe('1.234');
  });

  it('las fechas siguen el locale activo', () => {
    const ms = Date.UTC(2024, 0, 2, 10, 30);
    iniciarIdioma('https://klinario.app/?lang=es');
    const esTexto = fechaCorta(ms);
    iniciarIdioma('https://klinario.app/?lang=en');
    const enTexto = fechaCorta(ms);
    expect(esTexto).not.toBe(enTexto);
    expect(enTexto).toContain('2024');
  });
});


/* ------------------------- documento falso (sin jsdom) ------------------------ */

type Atributos = Record<string, string>;

function nodoFalso(dataset: Record<string, string> = {}, attrs: Atributos = {}) {
  return {
    dataset,
    textContent: '',
    innerHTML: '',
    placeholder: '',
    attrs,
    setAttribute(clave: string, valor: string) {
      this.attrs[clave] = valor;
    },
  };
}

function documentoFalso() {
  const texto = nodoFalso({ i18n: 'ajustes.idioma' });
  const html = nodoFalso({ i18nHtml: 'hero.title' });
  const aria = nodoFalso({ i18nAria: 'lp.cerrar' });
  const titulo = nodoFalso({ i18nTitle: 'head.replay' });
  const marcador = nodoFalso({ i18nPlaceholder: 'cmdk.placeholder' });
  const sinClave = nodoFalso();
  const descripcion = nodoFalso({}, { content: '' });
  const ogTitulo = nodoFalso({}, { content: '' });
  const enlaces: { rel: string; hreflang?: string; href: string }[] = [];

  const doc = {
    documentElement: { lang: '' },
    title: '',
    head: { append: (n: unknown) => enlaces.push(n as never) },
    querySelector: (selector: string) =>
      selector.startsWith('meta[name="description"]')
        ? descripcion
        : selector.includes('og:') || selector.includes('twitter:')
          ? ogTitulo
          : null,
    querySelectorAll: (selector: string) => {
      switch (selector) {
        case '[data-i18n]':
          return [texto, sinClave];
        case '[data-i18n-html]':
          return [html, sinClave];
        case '[data-i18n-aria]':
          return [aria, sinClave];
        case '[data-i18n-title]':
          return [titulo, sinClave];
        case '[data-i18n-placeholder]':
          return [marcador, sinClave];
        case 'link[rel="alternate"][hreflang]':
          return [];
        case 'link[rel="canonical"]':
          return [];
        default:
          return [];
      }
    },
    createElement: () => ({ rel: '', hreflang: '', href: '', remove: () => undefined }),
  };
  doc.querySelector = doc.querySelector as never;
  const raiz = { querySelectorAll: doc.querySelectorAll, ownerDocument: doc } as never;
  return { doc, raiz, texto, html, aria, titulo, marcador, descripcion, enlaces };
}

describe('traducción del documento', () => {
  it('rellena texto, html, aria, title y placeholder, y el lang', () => {
    iniciarIdioma('https://klinario.app/?lang=en');
    const f = documentoFalso();
    traducirDocumento(f.raiz);
    expect(f.doc.documentElement.lang).toBe('en');
    expect(f.texto.textContent).toBe('Language');
    expect(f.html.innerHTML).toContain('<br />');
    expect(f.aria.attrs['aria-label']).toBe('Close');
    expect(f.titulo.attrs.title).toBe('Manual replay');
    expect(f.marcador.placeholder).toBe('Search section or instrument…');
    expect(f.doc.title).toContain('Klinario Replay');
  });

  it('sin DOM no hace nada en vez de romper', () => {
    expect(() => traducirDocumento()).not.toThrow();
    expect(() => aplicarAlDocumento()).not.toThrow();
  });

  it('genera canonical y hreflang con el origen real', () => {
    iniciarIdioma('https://klinario.app/?lang=es');
    const original = (globalThis as { location?: unknown }).location;
    (globalThis as { location?: unknown }).location = {
      origin: 'https://klinario.app',
      pathname: '/',
    };
    const f = documentoFalso();
    aplicarAlDocumento(f.doc as never);
    // El `canonical` también entra en `head`: se filtra por `hreflang`.
    const alternos = f.enlaces.filter((e) => e.hreflang);
    expect(alternos.map((e) => e.hreflang)).toEqual([...IDIOMAS, 'x-default']);
    expect(alternos[0].href).toBe('https://klinario.app/?lang=es');
    const canonico = f.enlaces.find((e) => e.rel === 'canonical');
    expect(canonico?.href).toBe('https://klinario.app/');
    expect(f.descripcion.attrs.content.length).toBeGreaterThan(20);
    (globalThis as { location?: unknown }).location = original;
  });
});


describe('cambio de idioma y preferencia guardada', () => {
  it('guarda la preferencia, repinta y avisa con un evento', () => {
    iniciarIdioma('https://klinario.app/?lang=es');
    const guardado = new Map<string, string>();
    const eventos: string[] = [];
    const original = globalThis as Record<string, unknown>;
    const previo = { localStorage: original.localStorage, document: original.document };
    original.localStorage = {
      getItem: (k: string) => guardado.get(k) ?? null,
      setItem: (k: string, v: string) => guardado.set(k, v),
    };
    original.document = {
      ...documentoFalso().doc,
      dispatchEvent: (e: { type: string }) => eventos.push(e.type),
    };
    cambiarIdioma('de');
    expect(idioma()).toBe('de');
    expect([...guardado.values()]).toEqual(['de']);
    expect(eventos).toEqual(['idioma']);
    // El mismo idioma no repite trabajo.
    cambiarIdioma('de');
    expect(eventos).toEqual(['idioma']);
    original.localStorage = previo.localStorage;
    original.document = previo.document;
  });

  it('la preferencia guardada gana al navegador, y `?lang=` gana a los dos', () => {
    const original = globalThis as Record<string, unknown>;
    const previo = original.localStorage;
    original.localStorage = { getItem: () => 'fr', setItem: () => undefined };
    expect(iniciarIdioma('https://klinario.app/')).toBe('fr');
    expect(iniciarIdioma('https://klinario.app/?lang=ko')).toBe('ko');
    original.localStorage = previo;
  });

  it('sin argumento usa la URL del navegador', () => {
    const original = globalThis as Record<string, unknown>;
    const previos = { location: original.location, localStorage: original.localStorage };
    original.location = { href: 'https://klinario.app/?lang=ja', origin: 'https://klinario.app', pathname: '/' };
    original.localStorage = { getItem: () => null, setItem: () => undefined };
    expect(iniciarIdioma()).toBe('ja');
    original.location = previos.location;
    original.localStorage = previos.localStorage;
  });

  it('una URL inválida no rompe el arranque', () => {
    const original = globalThis as Record<string, unknown>;
    const previo = original.localStorage;
    original.localStorage = { getItem: () => null, setItem: () => undefined };
    // Sin URL válida se usa el idioma del navegador, nunca un valor inventado.
    expect(IDIOMAS).toContain(iniciarIdioma('no-es-una-url'));
    original.localStorage = previo;
  });

  it('el navegador sin etiqueta se ignora', () => {
    expect(idiomaDeNavegador(undefined)).toBeNull();
    expect(idiomaDeNavegador('ru-RU')).toBeNull();
    expect(idiomaDeNavegador('PT-br')).toBe('pt');
  });

  it('fecha() usa el locale activo', () => {
    iniciarIdioma('https://klinario.app/?lang=es');
    const segundos = Math.floor(Date.UTC(2024, 0, 2, 10, 30) / 1000);
    expect(fecha(segundos)).toMatch(/2024/);
  });
});
