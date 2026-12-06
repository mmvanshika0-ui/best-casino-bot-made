import crypto from 'node:crypto';
import { chipsToUsd, COIN_CATALOG, config } from '../config.js';
import type { CasinoDatabase, DepositRecord } from '../db/database.js';

export interface HouseCoinBalance {
  coin: string;
  symbol: string;
  network: string;
  color: string;
  cryptoAmount: number;
  usdValueCents: number;
  priceUsd: number;
  status: 'online' | 'low' | 'empty';
}

export interface CreateInvoiceResult {
  invoiceId: string;
  coin: string;
  amountCents: number;
  cryptoAmount: string;
  address: string;
  invoiceUrl: string;
  sandbox: boolean;
}

export interface TransferResult {
  ok: boolean;
  txHash: string | null;
  error?: string;
}

const FALLBACK_PRICES_USD: Record<string, number> = {
  btc: 95000,
  eth: 3400,
  ltc: 115,
  trx: 0.25,
  doge: 0.38,
  bnb: 640,
  gram: 5.5,
  'usdt@trx': 1,
  'usdt@bnb': 1,
  'usdt@ton': 1,
};

const SANDBOX_BALANCES: Record<string, number> = {
  ltc: 42.5,
  'usdt@trx': 4850.0,
  'usdt@ton': 2150.0,
  'usdt@bnb': 1600.0,
  trx: 18500.0,
  doge: 12400.0,
  btc: 0.085,
  eth: 1.45,
};

export class ApironeService {
  private readonly baseUrl = 'https://apirone.com/api/v2';
  private priceCache: { fetchedAt: number; prices: Record<string, number> } | null = null;

  public getSupportedCoins(): string[] {
    return config.supportedCoins;
  }

  public isValidAddress(coin: string, address: string): boolean {
    const meta = COIN_CATALOG[coin];
    if (!meta) return false;
    return meta.addressRegex.test(address.trim());
  }

  public async getPricesUsd(): Promise<Record<string, number>> {
    const now = Date.now();
    if (this.priceCache && now - this.priceCache.fetchedAt < 60_000) {
      return this.priceCache.prices;
    }

    const prices: Record<string, number> = { ...FALLBACK_PRICES_USD };
    try {
      const ids = Array.from(new Set(Object.values(COIN_CATALOG).map((c) => c.coingeckoId))).join(',');
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 4500);
      const res = await fetch(`https://api.coingecko.com/api/v3/simple/price?ids=${encodeURIComponent(ids)}&vs_currencies=usd`, {
        signal: controller.signal,
      });
      clearTimeout(timeout);
      if (res.ok) {
        const json = (await res.json()) as Record<string, { usd?: number }>;
        for (const [code, meta] of Object.entries(COIN_CATALOG)) {
          const usd = json[meta.coingeckoId]?.usd;
          if (typeof usd === 'number' && usd > 0) {
            prices[code] = usd;
          }
        }
      }
    } catch {
      // Fall back to cached or default prices silently
    }

