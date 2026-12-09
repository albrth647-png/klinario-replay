import { atlosWebhook } from './atlos-webhook.ts';
import { deviceAuth, logoutAuth, refreshAuth, requireUser } from './auth.ts';
import { createCheckout } from './checkout.ts';
import {
  otpRequest,
  otpVerify,
  passkeyLoginOptions,
  passkeyLoginVerify,
  passkeyRegisterOptions,
  passkeyRegisterVerify,
  passkeyRecoveryVerify,
} from './passkeys.ts';
import { getEntitlement } from './entitlement.ts';
import { handoffApprove, handoffPoll, handoffStart } from './handoff.ts';
import { loginPage } from './login-page.ts';
import { runScheduled } from './cron.ts';
import type { Env } from './env.ts';
import { cors, fail, json } from './http.ts';

type PlanRow = {
  id: string;
  dias: number;
  centavos: number;
};

const SERVICE = 'klinario-saas';
const VERSION = '0.5.0';

const RUTAS_CONOCIDAS = new Set([
  '/api/health',
  '/api/plans',
  '/api/auth/device',
  '/api/auth/refresh',
  '/api/auth/logout',
  '/api/auth/passkey/register/options',
  '/api/auth/passkey/register/verify',
  '/api/auth/passkey/login/options',
  '/api/auth/passkey/login/verify',
  '/api/auth/passkey/recovery/verify',
  '/api/auth/otp/request',
  '/api/auth/otp/verify',
  '/api/auth/me',
  '/api/auth/handoff/start',
  '/api/auth/handoff/approve',
  '/api/auth/handoff/poll',
  '/api/entitlement',
  '/api/checkout',
  '/webhook/atlos',
]);

function health(request: Request, env: Env): Response {
  return json(
    {
      ok: true,
      service: SERVICE,
      version: VERSION,
      environment: env.ENVIRONMENT,
    },
    200,
    cors(request, env),
  );
}

function assetlinks(request: Request, env: Env): Response {
  const fingerprint = env.ANDROID_SHA256_FINGERPRINT;
  if (fingerprint === undefined || fingerprint === '') {
    return fail(request, env, 404, 'not_configured', 'Android fingerprint not configured');
  }
  const body = JSON.stringify([
    {
      relation: ['delegate_permission/common.get_login_creds'],
      target: {
        namespace: 'android_app',
        package_name: 'com.albrth.klinario',
        sha256_cert_fingerprints: [fingerprint],
      },
    },
    {
      relation: ['delegate_permission/common.handle_all_urls'],
      target: {
        namespace: 'android_app',
        package_name: 'com.albrth.klinario',
        sha256_cert_fingerprints: [fingerprint],
      },
    },
  ]);
  return new Response(body, {
    status: 200,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'public, max-age=3600',
      ...cors(request, env),
    },
  });
}

async function plans(request: Request, env: Env): Promise<Response> {
  const { results } = await env.DB.prepare(
    'SELECT id, dias, centavos FROM plans ORDER BY dias ASC',
  ).all<PlanRow>();
  return json({ data: results }, 200, cors(request, env));
}

