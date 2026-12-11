/**
 * Página de login para el handoff desde la app.
 *
 * Se sirve desde el mismo origen que el worker, así que WebAuthn (passkeys)
 * funciona con el RP correcto en Chrome/Edge/Safari de Android, Windows, etc.
 * No contiene datos del usuario ni del device_code en el HTML: se lee de la
 * URL en el navegador.
 */

const HTML = `<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<meta name="robots" content="noindex, nofollow" />
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; img-src 'self' data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'" />
<title>Entrar en Klinario</title>
<style>
  :root { color-scheme: dark; }
  * { box-sizing: border-box; }
  body {
    margin: 0; min-height: 100vh; display: grid; place-items: center;
    background: #0b0e13; color: #e8eef7;
    font: 16px/1.45 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
    padding: 24px;
  }
  main { width: 100%; max-width: 420px; background: #121824; border: 1px solid #223049; border-radius: 16px; padding: 24px; }
  h1 { font-size: 1.35rem; margin: 0 0 4px; }
  .sub { color: #9fb0c8; margin: 0 0 20px; font-size: .92rem; }
  label { display: block; font-size: .9rem; color: #c7d4e6; margin: 14px 0 6px; }
  input { width: 100%; padding: 12px; border-radius: 10px; border: 1px solid #2c3b55; background: #0e1420; color: #e8eef7; font-size: 1rem; }
  input:focus-visible, button:focus-visible, a:focus-visible { outline: 3px solid #5aa9ff; outline-offset: 2px; }
  button {
    width: 100%; min-height: 48px; margin-top: 12px; border: 0; border-radius: 10px;
    background: #2f7cf6; color: #fff; font-size: 1rem; font-weight: 600; cursor: pointer;
  }
  button.secondary { background: transparent; border: 1px solid #2c3b55; color: #c7d4e6; }
  button:disabled { opacity: .55; cursor: progress; }
  .sep { display: flex; align-items: center; gap: 10px; color: #7f90a8; font-size: .82rem; margin: 18px 0 2px; }
  .sep::before, .sep::after { content: ""; height: 1px; background: #223049; flex: 1; }
  .msg { min-height: 22px; margin: 14px 0 0; color: #ffb4a8; font-size: .9rem; }
  .ok { min-height: 22px; margin: 14px 0 0; color: #7ee2a8; font-size: .95rem; font-weight: 600; }
  .hint { color: #9fb0c8; font-size: .82rem; margin-top: 10px; }
  [hidden] { display: none !important; }
</style>
</head>
<body>
<main>
  <h1>Entrar en Klinario</h1>
  <p class="sub">Completa el acceso y vuelve a la app. Esta ventana puede cerrarse al terminar.</p>

  <div id="invalido" hidden>
    <p class="msg">Este enlace no es válido. Vuelve a la app e inténtalo de nuevo.</p>
  </div>

  <section id="panel" hidden>
    <label for="email">Correo electrónico</label>
    <input id="email" type="email" autocomplete="email" inputmode="email" maxlength="254" />
    <button id="enviar" type="button">Enviar código</button>

    <div id="bloqueCodigo" hidden>
      <label for="codigo">Código de 6 dígitos</label>
      <input id="codigo" type="text" autocomplete="one-time-code" inputmode="numeric" maxlength="6" />
      <button id="entrar" type="button">Entrar con código</button>
    </div>

    <div id="bloquePasskey" hidden>
      <div class="sep">o con passkey</div>
      <button id="passkey" class="secondary" type="button">Usar una passkey</button>
    </div>

    <p id="msg" class="msg" role="status" aria-live="polite"></p>
    <p id="ok" class="ok" role="status" aria-live="polite" hidden></p>
    <p class="hint" id="hint">Los usuarios nuevos entran en el plan Esencial, gratis para siempre.</p>
  </section>
</main>
<script>
(function () {
  "use strict";

  var h = new URLSearchParams(location.search).get("h") || "";
  var panel = document.getElementById("panel");
  var invalido = document.getElementById("invalido");
  var email = document.getElementById("email");
  var codigo = document.getElementById("codigo");
  var bloqueCodigo = document.getElementById("bloqueCodigo");
  var bloquePasskey = document.getElementById("bloquePasskey");
  var msg = document.getElementById("msg");
  var ok = document.getElementById("ok");
  var hint = document.getElementById("hint");
  var botones = Array.prototype.slice.call(document.querySelectorAll("button"));

  if (!/^[A-Za-z0-9_-]{20,128}$/.test(h)) {
    invalido.hidden = false;
    return;
  }
  panel.hidden = false;

  function activo(v) {
    botones.forEach(function (b) { b.disabled = !v; });
  }
  function error(t) { msg.textContent = t; ok.hidden = true; }
  function exito(t) {
    msg.textContent = "";
    ok.textContent = t;
    ok.hidden = false;
    hint.textContent = "Ya puedes volver a la app.";
    email.disabled = true;
    codigo.disabled = true;
    activo(false);
  }
  function post(ruta, cuerpo, token) {
    var headers = { "content-type": "application/json" };
    if (token) headers.authorization = "Bearer " + token;
    return fetch(ruta, { method: "POST", headers: headers, body: JSON.stringify(cuerpo) })
      .then(function (r) { return r.json().then(function (b) { return { ok: r.ok, status: r.status, body: b }; }); });
  }
  function b64url(buf) {
    var bytes = new Uint8Array(buf);
    var bin = "";
    for (var i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin).replace(/\\+/g, "-").replace(/\\//g, "_").replace(/=+$/, "");
  }
  function deB64url(s) {
    var b = s.replace(/-/g, "+").replace(/_/g, "/");
    while (b.length % 4) b += "=";
    var bin = atob(b);
    var out = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out.buffer;
  }
  function aprobar(token) {
    return post("/api/auth/handoff/approve", { device_code: h }, token).then(function (r) {
      if (!r.ok) throw new Error("No se pudo autorizar el acceso.");
      exito("Acceso autorizado. Vuelve a la app.");
    });
  }

  document.getElementById("enviar").addEventListener("click", function () {
    var valor = email.value.trim();
    if (valor.indexOf("@") === -1 || valor.length > 254) {
      error("Escribe un correo válido.");
      email.focus();
      return;
    }
    activo(false);
    error("");
    post("/api/auth/otp/request", { email: valor }).then(function (r) {
      activo(true);
      if (!r.ok) { error((r.body.error && r.body.error.message) || "No se pudo enviar el código."); return; }
      bloqueCodigo.hidden = false;
      msg.textContent = "Código enviado. Revisa tu correo (y la carpeta de spam).";
      codigo.focus();
    }).catch(function () { activo(true); error("Sin conexión. Inténtalo de nuevo."); });
  });

  document.getElementById("entrar").addEventListener("click", function () {
    var valor = email.value.trim();
    var clave = codigo.value.trim();
    if (clave.length !== 6) { error("El código tiene 6 dígitos."); codigo.focus(); return; }
    activo(false);
    error("");
    post("/api/auth/otp/verify", { email: valor, code: clave }).then(function (r) {
      if (!r.ok || !r.body.data || !r.body.data.access_token) {
        activo(true);
        error("Código inválido o caducado.");
        return;
      }
      return aprobar(r.body.data.access_token).catch(function (e) { activo(true); error(e.message); });
    }).catch(function () { activo(true); error("Sin conexión. Inténtalo de nuevo."); });
  });

  document.getElementById("passkey").addEventListener("click", function () {
    if (!window.PublicKeyCredential || !navigator.credentials) {
      error("Este navegador no admite passkeys. Usa el código por email.");
      return;
    }
    activo(false);
    error("");
    post("/api/auth/passkey/login/options", {}).then(function (r) {
      if (!r.ok || !r.body.data) { activo(true); error("No se pudo iniciar la passkey."); return null; }
      var datos = r.body.data;
      var opciones = datos.options;
      opciones.challenge = deB64url(opciones.challenge);
      if (opciones.allowCredentials) {
        opciones.allowCredentials = opciones.allowCredentials.map(function (c) {
          c.id = deB64url(c.id);
          return c;
        });
      }
      return navigator.credentials.get({ publicKey: opciones }).then(function (cred) {
        var resp = cred.response;
        var payload = {
          id: cred.id,
          rawId: b64url(cred.rawId),
          type: cred.type,
          response: {
            clientDataJSON: b64url(resp.clientDataJSON),
            authenticatorData: b64url(resp.authenticatorData),
            signature: b64url(resp.signature),
            userHandle: resp.userHandle ? b64url(resp.userHandle) : null
          }
        };
        return post("/api/auth/passkey/login/verify", { challenge_id: datos.challenge_id, response: payload })
          .then(function (v) {
            if (!v.ok || !v.body.data || !v.body.data.access_token) throw new Error("Passkey no reconocida.");
            return aprobar(v.body.data.access_token);
          });
      });
    }).catch(function (e) {
      activo(true);
      error(e && e.message ? e.message : "No se pudo usar la passkey.");
    });
  });

  if (!window.PublicKeyCredential || !navigator.credentials) {
    bloquePasskey.hidden = true;
  } else {
    bloquePasskey.hidden = false;
  }
})();
</script>
</body>
</html>`;

export function loginPage(): Response {
  const headers = new Headers({
    'content-type': 'text/html; charset=utf-8',
    'cache-control': 'no-store',
    'x-frame-options': 'DENY',
    'referrer-policy': 'no-referrer',
    'x-content-type-options': 'nosniff',
    'permissions-policy': 'geolocation=(), camera=(), microphone=()',
    'content-security-policy':
      "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; img-src 'self' data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  });
  return new Response(HTML, { status: 200, headers });
}
