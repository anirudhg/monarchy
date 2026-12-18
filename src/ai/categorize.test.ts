import { describe, expect, it, vi } from 'vitest';
import type { Transaction } from '../domain/model';
import { minor } from '../domain/money';
import {
  AI_MODEL,
  AiError,
  buildCategorizeRequest,
  countAnswers,
  MAX_EXAMPLES,
  merchantKey,
  OPENAI_MODEL,
  readAnswers,
  sendCategorizeRequest,
  type SubcategoryOption,
} from './categorize';
import { sseBody, streamedAnswers } from '../test/fakeClaude';
import { openAiSseBody, openAiStreamedAnswers } from '../test/fakeOpenAi';

const OPTIONS: SubcategoryOption[] = [
  { id: 'sub-groceries', key: 'groceries', name: 'Groceries', categoryName: 'Food & Dining' },
  { id: 'sub-shopping', key: 'shopping', name: 'Shopping', categoryName: 'Shopping' },
  { id: 'sub-mine', key: null, name: 'Pottery', categoryName: 'Hobbies' },
];

/** A full transaction, with every field set to something easy to spot in the request. */
function txn(merchant: string, i: number): Transaction {
  return {
    id: `TXNID${String(i)}`,
    householdId: 'HOUSEHOLDID',
    accountId: 'ACCOUNTID',
    importId: 'IMPORTID',
    date: '1999-12-31',
    amount: minor(-987654),
    currency: 'USD',
    description: `SECRETDESCRIPTION ${merchant} 4111111111111111`,
    merchant,
    bankCategory: 'Merchandise',
    subcategoryId: 'sub-groceries',
    categorySource: 'user',
    tagIds: ['one-off'],
    note: 'SECRETNOTE',
    dedupKey: 'DEDUPKEY',
    createdAt: '1999-12-31T23:59:59.000Z',
  };
}

function parsed(body: string) {
  return JSON.parse(body) as {
    model: string;
    system: string;
    messages: { role: string; content: string }[];
    output_config: { format: { schema: { properties: { answers: { items: unknown } } } } };
    tools?: unknown;
    stream?: boolean;
  };
}

describe('buildCategorizeRequest', () => {
  it('sends only merchant names, bank categories and past picks, never anything else', () => {
    const full = [txn('Costco', 1), txn('Target', 2)];
    const { body } = buildCategorizeRequest({
      merchants: full,
      examples: full.map((t) => ({ merchant: t.merchant, subcategoryId: 'sub-groceries' })),
      options: OPTIONS,
    });
    for (const secret of [
      'TXNID',
      'HOUSEHOLDID',
      'ACCOUNTID',
      'IMPORTID',
      '1999',
      '987654',
      '9876.54',
      'SECRETDESCRIPTION',
      '4111',
      'SECRETNOTE',
      'DEDUPKEY',
      'sub-groceries',
    ]) {
      expect(body).not.toContain(secret);
    }
    expect(body).toContain('Costco');
    expect(body).toContain('Merchandise');
  });

  it('sends no digits, references or who was paid, whatever cleanup left (audit F1)', () => {
    const request = buildCategorizeRequest({
      merchants: [
        { merchant: 'Zelle Payment to Jane Doe', bankCategory: null },
        { merchant: 'Corner Store XXXXXX1234 Ref #998877', bankCategory: 'Shopping 2026' },
        { merchant: 'Costco', bankCategory: null },
      ],
      examples: [
        { merchant: 'Online Transfer to Sav ...4321', subcategoryId: 'sub-shopping' },
        { merchant: 'Foreign Transaction Fee 2.50', subcategoryId: 'sub-shopping' },
      ],
      options: OPTIONS,
    });
    const sent = JSON.parse(parsed(request.body).messages[0]?.content ?? '') as unknown;
    expect(sent).toEqual({
      examples: [
        { merchant: 'Online Transfer to Sav', pick: 'shopping' },
        { merchant: 'Foreign Transaction Fee', pick: 'shopping' },
      ],
      merchants: [
        { i: 0, merchant: 'Zelle payment', bankCategory: null },
        { i: 1, merchant: 'Corner Store', bankCategory: 'Shopping' },
        { i: 2, merchant: 'Costco', bankCategory: null },
      ],
    });
    expect([...request.asked]).toEqual([0, 1, 2]);
  });

  it('offers no transfer sub-categories, so a crafted name can’t hide spending as one (audit F15)', () => {
    const { body } = buildCategorizeRequest({
      merchants: [{ merchant: 'Costco', bankCategory: null }],
      examples: [{ merchant: 'Chase Card Payment', subcategoryId: 'sub-move' }],
      options: [
        ...OPTIONS,
        {
          id: 'sub-move',
          key: null,
          name: 'Card payments',
          categoryName: 'Transfers',
          kind: 'transfer',
        },
      ],
    });
    expect(body).not.toContain('Card payments');
    expect(body).not.toContain('Chase Card Payment');
  });

  it('uses the cheapest model, no tools, and limits answers to the sub-categories or unsure', () => {
    const { body } = buildCategorizeRequest({
      merchants: [{ merchant: 'Costco', bankCategory: null }],
      examples: [],
      options: OPTIONS,
    });
    const request = parsed(body);
    expect(request.model).toBe(AI_MODEL);
    expect(request.stream).toBe(true);
    expect(request.tools).toBeUndefined();
    expect(JSON.stringify(request.output_config.format.schema)).toContain(
      '"enum":["groceries","shopping","custom-1","unsure"]',
    );
    // Built-in sub-categories come with their definitions; your own go by name only.
    expect(request.system).toContain('groceries: Food & Dining › Groceries.');
    expect(request.system).toContain('custom-1: Hobbies › Pottery');
  });

  it(`sends at most ${String(MAX_EXAMPLES)} examples, and skips ones for unknown sub-categories`, () => {
    const examples = Array.from({ length: 80 }, (_, i) => ({
      merchant: `Shop ${String(i)}`,
      subcategoryId: 'sub-shopping',
    }));
    examples.unshift({ merchant: 'Gone', subcategoryId: 'sub-deleted' });
    const { body } = buildCategorizeRequest({
      merchants: [{ merchant: 'Costco', bankCategory: null }],
      examples,
      options: OPTIONS,
    });
    const content = JSON.parse(parsed(body).messages[0]?.content ?? '{}') as {
      examples: unknown[];
    };
    expect(content.examples).toHaveLength(MAX_EXAMPLES);
    expect(body).not.toContain('Gone');
  });
});

