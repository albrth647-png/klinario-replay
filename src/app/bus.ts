/**
 * Bus tipado de hechos.
 *
 * Solo transporta hechos ya consumados (`dataset:changed`, `entitlement:changed`…).
 * Los comandos no viajan por aquí: se llaman directamente. Los handlers son
 * síncronos y sus errores se capturan uno a uno, así que un oyente roto no
 * impide que los demás reciban el hecho.
 */

export type MapaHechos = Record<string, unknown>;

export type Bus<E extends MapaHechos> = {
  /** Suscribe a un hecho. Devuelve la baja. */
  on<K extends keyof E>(hecho: K, oyente: (dato: E[K]) => void): () => void;
  /** Emite un hecho a todos los oyentes vivos. */
  emit<K extends keyof E>(hecho: K, dato: E[K]): void;
  /** Número de oyentes de un hecho, o de todos si no se indica. */
  oyentes(hecho?: keyof E): number;
  /** Da de baja a todos los oyentes. */
  clear(): void;
};

type Opciones<E extends MapaHechos> = {
  /** Se llama si un oyente lanza; recibe el hecho para poder reportarlo. */
  onError?: (error: unknown, hecho: keyof E) => void;
};

export function crearBus<E extends MapaHechos>(opciones: Opciones<E> = {}): Bus<E> {
  const onError =
    opciones.onError ?? ((error: unknown, hecho: keyof E) => console.error(`[bus:${String(hecho)}]`, error));
  const mapa = new Map<keyof E, Set<(dato: never) => void>>();

  return {
    on(hecho, oyente) {
      let conjunto = mapa.get(hecho);
      if (!conjunto) {
        conjunto = new Set();
        mapa.set(hecho, conjunto);
      }
      conjunto.add(oyente as (dato: never) => void);
      return () => {
        conjunto?.delete(oyente as (dato: never) => void);
      };
    },
    emit(hecho, dato) {
      // Copia: un oyente puede darse de baja (o suscribirse) mientras corre.
      for (const oyente of [...(mapa.get(hecho) ?? [])]) {
        try {
          (oyente as (valor: E[keyof E]) => void)(dato);
        } catch (error) {
          onError(error, hecho);
        }
      }
    },
    oyentes(hecho) {
      if (hecho !== undefined) return mapa.get(hecho)?.size ?? 0;
      let total = 0;
      for (const conjunto of mapa.values()) total += conjunto.size;
      return total;
    },
    clear() {
      mapa.clear();
    },
  };
}
