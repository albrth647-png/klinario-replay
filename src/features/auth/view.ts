/**
 * UI de autenticación — vista inicial de la app.
 *
 * Flujo email-first (el estándar de Clerk/Supabase): un solo camino.
 * 1. Correo → el worker crea la cuenta si no existe (trial de 7 días).
 * 2. Código de 6 dígitos → sesión.
 * 3. Sesión → correo visible y cierre.
 *
 * Passkeys y handoff quedan como "Otras formas de entrar", sin competir con
 * la acción principal. Sin backend configurado se conserva el flujo local.
 */

import { registrarUsuario } from '../../auth/registro';
import { login as loginFn, estaRegistrado as estaRegistradoFn } from '../../auth/login';
import { cerrarSesion as cerrarSesionFn, obtenerUserId } from '../../auth/sesion';
import {
  servidorConfigurado,
  passkeysDisponibles,
  tieneCuenta,
  usuarioId,
  emailUsuario,
  desbloquear,
  cerrarSesionSuave,
  otpRequest,
  otpVerify,
  loginConPasskey,
  registrarPasskey,
  logout,
  obtenerAccessToken,
  estaAutenticado,
  refreshTokens,
  iniciarHandoff,
  consultarHandoff,
  abrirNavegador,
} from '../../auth/servidor';

type Paso = 'email' | 'codigo' | 'sesion';

let dialogo: HTMLDialogElement | null = null;
let refrescar: (() => Promise<void>) | null = null;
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
  if (servidorConfigurado()) void cerrarSesionSuave();
  else cerrarSesionFn();
  usuarioActual = null;
}

export function usuarioActualAuth(): string | null {
  return usuarioActual;
}

// ── Marcado ──────────────────────────────────────────────────────────

const ICONO_CANDADO = `
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"
       stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <rect x="3.5" y="10.5" width="17" height="10" rx="2.5" />
    <path d="M7.5 10.5V7.8a4.5 4.5 0 0 1 9 0v2.7" />
    <circle cx="12" cy="15.5" r="1.3" fill="currentColor" stroke="none" />
  </svg>`;

const ICONO_CHECK = `
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"
       stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <path d="M20 6 9 17l-5-5" />
  </svg>`;

