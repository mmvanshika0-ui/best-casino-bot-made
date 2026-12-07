import assert from 'node:assert/strict';
import test from 'node:test';
import { allCommands } from '../commandRegistry.js';
import { config, formatChips, parseUsdToChips, RANK_TIERS, usdToChips } from '../config.js';
import { CasinoDatabase } from '../db/database.js';
import {
  getDividerLinePng,
  renderBalanceCardAnimatedGif,
  renderBalanceCardImage,
  renderBlackjackAnimatedDealGif,
  renderBlackjackTableImage,
  renderCoinflipChooseImage,
  renderCoinflipImage,
  renderCrashAnimatedGif,
  renderCrashGraphImage,
  renderDepositQrCardImage,
  renderDiceSliderImage,
  renderHiloImage,
  renderHouseBalanceImage,
  renderKenoAnimatedGif,
  renderKenoBoardImage,
  renderLeaderboardImage,
  renderLimboImage,
  renderMinesBoardImage,
  renderPlinkoBoardImage,
  renderProfileCardImage,
  renderRankProgressImage,
  renderRouletteResultImage,
  renderRouletteTablePadImage,
  renderRouletteWheelAnimatedGif,
  renderSlotsAnimatedGif,
  renderSlotsMachineImage,
  renderTipCardImage,
  renderTowersImage,
} from '../graphics/casinoCards.js';
import { COMMAND_ALIASES } from '../prefixAdapter.js';
import { ApironeService } from '../services/apirone.js';
import { deriveFloat, fairShuffle } from '../services/fairness.js';

function assertValidPng(buf: Buffer, label: string): void {
  assert.ok(Buffer.isBuffer(buf), `${label}: expected Buffer`);
  assert.ok(buf.length > 5000, `${label}: PNG too small (${buf.length} bytes)`);
  assert.equal(buf[0], 0x89, `${label}: invalid PNG magic byte 0`);
  assert.equal(buf[1], 0x50, `${label}: invalid PNG magic byte 1`);
  assert.equal(buf[2], 0x4e, `${label}: invalid PNG magic byte 2`);
  assert.equal(buf[3], 0x47, `${label}: invalid PNG magic byte 3`);
}

test('Provably fair engine is deterministic and uniform', () => {
  const f1 = deriveFloat('server-seed-1', 'client-seed-1', 42, 0);
  const f2 = deriveFloat('server-seed-1', 'client-seed-1', 42, 0);
  const f3 = deriveFloat('server-seed-1', 'client-seed-1', 43, 0);
  assert.equal(f1, f2);
  assert.notEqual(f1, f3);
  assert.ok(f1 >= 0 && f1 < 1);

  const deck = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
  const s1 = fairShuffle(deck, 'seed', 'client', 1);
  const s2 = fairShuffle(deck, 'seed', 'client', 1);
  assert.deepEqual(s1, s2);
  assert.equal(s1.length, deck.length);
});

test('Chip exchange rate ($0.01 = 2 Chips) and economy limits', () => {
  assert.equal(parseUsdToChips(0.01), 2);
  assert.equal(usdToChips(1), 200);
  assert.equal(usdToChips(2), 400);
  assert.equal(formatChips(200), '200 Chips');
  assert.equal(config.minDepositCents, 200); // $1.00 = 200 Chips
  assert.equal(config.minWithdrawCents, 400); // $2.00 = 400 Chips
  assert.equal(config.playthroughMultiplier, 10); // $1 deposit -> $10 wager (2,000 Chips)
});

