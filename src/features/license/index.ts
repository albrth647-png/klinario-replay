/**
 * Superficie pública de licencia: el factory y el modelo de permisos, que es
 * lo único que otros departamentos pueden necesitar fuera del contexto.
 */

export { crearLicencia } from './orchestrator';
export { permisosVigentes, refrescarDerecho } from './model';
