// Wraps message.reply so we can delete the command and every bot reply later.
const shopMessages = new Map(); // channelId -> [command message, ...bot replies]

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

function rememberShopMessage(channelId, message, replies) {
  const existing = shopMessages.get(channelId) || [];
  shopMessages.set(channelId, [...existing, message, ...replies]);
}

async function clearShopMessages(channelId) {
  const messages = shopMessages.get(channelId) || [];
  shopMessages.delete(channelId);
  for (const message of messages) await message.delete().catch(() => {});
  return messages.length;
}

module.exports = { trackReplies, rememberShopMessage, clearShopMessages };