const MARCADO = `
  <div class="sheet auth-sheet">
    <div class="auth-hero">
      <img class="auth-hero-img" src="./brand/hero-3d.jpg" alt="" aria-hidden="true" />
      <div class="auth-hero-veil" aria-hidden="true"></div>
      <div class="auth-hero-copy">
        <div class="auth-brand">
          <span class="auth-logo">${ICONO_CANDADO}</span>
          <span>Klinario Replay</span>
        </div>
        <h2 class="auth-title" id="authTitulo">Entra o crea tu cuenta</h2>
        <p class="auth-sub" id="authSub">Te enviamos un código de 6 dígitos. Sin contraseñas.</p>
      </div>
    </div>
    <div class="auth-head">
      <p class="auth-msg" id="authMsg" role="status" aria-live="polite"></p>
    </div>

    <div class="auth-body" id="authPasoEmail">
      <div class="auth-field">
        <label for="authEmail">Correo electrónico</label>
        <input class="auth-input" id="authEmail" type="email" autocomplete="email"
               inputmode="email" maxlength="254" placeholder="tu@correo.com"
               spellcheck="false" />
      </div>
      <button class="primary auth-primary" id="authContinuar" type="button">Continuar</button>
      <p class="auth-tip">Tu primera vez crea la cuenta con 7 días de prueba.</p>
    </div>

    <div class="auth-body" id="authPasoCodigo" hidden>
      <p class="auth-sub" id="authCodigoEnviado"></p>
      <div class="auth-otp" id="authOtp" role="group" aria-label="Código de 6 dígitos">
        <input type="text" inputmode="numeric" autocomplete="one-time-code" maxlength="1"
               aria-label="Dígito 1" />
        <input type="text" inputmode="numeric" autocomplete="one-time-code" maxlength="1"
               aria-label="Dígito 2" />
        <input type="text" inputmode="numeric" autocomplete="one-time-code" maxlength="1"
               aria-label="Dígito 3" />
        <input type="text" inputmode="numeric" autocomplete="one-time-code" maxlength="1"
               aria-label="Dígito 4" />
        <input type="text" inputmode="numeric" autocomplete="one-time-code" maxlength="1"
               aria-label="Dígito 5" />
        <input type="text" inputmode="numeric" autocomplete="one-time-code" maxlength="1"
               aria-label="Dígito 6" />
      </div>
      <button class="primary auth-primary" id="authVerificar" type="button" disabled>Verificar</button>
      <div class="auth-resend">
        <button class="auth-link" id="authReenviar" type="button" disabled>Reenviar código</button>
      </div>
      <button class="auth-link auth-back" id="authCambiarEmail" type="button">Cambiar correo</button>
      <p class="auth-tip">Revisa también la carpeta de spam. El código caduca en 10 minutos.</p>
      <p class="auth-msg ok" id="authDevCode" hidden></p>
    </div>

    <div class="auth-body auth-sesion" id="authPasoSesion" hidden>
      <span class="auth-email">${ICONO_CHECK}<span id="authSesionEmail">cuenta</span></span>
      <button class="ghost" id="authCerrarSesion" type="button">Cerrar sesión</button>
      <button class="auth-link" id="authOlvidar" type="button">Olvidar este dispositivo</button>
    </div>

    <div class="auth-body" id="authPasoLocal" hidden>
      <div class="auth-field">
        <label for="authPassword">Contraseña</label>
        <input class="auth-input" id="authPassword" type="password"
               autocomplete="current-password" minlength="12" />
      </div>
      <button class="primary auth-primary" id="authSubmit" type="button">Enviar</button>
      <p class="auth-msg" id="authMsgLocal" role="status" aria-live="polite"></p>
    </div>

    <details class="auth-alt" id="authAlt" hidden>
      <summary>Otras formas de entrar</summary>
      <div class="auth-alt-body">
        <div class="auth-row" id="authPasskeyRow" hidden>
          <button class="ghost" id="authPasskeyLogin" type="button">Usar passkey</button>
          <button class="ghost" id="authPasskeyCrear" type="button">Crear passkey</button>
        </div>
        <button class="ghost" id="authHandoff" type="button">Entrar desde el navegador</button>
        <a id="authHandoffLink" class="auth-link" target="_blank" rel="noopener noreferrer" hidden>
          Abrir la página de acceso
        </a>
        <pre id="authCodes" class="auth-recovery" hidden></pre>
      </div>
    </details>

    <div class="auth-foot">
      <button class="ghost" id="authCerrar" type="button">Ahora no</button>
    </div>
  </div>
`;

// ── Montaje ──────────────────────────────────────────────────────────