test('Database atomic bets, rank progression, leaderboard, and idempotent deposits', async () => {
  const db = new CasinoDatabase(':memory:');
  const userId = '100000000000000001';
  assert.equal(db.userExists(userId), false);

  db.adjustBalance(userId, 40_000, 'admin_give', 'Seed balance', 'Tester');
  assert.equal(db.userExists(userId), true);
  const placed = db.placeBetAtomic(userId, 'Tester', 20_000);
  assert.equal(placed.user.balance_cents, 20_000);
  assert.equal(placed.user.wagered_cents, 20_000);

  const settled = db.settleBetAtomic({
    userId,
    game: 'coinflip',
    betCents: 20_000,
    payoutCents: 39_200,
    multiplier: 1.96,
    outcome: 'win',
    clientSeed: placed.clientSeed,
    serverSeed: placed.serverSeed,
    serverSeedHash: placed.serverSeedHash,
    nonce: placed.nonce,
  });

  // Wagered 20,000 Chips ($100) -> Bronze tier unlocked and claimable
  // Check 1% rakeback accrual (including small-bet micro accumulator)
  assert.equal(placed.user.rakeback_cents, 200);
  const smallBetUser = '100000000000000099';
  db.adjustBalance(smallBetUser, 1_000, 'admin_give', 'Rakeback small bet seed');
  for (let i = 0; i < 10; i++) {
    db.placeBetAtomic(smallBetUser, 'SmallTester', 10);
  }
  assert.equal(db.getOrCreateUser(smallBetUser).rakeback_cents, 1);

  // Private thread DB registration & lookup
  db.registerPrivateThread('thread_999', smallBetUser, 'guild_1');
  assert.equal(db.getPrivateThreadOwner('thread_999'), smallBetUser);
  assert.equal(db.getLatestPrivateThreadForUser(smallBetUser, 'guild_1'), 'thread_999');
  db.deletePrivateThreadRecord('thread_999');
  assert.equal(db.getPrivateThreadOwner('thread_999'), null);

  assert.equal(settled.newBalanceCents, 59_200);
  assert.equal(settled.newlyEligibleRanks.length, 1);
  assert.equal(settled.newlyEligibleRanks[0].id, 'bronze');

  const claimed = db.claimRankAtomic(userId, 'bronze');
  assert.equal(claimed.tier.id, 'bronze');
  assert.equal(claimed.newBalanceCents, 59_200 + RANK_TIERS[0].bonusCents);

  assert.throws(() => db.claimRankAtomic(userId, 'bronze'), /already claimed/i);

  // Top wagerers query works
  const top = db.getTopWagerersSince(Date.now() - 60_000, 10);
  assert.equal(top.length, 1);
  assert.equal(top[0].user_id, userId);
  assert.equal(top[0].wagered_cents, 20_000);

  // Bet history pagination & timeframe wager sum (weekly/monthly 5%)
  const hist = db.getUserBetsPaginated(userId, 10, 0);
  assert.equal(hist.total, 1);
  assert.equal(hist.wins, 1);
  assert.equal(hist.rows[0].game, 'coinflip');
  const recentWager = db.getUserWageredSince(userId, Date.now() - 7 * 24 * 60 * 60 * 1000);
  assert.equal(recentWager, 20_000);
  assert.equal(Math.floor(recentWager * 0.05), 1_000);

  // Export & restore snapshot test (proves user balances survive container recreation)
  const snap = db.exportBackupSnapshot();
  const db2 = new CasinoDatabase(':memory:');
  const restored = db2.importBackupSnapshot(snap);
  assert.ok(restored.usersRestored >= 2);
  assert.equal(db2.getOrCreateUser(userId).balance_cents, 59_200 + RANK_TIERS[0].bonusCents);

  // Privacy setting & Guild security persistence
  db2.setUserPrivacy(userId, true, 'Tester');
  assert.equal(db2.getOrCreateUser(userId).is_private, 1);
  db2.setUserPrivacy(userId, false, 'Tester');
  assert.equal(db2.getOrCreateUser(userId).is_private, 0);
  db2.setGuildSecurityEnabled('guild_sec_1', 'antiscam', true);
  db2.setGuildSecurityEnabled('guild_sec_1', 'nolinks', true);
  db2.setGuildSecurityEnabled('guild_sec_1', 'antiraid', true);
  assert.equal(db2.isGuildSecurityEnabled('guild_sec_1', 'antiscam'), true);
  assert.equal(db2.isGuildSecurityEnabled('guild_sec_1', 'nolinks'), true);
  assert.equal(db2.isGuildSecurityEnabled('guild_sec_1', 'antiraid'), true);
  db2.close();

  // Idempotent deposit credit test: $1.00 = 200 Chips, 10x playthrough = 2,000 Chips
  const apirone = new ApironeService();
  const inv = await apirone.createDepositInvoice(db, userId, 'ltc', usdToChips(1));
  const firstCredit = db.creditDepositAtomic(inv.invoiceId, 'tx_abc123', 'completed');
  assert.equal(firstCredit.creditedNow, true);
  assert.equal(firstCredit.newBalanceCents, 59_200 + RANK_TIERS[0].bonusCents + 200);
  const userAfterDep = db.getOrCreateUser(userId);
  assert.equal(userAfterDep.wager_req_cents, 2_000);
  const dupCredit = db.creditDepositAtomic(inv.invoiceId, 'tx_abc123', 'completed');
  assert.equal(dupCredit.creditedNow, false);

  // Nested transaction (used by .tip, .daily, .vault, .withdraw) works cleanly via savepoints
  const recipientId = '100000000000000002';
  const beforeSender = db.getOrCreateUser(userId).balance_cents;
  db.transaction(() => {
    db.adjustBalance(userId, -25, 'tip_out', 'Tip test');
    db.adjustBalance(recipientId, 25, 'tip_in', 'Tip test', 'Recipient');
  });
  assert.equal(db.getOrCreateUser(userId).balance_cents, beforeSender - 25);
  assert.equal(db.getOrCreateUser(recipientId).balance_cents, 25);

  // Admin housebal override & bonus persistence
  db.setHouseCoinOverride('ltc', 12.5);
  db.adjustHouseCoinBonus('ltc', 2.5);
  const houseWithAdj = await apirone.getHouseBalances(db);
  const ltcRow = houseWithAdj.coins.find((c) => c.coin === 'ltc');
  assert.equal(ltcRow?.cryptoAmount, 15);
  db.clearHouseCoinAdjustment('ltc');
});

