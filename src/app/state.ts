/**
 * Estado de la aplicación: un objeto inmutable y suscriptores.
 *
 * `set` no muta el estado anterior: crea uno nuevo y avisa a los suscriptores
 * con una instantánea de solo lectura. Si el parche no cambia nada, no avisa.
 */

export type Store<T extends object> = {
  /** Instantánea actual. Nunca se muta. */
  get(): Readonly<T>;
  /** Aplica un parche parcial y devuelve el estado resultante. */
  set(parche: Partial<T>): Readonly<T>;
  /** Suscribe a los cambios. Devuelve la función para darse de baja. */
  subscribe(oyente: (estado: Readonly<T>) => void): () => void;
};

type Opciones = {
  /** Se llama si un suscriptor lanza. Un oyente roto no tumba a los demás. */
  onError?: (error: unknown) => void;
};

export function crearStore<T extends object>(inicial: T, opciones: Opciones = {}): Store<T> {
  const onError = opciones.onError ?? ((error: unknown) => console.error('[estado]', error));
  let actual: T = { ...inicial };
  const oyentes = new Set<(estado: Readonly<T>) => void>();

  const avisar = (estado: Readonly<T>): void => {
    for (const oyente of [...oyentes]) {
      try {
        oyente(estado);
      } catch (error) {
        onError(error);
      }
    }
  };

  return {
    get: () => actual,
    set(parche) {
      const siguiente = { ...actual, ...parche };
      const cambia = (Object.keys(parche) as Array<keyof T>).some(
        (clave) => actual[clave] !== siguiente[clave],
      );
      if (!cambia) return actual;
      actual = siguiente;
      avisar(actual);
      return actual;
    },
    subscribe(oyente) {
      oyentes.add(oyente);
      return () => {
        oyentes.delete(oyente);
      };
    },
  };
}
