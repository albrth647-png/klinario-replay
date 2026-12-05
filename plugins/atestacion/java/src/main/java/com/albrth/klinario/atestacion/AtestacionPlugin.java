package com.albrth.klinario.atestacion;

import android.os.Build;
import android.provider.Settings;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.security.KeyPairGenerator;
import java.security.KeyStore;
import java.security.PrivateKey;
import java.security.Signature;
import java.security.cert.Certificate;
import java.security.spec.ECGenParameterSpec;

/**
 * Identidad del equipo respaldada por hardware.
 *
 * Tres cosas, y ninguna se puede simular desde JavaScript:
 *
 * - `attest`: genera una clave EC P-256 dentro del Keystore (StrongBox si el
 *   equipo lo tiene, TEE si no) con el `challenge` del servidor metido en la
 *   atestación. Devuelve la cadena de certificados X.509; la hoja lleva la
 *   extensión 1.3.6.1.4.1.11129.2.1.17 con la descripción de la clave.
 * - `sign`: firma bytes con esa misma clave. La privada no sale del hardware.
 * - `dispositivo`: SSAID y datos del aparato, como señal débil de correlación.
 *
 * La cadena **no se valida aquí**. Google lo desaconseja expresamente: quien
 * valida decide si confía, y eso es el verificador del panel (`tools/verificador`).
 * Este plugin solo produce la prueba.
 *
 * Todo viaja en base64 estándar sin saltos de línea.
 */
@CapacitorPlugin(name = "Atestacion")
public class AtestacionPlugin extends Plugin {

    /** Alias fijo: una sola identidad por instalación y una atestación por challenge. */
    private static final String ALIAS = "klinario.identidad";
    private static final String KEYSTORE = "AndroidKeyStore";
    private static final String CURVA = "secp256r1";

