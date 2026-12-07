/**
 * UI de autenticación.
 *
 * Con backend SaaS configurado: login por email OTP (Resend) y passkeys
 * WebAuthn cuando el runtime las soporta. Sin backend: se conserva el flujo
 * local de contraseña para desarrollo/offline.
 */

import { registrarUsuario } from '../../auth/registro';
import { login as loginFn, estaRegistrado as estaRegistradoFn } from '../../auth/login';
import { cerrarSesion as cerrarSesionFn, obtenerUserId } from '../../auth/sesion';
import {
  servidorConfigurado,
  passkeysDisponibles,
  tieneCuenta,
  usuarioId,
  otpRequest,
  otpVerify,
  loginConPasskey,
  registrarPasskey,
  logout,
  obtenerAccessToken,
  iniciarHandoff,
  consultarHandoff,
  abrirNavegador,
} from '../../auth/servidor';

let dialogo: HTMLDialogElement | null = null;
let usuarioActual: string | null = null;

type OpcionesAuth = {
  /** Se llama cuando la sesión se crea o se cierra, para refrescar el derecho. */
  onSesion?: () => void;
};

// ── API que consume el resto de la app ───────────────────────────────

export async function estaRegistradoAuth(): Promise<boolean> {
  if (servidorConfigurado()) return tieneCuenta();
  return estaRegistradoFn();
}

export async function loginAuth(contraseña: string): Promise<boolean> {
  const ok = await loginFn(contraseña);
  if (ok) usuarioActual = await obtenerUserId();
  return ok;
}

export async function registrarAuth(contraseña: string): Promise<{ exito: boolean; frase: string }> {
  const res = await registrarUsuario(contraseña);
  if (res.exito) usuarioActual = await obtenerUserId();
  return { exito: res.exito, frase: res.fraseRecuperacion };
}

export function cerrarSesionAuth(): void {
  if (servidorConfigurado()) void logout();
  else cerrarSesionFn();
  usuarioActual = null;
}

export function usuarioActualAuth(): string | null {
  return usuarioActual;
}

// ── Diálogo ──────────────────────────────────────────────────────────

const MARCADO = `
  <header>
    <h2 id="authTitulo">Cuenta</h2>
  </header>

  <div id="authEstado" class="empty-note"></div>

  <div id="authSesion" hidden>
    <p>Sesión activa: <b id="authUsuario"></b></p>
    <div class="capital-chips" role="group">
      <button id="authCerrarSesion" class="ghost" type="button">Cerrar sesión</button>
      <button id="authCerrar2" class="ghost" type="button">Cerrar</button>
    </div>
  </div>

  <div id="authSaas" hidden>
    <label for="authEmail">Correo electrónico
      <input id="authEmail" type="email" autocomplete="email" inputmode="email" maxlength="254" />
    </label>
    <div class="capital-chips" role="group">
      <button id="authEnviarCodigo" class="primary" type="button">Enviar código</button>
    </div>

    <div id="authCodigoBloque" hidden>
      <label for="authCodigo">Código de 6 dígitos
        <input id="authCodigo" type="text" autocomplete="one-time-code" inputmode="numeric" maxlength="6" />
      </label>
      <div class="capital-chips" role="group">
        <button id="authEntrarCodigo" class="primary" type="button">Entrar</button>
      </div>
    </div>

    <div id="authPasskeyBloque" hidden>
      <p class="empty-note">También puedes usar una passkey en este dispositivo.</p>
      <div class="capital-chips" role="group">
        <button id="authPasskeyLogin" class="ghost" type="button">Usar passkey</button>
        <button id="authPasskeyCrear" class="ghost" type="button">Crear passkey</button>
      </div>
    </div>

    <div class="capital-chips" role="group">
      <button id="authHandoff" class="ghost" type="button">Entrar con passkey en el navegador</button>
    </div>
    <a id="authHandoffLink" class="empty-note" target="_blank" rel="noopener noreferrer" hidden>
      Abrir la página de acceso
    </a>

    <pre id="authCodes" class="empty-note" hidden></pre>
    <p id="authMsg" class="empty-note" role="status" aria-live="polite"></p>
  </div>

  <div id="authLocal" hidden>
    <label for="authPassword">Contraseña
      <input id="authPassword" type="password" autocomplete="current-password" minlength="12" />
    </label>
    <p class="empty-note" id="authAyuda">Mínimo 12 caracteres.</p>
    <div class="capital-chips" role="group">
      <button id="authSubmit" class="primary" type="button">Enviar</button>
    </div>
    <p id="authMsgLocal" class="empty-note" role="status" aria-live="polite"></p>
  </div>

  <div class="capital-chips" role="group">
    <button id="authCerrar" class="ghost" type="button">Ahora no</button>
  </div>
`;

