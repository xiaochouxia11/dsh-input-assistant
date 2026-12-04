/**
 * dsh-input-assistant — host half.
 *
 * Everything this plugin shows lives in the client module: the tool-row
 * context control, the per-conversation input history and the local
 * completion hint. The host keeps one registered row so the plugin can be
 * listed, enabled and disabled like any other bundle, and so disabling the
 * row is enough to put the composer back exactly as it was.
 *
 * Deliberately no routes, no tools, no timers: the history never leaves the
 * browser, and no draft text is ever sent anywhere for a completion.
 */

export const name = 'dsh-input-assistant';

/** Nothing to install on the host. */
export function apply() {}
