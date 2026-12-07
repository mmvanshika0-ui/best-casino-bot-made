import {
  EmbedBuilder,
  PermissionsBitField,
  type GuildMember,
  type InteractionReplyOptions,
  type Message,
  type Role,
  type User,
} from 'discord.js';
import type { BotContext, CommandModule } from './types.js';
import {
  buildFirstTimeRegistrationPayload,
  decorateEmbedPayload,
  decorateSentMessage,
} from './utils/embedDecorator.js';

export const PREFIX = '.';

export const COMMAND_ALIASES: Record<string, string> = {
  bal: 'balance',
  b: 'balance',
  p: 'profile',
  hb: 'housebal',
  dep: 'deposit',
  depo: 'deposit',
  ds: 'deposit-status',
  wd: 'withdraw',
  w: 'withdraw',
  tx: 'transactions',
  wds: 'withdrawals',
  wr: 'wager-req',
  cf: 'coinflip',
  flip: 'coinflip',
  d: 'dice',
  slot: 'slots',
  s: 'slots',
  bj: 'blackjack',
  m: 'mines',
  cr: 'crash',
  rl: 'roulette',
  hl: 'hilo',
  pl: 'plinko',
  lb: 'leaderboard',
  rb: 'rakeback',
  r: 'rank',
  ref: 'referral',
  jp: 'jackpot',
  h: 'help',
  guide: 'help',
  pay: 'tip',
  send: 'tip',
  hist: 'history',
  bets: 'history',
  rules: 'tos',
  terms: 'tos',
  game: 'games',
  tower: 'towers',
  tw: 'towers',
  rake: 'rakeback',
  room: 'thread',
  private: 'thread',
  priv: 'privacy',
  scam: 'spam',
  links: 'link',
  antiraid: 'bot',
};

const COIN_SHORTCUTS: Record<string, string> = {
  usdt: 'usdt@trx',
  usdttrx: 'usdt@trx',
  trc20: 'usdt@trx',
  bep20: 'usdt@bnb',
  usdtbnb: 'usdt@bnb',
  usdtton: 'usdt@ton',
  ton: 'gram',
};

function parseUserIdToken(token: string | undefined): string | null {
  if (!token) return null;
  const m = token.match(/^<@!?(\d+)>$/) ?? token.match(/^(\d{16,22})$/);
  return m ? m[1] : null;
}

function parseRoleIdToken(token: string | undefined): string | null {
  if (!token) return null;
  const m = token.match(/^<@&(\d+)>$/) ?? token.match(/^(\d{16,22})$/);
  return m ? m[1] : null;
}

function normalizeCoin(raw: string | undefined): string | undefined {
  if (!raw) return undefined;
  const low = raw.toLowerCase();
  return COIN_SHORTCUTS[low] ?? low;
}

function normalizeBet(raw: string | undefined, maxBalanceCents?: number): number | undefined {
  if (!raw) return undefined;
  const clean = raw.toLowerCase().replace(/^\$/, '');
  if (clean === 'all' || clean === 'max') {
    return maxBalanceCents && maxBalanceCents > 0 ? maxBalanceCents : undefined;
  }
  if (clean === 'half') {
    return maxBalanceCents && maxBalanceCents > 0 ? Math.max(1, Math.floor(maxBalanceCents / 2)) : undefined;
  }
  const n = Number(clean);
  return Number.isFinite(n) ? n : undefined;
}

interface ParsedArgs {
  subcommand?: string;
  subcommandGroup?: string;
  strings: Record<string, string>;
  numbers: Record<string, number>;
  booleans: Record<string, boolean>;
  userIds: Record<string, string>;
  roleIds: Record<string, string>;
}

