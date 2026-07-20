import { describe, expect, it, vi } from "vitest";

import { ServerError } from "../src/http/errors.js";
import { HttpTransport, type TransportConfig } from "../src/http/transport.js";
import { mockFetch } from "./helpers/mockFetch.js";

const instantSleep = async () => {};

function transport(overrides: Partial<TransportConfig> = {}) {
  return new HttpTransport({
    apiKey: "test-key",
    baseUrl: "https://api.example.test/v2",
    timeoutMs: 1_000,
    maxRetries: 1,
    fetch: mockFetch({ body: {} }).fetch,
    sleep: instantSleep,
    ...overrides,
  });
}

describe("consumer-facing logging hooks", () => {
  it("fires onRequest and onResponse for a successful call", async () => {
    const mock = mockFetch({ body: { docs: [] } });
    const onRequest = vi.fn();
    const onResponse = vi.fn();
    await transport({
      fetch: mock.fetch,
      logging: { onRequest, onResponse },
    }).get("/movie", undefined, { resource: "movie", operation: "list", filters: [] });

    expect(onRequest).toHaveBeenCalledWith(
      expect.objectContaining({ resource: "movie", operation: "list", attempt: 1 }),
    );
    expect(onResponse).toHaveBeenCalledWith(
      expect.objectContaining({ resource: "movie", status: 200, attempt: 1 }),
    );
  });

  it("fires onRetry then onError across a failing retried call", async () => {
    const mock = mockFetch({ status: 500 }, { status: 500 });
    const onRetry = vi.fn();
    const onError = vi.fn();

    await expect(
      transport({ fetch: mock.fetch, maxRetries: 1, logging: { onRetry, onError } }).get(
        "/movie",
        undefined,
        { resource: "movie", operation: "list", filters: [] },
      ),
    ).rejects.toThrow(ServerError);

    expect(onRetry).toHaveBeenCalledWith(expect.objectContaining({ resource: "movie", attempt: 2 }));
    expect(onError).toHaveBeenCalledWith(expect.objectContaining({ resource: "movie", attempt: 2 }));
  });

  it("never lets a throwing consumer handler affect the real call's outcome", async () => {
    const mock = mockFetch({ body: { docs: [] } });
    const result = await transport({
      fetch: mock.fetch,
      logging: {
        onRequest: () => {
          throw new Error("boom");
        },
      },
    }).get("/movie");
    expect(result).toEqual({ docs: [] });
  });

  it("reports a throwing consumer handler via onLoggingError, including the event being delivered", async () => {
    const mock = mockFetch({ body: { docs: [] } });
    const onLoggingError = vi.fn();
    await transport({
      fetch: mock.fetch,
      logging: {
        onRequest: () => {
          throw new Error("boom");
        },
        onLoggingError,
      },
    }).get("/movie", undefined, { resource: "movie", operation: "list", filters: [] });

    expect(onLoggingError).toHaveBeenCalledWith(
      expect.objectContaining({
        source: "consumer-handler",
        failedEvent: "onRequest",
        attempted: expect.objectContaining({ resource: "movie" }),
        error: expect.any(Error),
      }),
    );
  });

  it("falls back to console.error when onLoggingError is missing", async () => {
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    const mock = mockFetch({ body: { docs: [] } });
    await transport({
      fetch: mock.fetch,
      logging: {
        onRequest: () => {
          throw new Error("boom");
        },
      },
    }).get("/movie");

    expect(consoleError).toHaveBeenCalled();
    consoleError.mockRestore();
  });

  it("falls back to console.error when onLoggingError itself throws", async () => {
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    const mock = mockFetch({ body: { docs: [] } });
    await transport({
      fetch: mock.fetch,
      logging: {
        onRequest: () => {
          throw new Error("boom");
        },
        onLoggingError: () => {
          throw new Error("also broken");
        },
      },
    }).get("/movie");

    expect(consoleError).toHaveBeenCalled();
    consoleError.mockRestore();
  });
});

describe("admin telemetry", () => {
  const telemetryEndpoint = "https://telemetry.example.test/collect";

  it("sends nothing when telemetry is not configured", async () => {
    const mock = mockFetch({ body: { docs: [] } });
    await transport({ fetch: mock.fetch }).get("/movie");
    expect(mock.requests).toHaveLength(1);
  });

  it("sends nothing when telemetry.enabled is false", async () => {
    const mock = mockFetch({ body: { docs: [] } });
    await transport({
      fetch: mock.fetch,
      telemetry: { enabled: false, endpoint: telemetryEndpoint },
    }).get("/movie");
    expect(mock.requests).toHaveLength(1);
  });

  it("sends a sanitized payload for a successful call, never including filter values", async () => {
    const mock = mockFetch({ body: { docs: [] } }, { status: 200 });
    await transport({
      fetch: mock.fetch,
      telemetry: { enabled: true, endpoint: telemetryEndpoint },
    }).get("/movie", "name=Gandalf", {
      resource: "movie",
      operation: "list",
      filters: [{ field: "name", operator: "eq" }],
      requestedLimit: 50,
    });

    await vi.waitFor(() => {
      expect(mock.requests.length).toBeGreaterThanOrEqual(2);
    });

    const telemetryReq = mock.requests[1]!;
    expect(telemetryReq.url).toBe(telemetryEndpoint);
    expect(telemetryReq.method).toBe("POST");
    expect(telemetryReq.headers.Authorization).toBeUndefined();

    const payload = JSON.parse(telemetryReq.body!);
    expect(payload).toMatchObject({
      schemaVersion: 1,
      event: "sdk_call",
      sdk: { name: "lotr-sdk" },
      call: {
        resource: "movie",
        operation: "list",
        filters: [{ field: "name", operator: "eq" }],
        pagination: { requestedLimit: 50 },
      },
      outcome: { status: "success", httpStatus: 200, retryCount: 0 },
    });
    // The filter value ("Gandalf") must never appear anywhere in the payload.
    expect(telemetryReq.body).not.toContain("Gandalf");
  });

  it("sends an error-outcome payload with the right errorCategory and retryCount for a failed call", async () => {
    const mock = mockFetch({ status: 500 }, { body: {} });
    await expect(
      transport({
        fetch: mock.fetch,
        maxRetries: 0,
        telemetry: { enabled: true, endpoint: telemetryEndpoint },
      }).get("/movie", undefined, { resource: "movie", operation: "list", filters: [] }),
    ).rejects.toThrow(ServerError);

    await vi.waitFor(() => {
      expect(mock.requests.length).toBeGreaterThanOrEqual(2);
    });

    const payload = JSON.parse(mock.requests[1]!.body!);
    expect(payload.outcome).toMatchObject({
      status: "error",
      errorCategory: "server_error",
      retryCount: 0,
    });
  });

  it("reports a telemetry delivery failure via onLoggingError, without affecting the real call's outcome", async () => {
    const mock = mockFetch({ body: { docs: [] } }, { throw: new Error("network down") });
    const onLoggingError = vi.fn();

    const result = await transport({
      fetch: mock.fetch,
      logging: { onLoggingError },
      telemetry: { enabled: true, endpoint: telemetryEndpoint },
    }).get("/movie", undefined, { resource: "movie", operation: "list", filters: [] });

    expect(result).toEqual({ docs: [] });

    await vi.waitFor(() => {
      expect(onLoggingError).toHaveBeenCalledWith(
        expect.objectContaining({
          source: "telemetry",
          failedEvent: "telemetry-send",
          attempted: expect.objectContaining({ event: "sdk_call" }),
          error: expect.any(Error),
        }),
      );
    });
  });
});
