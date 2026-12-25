/**
 * dsh-subagent-metrics — host half.
 *
 * The whole feature is presentation: the client half registers one atomic
 * Tool view (`tool.call.toolview`) keyed by the subagent delegation tool names
 * and renders a compact execution-metrics bar under the stock result card.
 *
 * So this host half owns no service, no tool and no projection. It exists
 * because the Loader needs a resolvable host entry for the package row: the
 * client module system locates `package.json` through the row's module
 * location, which is the host half's own path.
 */

/** Stable plugin name. */
export const name = 'subagent-metrics';

/** No host services are required — composition is entirely client-side. */
export const inject = [];

/**
 * Host body: intentionally empty.
 */
export function apply() {}