export function montarAuth(opciones: OpcionesAuth = {}): void {
  if (dialogo !== null && document.body.contains(dialogo)) {
    try {
      dialogo.showModal();
    } catch {
      /* ya abierto */
    }
    return;
  }

  const d = document.createElement('dialog');
  d.id = 'auth';
  d.className = 'sheet';
  d.setAttribute('aria-labelledby', 'authTitulo');
  d.innerHTML = MARCADO;
  document.body.appendChild(d);
  dialogo = d;

  const q = <T extends HTMLElement>(sel: string) => d.querySelector(sel) as T;
  const estado = q<HTMLElement>('#authEstado');
  const sesion = q<HTMLElement>('#authSesion');
  const saas = q<HTMLElement>('#authSaas');
  const local = q<HTMLElement>('#authLocal');
  const titulo = q<HTMLElement>('#authTitulo');
  const usuario = q<HTMLElement>('#authUsuario');
  const email = q<HTMLInputElement>('#authEmail');
  const codigo = q<HTMLInputElement>('#authCodigo');
  const codigoBloque = q<HTMLElement>('#authCodigoBloque');
  const passkeyBloque = q<HTMLElement>('#authPasskeyBloque');
  const codes = q<HTMLElement>('#authCodes');
  const msg = q<HTMLElement>('#authMsg');
  const msgLocal = q<HTMLElement>('#authMsgLocal');
  const password = q<HTMLInputElement>('#authPassword');
  const submitLocal = q<HTMLButtonElement>('#authSubmit');
  const handoffLink = q<HTMLAnchorElement>('#authHandoffLink');

  const esSaas = servidorConfigurado();
  let handoffTimer: number | null = null;

  function detenerHandoff(): void {
    if (handoffTimer !== null) {
      clearTimeout(handoffTimer);
      handoffTimer = null;
    }
  }

  function cerrar(): void {
    try {
      d.close();
    } catch {
      /* ignore */
    }
  }

  async function actualizar(): Promise<void> {
    if (esSaas) {
      local.hidden = true;
      saas.hidden = false;
      passkeyBloque.hidden = !passkeysDisponibles();

      if (await tieneCuenta()) {
        const uid = await usuarioId();
        usuarioActual = uid;
        usuario.textContent = uid !== null ? `${uid.slice(0, 8)}…` : 'cuenta';
        titulo.textContent = 'Sesión activa';
        sesion.hidden = false;
        saas.hidden = true;
        estado.textContent = '';
      } else {
        titulo.textContent = 'Iniciar sesión';
        sesion.hidden = true;
        saas.hidden = false;
        estado.textContent = 'Entra con tu correo o una passkey. Los usuarios nuevos reciben 7 días de prueba.';
      }
      return;
    }

    // Modo local (sin backend)
    saas.hidden = true;
    const reg = await estaRegistradoFn();
    if (!reg) {
      titulo.textContent = 'Crear cuenta';
      submitLocal.textContent = 'Registrar';
      estado.textContent = 'No hay cuenta. Crea una con contraseña (mín. 12 caracteres).';
      local.hidden = false;
      sesion.hidden = true;
    } else {
      const uid = await obtenerUserId();
      if (uid !== null && usuarioActual === uid) {
        titulo.textContent = 'Sesión activa';
        usuario.textContent = `${uid.slice(0, 8)}…`;
        local.hidden = true;
        sesion.hidden = false;
        estado.textContent = '';
      } else {
        titulo.textContent = 'Iniciar sesión';
        submitLocal.textContent = 'Entrar';
        estado.textContent = 'Ingresa tu contraseña para continuar.';
        local.hidden = false;
        sesion.hidden = true;
      }
    }
  }

  function exito(texto: string): void {
    detenerHandoff();
    handoffLink.hidden = true;
    msg.textContent = texto;
    opciones.onSesion?.();
    void actualizar();
  }

  async function esperarHandoff(intervalo: number, limiteSegundos: number): Promise<void> {
    const inicio = Date.now();
    const paso = Math.max(2, Math.min(10, intervalo));

    const tick = async (): Promise<void> => {
      const r = await consultarHandoff();
      if (r.estado === 'ok') {
        exito('Sesión iniciada desde el navegador.');
        return;
      }
      if (r.estado === 'expirado') {
        detenerHandoff();
        handoffLink.hidden = true;
        msg.textContent = 'El enlace caducó. Inténtalo de nuevo.';
        return;
      }
      if (r.estado === 'error') {
        detenerHandoff();
        msg.textContent = 'No se pudo comprobar el acceso. Usa el código por email.';
        return;
      }
      if (Date.now() - inicio > limiteSegundos * 1000) {
        detenerHandoff();
        msg.textContent = 'Tiempo agotado. Inténtalo de nuevo.';
        return;
      }
      handoffTimer = window.setTimeout(() => void tick(), paso * 1000);
    };

    handoffTimer = window.setTimeout(() => void tick(), paso * 1000);
  }

  // ── Email OTP ──────────────────────────────────────────────────────
  q<HTMLButtonElement>('#authEnviarCodigo').addEventListener('click', async () => {
    const valor = email.value.trim();
    if (!valor.includes('@') || valor.length > 254) {
      msg.textContent = 'Escribe un correo válido.';
      email.focus();
      return;
    }
    msg.textContent = 'Enviando…';
    const res = await otpRequest(valor);
    if (!res.ok) {
      msg.textContent = res.error ?? 'No se pudo enviar el código.';
      return;
    }
    codigoBloque.hidden = false;
    msg.textContent = 'Código enviado. Revisa tu correo (y la carpeta de spam).';
    codigo.focus();
  });

  q<HTMLButtonElement>('#authEntrarCodigo').addEventListener('click', async () => {
    const valor = email.value.trim();
    const clave = codigo.value.trim();
    if (clave.length !== 6) {
      msg.textContent = 'El código tiene 6 dígitos.';
      codigo.focus();
      return;
    }
    msg.textContent = 'Verificando…';
    const tokens = await otpVerify(valor, clave);
    if (tokens === null) {
      msg.textContent = 'Código inválido o caducado.';
      return;
    }
    codigo.value = '';
    exito('Sesión iniciada.');
  });

  // ── Passkeys ──────────────────────────────────────────────────────
  q<HTMLButtonElement>('#authPasskeyLogin').addEventListener('click', async () => {
    if (!passkeysDisponibles()) {
      msg.textContent = 'Este dispositivo no admite passkeys. Usa el código por email.';
      return;
    }
    msg.textContent = 'Esperando a tu passkey…';
    const tokens = await loginConPasskey();
    if (tokens === null) {
      msg.textContent = 'No se pudo iniciar con passkey. Prueba con el código.';
      return;
    }
    exito('Sesión iniciada con passkey.');
  });

  q<HTMLButtonElement>('#authPasskeyCrear').addEventListener('click', async () => {
    if (!passkeysDisponibles()) {
      msg.textContent = 'Este dispositivo no admite passkeys. Usa el código por email.';
      return;
    }
    msg.textContent = 'Creando passkey…';
    const token = (await obtenerAccessToken()) ?? undefined;
    const res = await registrarPasskey(token);
    if (res === null) {
      msg.textContent = 'No se pudo crear la passkey.';
      return;
    }
    if (Array.isArray(res.recovery_codes) && res.recovery_codes.length > 0) {
      codes.hidden = false;
      codes.textContent =
        'Guarda estos códigos de recuperación (un solo uso):\n' + res.recovery_codes.join('\n');
    }
    exito('Passkey creada. Ya puedes entrar con ella.');
  });

  // ── Handoff al navegador ──────────────────────────────────────────
  q<HTMLButtonElement>('#authHandoff').addEventListener('click', async () => {
    detenerHandoff();
    handoffLink.hidden = true;
    msg.textContent = 'Preparando acceso…';
    const inicio = await iniciarHandoff();
    if (inicio === null) {
      msg.textContent = 'No se pudo preparar el acceso. Prueba con el código por email.';
      return;
    }
    handoffLink.href = inicio.login_url;
    handoffLink.hidden = false;
    const abierto = await abrirNavegador(inicio.login_url);
    msg.textContent = abierto
      ? 'Completa el acceso en el navegador. Al terminar, esta ventana se actualizará.'
      : 'No se pudo abrir el navegador. Usa el enlace de abajo.';
    await esperarHandoff(inicio.interval, inicio.expires_in);
  });

  // ── Handoff al navegador ──────────────────────────────────────────
  q<HTMLButtonElement>('#authHandoff').addEventListener('click', async () => {
    detenerHandoff();
    handoffLink.hidden = true;
    msg.textContent = 'Preparando acceso…';
    const inicio = await iniciarHandoff();
    if (inicio === null) {
      msg.textContent = 'No se pudo preparar el acceso. Prueba con el código por email.';
      return;
    }
    handoffLink.href = inicio.login_url;
    handoffLink.hidden = false;
    const abierto = await abrirNavegador(inicio.login_url);
    msg.textContent = abierto
      ? 'Completa el acceso en el navegador. Al terminar, esta ventana se actualizará.'
      : 'No se pudo abrir el navegador. Usa el enlace de abajo.';
    await esperarHandoff(inicio.interval, inicio.expires_in);
  });

  // ── Legacy local ──────────────────────────────────────────────────
  submitLocal.addEventListener('click', async () => {
    const pwd = password.value;
    if (pwd.length < 12) {
      msgLocal.textContent = 'La contraseña debe tener al menos 12 caracteres.';
      return;
    }
    const reg = await estaRegistradoFn();
    if (!reg) {
      try {
        const res = await registrarUsuario(pwd);
        if (res.exito) {
          await loginFn(pwd);
          usuarioActual = await obtenerUserId();
          msgLocal.textContent = `Cuenta creada. Guarda tu frase: ${res.fraseRecuperacion}`;
          password.value = '';
          await actualizar();
        } else {
          msgLocal.textContent = 'Error al registrar.';
        }
      } catch (e) {
        msgLocal.textContent = e instanceof Error ? e.message : 'Error al registrar.';
      }
    } else {
      const ok = await loginFn(pwd);
      if (ok) {
        usuarioActual = await obtenerUserId();
        msgLocal.textContent = 'Sesión iniciada.';
        password.value = '';
        opciones.onSesion?.();
        await actualizar();
      } else {
        msgLocal.textContent = 'Contraseña incorrecta.';
      }
    }
  });

  // ── Sesión / cierre ───────────────────────────────────────────────
  q<HTMLButtonElement>('#authCerrarSesion').addEventListener('click', async () => {
    if (esSaas) await logout();
    else cerrarSesionFn();
    usuarioActual = null;
    msg.textContent = esSaas ? 'Sesión cerrada.' : '';
    msgLocal.textContent = 'Sesión cerrada.';
    opciones.onSesion?.();
    await actualizar();
  });

  q<HTMLButtonElement>('#authCerrar').addEventListener('click', cerrar);
  q<HTMLButtonElement>('#authCerrar2').addEventListener('click', cerrar);
  d.addEventListener('close', detenerHandoff);
  d.addEventListener('close', detenerHandoff);

  void actualizar();
  try {
    d.showModal();
    (esSaas ? email : password).focus();
  } catch {
    /* ignore */
  }
}
