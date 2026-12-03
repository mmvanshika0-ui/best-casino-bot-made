import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { REST, Routes } from 'discord.js';
import { allCommands } from './commandRegistry.js';
import { config } from './config.js';

export async function deploySlashCommands(): Promise<void> {
  if (!config.discordToken || !config.discordClientId) {
    throw new Error('DISCORD_TOKEN and DISCORD_CLIENT_ID must be set in .env to deploy slash commands.');
  }
  const rest = new REST({ version: '10' }).setToken(config.discordToken);
  const body = allCommands.map((c) => c.data.toJSON());

  if (config.discordGuildId) {
    await rest.put(Routes.applicationGuildCommands(config.discordClientId, config.discordGuildId), { body });
    console.log(`[Discord] Deployed ${body.length} guild commands to ${config.discordGuildId}`);
  } else {
    await rest.put(Routes.applicationCommands(config.discordClientId), { body });
    console.log(`[Discord] Deployed ${body.length} global commands.`);
  }
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isMain) {
  deploySlashCommands().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
