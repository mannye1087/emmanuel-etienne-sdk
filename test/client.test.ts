import { describe, expect, it } from "vitest";

import { LotrClient } from "../src/client.js";
import { ValidationError } from "../src/http/errors.js";
import { envelope, mockFetch } from "./helpers/mockFetch.js";

describe("LotrClient configuration", () => {
  it("requires an API key", () => {
    expect(() => new LotrClient({ apiKey: "" })).toThrow(ValidationError);
    expect(() => new LotrClient({ apiKey: "   " })).toThrow(ValidationError);
    // @ts-expect-error — simulating a plain-JS caller passing nothing
    expect(() => new LotrClient({})).toThrow(ValidationError);
  });

  it("defaults to the public v2 API", async () => {
    const mock = mockFetch({ body: envelope([]) });
    await new LotrClient({ apiKey: "k", fetch: mock.fetch }).movies.list();
    expect(mock.requests[0]?.url).toBe("https://the-one-api.dev/v2/movie");
  });

  it("honors a custom baseUrl (e.g. a staging deployment)", async () => {
    const mock = mockFetch({ body: envelope([]) });
    await new LotrClient({
      apiKey: "k",
      baseUrl: "https://staging.example.test/v2",
      fetch: mock.fetch,
    }).quotes.list();
    expect(mock.requests[0]?.url).toBe("https://staging.example.test/v2/quote");
  });

  it("requires telemetry.endpoint when telemetry.enabled is true", () => {
    expect(
      () => new LotrClient({ apiKey: "k", telemetry: { enabled: true } }),
    ).toThrow(ValidationError);

    expect(
      () =>
        new LotrClient({
          apiKey: "k",
          telemetry: { enabled: true, endpoint: "https://telemetry.example.test/collect" },
        }),
    ).not.toThrow();
  });
});
