import {
  AttachmentBuilder,
  EmbedBuilder,
  type InteractionEditReplyOptions,
  type InteractionReplyOptions,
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
 * Adds a sleek horizontal divider image (`line.png`) & HOKAS BET footer
 * on embeds that do not already render an attachment image in their image slot.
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

  let needsLineFile = false;
  const nextEmbeds = embeds.map((raw) => {
    const isBuilder = typeof (raw as EmbedBuilder).toJSON === 'function';
    const data = isBuilder ? { ...(raw as EmbedBuilder).toJSON() } : { ...raw };

    if (!data.footer) {
      data.footer = { text: 'HOKAS BET' };
    }
    if (!data.image) {
      data.image = { url: 'attachment://line.png' };
      needsLineFile = true;
    }

    return isBuilder ? EmbedBuilder.from(data) : data;
  });

  if (!needsLineFile) {
    return { ...payload, embeds: nextEmbeds };
  }

  const existingFiles = Array.isArray((payload as InteractionReplyOptions).files)
    ? [...((payload as InteractionReplyOptions).files ?? [])]
    : [];
  const hasLineAlready = existingFiles.some((f) => {
    if (!f || typeof f !== 'object') return false;
    return 'name' in f && (f as { name?: string }).name === 'line.png';
  });

  if (!hasLineAlready) {
    existingFiles.push(new AttachmentBuilder(getDividerLinePng(), { name: 'line.png' }));
  }

  return {
    ...payload,
    embeds: nextEmbeds,
    files: existingFiles,
  };
}