describe('readAnswers', () => {
  const { codes } = buildCategorizeRequest({
    merchants: [
      { merchant: 'Costco', bankCategory: null },
      { merchant: 'Etsy', bankCategory: null },
      { merchant: 'Zelle', bankCategory: null },
    ],
    examples: [],
    options: OPTIONS,
  });
  const reply = (answers: unknown) => ({
    stop_reason: 'end_turn',
    content: [{ type: 'text', text: JSON.stringify({ answers }) }],
  });

  it('maps each answer back to its merchant, and unsure to null', () => {
    const answers = readAnswers(
      reply([
        { i: 0, pick: 'groceries' },
        { i: 1, pick: 'custom-1' },
        { i: 2, pick: 'unsure' },
      ]),
      codes,
      new Set([0, 1, 2]),
    );
    expect([...answers]).toEqual([
      [0, 'sub-groceries'],
      [1, 'sub-mine'],
      [2, null],
    ]);
  });

  it('discards anything that isn’t one of the sub-categories or a merchant it was asked about', () => {
    const answers = readAnswers(
      reply([
        { i: 0, pick: '<img src=x onerror=alert(1)>' },
        { i: 7, pick: 'groceries' },
        { i: 1, pick: 'shopping' },
        { i: 1, pick: 'groceries' },
      ]),
      codes,
      new Set([0, 1, 2]),
    );
    expect([...answers]).toEqual([[1, 'sub-shopping']]);
  });

  it('fails clearly on a reply it can’t read', () => {
    expect(() =>
      readAnswers({ stop_reason: 'max_tokens', content: [] }, codes, new Set([0, 1, 2])),
    ).toThrow(AiError);
    expect(() =>
      readAnswers(
        { stop_reason: 'end_turn', content: [{ type: 'text', text: 'nope' }] },
        codes,
        new Set([0, 1, 2]),
      ),
    ).toThrow('Couldn’t read Claude’s answer');
  });
});

