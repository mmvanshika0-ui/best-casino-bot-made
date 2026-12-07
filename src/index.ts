import { AttachmentBuilder, Client, Events, GatewayIntentBits } from 'discord.js';
import { allCommands } from './commandRegistry.js';
import { handleThreadButtonInteraction } from './commands/common.js';
import { handleRankClaimButton } from './commands/rankHelper.js';
import { handleReplayButton } from './commands/replayHelper.js';
import { enforceServerSecurity, handleGuildMemberJoinSecurity } from './commands/security.js';
import { config, formatMoney } from './config.js';
import { CasinoDatabase } from './db/database.js';
import { deploySlashCommands } from './deploy-commands.js';
import { dispatchPrefixCommand } from './prefixAdapter.js';
import { ApironeService } from './services/apirone.js';
import { startWebhookServer } from './services/webhookServer.js';
import type { BotContext, CommandModule } from './types.js';
import {
  buildFirstTimeRegistrationPayload,
  decorateEmbedPayload,
  decorateSentMessage,
} from './utils/embedDecorator.js';

async function main(): Promise<void> {
  if (!config.discordToken) {
    throw new Error('Missing DISCORD_TOKEN in .env. Copy .env.example to .env and fill in your bot token.');
  }

  const vol = process.env.RAILWAY_VOLUME_MOUNT_PATH?.trim();
  console.log(`[DB] SQLite path: ${config.dbPath} (Railway Volume: ${vol || 'NOT MOUNTED - data is ephemeral without a Volume!'})`);
  const db = new CasinoDatabase(config.dbPath);
  const apirone = new ApironeService();
  const intents = [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMessages, GatewayIntentBits.MessageContent];
  if ((process.env.ENABLE_MEMBERS_INTENT ?? 'false').toLowerCase() === 'true') {
    intents.push(GatewayIntentBits.GuildMembers);
  }
  const client = new Client({ intents });

  const commandMap = new Map<string, CommandModule>(allCommands.map((c) => [c.data.name, c]));
  const ctx: BotContext = { db, apirone, client };

  const uploadCloudBackup = async () => {
    if (!config.backupChannelId || db.getUserCount() === 0) return;
    try {
      const ch = await client.channels.fetch(config.backupChannelId).catch(() => null);
      if (!ch || !('send' in ch)) return;
      const snap = db.exportBackupSnapshot();
      const buf = Buffer.from(JSON.stringify(snap), 'utf8');
      const att = new AttachmentBuilder(buf, { name: `hokas-backup-${Date.now()}.json` });
      await (ch as any).send({
        content: `Auto-Backup • ${(snap.users as unknown[]).length} users • ${snap.betsCount} bets`,
        files: [att],
      });
    } catch {
      // ignore backup upload errors
    }
  };

  const shutdown = async (sig: string) => {
    console.log(`[System] Received ${sig}, backing up and checkpointing SQLite...`);
    await uploadCloudBackup().catch(() => {});
    db.close();
    client.destroy();
    process.exit(0);
  };
  process.once('SIGINT', () => void shutdown('SIGINT'));
  process.once('SIGTERM', () => void shutdown('SIGTERM'));

  startWebhookServer(db, apirone, async (userId, amountCents, coin, invoiceId) => {
    try {
      const user = await client.users.fetch(userId);
      await user.send(
        `Your **${coin.toUpperCase()}** deposit (\`${invoiceId}\`) of **${formatMoney(amountCents)}** has been confirmed and credited to your casino balance!`,
      );
    } catch {
      // Ignore DM disabled
    }
  });

  client.once(Events.ClientReady, async (readyClient) => {
    console.log(`[Discord] Logged in as ${readyClient.user.tag} (${commandMap.size} commands loaded)`);
    console.log(`[Apirone] Mode: ${config.apironeSandbox ? 'SANDBOX' : 'LIVE'} | Webhook URL: ${config.publicWebhookBaseUrl}`);

    // Auto-restore from Discord BACKUP_CHANNEL_ID if DB started empty on a fresh container
    if (config.backupChannelId && db.getUserCount() === 0) {
      try {
        const ch = await readyClient.channels.fetch(config.backupChannelId).catch(() => null);
        if (ch && 'messages' in ch) {
          const msgs = await (ch as any).messages.fetch({ limit: 15 });
          for (const m of msgs.values()) {
            const att = m.attachments?.find((a: any) => a.name?.startsWith('hokas-backup-') && a.name?.endsWith('.json'));
            if (att) {
              const res = await fetch(att.url);
              if (res.ok) {
                const snap = (await res.json()) as Record<string, unknown>;
                const { usersRestored, betsRestored } = db.importBackupSnapshot(snap);
                console.log(`[Backup] Auto-restored ${usersRestored} users and ${betsRestored} bets from BACKUP_CHANNEL_ID.`);
                break;
              }
            }
          }
        }
      } catch (err) {
        console.error('[Backup] Auto-restore failed:', err);
      }
    }

    if (config.backupChannelId) {
      setInterval(() => {
        void uploadCloudBackup();
      }, 120_000).unref();
    }

    if (config.autoDeployCommands && config.discordClientId) {
      try {
        await deploySlashCommands();
      } catch (err) {
        console.error('[Discord] Auto command deploy failed:', err);
      }
    }
  });

  client.on(Events.MessageCreate, async (message) => {
    const blocked = await enforceServerSecurity(message, ctx);
    if (blocked) return;
    await dispatchPrefixCommand(message, commandMap, ctx);
  });

  client.on(Events.GuildMemberAdd, async (member) => {
    await handleGuildMemberJoinSecurity(member, ctx);
  });

  client.on(Events.InteractionCreate, async (interaction) => {
    try {
      if (interaction.isChatInputCommand()) {
        const cmd = commandMap.get(interaction.commandName);
        if (!cmd) return;

        const isNewUser = !ctx.db.userExists(interaction.user.id);
        if (isNewUser) {
          ctx.db.getOrCreateUser(interaction.user.id, interaction.user.username);
        }

        const origReply = interaction.reply.bind(interaction);
        const origEditReply = interaction.editReply.bind(interaction);
        const origFollowUp = interaction.followUp.bind(interaction);
        (interaction as any).reply = async (opts: any) => decorateSentMessage(await origReply(decorateEmbedPayload(opts)));
        (interaction as any).editReply = async (opts: any) =>
          decorateSentMessage(await origEditReply(decorateEmbedPayload(opts)));
        (interaction as any).followUp = async (opts: any) =>
          decorateSentMessage(await origFollowUp(decorateEmbedPayload(opts)));

        await cmd.execute(interaction, ctx);

        if (isNewUser) {
          const regPayload = buildFirstTimeRegistrationPayload();
          if (interaction.replied || interaction.deferred) {
            await origFollowUp(regPayload as any).catch(() => {});
          } else if (interaction.channel && 'send' in interaction.channel) {
            await (interaction.channel as any).send(regPayload).catch(() => {});
          }
        }
        return;
      }

      if (interaction.isButton()) {
        if (interaction.customId.startsWith('claim_rank:')) {
          await handleRankClaimButton(interaction, ctx);
        } else if (interaction.customId.startsWith('rp:')) {
          await handleReplayButton(interaction, ctx, commandMap);
        } else if (interaction.customId.startsWith('dep_copy:')) {
          const invoiceId = interaction.customId.slice('dep_copy:'.length);
          const dep = ctx.db.db.prepare('SELECT address FROM deposits WHERE id = ?').get(invoiceId) as
            | { address: string | null }
            | undefined;
          if (!dep?.address) {
            await interaction.reply({ content: 'Deposit address not found.', ephemeral: true });
            return;
          }
          await interaction.reply({ content: dep.address });
        } else if (
          interaction.customId.startsWith('thread_add:') ||
          interaction.customId.startsWith('thread_rem:') ||
          interaction.customId.startsWith('thread_del:')
        ) {
          await handleThreadButtonInteraction(interaction, ctx);
        }
      }
    } catch (err) {
      console.error('[Interaction Error]', err);
      const msg = err instanceof Error ? err.message : 'An unexpected error occurred.';
      if (interaction.isRepliable()) {
        if (interaction.deferred || interaction.replied) {
          await interaction.followUp({ content: `Error: ${msg}`, ephemeral: true }).catch(() => {});
        } else {
          await interaction.reply({ content: `Error: ${msg}`, ephemeral: true }).catch(() => {});
        }
      }
    }
  });

  await client.login(config.discordToken);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
