import assert from 'node:assert/strict';
import test from 'node:test';
import { allCommands } from '../commandRegistry.js';
import { RANK_TIERS } from '../config.js';
import { CasinoDatabase } from '../db/database.js';
import {
  renderBalanceCardImage,
  renderBlackjackAnimatedDealGif,
  renderBlackjackTableImage,
  renderCoinflipImage,
  renderCrashAnimatedGif,
  renderCrashGraphImage,
  renderDiceSliderImage,
  renderHiloImage,
  renderHouseBalanceImage,
  renderKenoBoardImage,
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

test('Database atomic bets, rank progression, and idempotent deposits', async () => {
  const db = new CasinoDatabase(':memory:');
  const userId = '100000000000000001';

  db.adjustBalance(userId, 200_00, 'admin_give', 'Seed balance', 'Tester');
  const placed = db.placeBetAtomic(userId, 'Tester', 100_00);
  assert.equal(placed.user.balance_cents, 100_00);
  assert.equal(placed.user.wagered_cents, 100_00);

  const settled = db.settleBetAtomic({
    userId,
    game: 'coinflip',
    betCents: 100_00,
    payoutCents: 196_00,
    multiplier: 1.96,
    outcome: 'win',
    clientSeed: placed.clientSeed,
    serverSeed: placed.serverSeed,
    serverSeedHash: placed.serverSeedHash,
    nonce: placed.nonce,
  });

  // Wagered $100 -> Bronze tier unlocked and claimable
  assert.equal(settled.newBalanceCents, 296_00);
  assert.equal(settled.newlyEligibleRanks.length, 1);
  assert.equal(settled.newlyEligibleRanks[0].id, 'bronze');

  const claimed = db.claimRankAtomic(userId, 'bronze');
  assert.equal(claimed.tier.id, 'bronze');
  assert.equal(claimed.newBalanceCents, 296_00 + RANK_TIERS[0].bonusCents);

  assert.throws(() => db.claimRankAtomic(userId, 'bronze'), /already claimed/i);

  // Idempotent deposit credit test
  const apirone = new ApironeService();
  const inv = await apirone.createDepositInvoice(db, userId, 'ltc', 25_00);
  const firstCredit = db.creditDepositAtomic(inv.invoiceId, 'tx_abc123', 'completed');
  assert.equal(firstCredit.creditedNow, true);
  const dupCredit = db.creditDepositAtomic(inv.invoiceId, 'tx_abc123', 'completed');
  assert.equal(dupCredit.creditedNow, false);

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
  assertValidPng(renderKenoBoardImage({ picks: [3, 7, 14, 22, 35], drawn: [2, 7, 14, 19, 25, 29, 31, 35, 38, 40], betCents: 10_00, payoutCents: 40_00, multiplier: 4 }), 'keno');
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

  assertValidPng(renderBalanceCardImage({ username: 'xrowdevs', balanceCents: 100_00 }), 'balance');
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
  assert.ok(names.size >= 30, `Expected >= 30 commands, got ${names.size}`);
});
