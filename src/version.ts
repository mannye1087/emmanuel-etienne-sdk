/**
 * Kept in sync with `package.json`'s `version` by hand. Reading package.json
 * at runtime would be fragile across bundlers/browsers, so this is the
 * single source of truth for what the SDK reports about itself (telemetry,
 * user-agent-style strings, etc).
 */
export const SDK_VERSION = "1.0.0";