function parseCommandArgs(cmdName: string, args: string[], userBalanceCents: number): ParsedArgs {
  const out: ParsedArgs = {
    strings: {},
    numbers: {},
    booleans: {},
    userIds: {},
    roleIds: {},
  };

  const setNum = (k: string, raw: string | undefined) => {
    const n = normalizeBet(raw, userBalanceCents);
    if (n !== undefined) out.numbers[k] = n;
  };
  const setUser = (k: string, raw: string | undefined) => {
    const id = parseUserIdToken(raw);
    if (id) out.userIds[k] = id;
  };

  switch (cmdName) {
    case 'balance':
    case 'profile':
    case 'rank':
      setUser('user', args[0]);
      break;
    case 'deposit':
    case 'convert': {
      // Allow both `.dep ltc 10` and `.dep 10 ltc`
      if (args[0] && normalizeBet(args[0]) !== undefined && args[1]) {
        setNum('amount', args[0]);
        const c = normalizeCoin(args[1]);
        if (c) out.strings.coin = c;
      } else {
        const c = normalizeCoin(args[0]);
        if (c) out.strings.coin = c;
        setNum('amount', args[1]);
      }
      break;
    }
    case 'deposit-status':
      if (args[0]) out.strings.invoice_id = args[0];
      break;
    case 'withdraw': {
      // Allow both `.wd ltc 10 <addr>` and `.wd 10 ltc <addr>`
      if (args[0] && normalizeBet(args[0]) !== undefined && args[1]) {
        setNum('amount', args[0]);
        const c = normalizeCoin(args[1]);
        if (c) out.strings.coin = c;
      } else {
        const c = normalizeCoin(args[0]);
        if (c) out.strings.coin = c;
        setNum('amount', args[1]);
      }
      if (args[2]) out.strings.address = args[2];
      break;
    }
    case 'vault':
      if (args[0]) {
        const a = args[0].toLowerCase();
        out.strings.action = a === 'in' || a === 'dep' ? 'deposit' : a === 'out' || a === 'wd' ? 'withdraw' : a;
      }
      setNum('amount', args[1]);
      break;
    case 'tip': {
      // Allow `.tip @user 20` or `.tip 20 @user` or `.tip 20` (replying to user)
      const u0 = parseUserIdToken(args[0]);
      const u1 = parseUserIdToken(args[1]);
      if (u0) {
        out.userIds.user = u0;
        setNum('amount', args[1]);
      } else if (u1) {
        out.userIds.user = u1;
        setNum('amount', args[0]);
      } else {
        setNum('amount', args[0]);
      }
      break;
    }
    case 'coinflip': {
      setNum('bet', args[0]);
      const sideRaw = (args[1] ?? '').toLowerCase();
      if (sideRaw === 'h' || sideRaw === 'heads') out.strings.side = 'heads';
      else if (sideRaw === 't' || sideRaw === 'tails') out.strings.side = 'tails';
      break;
    }
    case 'dice': {
      setNum('bet', args[0]);
      const dir = (args[1] ?? '').toLowerCase();
      if (dir === 'over' || dir === 'o') out.strings.direction = 'over';
      else if (dir === 'under' || dir === 'u') out.strings.direction = 'under';
      setNum('target', args[2]);
      break;
    }
    case 'slots':
    case 'blackjack':
    case 'hilo':
    case 'jackpot':
      setNum('bet', args[0]);
      break;
    case 'mines':
      setNum('bet', args[0]);
      setNum('mines', args[1] ?? '3');
      break;
    case 'crash':
      setNum('bet', args[0]);
      setNum('auto_cashout', args[1]);
      break;
    case 'roulette':
      setNum('bet', args[0]);
      if (args[1]) out.strings.choice = args[1];
      break;
    case 'plinko':
      setNum('bet', args[0]);
      if (args[1]) out.strings.risk = args[1].toLowerCase();
      setNum('rows', args[2]);
      break;
    case 'limbo':
      setNum('bet', args[0]);
      setNum('target', args[1]);
      break;
    case 'keno':
      setNum('bet', args[0]);
      break;
    case 'towers':
      setNum('bet', args[0]);
      if (args[1]) out.strings.difficulty = args[1].toLowerCase();
      break;
    case 'rps': {
      setNum('bet', args[0]);
      const m = (args[1] ?? '').toLowerCase();
      if (m === 'r' || m === 'rock') out.strings.move = 'rock';
      else if (m === 'p' || m === 'paper') out.strings.move = 'paper';
      else if (m === 's' || m === 'scissors') out.strings.move = 'scissors';
      break;
    }
    case 'duel':
      setUser('opponent', args[0]);
      setNum('bet', args[1]);
      if (args[2]) out.strings.game = args[2].toLowerCase();
      break;
    case 'promo':
    case 'referral':
      if (args[0]) out.strings.code = args[0];
      break;
    case 'rain':
      setNum('amount', args[0]);
      break;
    case 'leaderboard':
      if (args[0]) out.strings.timeframe = args[0].toLowerCase();
      break;
    case 'fairness':
      if (args[0]) out.strings.new_client_seed = args[0];
      break;
    case 'verify':
      if (args[0]) out.strings.bet_id = args[0];
      break;
    case 'self-exclude':
      setNum('hours', args[0]);
      break;
    case 'privacy': {
      const m = (args[0] ?? '').toLowerCase();
      if (m === 'private' || m === 'priv' || m === 'hide') out.strings.mode = 'private';
      else if (m === 'public' || m === 'pub' || m === 'show') out.strings.mode = 'public';
      break;
    }
    case 'spam': {
      const sub = (args[0] ?? 'off').toLowerCase();
      out.subcommand = sub === 'on' || sub === 'enable' ? 'on' : 'off';
      break;
    }
    case 'link': {
      const sub = (args[0] ?? 'disable').toLowerCase();
      out.subcommand = sub === 'enable' || sub === 'on' ? 'enable' : 'disable';
      break;
    }
    case 'bot': {
      // Allow `.bot spam off` or `.bot off`
      out.subcommandGroup = 'spam';
      const first = (args[0] ?? '').toLowerCase();
      const second = (args[1] ?? '').toLowerCase();
      const target = first === 'spam' ? second : first;
      out.subcommand = target === 'on' || target === 'enable' ? 'on' : 'off';
      break;
    }
    case 'thread': {
      const sub = (args[0] ?? 'create').toLowerCase();
      if (sub === 'add' || sub === 'invite') {
        out.subcommand = 'add';
        setUser('user', args[1]);
      } else if (sub === 'remove' || sub === 'rem' || sub === 'kick') {
        out.subcommand = 'remove';
        setUser('user', args[1]);
      } else if (sub === 'delete' || sub === 'close' || sub === 'del') {
        out.subcommand = 'delete';
      } else {
        out.subcommand = 'create';
      }
      break;
    }
    case 'admin': {
      const sub = (args[0] ?? '').toLowerCase();
      out.subcommand = sub;
      if (sub === 'give' || sub === 'take') {
        setUser('user', args[1]);
        setNum('amount', args[2]);
        if (args.length > 3) out.strings.reason = args.slice(3).join(' ');
      } else if (sub === 'set-balance') {
        setUser('user', args[1]);
        setNum('amount', args[2]);
      } else if (sub === 'freeze' || sub === 'unfreeze' || sub === 'wipe') {
        setUser('user', args[1]);
        if (args.length > 2) out.strings.reason = args.slice(2).join(' ');
      } else if (sub === 'credit-invoice') {
        if (args[1]) out.strings.invoice_id = args[1];
      } else if (sub === 'deposits' || sub === 'withdrawals') {
        if (args[1]) out.strings.status = args[1];
      } else if (sub === 'toggle-deposits') {
        if (args[1]) out.booleans.enabled = ['true', 'on', '1', 'yes'].includes(args[1].toLowerCase());
      } else if (sub === 'approve-withdraw' || sub === 'reject-withdraw') {
        if (args[1]) out.strings.withdraw_id = args[1];
        if (args.length > 2) out.strings.reason = args.slice(2).join(' ');
      } else if (sub === 'toggle-game') {
        if (args[1]) out.strings.game = args[1].toLowerCase();
        if (args[2]) out.booleans.enabled = ['true', 'on', '1', 'yes'].includes(args[2].toLowerCase());
      } else if (sub === 'set-rank-role') {
        if (args[1]) out.strings.rank = args[1].toLowerCase();
        const rid = parseRoleIdToken(args[2]);
        if (rid) out.roleIds.role = rid;
      } else if (sub === 'create-promo') {
        if (args[1]) out.strings.code = args[1];
        setNum('amount', args[2]);
        setNum('max_uses', args[3]);
        setNum('wager_mult', args[4]);
      } else if (sub === 'giveaway') {
        setNum('amount', args[1]);
        setNum('winners', args[2]);
        setNum('seconds', args[3]);
      } else if (sub === 'housebal') {
        if (args[1]) out.strings.action = args[1].toLowerCase();
        const c = normalizeCoin(args[2]);
        if (c) out.strings.coin = c;
        setNum('amount', args[3]);
        if (args[4]) out.strings.unit = args[4].toLowerCase();
      }
      break;
    }
  }

  return out;
}

