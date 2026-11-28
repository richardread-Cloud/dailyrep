// The Lifter's own Anthropic API key for the Coach (see coach.ts). Kept in this browser only, never in backups.
// Separate from coach.ts so screens can check for a key without loading the Claude SDK.

const KEY_STORE = 'dailyrep.claudeApiKey';

export const getClaudeKey = (): string => localStorage.getItem(KEY_STORE) ?? '';
export const setClaudeKey = (key: string): void => {
  const k = key.trim();
  if (k) localStorage.setItem(KEY_STORE, k);
  else localStorage.removeItem(KEY_STORE);
};