test('Apirone sandbox address validation and withdrawals', async () => {
  const apirone = new ApironeService();
  assert.equal(apirone.isValidAddress('ltc', 'ltc1qw508d6qejxtdg4y5r3zarvary0c5xw7kgmn4n9'), true);
  assert.equal(apirone.isValidAddress('ltc', 'invalid_addr'), false);
  assert.equal(apirone.isValidAddress('usdt@trx', 'T9yD14Nj9j7xAB4dbGeiX9h8unkKHxuWwb'), true);

  const house = await apirone.getHouseBalances();
  assert.ok(house.coins.length > 0);
  assert.ok(house.totalUsdCents > 0);

  const wd = await apirone.sendWithdrawal('ltc', 'ltc1qw508d6qejxtdg4y5r3zarvary0c5xw7kgmn4n9', 10_00);
  assert.equal(wd.ok, true);
  assert.ok(wd.txHash);
});

test('All SVG-to-PNG casino and housebal image generators produce valid PNGs', async () => {
  const apirone = new ApironeService();
  const house = await apirone.getHouseBalances();

  assertValidPng(renderHouseBalanceImage(house.coins, house.totalUsdCents, true), 'housebal');
  assertValidPng(
    renderRankProgressImage({
      username: 'HighRoller<Test>',
      wageredCents: 350_00,
      currentRank: RANK_TIERS[0],
      nextRank: RANK_TIERS[1],
      unclaimedRanks: [RANK_TIERS[0]],
    }),
    'rank',
  );
  assertValidPng(
    renderProfileCardImage({
      username: 'HighRoller',
      balanceCents: 1250_00,
      vaultCents: 500_00,
      wageredCents: 4200_00,
      wonCents: 4650_00,
      rakebackCents: 14_50,
      rankName: 'Gold',
      rankColor: '#FBBF24',
    }),
    'profile',
  );
  assertValidPng(
    renderBlackjackTableImage({
      playerCards: [
        { rank: 'A', suit: 'S' },
        { rank: 'K', suit: 'H' },
      ],
      dealerCards: [
        { rank: '10', suit: 'D' },
        { rank: '7', suit: 'C', hidden: true },
      ],
      playerValue: 21,
      dealerValue: '10 + ?',
      betCents: 50_00,
      payoutCents: 125_00,
      statusText: 'BLACKJACK!',
      statusColor: '#22C55E',
    }),
    'blackjack',
  );
  assertValidPng(
    renderMinesBoardImage({
      revealed: [0, 6, 12],
      mines: [3, 8, 19],
      boomIndex: null,
      minesCount: 3,
      betCents: 20_00,
      multiplier: 1.48,
      payoutCents: 29_60,
      finished: false,
    }),
    'mines',
  );
  assertValidPng(
    renderCrashGraphImage({ currentMultiplier: 3.45, crashPoint: 5.12, betCents: 25_00, payoutCents: 86_25, state: 'cashed' }),
    'crash',
  );
  assertValidPng(
    renderSlotsMachineImage({
      grid: [
        ['777', '777', '777'],
        ['DIA', 'CRN', 'BEL'],
        ['CHR', 'STR', 'CHR'],
      ],
      betCents: 10_00,
      payoutCents: 150_00,
      multiplier: 15,
      winLines: [0],
    }),
    'slots',
  );
  assertValidPng(renderDiceSliderImage({ roll: 41.23, target: 50, direction: 'under', betCents: 10_00, payoutCents: 19_60, multiplier: 1.96, won: true }), 'dice');
  assertValidPng(renderCoinflipChooseImage(15_00), 'coinflip_choose');
  assertValidPng(renderCoinflipImage({ choice: 'heads', result: 'heads', betCents: 15_00, payoutCents: 29_40, won: true }), 'coinflip_heads');
  assertValidPng(renderCoinflipImage({ choice: 'heads', result: 'tails', betCents: 15_00, payoutCents: 0, won: false }), 'coinflip_tails');
  assertValidPng(renderRouletteResultImage({ number: 17, color: 'black', choice: 'black', betCents: 20_00, payoutCents: 40_00, won: true }), 'roulette');
  assertValidPng(
    renderPlinkoBoardImage({
      rows: 8,
      risk: 'medium',
      pathDirs: [0, 1, 1, 0, 1, 0, 1, 1],
      multipliers: [13, 3, 1.3, 0.7, 0.4, 0.7, 1.3, 3, 13],
      bucketIndex: 5,
      betCents: 10_00,
      payoutCents: 7_00,
    }),
    'plinko',
  );
  assertValidPng(renderLimboImage({ target: 2.5, rolled: 4.18, betCents: 10_00, payoutCents: 25_00, won: true }), 'limbo');
  assertValidPng(renderKenoBoardImage({ picks: [3, 7, 14], drawn: [], betCents: 10_00, payoutCents: 0, multiplier: 0 }), 'keno_select');
  assertValidPng(renderKenoBoardImage({ picks: [3, 7, 14, 18], drawn: [2, 7, 11, 14, 15, 17, 19, 20], betCents: 10_00, payoutCents: 12_00, multiplier: 1.2 }), 'keno_result');
  assertValidPng(
    renderTowersImage({
      floors: 8,
      cols: 3,
      bombsPerFloor: [0, 2, 1, 0, 2, 1, 0, 1],
      picks: [1, 0],
      currentFloor: 2,
      busted: false,
      finished: false,
      betCents: 10_00,
      multiplier: 2.18,
      payoutCents: 21_80,
    }),
    'towers',
  );
  assertValidPng(
    renderHiloImage({
      currentCard: { rank: 'Q', suit: 'H' },
      previousCard: { rank: '5', suit: 'S' },
      streak: 2,
      multiplier: 1.92,
      betCents: 10_00,
      payoutCents: 19_20,
      status: 'active',
    }),
    'hilo',
  );

  // Verify animated GIF generators produce valid GIF89a headers
  const slotsGif = renderSlotsAnimatedGif({
    grid: [
      ['777', '777', '777'],
      ['DIA', 'CRN', 'BEL'],
      ['CHR', 'STR', 'CHR'],
    ],
    betCents: 10_00,
    payoutCents: 150_00,
    multiplier: 15,
    winLines: [0],
  });
  assert.ok(slotsGif.length > 10_000, `slotsGif too small (${slotsGif.length})`);
  assert.equal(slotsGif.subarray(0, 6).toString('ascii'), 'GIF89a');

  assertValidPng(renderBalanceCardImage({ username: 'xrowdevs', balanceCents: 20_000 }), 'balance');
  const balGif = renderBalanceCardAnimatedGif({ username: 'xrowdevs', balanceCents: 20_000 });
  assert.ok(balGif.length > 5_000, `balGif too small (${balGif.length})`);
  assert.equal(balGif.subarray(0, 6).toString('ascii'), 'GIF89a');

  assertValidPng(
    renderLeaderboardImage({
      period: 'daily',
      dateLabel: 'December 6, 2026',
      rows: [
        { userId: '1516852234011545688', username: 'v0lksverrat', wageredCents: 45_540 },
        { userId: '1486979156574208001', username: 'real_jodtaitan', wageredCents: 13_664 },
        { userId: '1523649972598341682', username: 'king_giant', wageredCents: 9_715 },
      ],
    }),
    'leaderboard',
  );

  assertValidPng(
    renderKenoBoardImage({ picks: [3, 7, 14], drawn: [], betCents: 10, payoutCents: 0, multiplier: 0 }),
    'keno_picker',
  );
  const kenoGif = renderKenoAnimatedGif({
    picks: [4, 12],
    drawn: [3, 4, 6, 9, 10, 12, 14, 18],
    betCents: 10,
    payoutCents: 55,
    multiplier: 5.5,
  });
  assert.ok(kenoGif.length > 10_000, `kenoGif too small (${kenoGif.length})`);
  assert.equal(kenoGif.subarray(0, 6).toString('ascii'), 'GIF89a');

  assertValidPng(
    renderTipCardImage({
      senderName: 'verifiedyapper',
      recipientName: 'gunsaddicted',
      amountCents: 20,
    }),
    'tip_card',
  );
  assertValidPng(
    await renderDepositQrCardImage({
      coinCode: 'ltc',
      coinSymbol: 'LTC',
      coinNetwork: 'Litecoin',
      coinColor: '#345D9D',
      cryptoAmount: '0.008695',
      amountChips: 200,
      invoiceId: 'SBX-DEADBEEF01',
      address: 'ltc1qw508d6qejxtdg4y5r3zarvary0c5xw7kgmn4n9',
    }),
    'deposit_qr_card',
  );
  const divPng = getDividerLinePng();
  assert.equal(divPng[0], 0x89);
  assertValidPng(renderRouletteTablePadImage({ betCents: 25_00, selectedChoice: 'red' }), 'roulette_pad');

  const rouletteGif = renderRouletteWheelAnimatedGif({
    number: 17,
    color: 'black',
    choice: 'blue',
    betCents: 25_00,
    payoutCents: 50_00,
    won: true,
  });
  assert.ok(rouletteGif.length > 10_000, `rouletteGif too small (${rouletteGif.length})`);
  assert.equal(rouletteGif.subarray(0, 6).toString('ascii'), 'GIF89a');

  const bjGif = renderBlackjackAnimatedDealGif({
    playerCards: [
      { rank: 'A', suit: 'S' },
      { rank: 'K', suit: 'H' },
    ],
    dealerCards: [
      { rank: '10', suit: 'D' },
      { rank: '7', suit: 'C', hidden: true },
    ],
    playerValue: 21,
    dealerValue: '10 + ?',
    betCents: 50_00,
    payoutCents: 100_00,
    statusText: 'YOUR TURN',
    statusColor: '#A855F7',
  });
  assert.ok(bjGif.length > 10_000, `bjGif too small (${bjGif.length})`);
  assert.equal(bjGif.subarray(0, 6).toString('ascii'), 'GIF89a');

  const crashGif = renderCrashAnimatedGif({
    finalMultiplier: 3.45,
    crashPoint: 3.45,
    betCents: 25_00,
    payoutCents: 0,
    state: 'crashed',
  });
  assert.ok(crashGif.length > 10_000, `crashGif too small (${crashGif.length})`);
  assert.equal(crashGif.subarray(0, 6).toString('ascii'), 'GIF89a');
});

test('Slash command registry and prefix aliases are valid', () => {
  const names = new Set<string>();
  for (const cmd of allCommands) {
    const json = cmd.data.toJSON();
    assert.ok(json.name.length > 0);
    assert.equal(names.has(json.name), false, `Duplicate command: ${json.name}`);
    names.add(json.name);
  }
  for (const [alias, target] of Object.entries(COMMAND_ALIASES)) {
    assert.ok(names.has(target), `Prefix alias .${alias} points to unknown command ${target}`);
  }
  assert.equal(COMMAND_ALIASES.tower, 'towers');
  assert.equal(COMMAND_ALIASES.thread, undefined);
  assert.ok(names.has('thread'));
  assert.ok(names.has('privacy'));
  assert.ok(names.has('spam'));
  assert.ok(names.has('link'));
  assert.ok(names.has('bot'));
  assert.ok(names.size >= 34, `Expected >= 34 commands, got ${names.size}`);
});
