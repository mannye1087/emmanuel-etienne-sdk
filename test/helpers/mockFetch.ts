/**
 * A scripted `fetch` double: queue up responses (or errors), then assert on
 * the requests the SDK actually made. Uses the real `Response` class so the
 * transport exercises the same parsing paths as in production.
 */

import type { FetchLike } from "../../src/http/transport.js";

export interface RecordedRequest {
  url: string;
  method: string;
  headers: Record<string, string>;
  body?: string;
}

export type ScriptedReply =
  | { status?: number; body?: unknown; headers?: Record<string, string> }
  | { throw: Error };

export interface MockFetch {
  fetch: FetchLike;
  requests: RecordedRequest[];
}

export function mockFetch(...replies: ScriptedReply[]): MockFetch {
  const requests: RecordedRequest[] = [];
  let call = 0;

  const fetch: FetchLike = async (url, init) => {
    const recorded: RecordedRequest = { url, method: init.method, headers: init.headers };
    if (init.body !== undefined) recorded.body = init.body;
    requests.push(recorded);
    const reply = replies[Math.min(call++, replies.length - 1)];
    if (reply === undefined) {
      throw new Error(`mockFetch: no reply scripted for request ${call}`);
    }
    if ("throw" in reply) {
      throw reply.throw;
    }
    return new Response(
      reply.body === undefined ? "" : JSON.stringify(reply.body),
      { status: reply.status ?? 200, headers: reply.headers ?? {} },
    );
  };

  return { fetch, requests };
}

/** Build the API's paginated response envelope around `docs`. */
export function envelope<T>(
  docs: T[],
  overrides: Partial<{
    total: number;
    limit: number;
    page: number;
    pages: number;
    offset: number;
  }> = {},
) {
  return {
    docs,
    total: overrides.total ?? docs.length,
    limit: overrides.limit ?? 1000,
    page: overrides.page ?? 1,
    pages: overrides.pages ?? 1,
    ...(overrides.offset !== undefined ? { offset: overrides.offset } : {}),
  };
}
