import { Client, Events, GatewayIntentBits } from 'discord.js';
import { allCommands } from './commandRegistry.js';
import { handleThreadButtonInteraction } from './commands/common.js';
import { handleRankClaimButton } from './commands/rankHelper.js';
import { handleReplayButton } from './commands/replayHelper.js';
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
  const client = new Client({
    intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMessages, GatewayIntentBits.MessageContent],
  });

  const commandMap = new Map<string, CommandModule>(allCommands.map((c) => [c.data.name, c]));
  const ctx: BotContext = { db, apirone, client };

  const shutdown = (sig: string) => {
    console.log(`[System] Received ${sig}, checkpointing SQLite and shutting down...`);
    db.close();
    client.destroy();
    process.exit(0);
  };
  process.once('SIGINT', () => shutdown('SIGINT'));
  process.once('SIGTERM', () => shutdown('SIGTERM'));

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
    if (config.autoDeployCommands && config.discordClientId) {
      try {
        await deploySlashCommands();
      } catch (err) {
        console.error('[Discord] Auto command deploy failed:', err);
      }
    }
  });

  client.on(Events.MessageCreate, async (message) => {
    await dispatchPrefixCommand(message, commandMap, ctx);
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
