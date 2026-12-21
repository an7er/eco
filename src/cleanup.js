// Wraps message.reply so we can delete the command and every bot reply later.
const shopMessages = new Map(); // `${channelId}:${userId}` -> [command message, ...bot replies]

function trackReplies(message) {
  const replies = [];
  const original = message.reply.bind(message);
  message.reply = async (...args) => {
    const reply = await original(...args).catch(() => null);
    if (reply) replies.push(reply);
    return reply;
  };
  return {
    replies,
    cleanup: async () => {
      await message.delete().catch(() => {});
      for (const reply of replies) await reply.delete().catch(() => {});
    }
  };
}

function rememberShopMessage(channelId, message, replies, userId) {
  const key = `${channelId}:${userId || (message.author && message.author.id) || 'unknown'}`;
  const existing = shopMessages.get(key) || [];
  shopMessages.set(key, [...existing, message, ...replies]);
}

async function clearShopMessages(channelId, userId) {
  const key = `${channelId}:${userId || 'unknown'}`;
  const messages = shopMessages.get(key) || [];
  shopMessages.delete(key);
  for (const message of messages) await message.delete().catch(() => {});
  return messages.length;
}

module.exports = { trackReplies, rememberShopMessage, clearShopMessages };
