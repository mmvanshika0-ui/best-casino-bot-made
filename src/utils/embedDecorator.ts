import {
  AttachmentBuilder,
  EmbedBuilder,
  type InteractionEditReplyOptions,
  type InteractionReplyOptions,
  type Message,
} from 'discord.js';
import { getDividerLinePng } from '../graphics/casinoCards.js';

export function buildFirstTimeRegistrationPayload(): {
  embeds: EmbedBuilder[];
  files: AttachmentBuilder[];
} {
  const lineFile = new AttachmentBuilder(getDividerLinePng(), { name: 'line.png' });
  const embed = new EmbedBuilder()
    .setColor(0x22c55e)
    .setTitle('✅ First time registration')
    .setDescription(
      [
        'You have been automatically registered in the system!',
        '',
        'Please check out the Terms of Service with `.tos` before playing.',
      ].join('\n'),
    )
    .setImage('attachment://line.png')
    .setFooter({ text: 'HOKAS BET' });

  return { embeds: [embed], files: [lineFile] };
}

/**
 * Ensures EVERY embed response carries the sleek `--` divider line (`line.png`) + footer.
 * - Text-only embeds get `image = attachment://line.png` directly inside the embed.
 * - Embeds that already display a game/feature PNG/GIF receive a slim companion footer embed
 *   below with `attachment://line.png` + footer (without duplicating if already present).
 */
export function decorateEmbedPayload<T extends string | InteractionReplyOptions | InteractionEditReplyOptions>(
  payload: T,
): T {
  if (typeof payload === 'string' || !payload || typeof payload !== 'object') {
    return payload;
  }

  const embeds = (payload as InteractionReplyOptions).embeds;
  if (!Array.isArray(embeds) || embeds.length === 0) {
    return payload;
  }

  const normalized = embeds.map((raw) => {
    const isBuilder = typeof (raw as EmbedBuilder).toJSON === 'function';
    return isBuilder ? { ...(raw as EmbedBuilder).toJSON() } : { ...raw };
  });

  const alreadyHasLine = normalized.some((d) => d.image?.url === 'attachment://line.png');
  let needsLineFile = alreadyHasLine;

  if (!alreadyHasLine) {
    const first = normalized[0];
    if (!first.image) {
      first.image = { url: 'attachment://line.png' };
      if (!first.footer) first.footer = { text: 'HOKAS BET' };
      needsLineFile = true;
    } else if (normalized.length < 10) {
      const footerData = first.footer ? { ...first.footer } : { text: 'HOKAS BET' };
      delete first.footer;
      normalized.push({
        color: first.color ?? 0xa855f7,
        image: { url: 'attachment://line.png' },
        footer: footerData,
      });
      needsLineFile = true;
    }
  }

  const finalEmbeds = normalized.map((d) => EmbedBuilder.from(d));
  const existingFiles = Array.isArray((payload as InteractionReplyOptions).files)
    ? [...((payload as InteractionReplyOptions).files ?? [])]
    : [];

  if (needsLineFile) {
    const hasLineFile = existingFiles.some((f) => {
      if (!f || typeof f !== 'object') return false;
      return 'name' in f && (f as { name?: string }).name === 'line.png';
    });
    if (!hasLineFile) {
      existingFiles.push(new AttachmentBuilder(getDividerLinePng(), { name: 'line.png' }));
    }
  }

  return {
    ...payload,
    embeds: finalEmbeds,
    ...(existingFiles.length > 0 ? { files: existingFiles } : {}),
  };
}

/**
 * Wraps `msg.edit(...)` on a sent Discord Message so subsequent interactive edits
 * also retain the divider line + footer automatically.
 */
export function decorateSentMessage<T>(msg: T): T {
  if (!msg || typeof msg !== 'object') return msg;
  const anyMsg = msg as any;
  if (typeof anyMsg.edit !== 'function' || anyMsg.__hokasDecorated) return msg;
  anyMsg.__hokasDecorated = true;
  const origEdit = anyMsg.edit.bind(msg);
  anyMsg.edit = (opts: any) => origEdit(decorateEmbedPayload(opts));
  return msg;
}
