import type {
  ButtonInteraction,
  ChatInputCommandInteraction,
  Client,
  GuildMember,
  SlashCommandBuilder,
  SlashCommandOptionsOnlyBuilder,
  SlashCommandSubcommandsOnlyBuilder,
} from 'discord.js';
import { PermissionFlagsBits } from 'discord.js';
import { config, formatChips } from './config.js';
import type { CasinoDatabase } from './db/database.js';
import type { ApironeService } from './services/apirone.js';

export interface BotContext {
  db: CasinoDatabase;
  apirone: ApironeService;
  client: Client;
}

export interface CommandModule {
  data: SlashCommandBuilder | SlashCommandOptionsOnlyBuilder | SlashCommandSubcommandsOnlyBuilder;
  execute: (interaction: ChatInputCommandInteraction, ctx: BotContext) => Promise<void>;
}

export type ButtonHandler = (interaction: ButtonInteraction, ctx: BotContext) => Promise<void>;

export function isBotAdmin(interaction: ChatInputCommandInteraction): boolean {
  if (config.ownerIds.includes(interaction.user.id)) return true;
  if (interaction.memberPermissions?.has(PermissionFlagsBits.Administrator)) return true;
  const member = interaction.member as GuildMember | null;
  if (config.adminRoleId && member?.roles?.cache?.has(config.adminRoleId)) return true;
  return false;
}

export function validateBetInput(betCents: number | null): string | null {
  if (betCents === null) return 'Please enter a valid positive bet amount in Chips.';
  if (betCents < config.minBetCents) return `Minimum bet is ${formatChips(config.minBetCents)}.`;
  if (betCents > config.maxBetCents) return `Maximum bet is ${formatChips(config.maxBetCents)}.`;
  return null;
}