function usageHint(cmdName: string): string {
  const hints: Record<string, string> = {
    deposit: 'Usage: `.deposit <coin> <amount_usd>` (e.g. `.depo ltc 1`, `$0.01 = 2 Chips`)',
    withdraw: 'Usage: `.withdraw <coin> <chips> <address>` (e.g. `.wd ltc 400 <addr>`, min `400 Chips = $2.00`)',
    'deposit-status': 'Usage: `.deposit-status <invoice_id>`',
    vault: 'Usage: `.vault <deposit|withdraw> <chips>`',
    tip: 'Usage: `.tip <@user> <chips>` (or `.tip <chips> <@user>` or reply `.tip <chips>`)',
    history: 'Usage: `.history [page]`',
    tos: 'Usage: `.tos`',
    games: 'Usage: `.games`',
    convert: 'Usage: `.convert <coin> <amount_usd>`',
    coinflip: 'Usage: `.cf <bet> <heads|tails>` (or `.cf 5 h`)',
    dice: 'Usage: `.dice <bet> <over|under> <target>` (e.g. `.dice 5 under 50`)',
    slots: 'Usage: `.slots <bet>`',
    blackjack: 'Usage: `.bj <bet>`',
    mines: 'Usage: `.mines <bet> [mines=3]`',
    crash: 'Usage: `.crash <bet> [auto_cashout]`',
    roulette: 'Usage: `.rl <bet> <red|black|green|even|odd|1st12|0-36>`',
    hilo: 'Usage: `.hilo <bet>`',
    plinko: 'Usage: `.plinko <bet> [low|medium|high] [8|12]`',
    limbo: 'Usage: `.limbo <bet> <target_multiplier>`',
    keno: 'Usage: `.keno <bet>` (e.g. `.keno 10`)',
    towers: 'Usage: `.tower <bet> [easy|medium|hard]` (e.g. `.tower 10`)',
    thread: 'Usage: `.thread` | `.thread add <@user>` | `.thread remove <@user>` | `.thread delete`',
    privacy: 'Usage: `.privacy [public|private]`',
    spam: 'Usage: `.spam <off|on>`',
    link: 'Usage: `.link <disable|enable>`',
    bot: 'Usage: `.bot spam <off|on>`',
    rps: 'Usage: `.rps <bet> <rock|paper|scissors>`',
    duel: 'Usage: `.duel <@user> <bet> [coinflip|dice]`',
    promo: 'Usage: `.promo <code>`',
    rain: 'Usage: `.rain <amount>`',
    verify: 'Usage: `.verify <bet_id>`',
    'self-exclude': 'Usage: `.self-exclude <hours>`',
    admin: 'Usage: `.admin <give|take|set-balance|freeze|unfreeze|wipe|credit-invoice|deposits|toggle-deposits|withdrawals|approve-withdraw|reject-withdraw|toggle-game|set-rank-role|create-promo|stats|audit-log|giveaway> ...`',
  };
  return hints[cmdName] ?? `Invalid arguments for \`.${cmdName}\`. Check \`/help\` or \`.help\`.`;
}

