import { describe, expect, it } from "vitest";

import {
  ApiError,
  AuthenticationError,
  NetworkError,
  NotFoundError,
  RateLimitError,
  ServerError,
  TimeoutError,
} from "../src/http/errors.js";
import { HttpTransport, type TransportConfig } from "../src/http/transport.js";
import { mockFetch } from "./helpers/mockFetch.js";

const instantSleep = async () => {};

function transport(overrides: Partial<TransportConfig> = {}) {
  return new HttpTransport({
    apiKey: "test-key",
    baseUrl: "https://api.example.test/v2",
    timeoutMs: 1_000,
    maxRetries: 0,
    fetch: mockFetch({ body: {} }).fetch,
    sleep: instantSleep,
    ...overrides,
  });
}

describe("HttpTransport — requests", () => {
  it("sends the API key as a bearer token and asks for JSON", async () => {
    const mock = mockFetch({ body: { docs: [] } });
    await transport({ fetch: mock.fetch }).get("/movie");

    expect(mock.requests).toHaveLength(1);
    expect(mock.requests[0]).toMatchObject({
      url: "https://api.example.test/v2/movie",
      method: "GET",
      headers: {
        Authorization: "Bearer test-key",
        Accept: "application/json",
      },
    });
  });

  it("appends the query string and tolerates a trailing slash in baseUrl", async () => {
    const mock = mockFetch({ body: {} });
    await transport({
      fetch: mock.fetch,
      baseUrl: "https://api.example.test/v2/",
    }).get("/movie", "limit=2&page=1");

    expect(mock.requests[0]?.url).toBe(
      "https://api.example.test/v2/movie?limit=2&page=1",
    );
  });

  it("returns the parsed JSON body", async () => {
    const mock = mockFetch({ body: { docs: [{ name: "Frodo" }], total: 1 } });
    const result = await transport({ fetch: mock.fetch }).get("/quote");
    expect(result).toEqual({ docs: [{ name: "Frodo" }], total: 1 });
  });
});

describe("HttpTransport — error mapping", () => {
  it.each([
    [401, AuthenticationError],
    [404, NotFoundError],
    [429, RateLimitError],
    [500, ServerError],
    [503, ServerError],
    [418, ApiError],
  ])("maps HTTP %d to %o", async (status, errorClass) => {
    const mock = mockFetch({ status, body: { success: false, message: "nope" } });
    await expect(
      transport({ fetch: mock.fetch }).get("/movie"),
    ).rejects.toBeInstanceOf(errorClass);
  });

  it("surfaces the API's error message and keeps status and body", async () => {
    const mock = mockFetch({
      status: 401,
      body: { success: false, message: "Unauthorized." },
    });
    const error = (await transport({ fetch: mock.fetch })
      .get("/movie")
      .catch((e: unknown) => e)) as AuthenticationError;

    expect(error).toBeInstanceOf(AuthenticationError);
    expect(error.message).toBe("Unauthorized.");
    expect(error.status).toBe(401);
    expect(error.body).toEqual({ success: false, message: "Unauthorized." });
  });

  it("survives non-JSON error bodies", async () => {
    const badGateway: TransportConfig["fetch"] = async () =>
      new Response("<html>Bad Gateway</html>", { status: 502 });
    const error = (await transport({ fetch: badGateway })
      .get("/movie")
      .catch((e: unknown) => e)) as ServerError;

    expect(error).toBeInstanceOf(ServerError);
    expect(error.body).toBe("<html>Bad Gateway</html>");
  });

  it("wraps fetch rejections in NetworkError", async () => {
    const mock = mockFetch({ throw: new TypeError("getaddrinfo ENOTFOUND") });
    await expect(
      transport({ fetch: mock.fetch }).get("/movie"),
    ).rejects.toBeInstanceOf(NetworkError);
  });

  it("throws TimeoutError when the request outlives timeoutMs", async () => {
    const hang: TransportConfig["fetch"] = (_url, init) =>
      new Promise((_resolve, reject) => {
        init.signal.addEventListener("abort", () =>
          reject(new Error("aborted")),
        );
      });
    await expect(
      transport({ fetch: hang, timeoutMs: 10 }).get("/movie"),
    ).rejects.toBeInstanceOf(TimeoutError);
  });
});

describe("HttpTransport — retries", () => {
  it("retries rate-limited requests and succeeds", async () => {
    const mock = mockFetch(
      { status: 429, body: { success: false, message: "Too many requests" } },
      { body: { docs: [] } },
    );
    const result = await transport({ fetch: mock.fetch, maxRetries: 2 }).get(
      "/movie",
    );
    expect(result).toEqual({ docs: [] });
    expect(mock.requests).toHaveLength(2);
  });

  it("waits for the Retry-After hint before retrying a 429", async () => {
    const delays: number[] = [];
    const mock = mockFetch(
      { status: 429, headers: { "Retry-After": "7" } },
      { body: { docs: [] } },
    );
    await transport({
      fetch: mock.fetch,
      maxRetries: 1,
      sleep: async (ms) => {
        delays.push(ms);
      },
    }).get("/movie");

    expect(delays).toEqual([7_000]);
  });

  it("retries server errors and network failures", async () => {
    const mock = mockFetch(
      { status: 500 },
      { throw: new TypeError("socket hang up") },
      { body: { docs: [] } },
    );
    const result = await transport({ fetch: mock.fetch, maxRetries: 2 }).get(
      "/movie",
    );
    expect(result).toEqual({ docs: [] });
    expect(mock.requests).toHaveLength(3);
  });

  it("gives up after maxRetries and throws the last error", async () => {
    const mock = mockFetch({ status: 500 });
    await expect(
      transport({ fetch: mock.fetch, maxRetries: 2 }).get("/movie"),
    ).rejects.toBeInstanceOf(ServerError);
    expect(mock.requests).toHaveLength(3);
  });

  it("does not retry client errors like 401 or 404", async () => {
    const mock = mockFetch({ status: 401 });
    await expect(
      transport({ fetch: mock.fetch, maxRetries: 3 }).get("/movie"),
    ).rejects.toBeInstanceOf(AuthenticationError);
    expect(mock.requests).toHaveLength(1);
  });

  it("makes exactly one attempt when maxRetries is 0", async () => {
    const mock = mockFetch({ status: 429 });
    await expect(
      transport({ fetch: mock.fetch, maxRetries: 0 }).get("/movie"),
    ).rejects.toBeInstanceOf(RateLimitError);
    expect(mock.requests).toHaveLength(1);
  });
});
