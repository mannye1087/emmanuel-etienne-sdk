import { describe, expect, it } from "vitest";

import {
  eq,
  neq,
  oneOf,
  notOneOf,
  exists,
  notExists,
  matches,
  notMatches,
  lt,
  lte,
  gt,
  gte,
} from "../src/query/filter.js";
import { buildQuery } from "../src/query/serialize.js";
import { ValidationError } from "../src/http/errors.js";
import type { Movie } from "../src/types.js";

describe("buildQuery — filters", () => {
  it("serializes every operator to the API's documented syntax", () => {
    expect(buildQuery({ filter: { name: eq("Gandalf") } })).toBe("name=Gandalf");
    expect(buildQuery({ filter: { name: neq("Frodo") } })).toBe("name!=Frodo");
    expect(buildQuery({ filter: { race: oneOf("Hobbit", "Human") } })).toBe(
      "race=Hobbit,Human",
    );
    expect(buildQuery({ filter: { race: notOneOf("Orc", "Goblin") } })).toBe(
      "race!=Orc,Goblin",
    );
    expect(buildQuery({ filter: { name: exists() } })).toBe("name");
    expect(buildQuery({ filter: { name: notExists() } })).toBe("!name");
    expect(buildQuery({ filter: { name: matches(/foot/i) } })).toBe(
      "name=/foot/i",
    );
    expect(buildQuery({ filter: { name: notMatches(/foot/i) } })).toBe(
      "name!=/foot/i",
    );
    expect(buildQuery({ filter: { budgetInMillions: lt(100) } })).toBe(
      "budgetInMillions<100",
    );
    expect(buildQuery({ filter: { budgetInMillions: lte(100) } })).toBe(
      "budgetInMillions<=100",
    );
    expect(buildQuery({ filter: { academyAwardWins: gt(0) } })).toBe(
      "academyAwardWins>0",
    );
    expect(buildQuery({ filter: { runtimeInMinutes: gte(160) } })).toBe(
      "runtimeInMinutes>=160",
    );
  });

  it("treats a bare value as equality and a bare RegExp as a match", () => {
    expect(buildQuery<Movie>({ filter: { name: "The Two Towers" } })).toBe(
      "name=The%20Two%20Towers",
    );
    expect(buildQuery<Movie>({ filter: { name: /tower/i } })).toBe(
      "name=/tower/i",
    );
    expect(buildQuery<Movie>({ filter: { academyAwardWins: 11 } })).toBe(
      "academyAwardWins=11",
    );
  });

  it("percent-encodes values but leaves operators raw", () => {
    expect(buildQuery({ filter: { dialog: eq("You shall not pass!") } })).toBe(
      "dialog=You%20shall%20not%20pass!",
    );
    expect(buildQuery({ filter: { name: neq("Sam & Frodo") } })).toBe(
      "name!=Sam%20%26%20Frodo",
    );
  });

  it("encodes slashes inside regex patterns so they can't terminate the pattern early", () => {
    expect(buildQuery({ filter: { dialog: matches(/either\/or/) } })).toBe(
      "dialog=/either%5C%2For/",
    );
  });

  it("combines multiple filter fields with &", () => {
    const query = buildQuery<Movie>({
      filter: { academyAwardWins: gt(0), runtimeInMinutes: gte(160) },
    });
    expect(query).toBe("academyAwardWins>0&runtimeInMinutes>=160");
  });

  it("skips undefined filter entries", () => {
    expect(buildQuery<Movie>({ filter: { name: undefined } })).toBe("");
  });

  it("rejects list values containing commas (the API cannot escape them)", () => {
    expect(() =>
      buildQuery({ filter: { name: oneOf("The Fellowship, sort of") } }),
    ).toThrow(ValidationError);
  });

  it("rejects empty oneOf/notOneOf lists", () => {
    expect(() => buildQuery({ filter: { name: oneOf() } })).toThrow(
      ValidationError,
    );
  });

  it("rejects regex patterns containing commas", () => {
    expect(() => buildQuery({ filter: { name: matches(/a,b/) } })).toThrow(
      ValidationError,
    );
  });
});

describe("buildQuery — sorting and pagination", () => {
  it("serializes sort as field:direction, defaulting to ascending", () => {
    expect(buildQuery<Movie>({ sortBy: "name" })).toBe("sort=name:asc");
    expect(buildQuery<Movie>({ sortBy: "name", sortDirection: "desc" })).toBe(
      "sort=name:desc",
    );
  });

  it("rejects sortDirection without sortBy", () => {
    expect(() => buildQuery({ sortDirection: "asc" })).toThrow(ValidationError);
  });

  it("serializes limit, page, and offset", () => {
    expect(buildQuery({ limit: 100 })).toBe("limit=100");
    expect(buildQuery({ page: 2 })).toBe("page=2");
    expect(buildQuery({ offset: 3 })).toBe("offset=3");
    expect(buildQuery({ limit: 5, page: 2, offset: 0 })).toBe(
      "limit=5&page=2&offset=0",
    );
  });

  it("rejects non-positive or fractional pagination values", () => {
    expect(() => buildQuery({ limit: 0 })).toThrow(ValidationError);
    expect(() => buildQuery({ limit: -1 })).toThrow(ValidationError);
    expect(() => buildQuery({ limit: 1.5 })).toThrow(ValidationError);
    expect(() => buildQuery({ page: 0 })).toThrow(ValidationError);
    expect(() => buildQuery({ offset: -1 })).toThrow(ValidationError);
  });

  it("combines filters, sort, and pagination in one query string", () => {
    const query = buildQuery<Movie>({
      filter: { runtimeInMinutes: gte(160) },
      sortBy: "runtimeInMinutes",
      sortDirection: "desc",
      limit: 2,
      page: 1,
    });
    expect(query).toBe(
      "runtimeInMinutes>=160&sort=runtimeInMinutes:desc&limit=2&page=1",
    );
  });

  it("returns an empty string when there is nothing to send", () => {
    expect(buildQuery()).toBe("");
    expect(buildQuery({})).toBe("");
    expect(buildQuery({ filter: {} })).toBe("");
  });
});
