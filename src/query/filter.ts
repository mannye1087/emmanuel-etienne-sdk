/**
 * Typed filter conditions.
 *
 * The One API filters by casting URL-parameter expressions to MongoDB lookup
 * expressions (`?budgetInMillions<100`, `?name=/King/i`, ...). Hand-writing
 * those strings is error-prone, so the SDK exposes small factory functions
 * (`gt(0)`, `oneOf("a", "b")`, `matches(/king/i)`) that produce declarative
 * {@link FilterCondition} values. Serialization to the wire format lives in
 * `serialize.ts`, so if the API's query syntax ever changes only that one
 * module needs to change.
 */

/** Values that can appear in a filter expression. */
export type FilterValue = string | number | boolean;

export type FilterOperator =
  | "eq"
  | "neq"
  | "in"
  | "nin"
  | "exists"
  | "notExists"
  | "regex"
  | "notRegex"
  | "lt"
  | "lte"
  | "gt"
  | "gte";

/** A single declarative filter condition, produced by the factory functions below. */
export interface FilterCondition {
  readonly operator: FilterOperator;
  readonly value?: FilterValue | FilterValue[] | RegExp;
}

/**
 * A filter over the fields of model `T`.
 *
 * Keys are restricted to `T`'s own fields, so typos like
 * `{ budgetInMilions: lt(100) }` fail at compile time. As shorthands, a bare
 * value means "equals" and a bare RegExp means "matches":
 *
 * ```ts
 * { name: "The Two Towers" }            // equivalent to { name: eq("The Two Towers") }
 * { name: /tower/i }                    // equivalent to { name: matches(/tower/i) }
 * { academyAwardWins: gt(0) }
 * ```
 */
export type Filter<T> = {
  [K in keyof T]?: FilterValue | RegExp | FilterCondition | undefined;
};

/** Field equals value. `{ name: eq("Gandalf") }` → `?name=Gandalf` */
export const eq = (value: FilterValue): FilterCondition => ({
  operator: "eq",
  value,
});

/** Field does not equal value. → `?name!=Frodo` */
export const neq = (value: FilterValue): FilterCondition => ({
  operator: "neq",
  value,
});

/** Field is one of the given values. → `?race=Hobbit,Human` */
export const oneOf = (...values: FilterValue[]): FilterCondition => ({
  operator: "in",
  value: values,
});

/** Field is none of the given values. → `?race!=Orc,Goblin` */
export const notOneOf = (...values: FilterValue[]): FilterCondition => ({
  operator: "nin",
  value: values,
});

/** Field is present on the document. → `?name` */
export const exists = (): FilterCondition => ({ operator: "exists" });

/** Field is absent from the document. → `?!name` */
export const notExists = (): FilterCondition => ({ operator: "notExists" });

/** Field matches a regular expression. → `?name=/foot/i` */
export const matches = (pattern: RegExp): FilterCondition => ({
  operator: "regex",
  value: pattern,
});

/** Field does not match a regular expression. → `?name!=/foot/i` */
export const notMatches = (pattern: RegExp): FilterCondition => ({
  operator: "notRegex",
  value: pattern,
});

/** Field is less than value. → `?budgetInMillions<100` */
export const lt = (value: number): FilterCondition => ({
  operator: "lt",
  value,
});

/** Field is less than or equal to value. → `?budgetInMillions<=100` */
export const lte = (value: number): FilterCondition => ({
  operator: "lte",
  value,
});

/** Field is greater than value. → `?academyAwardWins>0` */
export const gt = (value: number): FilterCondition => ({
  operator: "gt",
  value,
});

/** Field is greater than or equal to value. → `?runtimeInMinutes>=160` */
export const gte = (value: number): FilterCondition => ({
  operator: "gte",
  value,
});

/** Normalize the shorthand forms (bare value, bare RegExp) to a FilterCondition. */
export function toCondition(
  input: FilterValue | RegExp | FilterCondition,
): FilterCondition {
  if (input instanceof RegExp) return matches(input);
  if (typeof input === "object") return input;
  return eq(input);
}
