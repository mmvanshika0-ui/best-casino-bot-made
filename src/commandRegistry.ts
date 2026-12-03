import { adminCommands } from './commands/admin.js';
import { commonCommands } from './commands/common.js';
import { instantGameCommands } from './commands/gamesInstant.js';
import { interactiveGameCommands } from './commands/gamesInteractive.js';
import { rewardCommands } from './commands/rewards.js';
import { walletCommands } from './commands/wallet.js';
import type { CommandModule } from './types.js';

export const allCommands: CommandModule[] = [
  ...walletCommands,
  ...rewardCommands,
  ...commonCommands,
  ...adminCommands,
  ...instantGameCommands,
  ...interactiveGameCommands,
];
