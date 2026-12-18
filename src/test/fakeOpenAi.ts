/**
 * Test helpers: a streamed OpenAI Responses API reply (server-sent events), as the AI module
 * receives it. Never used by the app.
 */

/** The SSE body for a reply whose text is `text`, split into small chunks. */
export function openAiSseBody(text: string, end: 'completed' | 'incomplete' = 'completed'): string {
  const events: unknown[] = [
    { type: 'response.created', response: { status: 'in_progress' } },
    { type: 'response.output_item.added', item: { type: 'message', content: [] } },
  ];
  for (let i = 0; i < text.length; i += 20) {
    events.push({ type: 'response.output_text.delta', delta: text.slice(i, i + 20) });
  }
  events.push({ type: 'response.output_text.done', text });
  events.push(
    end === 'completed'
      ? { type: 'response.completed', response: { status: 'completed' } }
      : {
          type: 'response.incomplete',
          response: { status: 'incomplete', incomplete_details: { reason: 'max_output_tokens' } },
        },
  );
  return events
    .map((e) => `event: ${(e as { type: string }).type}\ndata: ${JSON.stringify(e)}\n\n`)
    .join('');
}

/** A streamed reply with these answers. */
export function openAiStreamedAnswers(answers: unknown): Response {
  return new Response(openAiSseBody(JSON.stringify({ answers })), {
    status: 200,
    headers: { 'content-type': 'text/event-stream' },
  });
}
