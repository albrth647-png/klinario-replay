/**
 * Superficie pública de la biblioteca.
 *
 * Solo el factory: el resto del departamento (vista, ajustes corporativos,
 * borrado) se usa a través de `ctx.library`.
 */

export { crearBiblioteca } from './orchestrator';
