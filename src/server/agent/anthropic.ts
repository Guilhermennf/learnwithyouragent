// Claude with an API key, through the official package of Anthropic. It is only loaded when somebody uses it.
// Learners with a Claude plan do not need this: Claude Code uses the plan, see programs.ts.
import type { AgentRequest, Answer } from '../../core/agents.ts';
import { HintError } from '../../core/jobs.ts';
import { t } from '../../shared/i18n.ts';
import { cutOff, down, noCredit, noKey, noModel, odd, silent, slow, tooMuch, type Model, type Reach, type Send } from './service.ts';

const load = async (to: Reach, send?: Send) => { const { default: Anthropic } = await import('@anthropic-ai/sdk'); return { Anthropic, client: new Anthropic({ apiKey: to.key, authToken: null, baseURL: to.url, maxRetries: 1, timeout: 240_000, fetch: send }) }; };

async function plainly<T>(to: Reach, model: string, work: (tools: Awaited<ReturnType<typeof load>>) => Promise<T>, send?: Send): Promise<T> {
  const tools = await load(to, send), { Anthropic } = tools;
  try { return await work(tools); } catch (e) {
    if (e instanceof Anthropic.APIUserAbortError || e instanceof HintError) throw e;
    if (e instanceof Anthropic.APIConnectionTimeoutError) throw slow();
    if (e instanceof Anthropic.APIConnectionError) throw silent(to.label);
    if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError) throw noKey(to.label);
    if (e instanceof Anthropic.PaymentRequiredError) throw noCredit(to.label);
    if (e instanceof Anthropic.NotFoundError) throw noModel(to.label, model);
    if (e instanceof Anthropic.RateLimitError) throw tooMuch(to.label);
    if (e instanceof Anthropic.InternalServerError) throw down(to.label);
    if (e instanceof Anthropic.APIError) throw /credit balance/i.test(e.message) ? noCredit(to.label) : odd(to.label, (e.error as { error?: { message?: string } } | undefined)?.error?.message ?? e.message);
    throw e;
  }
}

export const claudeModels = (to: Reach, send?: Send): Promise<Model[]> => plainly(to, '', async ({ client }) => (await client.models.list({ limit: 100 })).data.map(m => ({ id: m.id, created: Date.parse(m.created_at) / 1000 })), send);

export const askClaude = (to: Reach, { system, prompt, schema, quick, signal }: AgentRequest, model: string, send?: Send): Promise<Answer> => plainly(to, model, async ({ client }) => {
  const reply = await client.beta.messages.create({
    model, max_tokens: 16_000, system, messages: [{ role: 'user', content: prompt }],
    output_config: { format: { type: 'json_schema', schema: schema as Record<string, unknown> }, ...(/-4-5/.test(model) ? {} : { effort: quick ? 'low' : 'medium' }) },
    // When a safety filter stops a request by mistake, Anthropic answers it with another Claude model.
    ...(/^claude-(opus|sonnet|fable)-5/.test(model) ? { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' as const } : {}),
  }, { signal });
  if (reply.stop_reason === 'refusal') throw new HintError(t('Claude declined this request.'), t('Try other words, or choose another model in Settings.'));
  if (reply.stop_reason === 'max_tokens' || reply.stop_reason === 'model_context_window_exceeded') throw cutOff(to.label);
  const text = reply.stop_reason === 'schema_enforcement_failed' ? '' : reply.content.flatMap(b => (b.type === 'text' ? [b.text] : [])).join(''); // an empty text makes the app ask once more
  const { input_tokens, cache_creation_input_tokens, cache_read_input_tokens, output_tokens } = reply.usage;
  return { answer: text, model: reply.model, tokens: { in: input_tokens + (cache_creation_input_tokens ?? 0) + (cache_read_input_tokens ?? 0), out: output_tokens } };
}, send);
