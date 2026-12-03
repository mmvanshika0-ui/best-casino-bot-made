import { EmbedBuilder, SlashCommandBuilder } from 'discord.js';
import { formatMoney } from '../config.js';
import type { BetRecord } from '../db/database.js';
import { deriveFloat } from '../services/fairness.js';
import type { CommandModule } from '../types.js';

export const helpCommand: CommandModule = {
  data: new SlashCommandBuilder().setName('help').setDescription('View all casino games, crypto, rank & economy commands'),
  async execute(interaction) {
    const embed = new EmbedBuilder()
      .setColor(0x38bdf8)
      .setTitle('Casino Bot Command Guide (Use / or .)')
      .setDescription(
        'Every command works with **both `/command` and `.command`** (e.g. `.bal`, `.hb`, `.dep ltc 10`, `.wd ltc 10 <addr>`, `.cf 5 h`, `.slots 5`, `.crash 5`, `.bj 5`, `.mines 5 3`).',
      )
      .addFields(
        {
          name: 'Crypto & Wallet (Apirone)',
          value:
            '`/balance` `/profile` `/housebal` `/deposit` `/deposit-status` `/withdraw` `/vault` `/tip` `/convert` `/transactions` `/withdrawals` `/wager-req`',
        },
        {
          name: 'VIP Rank & Rewards',
          value: '`/rank` (Progress bar + Claim Role) `/daily` `/weekly` `/monthly` `/rakeback` `/promo` `/referral` `/rain` `/leaderboard`',
        },
        {
          name: 'Casino Games (With High-Res Visuals)',
          value:
            '`/coinflip` `/dice` `/blackjack` `/mines` `/crash` `/slots` `/roulette` `/hilo` `/plinko` `/limbo` `/keno` `/towers` `/rps` `/duel` `/jackpot`',
        },
        {
          name: 'Fairness & Safety',
          value: '`/fairness` `/verify` `/self-exclude`',
        },
      );
    await interaction.reply({ embeds: [embed], ephemeral: true });
  },
};

export const fairnessCommand: CommandModule = {
  data: new SlashCommandBuilder()
    .setName('fairness')
    .setDescription('View or rotate your provably fair server/client seed pair')
    .addStringOption((opt) => opt.setName('new_client_seed').setDescription('Provide a new client seed to rotate')),
  async execute(interaction, ctx) {
    const newSeed = interaction.options.getString('new_client_seed');
    if (!newSeed) {
      const user = ctx.db.getOrCreateUser(interaction.user.id, interaction.user.username);
      await interaction.reply({
        ephemeral: true,
        embeds: [
          new EmbedBuilder()
            .setColor(0x38bdf8)
            .setTitle('Provably Fair Seeds')
            .setDescription(
              [
                `**Client Seed:** \`${user.client_seed}\``,
                `**Active Server Seed Hash (SHA-256):** \`${user.server_seed_hash}\``,
                `**Current Nonce:** \`${user.nonce}\``,
                '\nPass `new_client_seed` to rotate & reveal your previous unhashed server seed.',
              ].join('\n'),
            ),
        ],
      });
      return;
    }

    const rotated = ctx.db.rotateSeeds(interaction.user.id, newSeed);
    await interaction.reply({
      ephemeral: true,
      embeds: [
        new EmbedBuilder()
          .setColor(0x22c55e)
          .setTitle('Seeds Rotated')
          .setDescription(
            [
              `**Revealed Previous Server Seed:** \`${rotated.oldServerSeed}\``,
              `**New Client Seed:** \`${rotated.clientSeed}\``,
              `**New Server Seed Hash:** \`${rotated.newServerSeedHash}\``,
              'Nonce has been reset to `0`.',
            ].join('\n'),
          ),
      ],
    });
  },
};

export const verifyCommand: CommandModule = {
  data: new SlashCommandBuilder()
    .setName('verify')
    .setDescription('Verify the provably fair cryptographic output of a past bet')
    .addStringOption((opt) => opt.setName('bet_id').setDescription('Bet ID (e.g. B-1A2B3C4D)').setRequired(true)),
  async execute(interaction, ctx) {
    const betId = interaction.options.getString('bet_id', true).trim().toUpperCase();
    const bet = ctx.db.db.prepare('SELECT * FROM bets WHERE id = ?').get(betId) as BetRecord | undefined;
    if (!bet) {
      await interaction.reply({ content: 'Bet ID not found.', ephemeral: true });
      return;
    }
    const user = ctx.db.getOrCreateUser(bet.user_id);
    const seedRevealed = user.server_seed !== bet.server_seed;
    const sampleFloat = deriveFloat(bet.server_seed, bet.client_seed, bet.nonce, 0);

    const embed = new EmbedBuilder()
      .setColor(0x22c55e)
      .setTitle(`Fairness Verification • ${bet.id}`)
      .setDescription(
        [
          `**Game:** ${bet.game.toUpperCase()} • **Outcome:** ${bet.outcome.toUpperCase()} (${bet.multiplier.toFixed(2)}x)`,
          `**Wager:** ${formatMoney(bet.bet_cents)} • **Payout:** ${formatMoney(bet.payout_cents)}`,
          `**Client Seed:** \`${bet.client_seed}\` • **Nonce:** \`${bet.nonce}\``,
          `**Server Seed Hash:** \`${bet.server_seed_hash}\``,
          `**Server Seed:** ${seedRevealed ? `\`${bet.server_seed}\`` : '*Hidden until you rotate seeds with `/fairness`*'}` ,
          seedRevealed ? `**Verified Primary Float [0,1):** \`${sampleFloat.toFixed(10)}\`` : '',
        ].join('\n'),
      );
    await interaction.reply({ embeds: [embed], ephemeral: true });
  },
};

export const selfExcludeCommand: CommandModule = {
  data: new SlashCommandBuilder()
    .setName('self-exclude')
    .setDescription('Voluntarily lock yourself from placing bets for a set number of hours')
    .addIntegerOption((opt) => opt.setName('hours').setDescription('Hours (1 to 720)').setRequired(true).setMinValue(1).setMaxValue(720)),
  async execute(interaction, ctx) {
    const hours = interaction.options.getInteger('hours', true);
    const until = Date.now() + hours * 3_600_000;
    ctx.db.getOrCreateUser(interaction.user.id, interaction.user.username);
    ctx.db.db.prepare('UPDATE users SET self_excluded_until = ? WHERE user_id = ?').run(until, interaction.user.id);
    await interaction.reply({
      ephemeral: true,
      content: `Self-exclusion enabled. You will not be able to place bets until <t:${Math.floor(until / 1000)}:F>.`,
    });
  },
};

export const commonCommands: CommandModule[] = [helpCommand, fairnessCommand, verifyCommand, selfExcludeCommand];
