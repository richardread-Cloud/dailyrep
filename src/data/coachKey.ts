// The Lifter's own Anthropic API key for the Coach (see coach.ts). Kept in this browser only, never in backups.
// Separate from coach.ts so screens can check for a key without loading the Claude SDK.

const KEY_STORE = 'dailyrep.claudeApiKey';

export const getClaudeKey = (): string => cleanKey(localStorage.getItem(KEY_STORE) ?? '');
/** Keys never contain spaces, so any that crept in when pasting (line breaks, spaces) are removed. */
export const cleanKey = (key: string): string => key.replace(/\s+/g, '');

/** Why a pasted key can't be right, or null if it looks like a full Anthropic API key. */
export function keyProblem(key: string): string | null {
  const k = cleanKey(key);
  if (/\.\.\.|…/.test(k)) return 'This is the shortened key shown in the Console’s key list, not the key itself. The full key is shown only once, when it’s created, so create a new key and copy it straight away.';
  if (k.startsWith('sk-ant-admin')) return 'This is an Admin key. Coach feedback needs a normal API key, created under API Keys.';
  if (k.startsWith('sk-ant-oat') || k.startsWith('sk-ant-ort')) return 'This is a Claude sign-in token, not an API key. Create an API key at console.anthropic.com under API Keys.';
  if (!k.startsWith('sk-ant-')) return 'That doesn’t look like an Anthropic API key. It starts with sk-ant-.';
  if (k.length < 60) return 'This key looks too short, as if only part of it was copied. Copy the whole key and paste it again.';
  return null;
}

export const setClaudeKey = (key: string): void => {
  const k = cleanKey(key);
  if (k) localStorage.setItem(KEY_STORE, k);
  else localStorage.removeItem(KEY_STORE);
};
