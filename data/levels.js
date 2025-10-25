/**
 * Compatibility shim for legacy imports.
 * Forward all exports to the new levels_v2.js to avoid "module not defined" errors
 * when some parts of the app (or cached builds) still require('./levels.js').
 */
module.exports = require('./levels_v2.js');