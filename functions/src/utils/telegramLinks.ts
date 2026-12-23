/**
 * Build a link to a Telegram channel message.
 * Public channels: https://t.me/<username>/<messageId>
 * Private channels (chat id -100xxxx): https://t.me/c/<xxxx>/<messageId>
 */
export function buildTelegramMessageUrl(
  channelId: string | number,
  messageId: string | number,
  channelUsername?: string
): string {
  const chatId: string = String(channelId);
  const username: string = channelUsername || (chatId.startsWith('@') ? chatId.slice(1) : '');

  if (username) {
    return `https://t.me/${username}/${messageId}`;
  }

  return `https://t.me/c/${chatId.replace(/^-100/, '')}/${messageId}`;
}
