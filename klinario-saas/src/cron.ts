import type { Env } from './env.ts';
import { nowSeconds } from './http.ts';

const DEFAULT_API_BASE = 'https://api.atlos.io/gateway/rest/';

type AtlosTransaction = {
  OrderId?: string;
  TransactionId?: string;
  Status?: number;
  TimeSent?: string;
};

export async function runScheduled(env: Env): Promise<void> {
  const now = nowSeconds();

  // 1. Expirar entitlements vencidos.
  try {
    await env.DB.prepare(
      `UPDATE entitlements
         SET status = 'expired', updated_at = ?
       WHERE status IN ('active', 'trial')
         AND expires_at IS NOT NULL
         AND expires_at < ?`,
    )
      .bind(now, now)
      .run();
  } catch (cause) {
    console.error('cron_expire_entitlements', cause);
  }

  // 2. Reconciliar con ATLOS (Transaction/List) si hay credenciales.
  if (env.ATLOS_MERCHANT_ID !== undefined && env.ATLOS_API_SECRET !== undefined) {
    try {
      const since = new Date((now - 24 * 60 * 60) * 1000).toISOString();
      const response = await fetch(
        new URL('Transaction/List', env.ATLOS_API_BASE ?? DEFAULT_API_BASE),
        {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            ApiSecret: env.ATLOS_API_SECRET,
          },
          body: JSON.stringify({
            MerchantId: env.ATLOS_MERCHANT_ID,
            TimeStart: since,
          }),
        },
      );
      if (response.ok) {
        const data: unknown = await response.json();
        const txs: AtlosTransaction[] = Array.isArray(data)
          ? (data as AtlosTransaction[])
          : Array.isArray((data as { Transactions?: unknown })?.Transactions)
            ? ((data as { Transactions: AtlosTransaction[] }).Transactions)
            : [];
        for (const tx of txs) {
          if (tx.Status !== 100 || typeof tx.OrderId !== 'string') continue;
          const transactionId = typeof tx.TransactionId === 'string' ? tx.TransactionId : null;
          const paidAt = tx.TimeSent !== undefined ? Math.floor(new Date(tx.TimeSent).getTime() / 1000) : now;
          // Marcar orden como pagada (idempotente por atlos_order_id).
          const order = await env.DB.prepare(
            `SELECT id, user_id, plan_id, amount_centavos, status
               FROM orders WHERE atlos_order_id = ?`,
          )
            .bind(tx.OrderId)
            .first<{ id: string; user_id: string; plan_id: string; amount_centavos: number; status: string }>();
          if (order === null || order.status === 'paid') continue;

          const plan = await env.DB.prepare('SELECT dias FROM plans WHERE id = ?')
            .bind(order.plan_id)
            .first<{ dias: number }>();
          if (plan === null) {
            console.error('cron_plan_missing', order.plan_id);
            continue;
          }

          if (transactionId !== null) {
            await env.DB.prepare(
              'INSERT OR IGNORE INTO postbacks (transaction_id, order_id, received_at, payload_hash) VALUES (?, ?, ?, ?)',
            )
              .bind(transactionId, order.id, now, 'reconcile')
              .run();
          }

          await env.DB.prepare(
            `UPDATE orders
                SET status = 'paid',
                    atlos_transaction_id = COALESCE(atlos_transaction_id, ?),
                    paid_at = ?
              WHERE id = ?`,
          )
            .bind(transactionId, paidAt, order.id)
            .run();

          if (order.user_id !== null) {
            // Extender igual que el webhook: se suma desde el vencimiento
            // vigente, nunca se regala una perpetua.
            const actual = await env.DB.prepare(
              'SELECT status, expires_at FROM entitlements WHERE user_id = ?',
            )
              .bind(order.user_id)
              .first<{ status: string; expires_at: number | null }>();
            const base =
              actual !== null &&
              (actual.status === 'active' || actual.status === 'trial') &&
              actual.expires_at !== null &&
              actual.expires_at > now
                ? actual.expires_at
                : now;
            const expiresAt = base + plan.dias * 86_400;

            await env.DB.prepare(
              `INSERT INTO entitlements (user_id, plan_id, status, starts_at, expires_at, updated_at)
               VALUES (?, ?, 'active', ?, ?, ?)
               ON CONFLICT(user_id) DO UPDATE SET
                 plan_id = excluded.plan_id,
                 status = 'active',
                 starts_at = excluded.starts_at,
                 expires_at = excluded.expires_at,
                 updated_at = excluded.updated_at`,
            )
              .bind(order.user_id, order.plan_id, base, expiresAt, now)
              .run();
          }
        }
      } else {
        console.error('cron_atlos_list_status', response.status);
      }
    } catch (cause) {
      console.error('cron_atlos_reconcile', cause);
    }
  }

  // 3. Vesting de referidos: pendiente -> disponible a los 30 días.
  // (No hay tabla de balances aún; se registra evento cuando se implemente.)
}
