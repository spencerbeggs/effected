// What GitHub accepts as cache keys, shared by the two modules that check them: `CacheKey`, whose segments make one,
// and `ActionCache`, which also takes plain strings and a ladder. Its own module so `ActionCache` reads the numbers
// without reaching `CacheKey`'s glob, walker and digest imports.

/** GitHub refuses a cache key longer than this. */
export const MAX_KEY_LENGTH = 512;

/** The most keys one lookup may name, the primary key included. */
export const MAX_KEYS = 10;