    this.priceCache = { fetchedAt: now, prices };
    return prices;
  }

  public toMinorUnits(coin: string, humanAmount: number): string {
    const decimals = COIN_CATALOG[coin]?.decimals ?? 8;
    // Use capped precision up to 8 significant decimals to avoid BigInt overflow in JS numbers
    const scale = Math.min(decimals, 8);
    const scaled = BigInt(Math.round(humanAmount * 10 ** scale));
    const extraZeros = decimals - scale;
    return (scaled * 10n ** BigInt(extraZeros)).toString();
  }

  public fromMinorUnits(coin: string, minorRaw: string | number): number {
    const decimals = COIN_CATALOG[coin]?.decimals ?? 8;
    const str = String(minorRaw || '0').replace(/\D/g, '') || '0';
    const val = Number(str);
    if (!Number.isFinite(val)) return 0;
    return val / 10 ** decimals;
  }

  public async createDepositInvoice(db: CasinoDatabase, userId: string, coin: string, amountCents: number): Promise<CreateInvoiceResult> {
    const meta = COIN_CATALOG[coin];
    if (!meta) {
      throw new Error(`Unsupported coin: ${coin}`);
    }

    const prices = await this.getPricesUsd();
    const price = prices[coin] ?? 1;
    const usdAmount = chipsToUsd(amountCents);
    const humanCrypto = usdAmount / price;
    const cryptoFormatted = humanCrypto.toFixed(Math.min(meta.decimals, 6));

    if (config.apironeSandbox || !config.apironeAccountId) {
      const invoiceId = `SBX-${crypto.randomBytes(5).toString('hex').toUpperCase()}`;
      const fakeAddress = this.mockAddressForCoin(coin, invoiceId);
      const invoiceUrl = `${config.publicWebhookBaseUrl}/sandbox/pay/${invoiceId}`;
      const now = Date.now();

      db.db
        .prepare(
          `INSERT INTO deposits (id, user_id, coin, amount_cents, crypto_amount, address, invoice_url, status, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?)`,
        )
        .run(invoiceId, userId, coin, amountCents, cryptoFormatted, fakeAddress, invoiceUrl, now, now);

      return {
        invoiceId,
        coin,
        amountCents,
        cryptoAmount: cryptoFormatted,
        address: fakeAddress,
        invoiceUrl,
        sandbox: true,
      };
    }

    // Live Apirone API v2 Account Invoice creation
    if (
      !config.publicWebhookBaseUrl.startsWith('https://') &&
      (config.publicWebhookBaseUrl.includes('localhost') || config.publicWebhookBaseUrl.includes('127.0.0.1'))
    ) {
      throw new Error(
        'Public webhook URL is not configured (currently localhost). In Railway, open Settings → Networking → Generate Domain (or set PUBLIC_WEBHOOK_BASE_URL to your https:// domain).',
      );
    }

    const minorAmount = this.toMinorUnits(coin, humanCrypto);
    const amountField = BigInt(minorAmount) <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(minorAmount) : minorAmount;
    const callbackUrl = `${config.publicWebhookBaseUrl}/webhooks/apirone?secret=${encodeURIComponent(config.apironeCallbackSecret)}`;

    const res = await fetch(`${this.baseUrl}/accounts/${encodeURIComponent(config.apironeAccountId)}/invoices`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        currency: coin,
        amount: amountField,
        lifetime: 3600,
        callback_url: callbackUrl,
        'user-data': {
          title: `HOKAS BET Deposit (${userId})`,
          merchant: 'HOKAS BET',
          url: '',
        },
      }),
    });

    if (!res.ok) {
      const errText = await res.text();
      throw new Error(`Apirone invoice error (${res.status}): ${errText.slice(0, 220)}`);
    }

    const data = (await res.json()) as {
      invoice?: string;
      id?: string;
      address?: string;
      'invoice-url'?: string;
      invoice_url?: string;
      amount?: number | string;
    };

    const invoiceId = data.invoice ?? data.id ?? '';
    if (!invoiceId) {
      throw new Error('Apirone returned an unexpected invoice response (missing invoice ID).');
    }
    const address = data.address ?? 'See payment link';
    const invoiceUrl = data['invoice-url'] ?? data.invoice_url ?? `https://apirone.com/invoice/${invoiceId}`;
    const now = Date.now();

    db.db
      .prepare(
        `INSERT INTO deposits (id, user_id, coin, amount_cents, crypto_amount, address, invoice_url, status, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?)`,
      )
      .run(invoiceId, userId, coin, amountCents, cryptoFormatted, address, invoiceUrl, now, now);

    return {
      invoiceId,
      coin,
      amountCents,
      cryptoAmount: cryptoFormatted,
      address,
      invoiceUrl,
      sandbox: false,
    };
  }

  public async getHouseBalances(db?: CasinoDatabase): Promise<{ coins: HouseCoinBalance[]; totalUsdCents: number; sandbox: boolean }> {
    const prices = await this.getPricesUsd();
    const rawBalances: Record<string, number> = {};

    if (config.apironeSandbox || !config.apironeAccountId) {
      for (const coin of this.getSupportedCoins()) {
        rawBalances[coin] = SANDBOX_BALANCES[coin] ?? 0;
      }
    } else {
      const baseBalanceUrl = `${this.baseUrl}/accounts/${encodeURIComponent(config.apironeAccountId)}/balance`;
      const parseItems = (items?: Array<{ currency: string; available?: string | number; total?: string | number }>) => {
        for (const item of items ?? []) {
          const amtMinor = item.available ?? item.total ?? 0;
          rawBalances[item.currency] = this.fromMinorUnits(item.currency, amtMinor);
        }
      };

      const res = await fetch(baseBalanceUrl);
      if (res.ok) {
        const data = (await res.json()) as {
          balance?: Array<{ currency: string; available?: string | number; total?: string | number }>;
        };
        parseItems(data.balance);
      } else {
        // Fallback: query each supported currency individually if account balance endpoint requires ?currency=
        const results = await Promise.all(
          this.getSupportedCoins().map(async (coin) => {
            const r = await fetch(`${baseBalanceUrl}?currency=${encodeURIComponent(coin)}`);
            if (!r.ok) {
              return { ok: false as const, status: r.status, text: await r.text(), coin };
            }
            const json = (await r.json()) as {
              balance?: Array<{ currency: string; available?: string | number; total?: string | number }>;
              available?: string | number;
              total?: string | number;
            };
            return { ok: true as const, json, coin };
          }),
        );

        const anyOk = results.some((r) => r.ok);
        if (!anyOk) {
          const firstErr = results.find((r) => !r.ok);
          const msg = firstErr && !firstErr.ok ? `${firstErr.status}: ${firstErr.text.slice(0, 180)}` : `status ${res.status}`;
          throw new Error(`Apirone balance API error (${msg})`);
        }

        for (const entry of results) {
          if (!entry.ok) continue;
          if (Array.isArray(entry.json.balance)) {
            parseItems(entry.json.balance);
          } else {
            const amtMinor = entry.json.available ?? entry.json.total ?? 0;
            rawBalances[entry.coin] = this.fromMinorUnits(entry.coin, amtMinor);
          }
        }
      }
    }

    let totalUsdCents = 0;
    const coins: HouseCoinBalance[] = this.getSupportedCoins().map((code) => {
      const meta = COIN_CATALOG[code];
      const override = db?.getHouseCoinOverride(code) ?? null;
      const bonus = db?.getHouseCoinBonus(code) ?? 0;
      const cryptoAmount = override !== null ? override + bonus : (rawBalances[code] ?? 0) + bonus;
      const priceUsd = prices[code] ?? 1;
      const usdValueCents = Math.round(cryptoAmount * priceUsd * 100);
      totalUsdCents += usdValueCents;
      const status: 'online' | 'low' | 'empty' = usdValueCents <= 100 ? 'empty' : usdValueCents < 50_00 ? 'low' : 'online';
      return {
        coin: code,
        symbol: meta.symbol,
        network: meta.network,
        color: meta.color,
        cryptoAmount,
        usdValueCents,
        priceUsd,
        status,
      };
    });

    return {
      coins,
      totalUsdCents,
      sandbox: config.apironeSandbox || !config.apironeAccountId,
    };
  }

  private async getAccessToken(): Promise<string | null> {
    if (!config.apironeAccountId || !config.apironeTransferKey) return null;
    try {
      const res = await fetch(`${this.baseUrl}/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          login: config.apironeAccountId,
          password: config.apironeTransferKey,
        }),
      });
      if (!res.ok) return null;
      const data = (await res.json()) as { 'access-token'?: string; access_token?: string; token?: string };
      return data['access-token'] ?? data.access_token ?? data.token ?? null;
    } catch {
      return null;
    }
  }

  public async sendWithdrawal(coin: string, address: string, amountCents: number, db?: CasinoDatabase): Promise<TransferResult> {
    const prices = await this.getPricesUsd();
    const price = prices[coin] ?? 1;
    const humanCrypto = chipsToUsd(amountCents) / price;

    if (config.apironeSandbox || !config.apironeAccountId || !config.apironeTransferKey) {
      const base = SANDBOX_BALANCES[coin] ?? 0;
      const override = db?.getHouseCoinOverride(coin) ?? null;
      const bonus = db?.getHouseCoinBonus(coin) ?? 0;
      const available = (override !== null ? override : base) + bonus;
      if (available < humanCrypto) {
        return { ok: false, txHash: null, error: 'Insufficient sandbox house liquidity for this coin.' };
      }
      if (db && override !== null) {
        db.setHouseCoinOverride(coin, Math.max(0, override - humanCrypto));
      } else if (db && bonus >= humanCrypto) {
        db.adjustHouseCoinBonus(coin, -humanCrypto);
      } else {
        SANDBOX_BALANCES[coin] = Math.max(0, Number((base - humanCrypto).toFixed(8)));
      }
      return {
        ok: true,
        txHash: `sandbox_tx_${crypto.randomBytes(10).toString('hex')}`,
      };
    }

    const minorAmount = this.toMinorUnits(coin, humanCrypto);
    const amountField = BigInt(minorAmount) <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(minorAmount) : minorAmount;
    const accessToken = await this.getAccessToken();
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (accessToken) {
      headers.Authorization = `Bearer ${accessToken}`;
    }

    const payload: Record<string, unknown> = {
      currency: coin,
      destinations: [
        {
          address: address.trim(),
          amount: amountField,
        },
      ],
    };
    if (!accessToken) {
      payload['transfer-key'] = config.apironeTransferKey;
    }

    const res = await fetch(`${this.baseUrl}/accounts/${encodeURIComponent(config.apironeAccountId)}/transfer`, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
    });

    if (!res.ok) {
      const errText = await res.text();
      return { ok: false, txHash: null, error: `Apirone transfer error (${res.status}): ${errText.slice(0, 180)}` };
    }

    const data = (await res.json()) as { txs?: string[]; txid?: string; id?: string };
    const txHash = data.txs?.[0] ?? data.txid ?? data.id ?? null;
    return { ok: true, txHash };
  }

  public async refreshInvoiceStatus(db: CasinoDatabase, invoiceId: string): Promise<DepositRecord | null> {
    const dep = db.db.prepare('SELECT * FROM deposits WHERE id = ?').get(invoiceId) as DepositRecord | undefined;
    if (!dep) return null;
    if (dep.credited || config.apironeSandbox || !config.apironeAccountId) return dep;

    try {
      const res = await fetch(
        `${this.baseUrl}/accounts/${encodeURIComponent(config.apironeAccountId)}/invoices/${encodeURIComponent(invoiceId)}?transfer-key=${encodeURIComponent(config.apironeTransferKey)}`,
      );
      if (!res.ok) return dep;
      const info = (await res.json()) as { status?: string; txs?: Array<{ txid?: string }> };
      const status = (info.status ?? dep.status).toLowerCase();
      if (status === 'paid' || status === 'completed' || status === 'overpaid') {
        const result = db.creditDepositAtomic(invoiceId, info.txs?.[0]?.txid ?? null, status);
        return result.deposit;
      }
      db.db.prepare('UPDATE deposits SET status = ?, updated_at = ? WHERE id = ?').run(status, Date.now(), invoiceId);
      return db.db.prepare('SELECT * FROM deposits WHERE id = ?').get(invoiceId) as unknown as DepositRecord;
    } catch {
      return dep;
    }
  }

  public creditSandboxBalance(coin: string, amountCents: number, priceUsd: number): void {
    SANDBOX_BALANCES[coin] = (SANDBOX_BALANCES[coin] ?? 0) + chipsToUsd(amountCents) / priceUsd;
  }

  private mockAddressForCoin(coin: string, seed: string): string {
    const tag = crypto.createHash('sha256').update(seed).digest('hex').slice(0, 28);
    if (coin === 'ltc') return `ltc1q${tag.slice(0, 38)}`;
    if (coin === 'btc') return `bc1q${tag.slice(0, 38)}`;
    if (coin === 'trx' || coin === 'usdt@trx') return `T${tag.slice(0, 33).toUpperCase()}`;
    if (coin === 'eth' || coin === 'bnb' || coin === 'usdt@bnb') return `0x${tag.padEnd(40, 'a').slice(0, 40)}`;
    if (coin === 'doge') return `D${tag.slice(0, 33)}`;
    return `UQ${tag.slice(0, 46)}`;
  }
}
