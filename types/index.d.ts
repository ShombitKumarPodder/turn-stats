/** Every token of the session so far, main replies and subagents together. */
export type Total = { input: number; output: number }

declare module 'claude-code' {
  interface PluginState {
    'turn-stats': { total: Total }
  }
}
