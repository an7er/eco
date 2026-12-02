// Wraps message.reply so we can delete the command and every bot reply later.
function trackReplies(message) {
  const replies = [];
  const original = message.reply.bind(message);
  message.reply = async (...args) => {
    const reply = await original(...args).catch(() => null);
    if (reply) replies.push(reply);
    return reply;
  };
  return {
    cleanup: async () => {
      await message.delete().catch(() => {});
      for (const reply of replies) await reply.delete().catch(() => {});
    }
  };
}

module.exports = { trackReplies };
