import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { config, formatChips, RANK_TIERS, type RankTier } from '../config.js';

export interface UserRecord {
  user_id: string;
  username: string;
  balance_cents: number;
  vault_cents: number;
  wagered_cents: number;
  won_cents: number;
  deposited_cents: number;
  withdrawn_cents: number;
  wager_req_cents: number;
  rakeback_cents: number;
  rakeback_micro: number;
  client_seed: string;
  server_seed: string;
  server_seed_hash: string;
  nonce: number;
  frozen: number;
  freeze_reason: string | null;
  self_excluded_until: number;
  last_daily_at: number;
  daily_streak: number;
  last_weekly_at: number;
  last_monthly_at: number;
  referred_by: string | null;
  referral_code: string;
  claimed_ranks: string;
  created_at: number;
}

export interface BetRecord {
  id: string;
  user_id: string;
  game: string;
  bet_cents: number;
  payout_cents: number;
  multiplier: number;
  outcome: 'win' | 'loss' | 'push';
  client_seed: string;
  server_seed: string;
  server_seed_hash: string;
  nonce: number;
  details_json: string | null;
  created_at: number;
}

export interface DepositRecord {
  id: string;
  user_id: string;
  coin: string;
  amount_cents: number;
  crypto_amount: string;
  address: string | null;
  invoice_url: string | null;
  status: string;
  tx_hash: string | null;
  credited: number;
  created_at: number;
  updated_at: number;
}

export interface WithdrawalRecord {
  id: string;
  user_id: string;
  coin: string;
  amount_cents: number;
  crypto_amount: string;
  address: string;
  status: 'pending_approval' | 'processing' | 'completed' | 'rejected' | 'failed';
  tx_hash: string | null;
  reviewed_by: string | null;
  note: string | null;
  created_at: number;
  updated_at: number;
}

function sha256(val: string): string {
  return crypto.createHash('sha256').update(val).digest('hex');
}

function randomHex(bytes = 16): string {
  return crypto.randomBytes(bytes).toString('hex');
}

export class CasinoDatabase {
  public readonly db: DatabaseSync;
  private readonly userLocks = new Map<string, Promise<void>>();
  private txDepth = 0;

  constructor(dbPath: string = config.dbPath) {
    if (dbPath !== ':memory:') {
      const dir = path.dirname(path.resolve(dbPath));
      fs.mkdirSync(dir, { recursive: true });
    }
    this.db = new DatabaseSync(dbPath);
    this.db.exec('PRAGMA journal_mode = TRUNCATE;');
    this.db.exec('PRAGMA synchronous = FULL;');
    this.db.exec('PRAGMA foreign_keys = ON;');
    this.initSchema();
  }

