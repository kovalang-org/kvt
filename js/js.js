// tools/module.mjs binds this import to each terminal, not to a process-wide provider.
/**
 * @param {number} code
 * @param {number} preceding
 * @returns {number}
 */
export function properties(code, preceding) { throw new Error('unbound width provider') }

/** @returns {number} */
export function windowFlags() { throw new Error('unbound window options') }
