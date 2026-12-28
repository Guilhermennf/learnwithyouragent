// The AI services this app can talk to with a key of the learner. All of them understand the same kind of request,
// except Claude, which has its own. See src/server/agent.
import { later } from './i18n.ts';

export type Service = {
  id: string; label: string; /** where requests go */ url: string; /** the page on which the learner makes a key */ keys?: string;
  /** Which model to start with: the first pattern that fits, and of those the newest. The learner can choose another. */ prefer: RegExp[];
  /** runs on the learner's own computer: no key and no internet */ local?: true; /** where to get it, and what it is, for somebody who does not have it */ site?: string; about?: string;
  /** has a free plan, on which the service may learn from what people send */ free?: true;
};

export const SERVICES: Service[] = [
  { id: 'gemini', label: 'Google Gemini', url: 'https://generativelanguage.googleapis.com/v1beta/openai', keys: 'https://aistudio.google.com/apikey', prefer: [/gemini-helium/, /gemini-[\d.]+-hydrogen/, /gemini-[\d.]+-flash/, /gemini/], free: true },
  { id: 'openai', label: 'OpenAI', url: 'https://api.openai.com/v1', keys: 'https://platform.openai.com/api-keys', prefer: [/^gpt-[\d.]+-sol$/, /^gpt-[\d.]+-terra$/, /^gpt-[\d.]+$/, /^gpt-/] },
  { id: 'anthropic', label: 'Claude API', url: 'https://api.anthropic.com', keys: 'https://platform.claude.com/settings/keys', prefer: [/^claude-opus-5-6$/, /^claude-opus-/, /^claude-/] },
  { id: 'xai', label: 'Grok', url: 'https://api.x.ai/v1', keys: 'https://console.x.ai', prefer: [/^grok-[\d.]+$/, /^grok-\d/, /^grok-/] },
  { id: 'deepseek', label: 'DeepSeek', url: 'https://api.deepseek.com/v1', keys: 'https://platform.deepseek.com/api_keys', prefer: [/^deepseek-flash$/, /^deepseek-/] },
  { id: 'mistral', label: 'Mistral', url: 'https://api.mistral.ai/v1', keys: 'https://console.mistral.ai/api-keys', prefer: [/^mistral-large-latest$/, /^mistral-large-/, /^mistral-/] },
  { id: 'groq', label: 'Groq', url: 'https://api.groq.com/openai/v1', keys: 'https://console.groq.com/keys', prefer: [/gpt-oss-\d+b$/, /llama-.*70b/, /qwen/] },
  { id: 'ollama', label: 'Ollama', url: 'http://127.0.0.1:11434/v1', prefer: [/./], local: true, site: 'https://ollama.com/download', about: later('An AI on this computer: free, private and without internet. It needs a strong computer. Install it, open it and choose a model.') },
  { id: 'lmstudio', label: 'LM Studio', url: 'http://127.0.0.1:1234/v1', prefer: [/./], local: true },
];
/** Any other service that answers like OpenAI does. The learner gives its address. */
export const OTHER = 'other';

/** Models that do something else: they draw, listen, only sort texts, or cost much more than this app needs. */
const NOT_FOR_TALKING = /(^|[-/_:.])(pro|cyber|batch|audio|realtime|transcribe|tts|speech|voice|image|vision|video|imagine|search|codex|code|coder|embed\w*|moderation|guard|safeguard|instruct|ocr|rerank|nano|mini|tiny|legal|whisper|veo|imagen|lyria|aqa|robotics|computer|deep-research)([-/_:.\d]|$)/i;
const version = (id: string) => (id.match(/\d+(\.\d+)?/)?.[0] ?? '0').split('.').map(Number);

/** The model a new connection starts with, or '' when the service offers none that fits. */
export function pickModel(prefer: RegExp[], models: { id: string; created?: number }[]): string {
  const fit = models.filter(m => !NOT_FOR_TALKING.test(m.id)), all = fit.length ? fit : models.filter(m => !/embed|whisper|tts|rerank/i.test(m.id));
  for (const like of prefer) {
    const best = all.filter(m => like.test(m.id)).sort((a, b) => {
      const [x, y] = [version(a.id), version(b.id)];
      return y[0] - x[0] || (y[1] ?? 0) - (x[1] ?? 0) || (b.created ?? 0) - (a.created ?? 0) || a.id.length - b.id.length;
    })[0];
    if (best) return best.id;
  }
  return all[0]?.id ?? '';
}
