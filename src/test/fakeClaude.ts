/**
 * Test helpers: a streamed Anthropic API reply (server-sent events), as the AI module
 * receives it. Never used by the app.
 */

/** The SSE body for a reply whose text is `text`, split into small chunks. */
export function sseBody(text: string, stopReason = 'end_turn'): string {
  const events: unknown[] = [
    { type: 'message_start', message: { content: [], stop_reason: null } },
    { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
  ];
  for (let i = 0; i < text.length; i += 20) {
    events.push({
      type: 'content_block_delta',
      index: 0,
      delta: { type: 'text_delta', text: text.slice(i, i + 20) },
    });
  }
  events.push(
    { type: 'content_block_stop', index: 0 },
    { type: 'message_delta', delta: { stop_reason: stopReason } },
    { type: 'message_stop' },
  );
  return events
    .map((e) => `event: ${(e as { type: string }).type}\ndata: ${JSON.stringify(e)}\n\n`)
    .join('');
}

/** A streamed reply with these answers. */
export function streamedAnswers(answers: unknown): Response {
  return new Response(sseBody(JSON.stringify({ answers })), {
    status: 200,
    headers: { 'content-type': 'text/event-stream' },
  });
}

/** Answers for a request body: `pick(merchant)` for each merchant asked about. */
export function answerRequest(body: string, pick: (merchant: string) => string) {
  const request = JSON.parse(body) as { messages: { content: string }[] };
  const { merchants } = JSON.parse(request.messages[0]?.content ?? '{}') as {
    merchants: { i: number; merchant: string }[];
  };
  return merchants.map(({ i, merchant }) => ({ i, pick: pick(merchant) }));
}
