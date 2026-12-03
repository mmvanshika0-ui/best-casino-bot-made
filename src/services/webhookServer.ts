import crypto from 'node:crypto';
import http from 'node:http';
import { config, formatMoney } from '../config.js';
import type { CasinoDatabase } from '../db/database.js';
import type { ApironeService } from './apirone.js';

export type DepositCreditedHook = (userId: string, amountCents: number, coin: string, invoiceId: string) => Promise<void> | void;

export function startWebhookServer(
  db: CasinoDatabase,
  apirone: ApironeService,
  onDepositCredited?: DepositCreditedHook,
): http.Server {
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`);

    if (req.method === 'GET' && url.pathname === '/health') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true, sandbox: config.apironeSandbox }));
      return;
    }

    // Optional sandbox checkout page for local testing
    if (req.method === 'GET' && url.pathname.startsWith('/sandbox/pay/')) {
      const invoiceId = url.pathname.split('/').pop() ?? '';
      const dep = db.db.prepare('SELECT * FROM deposits WHERE id = ?').get(invoiceId) as
        | { id: string; coin: string; amount_cents: number; crypto_amount: string; status: string }
        | undefined;
      if (!dep) {
        res.writeHead(404, { 'Content-Type': 'text/plain' });
        res.end('Invoice not found');
        return;
      }
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(`<!doctype html><html><body style="font-family:sans-serif;background:#0b1120;color:#e2e8f0;padding:32px">
        <h2>Sandbox Apirone Checkout</h2>
        <p>Invoice: <b>${dep.id}</b></p>
        <p>Amount: <b>${formatMoney(dep.amount_cents)}</b> (${dep.crypto_amount} ${dep.coin.toUpperCase()})</p>
        <p>Status: <b>${dep.status}</b></p>
        <p>Use <code>/admin credit-invoice ${dep.id}</code> in Discord to simulate confirmation.</p>
      </body></html>`);
      return;
    }

    if (req.method === 'POST' && url.pathname === '/webhooks/apirone') {
      const secret = url.searchParams.get('secret') ?? req.headers['x-callback-secret'];
      if (secret !== config.apironeCallbackSecret) {
        res.writeHead(403, { 'Content-Type': 'text/plain' });
        res.end('Forbidden');
        return;
      }

      const chunks: Buffer[] = [];
      let size = 0;
      for await (const chunk of req) {
        const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
        size += buf.length;
        if (size > 1_048_576) {
          res.writeHead(413, { 'Content-Type': 'text/plain' });
          res.end('Payload too large');
          return;
        }
        chunks.push(buf);
      }

      try {
        const payload = JSON.parse(Buffer.concat(chunks).toString('utf8')) as {
          invoice?: string;
          status?: string;
          currency?: string;
          txid?: string;
          input_transaction_hash?: string;
          txs?: Array<{ txid?: string }>;
        };

        const invoiceId = payload.invoice;
        const status = (payload.status ?? '').toLowerCase();

        if (!invoiceId) {
          res.writeHead(400, { 'Content-Type': 'text/plain' });
          res.end('Missing invoice');
          return;
        }

        if (status === 'paid' || status === 'completed' || status === 'overpaid') {
          const txHash =
            payload.txid ??
            payload.input_transaction_hash ??
            payload.txs?.[0]?.txid ??
            `apirone_${crypto.randomBytes(6).toString('hex')}`;
          const { creditedNow, deposit } = db.creditDepositAtomic(invoiceId, txHash, status);
          if (creditedNow) {
            const prices = await apirone.getPricesUsd();
            if (config.apironeSandbox) {
              apirone.creditSandboxBalance(deposit.coin, deposit.amount_cents, prices[deposit.coin] ?? 1);
            }
            if (onDepositCredited) {
              await onDepositCredited(deposit.user_id, deposit.amount_cents, deposit.coin, deposit.id);
            }
          }
        } else if (status === 'expired' || status === 'partpaid') {
          db.db
            .prepare('UPDATE deposits SET status = ?, updated_at = ? WHERE id = ? AND credited = 0')
            .run(status, Date.now(), invoiceId);
        }

        // Apirone expects exact "*ok*" response to stop retrying callbacks
        res.writeHead(200, { 'Content-Type': 'text/plain' });
        res.end('*ok*');
      } catch (err) {
        console.error('[Webhook] Failed processing Apirone callback:', err);
        res.writeHead(400, { 'Content-Type': 'text/plain' });
        res.end('Bad Request');
      }
      return;
    }

    res.writeHead(404, { 'Content-Type': 'text/plain' });
    res.end('Not found');
  });

  server.listen(config.webhookPort, config.webhookHost, () => {
    console.log(`[Webhook] Listening on http://${config.webhookHost}:${config.webhookPort}`);
  });

  return server;
}