export async function dispatchPrefixCommand(
  message: Message,
  commandMap: Map<string, CommandModule>,
  ctx: BotContext,
): Promise<void> {
  if (message.author.bot || !message.content.startsWith(PREFIX)) return;
  const rawBody = message.content.slice(PREFIX.length).trim();
  if (!rawBody) return;

  const tokens = rawBody.split(/\s+/);
  const rawCmd = tokens[0].toLowerCase();
  if (!/^[a-z]/i.test(rawCmd)) return;

  const cmdName = COMMAND_ALIASES[rawCmd] ?? rawCmd;
  const cmd = commandMap.get(cmdName);
  if (!cmd) {
    const wrongEmbed = new EmbedBuilder()
      .setColor(0xf43f5e)
      .setTitle('❌ Wrong Command')
      .setDescription(`Unknown command \`${PREFIX}${rawCmd}\`.\nUse \`.help\` to see all available commands!`);
    await message.reply(decorateEmbedPayload({ embeds: [wrongEmbed] }) as any).catch(() => {});
    return;
  }

  const isNewUser = !ctx.db.userExists(message.author.id);
  const user = ctx.db.getOrCreateUser(message.author.id, message.author.username);
  const parsed = parseCommandArgs(cmdName, tokens.slice(1), user.balance_cents);

  // If `.tip <amount>` was used as a Discord reply to someone's message, resolve that author
  if (cmdName === 'tip' && !parsed.userIds.user && message.reference?.messageId) {
    try {
      const refMsg = await message.fetchReference();
      if (refMsg?.author) parsed.userIds.user = refMsg.author.id;
    } catch {
      // Ignore unreachable reply target
    }
  }

  // Pre-fetch mentioned/ID users and roles if present
  const resolvedUsers = new Map<string, User>();
  for (const [key, uid] of Object.entries(parsed.userIds)) {
    const mentioned = message.mentions.users.get(uid);
    if (mentioned) {
      resolvedUsers.set(key, mentioned);
    } else {
      try {
        resolvedUsers.set(key, await ctx.client.users.fetch(uid));
      } catch {
        // Ignore unresolvable user
      }
    }
  }

  const resolvedRoles = new Map<string, Role>();
  if (message.guild) {
    for (const [key, rid] of Object.entries(parsed.roleIds)) {
      const r = message.mentions.roles.get(rid) ?? message.guild.roles.cache.get(rid) ?? (await message.guild.roles.fetch(rid).catch(() => null));
      if (r) resolvedRoles.set(key, r);
    }
  }

  let sentMessage: Message | null = null;
  let deferred = false;
  let replied = false;

  const stripEphemeral = (payload: string | InteractionReplyOptions) => {
    if (typeof payload === 'string') return { content: payload };
    const { ephemeral: _e, flags: _f, fetchReply: _fr, ...rest } = payload as InteractionReplyOptions & { flags?: unknown };
    return rest;
  };

  const missingError = (name: string) => {
    throw new Error(usageHint(cmdName) + ` (missing \`${name}\`)`);
  };

  const fakeInteraction: any = {
    id: message.id,
    commandName: cmdName,
    user: message.author,
    member: message.member as GuildMember | null,
    memberPermissions: message.member?.permissions ?? new PermissionsBitField(),
    guild: message.guild,
    channel: message.channel,
    get deferred() {
      return deferred;
    },
    get replied() {
      return replied;
    },
    isRepliable: () => true,
    options: {
      getSubcommand: () => {
        if (!parsed.subcommand) missingError('subcommand');
        return parsed.subcommand;
      },
      getSubcommandGroup: (required = false) => {
        if (required && !parsed.subcommandGroup) missingError('subcommand_group');
        return parsed.subcommandGroup ?? null;
      },
      getString: (name: string, required = false) => {
        const v = parsed.strings[name] ?? null;
        if (required && v === null) missingError(name);
        return v;
      },
      getNumber: (name: string, required = false) => {
        const v = parsed.numbers[name] ?? null;
        if (required && v === null) missingError(name);
        return v;
      },
      getInteger: (name: string, required = false) => {
        const raw = parsed.numbers[name];
        const v = raw !== undefined ? Math.trunc(raw) : null;
        if (required && v === null) missingError(name);
        return v;
      },
      getBoolean: (name: string, required = false) => {
        const v = parsed.booleans[name] ?? null;
        if (required && v === null) missingError(name);
        return v;
      },
      getUser: (name: string, required = false) => {
        const u = resolvedUsers.get(name) ?? null;
        if (required && !u) missingError(name);
        return u;
      },
      getRole: (name: string, required = false) => {
        const r = resolvedRoles.get(name) ?? null;
        if (required && !r) missingError(name);
        return r;
      },
    },
    reply: async (payload: string | InteractionReplyOptions) => {
      replied = true;
      sentMessage = decorateSentMessage(await message.reply(decorateEmbedPayload(stripEphemeral(payload)) as any));
      return sentMessage;
    },
    deferReply: async () => {
      deferred = true;
      sentMessage = decorateSentMessage(await message.reply('Processing...'));
      return sentMessage;
    },
    editReply: async (payload: string | InteractionReplyOptions) => {
      const clean = decorateEmbedPayload(stripEphemeral(payload));
      if (sentMessage) {
        return decorateSentMessage(await sentMessage.edit({ content: '', ...clean } as any));
      }
      replied = true;
      sentMessage = decorateSentMessage(await message.reply(clean as any));
      return sentMessage;
    },
    followUp: async (payload: string | InteractionReplyOptions) => {
      return decorateSentMessage(await message.reply(decorateEmbedPayload(stripEphemeral(payload)) as any));
    },
  };

  try {
    await cmd.execute(fakeInteraction, ctx);
    if (isNewUser && 'send' in message.channel) {
      await message.channel.send(buildFirstTimeRegistrationPayload() as any).catch(() => {});
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Command error.';
    if (sentMessage) {
      await (sentMessage as Message).edit({ content: msg, embeds: [], components: [], files: [] }).catch(() => {});
    } else {
      await message.reply(msg).catch(() => {});
    }
  }
}