export default {
  async fetch(request, env): Promise<Response> {
    try {
      const url = new URL(request.url);

      if (request.method === 'OPTIONS') {
        return new Response(null, { status: 204, headers: cors(request, env) });
      }

      if (url.pathname === '/api/health') {
        if (request.method !== 'GET') {
          return fail(request, env, 405, 'method_not_allowed', 'Method not allowed');
        }
        return health(request, env);
      }

      if (url.pathname === '/api/plans') {
        if (request.method !== 'GET') {
          return fail(request, env, 405, 'method_not_allowed', 'Method not allowed');
        }
        return plans(request, env);
      }

      if (url.pathname === '/api/auth/device') {
        if (request.method !== 'POST') {
          return fail(request, env, 405, 'method_not_allowed', 'Method not allowed');
        }
        return deviceAuth(request, env);
      }

      if (url.pathname === '/api/auth/refresh') {
        if (request.method !== 'POST') {
          return fail(request, env, 405, 'method_not_allowed', 'Method not allowed');
        }
        return refreshAuth(request, env);
      }

      if (url.pathname === '/api/auth/logout') {
        if (request.method !== 'POST') {
          return fail(request, env, 405, 'method_not_allowed', 'Method not allowed');
        }
        return logoutAuth(request, env);
      }

      if (url.pathname === '/api/auth/passkey/register/options') {
        if (request.method !== 'POST') {
          return fail(request, env, 405, 'method_not_allowed', 'Method not allowed');
        }
        return passkeyRegisterOptions(request, env);
      }

      if (url.pathname === '/api/auth/passkey/register/verify') {
        if (request.method !== 'POST') {
          return fail(request, env, 405, 'method_not_allowed', 'Method not allowed');
        }
        return passkeyRegisterVerify(request, env);
      }

      if (url.pathname === '/api/auth/passkey/login/options') {
        if (request.method !== 'POST') {
          return fail(request, env, 405, 'method_not_allowed', 'Method not allowed');
        }
        return passkeyLoginOptions(request, env);
      }

      if (url.pathname === '/api/auth/passkey/login/verify') {
        if (request.method !== 'POST') {
          return fail(request, env, 405, 'method_not_allowed', 'Method not allowed');
        }
        return passkeyLoginVerify(request, env);
      }

      if (url.pathname === '/api/auth/passkey/recovery/verify') {
        if (request.method !== 'POST') {
          return fail(request, env, 405, 'method_not_allowed', 'Method not allowed');
        }
        return passkeyRecoveryVerify(request, env);
      }

      if (url.pathname === '/login' || url.pathname === '/login/') {
        if (request.method !== 'GET') {
          return fail(request, env, 405, 'method_not_allowed', 'Method not allowed');
        }
        return loginPage();
      }

      if (url.pathname === '/api/auth/handoff/start') {
        if (request.method !== 'POST') {
          return fail(request, env, 405, 'method_not_allowed', 'Method not allowed');
        }
        return handoffStart(request, env);
      }

      if (url.pathname === '/api/auth/handoff/approve') {
        if (request.method !== 'POST') {
          return fail(request, env, 405, 'method_not_allowed', 'Method not allowed');
        }
        return handoffApprove(request, env);
      }

      if (url.pathname === '/api/auth/handoff/poll') {
        if (request.method !== 'POST') {
          return fail(request, env, 405, 'method_not_allowed', 'Method not allowed');
        }
        return handoffPoll(request, env);
      }

      if (url.pathname === '/api/auth/otp/request') {
        if (request.method !== 'POST') {
          return fail(request, env, 405, 'method_not_allowed', 'Method not allowed');
        }
        return otpRequest(request, env);
      }

      if (url.pathname === '/api/auth/otp/verify') {
        if (request.method !== 'POST') {
          return fail(request, env, 405, 'method_not_allowed', 'Method not allowed');
        }
        return otpVerify(request, env);
      }

      if (url.pathname === '/api/auth/me') {
        if (request.method !== 'GET') {
          return fail(request, env, 405, 'method_not_allowed', 'Method not allowed');
        }

        const auth = await requireUser(request, env);
        if (auth instanceof Response) return auth;

        const row = await env.DB.prepare(
          'SELECT id, email, created_at, trial_ends_at FROM users WHERE id = ?',
        )
          .bind(auth.userId)
          .first<{
            id: string;
            email: string | null;
            created_at: number;
            trial_ends_at: number | null;
          }>();
        if (row === null) {
          return fail(request, env, 404, 'not_found', 'User not found');
        }

        return json(
          {
            data: {
              user_id: row.id,
              email: row.email,
              created_at: row.created_at,
              trial_ends_at: row.trial_ends_at,
            },
          },
          200,
          cors(request, env),
        );
      }

      if (url.pathname === '/api/entitlement') {
        if (request.method !== 'GET') {
          return fail(request, env, 405, 'method_not_allowed', 'Method not allowed');
        }

        const auth = await requireUser(request, env);
        if (auth instanceof Response) return auth;
        return getEntitlement(request, env, auth);
      }

      if (url.pathname === '/api/checkout') {
        if (request.method !== 'POST') {
          return fail(request, env, 405, 'method_not_allowed', 'Method not allowed');
        }

        const auth = await requireUser(request, env);
        if (auth instanceof Response) return auth;
        return createCheckout(request, env, auth);
      }

      if (url.pathname === '/webhook/atlos') {
        if (request.method !== 'POST') {
          return fail(request, env, 405, 'method_not_allowed', 'Method not allowed');
        }
        return atlosWebhook(request, env);
      }

      if (url.pathname === '/.well-known/assetlinks.json') {
        if (request.method !== 'GET') {
          return fail(request, env, 405, 'method_not_allowed', 'Method not allowed');
        }
        return assetlinks(request, env);
      }

      if (RUTAS_CONOCIDAS.has(url.pathname)) {
        return fail(request, env, 405, 'method_not_allowed', 'Method not allowed');
      }

      return fail(request, env, 404, 'not_found', 'Not found');
    } catch (cause) {
      console.error('unhandled_error', cause);
      return fail(request, env, 500, 'internal_error', 'Internal error');
    }
  },
  async scheduled(_controller, env): Promise<void> {
    await runScheduled(env);
  },
} satisfies ExportedHandler<Env>;
