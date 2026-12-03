import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonInteraction,
  ButtonStyle,
  EmbedBuilder,
} from 'discord.js';
import { formatMoney, type RankTier } from '../config.js';
import type { BotContext } from '../types.js';

export function buildRankClaimRows(unclaimedRanks: RankTier[], userId: string): ActionRowBuilder<ButtonBuilder>[] {
  if (unclaimedRanks.length === 0) return [];
  const row = new ActionRowBuilder<ButtonBuilder>();
  for (const tier of unclaimedRanks.slice(0, 5)) {
    row.addComponents(
      new ButtonBuilder()
        .setCustomId(`claim_rank:${userId}:${tier.id}`)
        .setLabel(`Claim ${tier.name} (+${formatMoney(tier.bonusCents)})`)
        .setStyle(ButtonStyle.Success),
    );
  }
  return [row];
}

export async function handleRankClaimButton(interaction: ButtonInteraction, ctx: BotContext): Promise<void> {
  const [, targetUserId, rankId] = interaction.customId.split(':');
  if (interaction.user.id !== targetUserId) {
    await interaction.reply({ content: 'Only the eligible player can claim this rank reward.', ephemeral: true });
    return;
  }

  await ctx.db.withUserLock(interaction.user.id, async () => {
    const { tier, newBalanceCents } = ctx.db.claimRankAtomic(interaction.user.id, rankId);
    const roleId = ctx.db.getRankRoleId(tier.id);
    let roleStatus = 'No Discord role mapped yet (admins can map one with `/admin set-rank-role`).';

    if (roleId && interaction.guild) {
      try {
        const member = await interaction.guild.members.fetch(interaction.user.id);
        await member.roles.add(roleId, `Unlocked ${tier.name} VIP Rank`);
        roleStatus = `Automatically assigned <@&${roleId}>!`;
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Missing Manage Roles permission or role hierarchy';
        roleStatus = `Could not auto-assign role (<@&${roleId}>): ${msg}`;
      }
    }

    const embed = new EmbedBuilder()
      .setColor(tier.color as `#${string}`)
      .setTitle(`Rank Claimed: ${tier.name}!`)
      .setDescription(
        [
          `Congratulations <@${interaction.user.id}>! You unlocked **${tier.name}** tier.`,
          `**Bonus Credited:** ${formatMoney(tier.bonusCents)}`,
          `**New Balance:** ${formatMoney(newBalanceCents)}`,
          `**Rakeback Rate:** ${(tier.rakebackBps / 100).toFixed(2)}%`,
          `**Discord Role:** ${roleStatus}`,
        ].join('\n'),
      );

    await interaction.reply({ embeds: [embed] });
  });
}