export function montarAuth(opciones: OpcionesAuth = {}): void {
  if (dialogo !== null && document.body.contains(dialogo)) {
    try {
      dialogo.showModal();
    } catch {
      /* ya abierto */
    }
    void refrescar?.();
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
  const titulo = q<HTMLElement>('#authTitulo');
  const sub = q<HTMLElement>('#authSub');
  const msg = q<HTMLElement>('#authMsg');
  const pasoEmail = q<HTMLElement>('#authPasoEmail');
  const pasoCodigo = q<HTMLElement>('#authPasoCodigo');
  const pasoSesion = q<HTMLElement>('#authPasoSesion');
  const pasoLocal = q<HTMLElement>('#authPasoLocal');
  const email = q<HTMLInputElement>('#authEmail');
  const continuar = q<HTMLButtonElement>('#authContinuar');
  const codigoEnviado = q<HTMLElement>('#authCodigoEnviado');
  const celdas = Array.from(d.querySelectorAll<HTMLInputElement>('.auth-otp input'));
  const verificar = q<HTMLButtonElement>('#authVerificar');
  const reenviar = q<HTMLButtonElement>('#authReenviar');
  const cambiarEmail = q<HTMLButtonElement>('#authCambiarEmail');
  const devCode = q<HTMLElement>('#authDevCode');
  const sesionEmail = q<HTMLElement>('#authSesionEmail');
  const cerrarSesion = q<HTMLButtonElement>('#authCerrarSesion');
  const olvidar = q<HTMLButtonElement>('#authOlvidar');
  const password = q<HTMLInputElement>('#authPassword');
  const submitLocal = q<HTMLButtonElement>('#authSubmit');
  const msgLocal = q<HTMLElement>('#authMsgLocal');
  const alt = q<HTMLElement>('#authAlt');
  const passkeyRow = q<HTMLElement>('#authPasskeyRow');
  const passkeyLogin = q<HTMLButtonElement>('#authPasskeyLogin');
  const passkeyCrear = q<HTMLButtonElement>('#authPasskeyCrear');
  const handoffBtn = q<HTMLButtonElement>('#authHandoff');
  const handoffLink = q<HTMLAnchorElement>('#authHandoffLink');
  const codes = q<HTMLElement>('#authCodes');

  const esSaas = servidorConfigurado();
  let emailPendiente: string | null = null;
  let cooldownTimer: number | null = null;
  let cooldownRestante = 0;
  let handoffTimer: number | null = null;

  // ── Utilidades de UI ───────────────────────────────────────────────

  function mensaje(texto: string, tipo: 'error' | 'ok' | '' = ''): void {
    msg.textContent = texto;
    msg.classList.toggle('error', tipo === 'error');
    msg.classList.toggle('ok', tipo === 'ok');
  }

  function cargando(boton: HTMLButtonElement, activo: boolean, texto: string): void {
    boton.disabled = activo;
    boton.textContent = '';
    if (activo) {
      const spinner = document.createElement('span');
      spinner.className = 'auth-spinner';
      spinner.setAttribute('aria-hidden', 'true');
      boton.append(spinner, document.createTextNode(texto));
    } else {
      boton.textContent = texto;
    }
  }

  function mostrarPaso(paso: Paso): void {
    pasoEmail.hidden = paso !== 'email';
    pasoCodigo.hidden = paso !== 'codigo';
    pasoSesion.hidden = paso !== 'sesion';
    pasoLocal.hidden = true;
    alt.hidden = paso === 'sesion';

    if (paso === 'email') {
      titulo.textContent = 'Entra o crea tu cuenta';
      sub.textContent = 'Te enviamos un código de 6 dígitos. Sin contraseñas.';
      passkeyRow.hidden = !passkeysDisponibles() || !esSaas;
    } else if (paso === 'codigo') {
      titulo.textContent = 'Revisa tu correo';
      sub.textContent = emailPendiente !== null
        ? `Enviamos un código a ${emailPendiente}.`
        : 'Enviamos un código de 6 dígitos.';
    } else {
      titulo.textContent = 'Sesión activa';
      sub.textContent = 'Ya puedes usar Klinario Replay.';
    }
  }

  function limpiarCodigo(): void {
    for (const celda of celdas) {
      celda.value = '';
      celda.classList.remove('filled');
    }
    verificar.disabled = true;
  }

  function leerCodigo(): string {
    return celdas.map((celda) => celda.value).join('');
  }

  function refrescarBotonVerificar(): void {
    verificar.disabled = leerCodigo().length !== 6;
  }

  function detenerCooldown(): void {
    if (cooldownTimer !== null) {
      clearInterval(cooldownTimer);
      cooldownTimer = null;
    }
    cooldownRestante = 0;
    reenviar.disabled = false;
    reenviar.textContent = 'Reenviar código';
  }

  function iniciarCooldown(segundos: number): void {
    if (cooldownTimer !== null) clearInterval(cooldownTimer);
    cooldownRestante = segundos;
    reenviar.disabled = true;
    reenviar.textContent = `Reenviar en ${cooldownRestante}s`;
    cooldownTimer = window.setInterval(() => {
      cooldownRestante -= 1;
      if (cooldownRestante <= 0) {
        detenerCooldown();
        return;
      }
      reenviar.textContent = `Reenviar en ${cooldownRestante}s`;
    }, 1000);
  }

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

  // ── Mensajes de error del worker ───────────────────────────────────

  function mensajeError(res: { code?: string; error?: string }): string {
    switch (res.code) {
      case 'email_not_configured':
        return 'El envío de correo no está disponible ahora mismo. Inténtalo más tarde.';
      case 'email_delivery_failed':
        return 'No pudimos entregar el correo. Revisa la dirección o reintenta.';
      case 'rate_limited':
        return 'Demasiados intentos. Espera unos minutos y vuelve a probar.';
      case 'too_many_attempts':
        return 'Demasiados intentos con ese código. Pide uno nuevo.';
      case 'invalid_otp':
        return 'Código incorrecto o caducado. Revisa el último correo.';
      case 'email_taken':
        return 'Ese correo ya está vinculado a otra cuenta.';
      default:
        return res.error ?? 'No se pudo enviar el código.';
    }
  }

  // ── Estado ─────────────────────────────────────────────────────────

  async function actualizar(): Promise<void> {
    if (!esSaas) {
      alt.hidden = true;
      pasoEmail.hidden = true;
      pasoCodigo.hidden = true;
      pasoSesion.hidden = true;
      pasoLocal.hidden = false;

      const registrado = await estaRegistradoFn();
      titulo.textContent = registrado ? 'Iniciar sesión' : 'Crear cuenta';
      sub.textContent = registrado
        ? 'Ingresa tu contraseña para continuar.'
        : 'Crea una cuenta con contraseña (mínimo 12 caracteres).';
      submitLocal.textContent = registrado ? 'Entrar' : 'Registrar';
      return;
    }

    pasoLocal.hidden = true;

    if (await tieneCuenta()) {
      const correo = await emailUsuario();
      const uid = await usuarioId();
      usuarioActual = uid;
      sesionEmail.textContent = correo ?? (uid !== null ? `Cuenta ${uid.slice(0, 8)}…` : 'cuenta');
      mostrarPaso('sesion');
      return;
    }

    if (emailPendiente !== null) {
      mostrarPaso('codigo');
    } else {
      mostrarPaso('email');
      if (document.activeElement === d) email.focus();
    }
  }

  async function exito(texto: string): Promise<void> {
    detenerHandoff();
    detenerCooldown();
    handoffLink.hidden = true;
    mensaje(texto, 'ok');
    // Avisar a la app (refresca el derecho/entitlement) ANTES de cerrar,
    // para que los botones de la app queden habilitados al instante.
    opciones.onSesion?.();
    await actualizar();
    window.setTimeout(() => {
      try {
        if (dialogo !== null && document.body.contains(dialogo)) dialogo.close();
      } catch {
        /* ignore */
      }
    }, 700);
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
        mensaje('El enlace caducó. Inténtalo de nuevo.', 'error');
        return;
      }
      if (r.estado === 'error') {
        detenerHandoff();
        mensaje('No se pudo comprobar el acceso. Usa el código por email.', 'error');
        return;
      }
      if (Date.now() - inicio > limiteSegundos * 1000) {
        detenerHandoff();
        mensaje('Tiempo agotado. Inténtalo de nuevo.', 'error');
        return;
      }
      handoffTimer = window.setTimeout(() => void tick(), paso * 1000);
    };

    handoffTimer = window.setTimeout(() => void tick(), paso * 1000);
  }

  async function enviarCodigo(): Promise<boolean> {
    const valor = email.value.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(valor) || valor.length > 254) {
      email.setAttribute('aria-invalid', 'true');
      mensaje('Escribe un correo válido, por ejemplo tu@correo.com.', 'error');
      email.focus();
      return false;
    }
    email.removeAttribute('aria-invalid');
    email.value = valor;
    mensaje('');
    devCode.hidden = true;

    // Si es el correo guardado en este dispositivo y la sesión se conserva,
    // entra directo sin pedir código (no hace falta cerrar y reabrir).
    if (esSaas) {
      const guardado = await emailUsuario();
      if (guardado !== null && guardado === valor && (await estaAutenticado())) {
        cargando(continuar, true, 'Entrando…');
        const refrescado = await refreshTokens();
        cargando(continuar, false, 'Continuar');
        if (refrescado !== null || (await estaAutenticado())) {
          await desbloquear();
          emailPendiente = null;
          mensaje('Sesión restaurada.', 'ok');
          await actualizar();
          window.setTimeout(() => {
            try {
              if (dialogo !== null && document.body.contains(dialogo)) dialogo.close();
            } catch {
              /* ignore */
            }
          }, 700);
          return false;
        }
      }
    }

    cargando(continuar, true, 'Enviando código…');
    const res = await otpRequest(valor);
    cargando(continuar, false, 'Continuar');

    if (!res.ok) {
      mensaje(mensajeError(res), 'error');
      return false;
    }

    emailPendiente = valor;
    codigoEnviado.textContent = 'Introduce el código de 6 dígitos.';
    if (typeof res.dev_code === 'string' && res.dev_code !== '') {
      devCode.hidden = false;
      devCode.textContent = `Modo desarrollo · código: ${res.dev_code}`;
    }
    return true;
  }

  // ── Paso correo ────────────────────────────────────────────────────

  continuar.addEventListener('click', async () => {
    const ok = await enviarCodigo();
    if (!ok) return;
    mostrarPaso('codigo');
    limpiarCodigo();
    iniciarCooldown(30);
    celdas[0]?.focus();
  });

  email.addEventListener('keydown', (evento) => {
    if (evento.key === 'Enter') {
      evento.preventDefault();
      continuar.click();
    }
  });

  // ── Paso código ────────────────────────────────────────────────────

  celdas.forEach((celda, indice) => {
    celda.addEventListener('input', () => {
      const digito = celda.value.replace(/\D/g, '').slice(-1);
      celda.value = digito;
      celda.classList.toggle('filled', digito !== '');
      if (digito !== '' && indice < celdas.length - 1) celdas[indice + 1]?.focus();
      refrescarBotonVerificar();
    });

    celda.addEventListener('keydown', (evento) => {
      if (evento.key === 'Backspace' && celda.value === '' && indice > 0) {
        celdas[indice - 1]?.focus();
        evento.preventDefault();
      } else if (evento.key === 'ArrowLeft' && indice > 0) {
        celdas[indice - 1]?.focus();
      } else if (evento.key === 'ArrowRight' && indice < celdas.length - 1) {
        celdas[indice + 1]?.focus();
      } else if (evento.key === 'Enter') {
        evento.preventDefault();
        verificar.click();
      }
    });

    celda.addEventListener('paste', (evento) => {
      const pegado = evento.clipboardData?.getData('text') ?? '';
      const digitos = pegado.replace(/\D/g, '').slice(0, celdas.length - indice);
      if (digitos === '') return;
      evento.preventDefault();
      for (let i = 0; i < digitos.length; i += 1) {
        const destino = celdas[indice + i];
        if (destino === undefined) break;
        destino.value = digitos[i] ?? '';
        destino.classList.toggle('filled', destino.value !== '');
      }
      const siguiente = celdas[Math.min(indice + digitos.length, celdas.length - 1)];
      siguiente?.focus();
      refrescarBotonVerificar();
    });
  });

  verificar.addEventListener('click', async () => {
    const clave = leerCodigo();
    if (clave.length !== 6 || emailPendiente === null) return;

    cargando(verificar, true, 'Verificando…');
    mensaje('');
    const res = await otpVerify(emailPendiente, clave);
    cargando(verificar, false, 'Verificar');

    if (!res.ok) {
      mensaje(mensajeError(res), 'error');
      limpiarCodigo();
      celdas[0]?.focus();
      return;
    }
    exito('Sesión iniciada.');
  });

  reenviar.addEventListener('click', async () => {
    if (emailPendiente === null) return;
    reenviar.disabled = true;
    reenviar.textContent = 'Enviando…';
    const res = await otpRequest(emailPendiente);
    if (!res.ok) {
      mensaje(mensajeError(res), 'error');
      detenerCooldown();
      return;
    }
    if (typeof res.dev_code === 'string' && res.dev_code !== '') {
      devCode.hidden = false;
      devCode.textContent = `Modo desarrollo · código: ${res.dev_code}`;
    }
    mensaje('Te enviamos un código nuevo.', 'ok');
    limpiarCodigo();
    iniciarCooldown(30);
    celdas[0]?.focus();
  });

  cambiarEmail.addEventListener('click', () => {
    detenerCooldown();
    emailPendiente = null;
    devCode.hidden = true;
    limpiarCodigo();
    mensaje('');
    mostrarPaso('email');
    email.focus();
  });

  // ── Sesión ─────────────────────────────────────────────────────────

  cerrarSesion.addEventListener('click', async () => {
    if (esSaas) await cerrarSesionSuave();
    else cerrarSesionFn();
    usuarioActual = null;
    emailPendiente = null;
    detenerCooldown();
    limpiarCodigo();
    mensaje('Sesión cerrada. Puedes volver a entrar con el mismo correo sin código.', 'ok');
    opciones.onSesion?.();
    await actualizar();
  });

  olvidar.addEventListener('click', async () => {
    if (esSaas) await logout();
    else cerrarSesionFn();
    usuarioActual = null;
    emailPendiente = null;
    detenerCooldown();
    limpiarCodigo();
    mensaje('');
    opciones.onSesion?.();
    await actualizar();
  });

  // ── Passkeys ───────────────────────────────────────────────────────

  passkeyLogin.addEventListener('click', async () => {
    if (!passkeysDisponibles()) {
      mensaje('Este dispositivo no admite passkeys. Usa el código por email.', 'error');
      return;
    }
    mensaje('Esperando a tu passkey…');
    const tokens = await loginConPasskey();
    if (tokens === null) {
      mensaje('No se pudo iniciar con passkey. Prueba con el código.', 'error');
      return;
    }
    exito('Sesión iniciada con passkey.');
  });

  passkeyCrear.addEventListener('click', async () => {
    if (!passkeysDisponibles()) {
      mensaje('Este dispositivo no admite passkeys. Usa el código por email.', 'error');
      return;
    }
    mensaje('Creando passkey…');
    const token = (await obtenerAccessToken()) ?? undefined;
    const res = await registrarPasskey(token);
    if (res === null) {
      mensaje('No se pudo crear la passkey.', 'error');
      return;
    }
    if (Array.isArray(res.recovery_codes) && res.recovery_codes.length > 0) {
      codes.hidden = false;
      codes.textContent =
        'Guarda estos códigos de recuperación (un solo uso):\n' + res.recovery_codes.join('\n');
    }
    exito('Passkey creada. Ya puedes entrar con ella.');
  });

  // ── Handoff al navegador ───────────────────────────────────────────

  handoffBtn.addEventListener('click', async () => {
    detenerHandoff();
    handoffLink.hidden = true;
    mensaje('Preparando acceso…');
    const inicio = await iniciarHandoff();
    if (inicio === null) {
      mensaje('No se pudo preparar el acceso. Prueba con el código por email.', 'error');
      return;
    }
    handoffLink.href = inicio.login_url;
    handoffLink.hidden = false;
    const abierto = await abrirNavegador(inicio.login_url);
    mensaje(
      abierto
        ? 'Completa el acceso en el navegador. Al terminar, esta ventana se actualizará.'
        : 'No se pudo abrir el navegador. Usa el enlace de abajo.',
    );
    await esperarHandoff(inicio.interval, inicio.expires_in);
  });

  // ── Flujo local (sin backend) ──────────────────────────────────────

  submitLocal.addEventListener('click', async () => {
    const pwd = password.value;
    if (pwd.length < 12) {
      msgLocal.textContent = 'La contraseña debe tener al menos 12 caracteres.';
      return;
    }
    const registrado = await estaRegistradoFn();

    if (!registrado) {
      try {
        const res = await registrarUsuario(pwd);
        if (!res.exito) {
          msgLocal.textContent = 'Error al registrar.';
          return;
        }
        await loginFn(pwd);
        usuarioActual = await obtenerUserId();
        password.value = '';
        msgLocal.textContent = `Cuenta creada. Guarda tu frase: ${res.fraseRecuperacion}`;
        opciones.onSesion?.();
        window.setTimeout(() => {
          try {
            if (dialogo !== null && document.body.contains(dialogo)) dialogo.close();
          } catch {
            /* ignore */
          }
        }, 700);
      } catch (error) {
        msgLocal.textContent = error instanceof Error ? error.message : 'Error al registrar.';
      }
      return;
    }

    const ok = await loginFn(pwd);
    if (!ok) {
      msgLocal.textContent = 'Contraseña incorrecta.';
      return;
    }
    usuarioActual = await obtenerUserId();
    password.value = '';
    msgLocal.textContent = 'Sesión iniciada.';
    opciones.onSesion?.();
    window.setTimeout(() => {
      try {
        if (dialogo !== null && document.body.contains(dialogo)) dialogo.close();
      } catch {
        /* ignore */
      }
    }, 700);
  });

  // ── Cierre ─────────────────────────────────────────────────────────

  q<HTMLButtonElement>('#authCerrar').addEventListener('click', cerrar);

  d.addEventListener('close', () => {
    detenerHandoff();
    detenerCooldown();
  });

  refrescar = actualizar;
  void actualizar();

  try {
    d.showModal();
    if (esSaas) email.focus();
    else password.focus();
  } catch {
    /* ignore */
  }
}