describe('sendCategorizeRequest', () => {
  const KEY = 'sk-ant-api03-abcdefghijklmnopqrstuvwxyz0123456789-WXYZ';
  const ok = () => streamedAnswers([]);
  const noWait = () => Promise.resolve();
  const noProgress = () => undefined;

  it('gives up on a request that never answers (audit F6)', async () => {
    const fetchFn = vi.fn<typeof fetch>(
      (_url, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            reject(new DOMException('Aborted', 'AbortError'));
          });
        }),
    );
    await expect(
      sendCategorizeRequest(KEY, '{}', noProgress, {
        fetchFn,
        wait: noWait,
        totalMs: 30,
        idleMs: 1000,
      }),
    ).rejects.toThrow('Claude took too long. Try again.');
  });

  it('gives up on a reply that stops arriving partway (audit F6)', async () => {
    const stalled = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('event: message_start\n'));
      },
    });
    const fetchFn = vi.fn<typeof fetch>(() => Promise.resolve(new Response(stalled)));
    await expect(
      sendCategorizeRequest(KEY, '{}', noProgress, {
        fetchFn,
        wait: noWait,
        totalMs: 5000,
        idleMs: 30,
      }),
    ).rejects.toThrow('Claude took too long. Try again.');
  });

  it('sends to the Anthropic API only, without cookies or a referrer', async () => {
    const fetchFn = vi.fn<typeof fetch>(() => Promise.resolve(ok()));
    await sendCategorizeRequest(KEY, '{}', noProgress, { fetchFn, wait: noWait });
    const [url, init] = fetchFn.mock.calls[0] ?? [];
    expect(url).toBe('https://api.anthropic.com/v1/messages');
    expect(init).toMatchObject({
      method: 'POST',
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      headers: {
        'x-api-key': KEY,
        'anthropic-version': '2026-10-21',
        'anthropic-dangerous-direct-browser-access': 'true',
      },
    });
  });

  it('streams the reply, reporting the text so far, and returns the whole message', async () => {
    const text = JSON.stringify({
      answers: [
        { i: 0, pick: 'groceries' },
        { i: 1, pick: 'unsure' },
      ],
    });
    const fetchFn = vi.fn<typeof fetch>(() =>
      Promise.resolve(
        new Response(sseBody(text), { headers: { 'content-type': 'text/event-stream' } }),
      ),
    );
    const seen: string[] = [];
    const reply = await sendCategorizeRequest(KEY, '{"stream":true}', (t) => seen.push(t), {
      fetchFn,
      wait: noWait,
    });
    expect(reply).toEqual({ stop_reason: 'end_turn', content: [{ type: 'text', text }] });
    expect(seen.length).toBeGreaterThan(1);
    expect(seen.at(-1)).toBe(text);
  });

  it('explains Claude running out of capacity mid-reply', async () => {
    const body =
      'event: message_start\ndata: {"type":"message_start","message":{}}\n\n' +
      'event: error\ndata: {"type":"error","error":{"type":"overloaded_error","message":"x"}}\n\n';
    const fetchFn = vi.fn<typeof fetch>(() =>
      Promise.resolve(new Response(body, { headers: { 'content-type': 'text/event-stream' } })),
    );
    await expect(
      sendCategorizeRequest(KEY, '{}', noProgress, { fetchFn, wait: noWait }),
    ).rejects.toThrow('Claude is busy');
  });

  it('retries once when Claude is busy', async () => {
    const fetchFn = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response('{}', { status: 529 }))
      .mockResolvedValueOnce(ok());
    await sendCategorizeRequest(KEY, '{}', noProgress, { fetchFn, wait: noWait });
    expect(fetchFn).toHaveBeenCalledTimes(2);
  });

  it.each([
    [401, '{}', 'didn’t accept your key'],
    [400, '{"error":{"message":"Your credit balance is too low"}}', 'credit has run out'],
    [429, '{}', 'Try again in a minute'],
    [529, '{}', 'Claude is busy'],
  ])('explains a %i without ever repeating the key', async (status, body, message) => {
    const fetchFn = vi.fn<typeof fetch>(() => Promise.resolve(new Response(body, { status })));
    const error = await sendCategorizeRequest(KEY, '{}', noProgress, {
      fetchFn,
      wait: noWait,
    }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(AiError);
    expect((error as AiError).message).toContain(message);
    expect((error as AiError).message).not.toContain('sk-ant');
  });

  it('explains being offline', async () => {
    const fetchFn = vi.fn<typeof fetch>(() => Promise.reject(new TypeError('Load failed')));
    await expect(
      sendCategorizeRequest(KEY, '{}', noProgress, { fetchFn, wait: noWait }),
    ).rejects.toThrow('Couldn’t reach Claude');
  });
});

describe('countAnswers', () => {
  it('counts answers in a reply that is still arriving', () => {
    expect(countAnswers('')).toBe(0);
    expect(countAnswers('{"answers":[{"i":0,"pick":"groceries"},{"i":1,"pi')).toBe(1);
  });
});

