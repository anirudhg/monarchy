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
  readAnswers,
  sendCategorizeRequest,
  type SubcategoryOption,
} from './categorize';
import { sseBody, streamedAnswers } from '../test/fakeClaude';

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
