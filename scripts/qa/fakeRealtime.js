// A stand-in for Supabase Realtime in the browser QA scripts. It accepts every
// channel join, as the real server does, so channels reach the joined state.
// Closing the socket instead (what the scripts used to do) leaves channels
// stuck before joining, which hides bugs that only show up once a channel is
// live, such as two screens sharing one channel name.
//
// Speaks Phoenix JSON in both wire formats realtime-js uses: protocol 2.0.0
// arrays [join_ref, ref, topic, event, payload], and 1.0.0 objects.

const decode = (message) => {
  if (typeof message !== 'string') return null;
  try {
    const parsed = JSON.parse(message);
    if (Array.isArray(parsed)) {
      const [joinRef, ref, topic, event, payload] = parsed;
      return { joinRef, ref, topic, event, payload, array: true };
    }
    if (parsed && typeof parsed === 'object') {
      return { joinRef: parsed.join_ref, ref: parsed.ref, topic: parsed.topic, event: parsed.event, payload: parsed.payload, array: false };
    }
  } catch {
    // Binary broadcast frames and anything else: ignore.
  }
  return null;
};

const reply = (ws, message, response) => {
  const payload = { status: 'ok', response };
  ws.send(JSON.stringify(message.array
    ? [message.joinRef, message.ref, message.topic, 'phx_reply', payload]
    : { join_ref: message.joinRef, ref: message.ref, topic: message.topic, event: 'phx_reply', payload }));
};

// Pass the WebSocketRoute from context.routeWebSocket. Records the topics
// joined, so a check can see which channels the app opened.
const acceptRealtime = (ws, joins = []) => {
  ws.onMessage((raw) => {
    const message = decode(raw);
    if (!message) return;
    if (message.event === 'phx_join') {
      joins.push(message.topic);
      // The server gives each postgres_changes filter an id; the client
      // checks they match what it asked for.
      const filters = (message.payload && message.payload.config && message.payload.config.postgres_changes) || [];
      reply(ws, message, { postgres_changes: filters.map((filter, index) => ({ ...filter, id: index + 1 })) });
      return;
    }
    if (message.event === 'phx_leave' || message.event === 'heartbeat' || message.event === 'access_token') {
      reply(ws, message, {});
    }
  });
};

module.exports = { acceptRealtime };