  private initSchema(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS users (
        user_id TEXT PRIMARY KEY,
        username TEXT NOT NULL DEFAULT 'Player',
        balance_cents INTEGER NOT NULL DEFAULT 0,
        vault_cents INTEGER NOT NULL DEFAULT 0,
        wagered_cents INTEGER NOT NULL DEFAULT 0,
        won_cents INTEGER NOT NULL DEFAULT 0,
        deposited_cents INTEGER NOT NULL DEFAULT 0,
        withdrawn_cents INTEGER NOT NULL DEFAULT 0,
        wager_req_cents INTEGER NOT NULL DEFAULT 0,
        rakeback_cents INTEGER NOT NULL DEFAULT 0,
        client_seed TEXT NOT NULL,
        server_seed TEXT NOT NULL,
        server_seed_hash TEXT NOT NULL,
        nonce INTEGER NOT NULL DEFAULT 0,
        frozen INTEGER NOT NULL DEFAULT 0,
        freeze_reason TEXT,
        self_excluded_until INTEGER NOT NULL DEFAULT 0,
        last_daily_at INTEGER NOT NULL DEFAULT 0,
        daily_streak INTEGER NOT NULL DEFAULT 0,
        last_weekly_at INTEGER NOT NULL DEFAULT 0,
        last_monthly_at INTEGER NOT NULL DEFAULT 0,
        referred_by TEXT,
        referral_code TEXT UNIQUE NOT NULL,
        claimed_ranks TEXT NOT NULL DEFAULT '[]',
        created_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS bets (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        game TEXT NOT NULL,
        bet_cents INTEGER NOT NULL,
        payout_cents INTEGER NOT NULL,
        multiplier REAL NOT NULL,
        outcome TEXT NOT NULL,
        client_seed TEXT NOT NULL,
        server_seed TEXT NOT NULL,
        server_seed_hash TEXT NOT NULL,
        nonce INTEGER NOT NULL,
        details_json TEXT,
        created_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_bets_user_created ON bets(user_id, created_at DESC);

      CREATE TABLE IF NOT EXISTS deposits (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        coin TEXT NOT NULL,
        amount_cents INTEGER NOT NULL,
        crypto_amount TEXT NOT NULL,
        address TEXT,
        invoice_url TEXT,
        status TEXT NOT NULL,
        tx_hash TEXT,
        credited INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_deposits_user ON deposits(user_id, created_at DESC);

      CREATE TABLE IF NOT EXISTS withdrawals (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        coin TEXT NOT NULL,
        amount_cents INTEGER NOT NULL,
        crypto_amount TEXT NOT NULL,
        address TEXT NOT NULL,
        status TEXT NOT NULL,
        tx_hash TEXT,
        reviewed_by TEXT,
        note TEXT,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_withdrawals_user ON withdrawals(user_id, created_at DESC);

      CREATE TABLE IF NOT EXISTS transactions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id TEXT NOT NULL,
        type TEXT NOT NULL,
        amount_cents INTEGER NOT NULL,
        description TEXT,
        created_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_tx_user ON transactions(user_id, created_at DESC);

      CREATE TABLE IF NOT EXISTS promo_codes (
        code TEXT PRIMARY KEY,
        amount_cents INTEGER NOT NULL,
        max_uses INTEGER NOT NULL,
        uses INTEGER NOT NULL DEFAULT 0,
        wager_mult INTEGER NOT NULL DEFAULT 1,
        created_by TEXT NOT NULL,
        created_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS promo_redemptions (
        code TEXT NOT NULL,
        user_id TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        PRIMARY KEY (code, user_id)
      );

      CREATE TABLE IF NOT EXISTS bot_settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS audit_logs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        actor_id TEXT NOT NULL,
        action TEXT NOT NULL,
        target_id TEXT,
        details TEXT,
        created_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS private_threads (
        thread_id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        guild_id TEXT NOT NULL,
        created_at INTEGER NOT NULL
      );
    `);

    try {
      this.db.exec('ALTER TABLE users ADD COLUMN rakeback_micro INTEGER NOT NULL DEFAULT 0');
    } catch {
      // Column already exists on existing DBs
    }
  }

  /**
   * Serializes state-mutating operations per user to prevent concurrent button race conditions.
   */
  public async withUserLock<T>(userId: string, fn: () => Promise<T>): Promise<T> {
    const prev = this.userLocks.get(userId) ?? Promise.resolve();
    let release!: () => void;
    const next = new Promise<void>((res) => {
      release = res;
    });
    const chained = prev.then(() => next);
    this.userLocks.set(userId, chained);

    await prev;
    try {
      return await fn();
    } finally {
      release();
      if (this.userLocks.get(userId) === chained) {
        this.userLocks.delete(userId);
      }
    }
  }

  public transaction<T>(fn: () => T): T {
    const depth = this.txDepth;
    const savepoint = `sp_${depth}`;
    if (depth === 0) {
      this.db.exec('BEGIN IMMEDIATE');
    } else {
      this.db.exec(`SAVEPOINT ${savepoint}`);
    }
    this.txDepth++;
    try {
      const result = fn();
      if (depth === 0) {
        this.db.exec('COMMIT');
      } else {
        this.db.exec(`RELEASE SAVEPOINT ${savepoint}`);
      }
      return result;
    } catch (err) {
      if (depth === 0) {
        this.db.exec('ROLLBACK');
      } else {
        this.db.exec(`ROLLBACK TO SAVEPOINT ${savepoint}`);
        this.db.exec(`RELEASE SAVEPOINT ${savepoint}`);
      }
      throw err;
    } finally {
      this.txDepth = Math.max(0, this.txDepth - 1);
    }
  }

  public userExists(userId: string): boolean {
    const row = this.db.prepare('SELECT 1 FROM users WHERE user_id = ?').get(userId);
    return Boolean(row);
  }

  public getUserBetsPaginated(
    userId: string,
    limit = 10,
    offset = 0,
  ): {
    total: number;
    wins: number;
    losses: number;
    totalWagered: number;
    totalWon: number;
    rows: BetRecord[];
  } {
    const agg = this.db
      .prepare(
        `SELECT COUNT(*) AS total,
                COALESCE(SUM(CASE WHEN outcome = 'win' THEN 1 ELSE 0 END), 0) AS wins,
                COALESCE(SUM(CASE WHEN outcome = 'loss' THEN 1 ELSE 0 END), 0) AS losses,
                COALESCE(SUM(bet_cents), 0) AS totalWagered,
                COALESCE(SUM(payout_cents), 0) AS totalWon
         FROM bets WHERE user_id = ?`,
      )
      .get(userId) as {
      total: number;
      wins: number;
      losses: number;
      totalWagered: number;
      totalWon: number;
    };

    const rows = this.db
      .prepare('SELECT * FROM bets WHERE user_id = ? ORDER BY created_at DESC LIMIT ? OFFSET ?')
      .all(userId, limit, offset) as unknown as BetRecord[];

    return {
      total: agg.total ?? 0,
      wins: agg.wins ?? 0,
      losses: agg.losses ?? 0,
      totalWagered: agg.totalWagered ?? 0,
      totalWon: agg.totalWon ?? 0,
      rows,
    };
  }

  public getOrCreateUser(userId: string, username = 'Player'): UserRecord {
    const existing = this.db.prepare('SELECT * FROM users WHERE user_id = ?').get(userId) as UserRecord | undefined;
    if (existing) {
      if (username && existing.username !== username && username !== 'Player') {
        this.db.prepare('UPDATE users SET username = ? WHERE user_id = ?').run(username, userId);
        existing.username = username;
      }
      return existing;
    }

    const serverSeed = randomHex(32);
    const serverSeedHash = sha256(serverSeed);
    const clientSeed = randomHex(12);
    const referralCode = `REF-${userId.slice(-4)}${randomHex(2).toUpperCase()}`;
    const now = Date.now();

    this.db
      .prepare(
        `INSERT INTO users (
          user_id, username, client_seed, server_seed, server_seed_hash, referral_code, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(userId, username, clientSeed, serverSeed, serverSeedHash, referralCode, now);

    return this.db.prepare('SELECT * FROM users WHERE user_id = ?').get(userId) as unknown as UserRecord;
  }

  public getSetting(key: string, fallback = ''): string {
    const row = this.db.prepare('SELECT value FROM bot_settings WHERE key = ?').get(key) as { value: string } | undefined;
    return row ? row.value : fallback;
  }

  public setSetting(key: string, value: string): void {
    this.db
      .prepare('INSERT INTO bot_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
      .run(key, value);
  }

  public isGameEnabled(game: string): boolean {
    return this.getSetting(`game_disabled:${game}`, '0') !== '1';
  }

  public areDepositsEnabled(): boolean {
    return this.getSetting('deposits_disabled', '0') !== '1';
  }

  public getRankRoleId(rankId: string): string {
    return this.getSetting(`rank_role:${rankId}`, config.rankRoleIds[rankId] ?? '');
  }

  public getHouseCoinOverride(coin: string): number | null {
    const raw = this.getSetting(`house_override:${coin}`, '');
    if (raw === '') return null;
    const n = Number(raw);
    return Number.isFinite(n) && n >= 0 ? n : null;
  }

  public setHouseCoinOverride(coin: string, cryptoAmount: number): void {
    this.setSetting(`house_override:${coin}`, String(Math.max(0, cryptoAmount)));
  }

  public getHouseCoinBonus(coin: string): number {
    const raw = this.getSetting(`house_bonus:${coin}`, '0');
    const n = Number(raw);
    return Number.isFinite(n) ? n : 0;
  }

  public adjustHouseCoinBonus(coin: string, deltaCrypto: number): number {
    const next = Math.max(0, this.getHouseCoinBonus(coin) + deltaCrypto);
    this.setSetting(`house_bonus:${coin}`, String(next));
    return next;
  }

  public clearHouseCoinAdjustment(coin: string): void {
    this.db.prepare('DELETE FROM bot_settings WHERE key IN (?, ?)').run(`house_override:${coin}`, `house_bonus:${coin}`);
  }

  public close(): void {
    try {
      this.db.exec('PRAGMA wal_checkpoint(TRUNCATE);');
    } catch {
      // ignore checkpoint errors during shutdown
    }
    this.db.close();
  }

  public logTransaction(userId: string, type: string, amountCents: number, description: string): void {
    this.db
      .prepare('INSERT INTO transactions (user_id, type, amount_cents, description, created_at) VALUES (?, ?, ?, ?, ?)')
      .run(userId, type, amountCents, description, Date.now());
  }

  public logAudit(actorId: string, action: string, targetId: string | null, details: string): void {
    this.db
      .prepare('INSERT INTO audit_logs (actor_id, action, target_id, details, created_at) VALUES (?, ?, ?, ?, ?)')
      .run(actorId, action, targetId, details, Date.now());
  }

  /**
   * Atomically deducts a wager, increments wagered/nonce/rakeback, and records playthrough progress.
   */
  public placeBetAtomic(userId: string, username: string, betCents: number): {
    user: UserRecord;
    clientSeed: string;
    serverSeed: string;
    serverSeedHash: string;
    nonce: number;
  } {
    return this.transaction(() => {
      const user = this.getOrCreateUser(userId, username);
      if (user.frozen) {
        throw new Error(`Account is frozen${user.freeze_reason ? `: ${user.freeze_reason}` : '.'}`);
      }
      if (user.self_excluded_until > Date.now()) {
        throw new Error(`You are self-excluded until <t:${Math.floor(user.self_excluded_until / 1000)}:R>.`);
      }
      if (user.balance_cents < betCents) {
        throw new Error('Insufficient chip balance for this bet.');
      }

      const rank = this.getCurrentRank(user.wagered_cents + betCents);
      const rakebackBps = Math.max(100, rank ? rank.rakebackBps : 100); // 1% minimum of every bet
      const totalMicro = (user.rakeback_micro ?? 0) + betCents * rakebackBps;
      const earnedRakeback = Math.floor(totalMicro / 10000);
      const nextMicro = totalMicro % 10000;
      const nextNonce = user.nonce + 1;
      const nextWagerReq = Math.max(0, user.wager_req_cents - betCents);

      this.db
        .prepare(
          `UPDATE users
           SET balance_cents = balance_cents - ?,
               wagered_cents = wagered_cents + ?,
               wager_req_cents = ?,
               rakeback_cents = rakeback_cents + ?,
               rakeback_micro = ?,
               nonce = ?
           WHERE user_id = ?`,
        )
        .run(betCents, betCents, nextWagerReq, earnedRakeback, nextMicro, nextNonce, userId);

      // Referral commission: 0.15% of wager to referrer
      if (user.referred_by) {
        const refBonus = Math.floor(betCents * 0.0015);
        if (refBonus > 0) {
          this.db.prepare('UPDATE users SET rakeback_cents = rakeback_cents + ? WHERE user_id = ?').run(refBonus, user.referred_by);
        }
      }

      const updated = this.getOrCreateUser(userId, username);
      return {
        user: updated,
        clientSeed: user.client_seed,
        serverSeed: user.server_seed,
        serverSeedHash: user.server_seed_hash,
        nonce: nextNonce,
      };
    });
  }

  /**
   * Credits bet payout and inserts an immutable bet history record.
   */
  public settleBetAtomic(params: {
    userId: string;
    game: string;
    betCents: number;
    payoutCents: number;
    multiplier: number;
    outcome: 'win' | 'loss' | 'push';
    clientSeed: string;
    serverSeed: string;
    serverSeedHash: string;
    nonce: number;
    details?: unknown;
  }): { betId: string; newBalanceCents: number; newlyEligibleRanks: RankTier[] } {
    return this.transaction(() => {
      const betId = `B-${randomHex(4).toUpperCase()}`;
      if (params.payoutCents > 0) {
        this.db
          .prepare('UPDATE users SET balance_cents = balance_cents + ?, won_cents = won_cents + ? WHERE user_id = ?')
          .run(params.payoutCents, params.payoutCents, params.userId);
      }

      this.db
        .prepare(
          `INSERT INTO bets (
            id, user_id, game, bet_cents, payout_cents, multiplier, outcome,
            client_seed, server_seed, server_seed_hash, nonce, details_json, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          betId,
          params.userId,
          params.game,
          params.betCents,
          params.payoutCents,
          params.multiplier,
          params.outcome,
          params.clientSeed,
          params.serverSeed,
          params.serverSeedHash,
          params.nonce,
          params.details ? JSON.stringify(params.details) : null,
          Date.now(),
        );

      const user = this.getOrCreateUser(params.userId);
      const newlyEligibleRanks = this.getUnclaimedEligibleRanks(user);
      return { betId, newBalanceCents: user.balance_cents, newlyEligibleRanks };
    });
  }

  /**
   * Adjusts balance safely inside a transaction (used for admin, tips, daily, refunds, etc.).
   */
  public adjustBalance(userId: string, deltaCents: number, type: string, description: string, username = 'Player'): number {
    return this.transaction(() => {
      const user = this.getOrCreateUser(userId, username);
      const nextBalance = user.balance_cents + deltaCents;
      if (nextBalance < 0) {
        throw new Error('Insufficient balance.');
      }
      this.db.prepare('UPDATE users SET balance_cents = ? WHERE user_id = ?').run(nextBalance, userId);
      this.logTransaction(userId, type, deltaCents, description);
      return nextBalance;
    });
  }

  public getClaimedRankIds(user: UserRecord): string[] {
    try {
      const parsed = JSON.parse(user.claimed_ranks);
      return Array.isArray(parsed) ? parsed.filter((x) => typeof x === 'string') : [];
    } catch {
      return [];
    }
  }

  public getCurrentRank(wageredCents: number): RankTier | null {
    let current: RankTier | null = null;
    for (const tier of RANK_TIERS) {
      if (wageredCents >= tier.wagerRequiredCents) {
        current = tier;
      }
    }
    return current;
  }

  public getNextRank(wageredCents: number): RankTier | null {
    for (const tier of RANK_TIERS) {
      if (wageredCents < tier.wagerRequiredCents) {
        return tier;
      }
    }
    return null;
  }

  public getUnclaimedEligibleRanks(user: UserRecord): RankTier[] {
    const claimed = new Set(this.getClaimedRankIds(user));
    return RANK_TIERS.filter((tier) => user.wagered_cents >= tier.wagerRequiredCents && !claimed.has(tier.id));
  }

  public claimRankAtomic(userId: string, rankId: string): { tier: RankTier; newBalanceCents: number } {
    const tier = RANK_TIERS.find((t) => t.id === rankId);
    if (!tier) throw new Error('Unknown rank tier.');

    return this.transaction(() => {
      const user = this.getOrCreateUser(userId);
      if (user.wagered_cents < tier.wagerRequiredCents) {
        throw new Error(`You need to wager ${formatChips(tier.wagerRequiredCents)} to unlock ${tier.name}.`);
      }
      const claimed = this.getClaimedRankIds(user);
      if (claimed.includes(tier.id)) {
        throw new Error(`You already claimed the ${tier.name} rank reward.`);
      }
      claimed.push(tier.id);
      const nextBalance = user.balance_cents + tier.bonusCents;
      this.db
        .prepare('UPDATE users SET claimed_ranks = ?, balance_cents = ? WHERE user_id = ?')
        .run(JSON.stringify(claimed), nextBalance, userId);
      this.logTransaction(userId, 'rank_bonus', tier.bonusCents, `Claimed ${tier.name} Rank Bonus`);
      return { tier, newBalanceCents: nextBalance };
    });
  }

  public rotateSeeds(userId: string, newClientSeed?: string): {
    oldServerSeed: string;
    newServerSeedHash: string;
    clientSeed: string;
  } {
    return this.transaction(() => {
      const user = this.getOrCreateUser(userId);
      const oldServerSeed = user.server_seed;
      const newServerSeed = randomHex(32);
      const newServerSeedHash = sha256(newServerSeed);
      const clientSeed = newClientSeed?.trim() ? newClientSeed.trim().slice(0, 48) : user.client_seed;

      this.db
        .prepare('UPDATE users SET server_seed = ?, server_seed_hash = ?, client_seed = ?, nonce = 0 WHERE user_id = ?')
        .run(newServerSeed, newServerSeedHash, clientSeed, userId);

      return { oldServerSeed, newServerSeedHash, clientSeed };
    });
  }

  public creditDepositAtomic(invoiceId: string, txHash: string | null, status = 'completed'): {
    creditedNow: boolean;
    deposit: DepositRecord;
    newBalanceCents: number;
  } {
    return this.transaction(() => {
      const dep = this.db.prepare('SELECT * FROM deposits WHERE id = ?').get(invoiceId) as DepositRecord | undefined;
      if (!dep) {
        throw new Error(`Deposit invoice ${invoiceId} not found.`);
      }
      if (dep.credited === 1) {
        const u = this.getOrCreateUser(dep.user_id);
        return { creditedNow: false, deposit: dep, newBalanceCents: u.balance_cents };
      }

      const now = Date.now();
      const user = this.getOrCreateUser(dep.user_id);
      const extraPlaythrough = Math.round(dep.amount_cents * config.playthroughMultiplier);
      const nextBalance = user.balance_cents + dep.amount_cents;

      this.db
        .prepare(
          `UPDATE users
           SET balance_cents = balance_cents + ?,
               deposited_cents = deposited_cents + ?,
               wager_req_cents = wager_req_cents + ?
           WHERE user_id = ?`,
        )
        .run(dep.amount_cents, dep.amount_cents, extraPlaythrough, dep.user_id);

      this.db
        .prepare('UPDATE deposits SET status = ?, tx_hash = COALESCE(?, tx_hash), credited = 1, updated_at = ? WHERE id = ?')
        .run(status, txHash, now, invoiceId);

      this.logTransaction(dep.user_id, 'deposit', dep.amount_cents, `Crypto Deposit (${dep.coin.toUpperCase()} • ${invoiceId})`);
      const updatedDep = this.db.prepare('SELECT * FROM deposits WHERE id = ?').get(invoiceId) as unknown as DepositRecord;
      return { creditedNow: true, deposit: updatedDep, newBalanceCents: nextBalance };
    });
  }

  public getUserDailyWithdrawTotalCents(userId: string): number {
    const since = Date.now() - 24 * 60 * 60 * 1000;
    const row = this.db
      .prepare(
        `SELECT COALESCE(SUM(amount_cents), 0) AS total
         FROM withdrawals
         WHERE user_id = ? AND created_at >= ? AND status IN ('pending_approval', 'processing', 'completed')`,
      )
      .get(userId, since) as { total: number };
    return row.total;
  }

  public getGlobalDailyWithdrawTotalCents(): number {
    const since = Date.now() - 24 * 60 * 60 * 1000;
    const row = this.db
      .prepare(
        `SELECT COALESCE(SUM(amount_cents), 0) AS total
         FROM withdrawals
         WHERE created_at >= ? AND status IN ('pending_approval', 'processing', 'completed')`,
      )
      .get(since) as { total: number };
    return row.total;
  }

  public getTopWagerersSince(
    sinceMs: number,
    limit = 10,
  ): Array<{ user_id: string; username: string; wagered_cents: number }> {
    return this.db
      .prepare(
        `SELECT b.user_id AS user_id,
                COALESCE(NULLIF(u.username, ''), b.user_id) AS username,
                COALESCE(SUM(b.bet_cents), 0) AS wagered_cents
         FROM bets b
         LEFT JOIN users u ON u.user_id = b.user_id
         WHERE b.created_at >= ?
         GROUP BY b.user_id
         ORDER BY wagered_cents DESC
         LIMIT ?`,
      )
      .all(sinceMs, limit) as Array<{ user_id: string; username: string; wagered_cents: number }>;
  }

  public registerPrivateThread(threadId: string, ownerId: string, guildId: string): void {
    this.db
      .prepare(
        `INSERT INTO private_threads (thread_id, owner_id, guild_id, created_at)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(thread_id) DO UPDATE SET owner_id = excluded.owner_id`,
      )
      .run(threadId, ownerId, guildId, Date.now());
  }

  public getPrivateThreadOwner(threadId: string): string | null {
    const row = this.db.prepare('SELECT owner_id FROM private_threads WHERE thread_id = ?').get(threadId) as
      | { owner_id: string }
      | undefined;
    return row ? row.owner_id : null;
  }

  public getLatestPrivateThreadForUser(ownerId: string, guildId: string): string | null {
    const row = this.db
      .prepare('SELECT thread_id FROM private_threads WHERE owner_id = ? AND guild_id = ? ORDER BY created_at DESC LIMIT 1')
      .get(ownerId, guildId) as { thread_id: string } | undefined;
    return row ? row.thread_id : null;
  }

  public deletePrivateThreadRecord(threadId: string): void {
    this.db.prepare('DELETE FROM private_threads WHERE thread_id = ?').run(threadId);
  }

  public exportBackupSnapshot(): Record<string, unknown> {
    return {
      exportedAt: new Date().toISOString(),
      users: this.db.prepare('SELECT * FROM users').all(),
      betsCount: (this.db.prepare('SELECT COUNT(*) AS cnt FROM bets').get() as { cnt: number }).cnt,
      bets: this.db.prepare('SELECT * FROM bets ORDER BY created_at DESC LIMIT 5000').all(),
      deposits: this.db.prepare('SELECT * FROM deposits ORDER BY created_at DESC LIMIT 1000').all(),
      withdrawals: this.db.prepare('SELECT * FROM withdrawals ORDER BY created_at DESC LIMIT 1000').all(),
      bot_settings: this.db.prepare('SELECT * FROM bot_settings').all(),
    };
  }
}