describe('merchantKey', () => {
  it('ignores case and extra spaces, so a merchant is asked about once', () => {
    expect(merchantKey('  Trader   JOE’S ')).toBe(merchantKey('trader joe’s'));
  });
});

describe('with an OpenAI key (decision 0034)', () => {
  const KEY = 'sk-proj-AbCdEfGhIjKlMnOpQrStUvWxYz0123456789-abcd';
  const noWait = () => Promise.resolve();
  const noProgress = () => undefined;
  const openAi = (body: string) =>
    JSON.parse(body) as {
      model: string;
      instructions: string;
      input: { role: string; content: string }[];
      text: { format: { type: string; name: string; strict: boolean; schema: unknown } };
      reasoning: { effort: string };
      store: boolean;
      stream: boolean;
      tools?: unknown;
      tool_choice?: unknown;
      prompt_cache_retention: string;
      max_output_tokens: number;
    };

  it('sends the same allowlist, and nothing else, as for Claude', () => {
    const full = [txn('Costco', 1), txn('Zelle Payment to Jane Doe', 2)];
    const input = {
      merchants: full,
      examples: full.map((t) => ({ merchant: t.merchant, subcategoryId: 'sub-groceries' })),
      options: OPTIONS,
    };
    const claude = parsed(buildCategorizeRequest(input).body);
    const request = buildCategorizeRequest(input, 'openai');
    const sent = openAi(request.body);
    expect(sent.input).toEqual(claude.messages);
    expect(sent.instructions).toBe(claude.system);
    for (const secret of ['TXNID', 'ACCOUNTID', '1999', '987654', 'SECRETDESCRIPTION', 'Jane']) {
      expect(request.body).not.toContain(secret);
    }
    expect([...request.asked]).toEqual([0, 1]);
  });

  it('uses OpenAI’s most efficient model, no reasoning, no tools, nothing stored, answers limited', () => {
    const { body } = buildCategorizeRequest(
      { merchants: [{ merchant: 'Costco', bankCategory: null }], examples: [], options: OPTIONS },
      'openai',
    );
    const request = openAi(body);
    expect(OPENAI_MODEL).toBe('gpt-6-luna');
    expect(request).toMatchObject({
      model: OPENAI_MODEL,
      reasoning: { effort: 'none' },
      store: false,
      prompt_cache_retention: 'in_memory',
      stream: true,
      max_output_tokens: 8000,
    });
    expect(request.tools).toBeUndefined();
    expect(request.tool_choice).toBeUndefined();
    expect(request.text.format).toMatchObject({
      type: 'json_schema',
      name: 'answers',
      strict: true,
    });
    expect(JSON.stringify(request.text.format.schema)).toContain(
      '"enum":["groceries","shopping","custom-1","unsure"]',
    );
  });

  it('sends to the OpenAI API only, with the key as a bearer token, without cookies or a referrer', async () => {
    const fetchFn = vi.fn<typeof fetch>(() => Promise.resolve(openAiStreamedAnswers([])));
    await sendCategorizeRequest(KEY, '{}', noProgress, { fetchFn, wait: noWait }, 'openai');
    const [url, init] = fetchFn.mock.calls[0] ?? [];
    expect(url).toBe('https://api.openai.com/v1/responses');
    expect(init).toMatchObject({
      method: 'POST',
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${KEY}` },
    });
    expect(JSON.stringify(init?.headers)).not.toContain('anthropic');
  });

  it('streams the reply, reporting the text so far, and returns it as a finished message', async () => {
    const answers = [
      { i: 0, pick: 'groceries' },
      { i: 1, pick: 'unsure' },
    ];
    const text = JSON.stringify({ answers });
    const fetchFn = vi.fn<typeof fetch>(() => Promise.resolve(new Response(openAiSseBody(text))));
    const seen: string[] = [];
    const reply = await sendCategorizeRequest(
      KEY,
      '{}',
      (t) => seen.push(t),
      { fetchFn, wait: noWait },
      'openai',
    );
    expect(seen.length).toBeGreaterThan(1);
    expect(seen.at(-1)).toBe(text);
    expect(
      readAnswers(reply, new Map([['groceries', 'sub-groceries']]), new Set([0, 1]), 'openai'),
    ).toEqual(
      new Map([
        [0, 'sub-groceries'],
        [1, null],
      ]),
    );
  });

  it('can’t read a reply that was cut off, or one with no completion', async () => {
    const text = JSON.stringify({ answers: [{ i: 0, pick: 'groceries' }] });
    for (const body of [
      openAiSseBody(text, 'incomplete'),
      openAiSseBody(text).replace(/event: response\.completed[^\n]*\n[^\n]*\n\n/, ''),
    ]) {
      const fetchFn = vi.fn<typeof fetch>(() => Promise.resolve(new Response(body)));
      const reply = await sendCategorizeRequest(
        KEY,
        '{}',
        noProgress,
        { fetchFn, wait: noWait },
        'openai',
      );
      expect(() => readAnswers(reply, new Map(), new Set([0]), 'openai')).toThrow(
        'Couldn’t read OpenAI’s answer. Try again.',
      );
    }
  });

  it('explains a failure mid-reply', async () => {
    for (const event of [
      'event: error\ndata: {"type":"error","code":"server_error","message":"x"}\n\n',
      'event: response.failed\ndata: {"type":"response.failed","response":{"status":"failed"}}\n\n',
    ]) {
      const fetchFn = vi.fn<typeof fetch>(() => Promise.resolve(new Response(event)));
      await expect(
        sendCategorizeRequest(KEY, '{}', noProgress, { fetchFn, wait: noWait }, 'openai'),
      ).rejects.toThrow('OpenAI is busy. Try again in a minute.');
    }
  });

  it('retries once when OpenAI is busy, but not when the credit or a limit has run out', async () => {
    const busy = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response('{}', { status: 503 }))
      .mockResolvedValueOnce(openAiStreamedAnswers([]));
    await sendCategorizeRequest(KEY, '{}', noProgress, { fetchFn: busy, wait: noWait }, 'openai');
    expect(busy).toHaveBeenCalledTimes(2);

    const broke = vi.fn<typeof fetch>(() =>
      Promise.resolve(
        new Response('{"error":{"type":"insufficient_quota","code":"credit_balance_exhausted"}}', {
          status: 429,
        }),
      ),
    );
    await expect(
      sendCategorizeRequest(KEY, '{}', noProgress, { fetchFn: broke, wait: noWait }, 'openai'),
    ).rejects.toThrow('Your OpenAI credit has run out. Add more in OpenAI’s Billing.');
    expect(broke).toHaveBeenCalledTimes(1);
  });

  it.each([
    [401, '{}', 'OpenAI didn’t accept your key. Remove it in Settings and set up again.'],
    [403, '{}', 'This key isn’t allowed to do that. Check it in OpenAI’s API keys.'],
    [
      429,
      '{"error":{"code":"api_key_spend_limit_exceeded"}}',
      'This key’s monthly limit is used up. Raise it in OpenAI’s API keys.',
    ],
    [
      429,
      '{"error":{"code":"project_spend_limit_exceeded"}}',
      'Your OpenAI spend limit is used up. Raise it in OpenAI’s Limits.',
    ],
    [
      429,
      '{"error":{"code":"rate_limit_exceeded"}}',
      'Too many requests at once. Try again in a minute.',
    ],
    [500, '{}', 'OpenAI is busy. Try again in a minute.'],
    [400, '{"error":{"message":"sk-proj-leak"}}', 'OpenAI couldn’t handle the request. Try again.'],
  ])('explains a %i without ever repeating the key or the reply', async (status, body, message) => {
    const fetchFn = vi.fn<typeof fetch>(() => Promise.resolve(new Response(body, { status })));
    const error = await sendCategorizeRequest(
      KEY,
      '{}',
      noProgress,
      { fetchFn, wait: noWait },
      'openai',
    ).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(AiError);
    expect((error as AiError).message).toBe(message);
    expect((error as AiError).message).not.toContain('sk-');
  });

  it('explains being offline, and a request that never answers', async () => {
    const offline = vi.fn<typeof fetch>(() => Promise.reject(new TypeError('Load failed')));
    await expect(
      sendCategorizeRequest(KEY, '{}', noProgress, { fetchFn: offline, wait: noWait }, 'openai'),
    ).rejects.toThrow('Couldn’t reach OpenAI. Check your connection and try again.');
    const never = vi.fn<typeof fetch>(
      (_url, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            reject(new DOMException('Aborted', 'AbortError'));
          });
        }),
    );
    await expect(
      sendCategorizeRequest(
        KEY,
        '{}',
        noProgress,
        { fetchFn: never, wait: noWait, totalMs: 30, idleMs: 1000 },
        'openai',
      ),
    ).rejects.toThrow('OpenAI took too long. Try again.');
  });
});