    /**
     * Genera una clave nueva con el challenge dentro y devuelve su cadena.
     *
     * El alias se borra antes de generar: el `attestationChallenge` se fija al
     * crear la clave y no se puede cambiar después, así que reutilizar la clave
     * de una atestación anterior devolvería una prueba con el nonce viejo.
     */
    @PluginMethod
    public void attest(PluginCall call) {
        String challengeB64 = call.getString("challenge");
        if (challengeB64 == null || challengeB64.isEmpty()) {
            call.reject("Falta el challenge");
            return;
        }

        byte[] challenge;
        try {
            challenge = Base64.decode(challengeB64, Base64.DEFAULT);
        } catch (IllegalArgumentException e) {
            call.reject("El challenge no está en base64");
            return;
        }
        if (challenge.length < 16) {
            call.reject("El challenge es demasiado corto: hacen falta 16 bytes o más");
            return;
        }

        String alias = call.getString("alias", ALIAS);

        try {
            KeyStore ks = KeyStore.getInstance(KEYSTORE);
            ks.load(null);
            if (ks.containsAlias(alias)) {
                ks.deleteEntry(alias);
            }

            boolean strongbox = false;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                try {
                    generar(alias, challenge, true);
                    strongbox = true;
                } catch (Exception sinStrongBox) {
                    // StrongBoxUnavailableException y compañía: el equipo no lo
                    // tiene o está ocupado. Se reintenta en el TEE del SoC.
                    if (ks.containsAlias(alias)) {
                        ks.deleteEntry(alias);
                    }
                    generar(alias, challenge, false);
                }
            } else {
                generar(alias, challenge, false);
            }

            Certificate[] cadena = ks.getCertificateChain(alias);
            if (cadena == null || cadena.length == 0) {
                call.reject("El Keystore no devolvió la cadena de certificados");
                return;
            }

            JSArray certificados = new JSArray();
            for (Certificate c : cadena) {
                certificados.put(Base64.encodeToString(c.getEncoded(), Base64.NO_WRAP));
            }

            JSObject salida = new JSObject();
            salida.put("alias", alias);
            salida.put("cadena", certificados);
            salida.put("nivel", strongbox ? "strongbox" : "tee");
            call.resolve(salida);
        } catch (Exception e) {
            call.reject("No se pudo atestiguar: " + e.getMessage());
        }
    }

    /**
     * Firma los bytes con la clave atestada.
     *
     * Android devuelve la firma en DER; se convierte a `r||s` de 64 bytes
     * (`ieee-p1363`) porque es el formato que ya usa el proyecto para P-256.
     */
    @PluginMethod
    public void sign(PluginCall call) {
        String datosB64 = call.getString("datos");
        if (datosB64 == null) {
            call.reject("Faltan los datos a firmar");
            return;
        }

        byte[] datos;
        try {
            datos = Base64.decode(datosB64, Base64.DEFAULT);
        } catch (IllegalArgumentException e) {
            call.reject("Los datos no están en base64");
            return;
        }

        String alias = call.getString("alias", ALIAS);

        try {
            KeyStore ks = KeyStore.getInstance(KEYSTORE);
            ks.load(null);
            if (!ks.containsAlias(alias)) {
                call.reject("No hay clave atestada todavía: llama antes a attest()");
                return;
            }

            PrivateKey privada = (PrivateKey) ks.getKey(alias, null);
            Signature firma = Signature.getInstance("SHA256withECDSA");
            firma.initSign(privada);
            firma.update(datos);
            byte[] der = firma.sign();

            JSObject salida = new JSObject();
            salida.put("alias", alias);
            salida.put("firma", Base64.encodeToString(aDerP1363(der), Base64.NO_WRAP));
            call.resolve(salida);
        } catch (Exception e) {
            call.reject("No se pudo firmar: " + e.getMessage());
        }
    }

    /**
     * SSAID y datos del aparato.
     *
     * El SSAID no necesita permisos y sobrevive a la reinstalación, pero cambia
     * con un restablecimiento de fábrica o si rota la clave de firma de la app.
     * Es una señal débil: sirve para correlacionar, nunca para identificar.
     */
    @PluginMethod
    public void dispositivo(PluginCall call) {
        String ssaid = "";
        try {
            ssaid = Settings.Secure.getString(
                getContext().getContentResolver(),
                Settings.Secure.ANDROID_ID
            );
        } catch (Exception ignorado) {
            // Algunos equipos sin Play Services devuelven null. Se queda vacío.
        }

        JSObject salida = new JSObject();
        salida.put("ssaid", ssaid == null ? "" : ssaid);
        salida.put("sdk", Build.VERSION.SDK_INT);
        salida.put("fabricante", Build.MANUFACTURER);
        salida.put("modelo", Build.MODEL);
        call.resolve(salida);
    }

    private void generar(String alias, byte[] challenge, boolean strongbox) throws Exception {
        KeyPairGenerator generador = KeyPairGenerator.getInstance(
            KeyProperties.KEY_ALGORITHM_EC,
            KEYSTORE
        );
        KeyGenParameterSpec.Builder especificacion = new KeyGenParameterSpec.Builder(
            alias,
            KeyProperties.PURPOSE_SIGN | KeyProperties.PURPOSE_VERIFY
        )
            .setAlgorithmParameterSpec(new ECGenParameterSpec(CURVA))
            .setDigests(KeyProperties.DIGEST_SHA256)
            .setAttestationChallenge(challenge);

        if (strongbox) {
            especificacion.setIsStrongBoxBacked(true);
        }

        generador.initialize(especificacion.build());
        generador.generateKeyPair();
    }

    /**
     * Convierte `SEQUENCE { INTEGER r, INTEGER s }` (DER) en `r||s` de 64 bytes.
     * Ambos enteros pueden venir con un 0x00 delante o con menos de 32 bytes.
     */
    private static byte[] aDerP1363(byte[] der) {
        byte[] salida = new byte[64];
        int pos = 0;

        if (der.length < 2 || der[pos++] != 0x30) {
            throw new IllegalArgumentException("La firma no es un SEQUENCE DER");
        }
        int longitud = der[pos++] & 0xff;
        if ((longitud & 0x80) != 0) {
            int bytes = longitud & 0x7f;
            longitud = 0;
            for (int i = 0; i < bytes; i++) {
                longitud = (longitud << 8) | (der[pos++] & 0xff);
            }
        }

        int[] destinos = { 0, 32 };
        for (int i = 0; i < 2; i++) {
            if (der[pos++] != 0x02) {
                throw new IllegalArgumentException("La firma no lleva dos INTEGER");
            }
            int largo = der[pos++] & 0xff;
            while (largo > 0 && der[pos] == 0x00) {
                pos++;
                largo--;
            }
            if (largo > 32) {
                throw new IllegalArgumentException("Entero de la firma demasiado largo");
            }
            System.arraycopy(der, pos, salida, destinos[i] + (32 - largo), largo);
            pos += largo;
        }

        return salida;
    }
}
