/**
 * Orquestador de autenticación: monta el diálogo de registro/login y
 * expone el API al resto de la app.
 */

import type { Dep, AuthApi } from '../../app/ports';
import { montarAuth, estaRegistradoAuth, loginAuth, registrarAuth, cerrarSesionAuth, usuarioActualAuth } from './view';

export function crearAuth(ctx: Dep): AuthApi {
  return {
    montar: () =>
      montarAuth({
        onSesion: () => {
          void ctx().entitlement.refrescar();
        },
      }),
    estaRegistrado: () => estaRegistradoAuth(),
    login: (pwd: string) => loginAuth(pwd),
    registrar: (pwd: string) => registrarAuth(pwd),
    cerrarSesion: () => cerrarSesionAuth(),
    usuarioActual: () => usuarioActualAuth(),
  };
}