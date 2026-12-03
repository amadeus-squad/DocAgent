import Groq from 'groq-sdk';
import { ZodError } from 'zod';
import type { Action, AgentResult, Language } from '../shared/types.js';
import { validateActionResult, providerSchema } from './text.js';
import { buildSystemPrompt } from './prompts.js';

export type Completion = (input: {
  system: string; user: string; action: Action; repair?: string;
}) => Promise<string>;

async function groqCompletion(input: Parameters<Completion>[0]): Promise<string> {
  if (!process.env.GROQ_API_KEY || !process.env.GROQ_MODEL) throw new Error('GROQ_CONFIG');
  const client = new Groq({ apiKey: process.env.GROQ_API_KEY, timeout: 60_000, maxRetries: 0 });
  const response = await client.chat.completions.create({
    model: process.env.GROQ_MODEL,
    temperature: 0.1,
    max_tokens: input.user.length < 4000 ? 3000 : 6000,
    response_format: ['openai/gpt-oss-120b', 'openai/gpt-oss-20b', 'qwen/qwen3.8-27b'].includes(process.env.GROQ_MODEL)
      ? { type: 'json_schema', json_schema: { name: `docagent_${input.action}`, strict: true, schema: providerSchema(input.action) } }
      : { type: 'json_object' },
    messages: [
      { role: 'system', content: input.system },
      { role: 'user', content: input.user },
      ...(input.repair ? [{
        role: 'system' as const,
        content: `Your previous response failed validation: ${input.repair}. Generate the complete JSON again.
Copy evidence and original passages exactly from the source. Follow the task schema strictly.`,
      }] : []),
    ],
  }).catch(error => {
    // Groq can reject a generated candidate itself (HTTP 400), before Zod sees it.
    // This is a model validation failure, not an invalid key/model configuration.
    const providerCode = error?.error?.error?.code || error?.error?.code;
    if (providerCode === 'json_validate_failed') {
      throw Object.assign(new Error('AI_CONTRACT'), {
        detail: `Groq rejected the generated JSON. Follow the ${input.action} schema exactly. ${
          ['verify', 'chat'].includes(input.action) ? '' : 'issues MUST be [] and must contain no entries.'
        } ${['correct', 'simplify', 'chat'].includes(input.action) ? 'Return only disjoint editorial suggestions, never fix factual contradictions.' : 'suggestions MUST be [].'}`,
      });
    }
    throw error;
  });
  const choice = response.choices[0];
  if (!choice?.message.content || choice.finish_reason === 'length') throw new Error('AI_FORMAT');
  return choice.message.content;
}

export async function runAgents(
  action: Action, content: string, language: Language, request: string,
  selection = '', complete: Completion = groqCompletion,
  conversation: { request: string; answer: string }[] = [],
): Promise<AgentResult> {
  if (selection && !content.includes(selection)) throw new Error('AI_SELECTION');
  const input = {
    action,
    system: buildSystemPrompt(action, language),
    user: JSON.stringify({ document: content, request, selection, conversation }),
  };
  let repair: string | undefined;
  // A single bounded repair attempt, only for invalid model output (not provider errors).
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const raw = await complete({ ...input, repair });
      let parsed: unknown;
      try { parsed = JSON.parse(raw); } catch { throw new Error('AI_FORMAT'); }
      return validateActionResult(action, content, parsed, selection, language);
    } catch (error) {
      const validationError = error instanceof ZodError || (error instanceof Error && ['AI_FORMAT', 'AI_GROUNDING', 'AI_CONTRACT', 'AI_SELECTION'].includes(error.message));
      if (!validationError) throw error;
      repair = error instanceof ZodError
        ? error.issues.map(i => `${i.path.join('.')}: ${i.message}`).join('; ').slice(0, 1500)
        : `${(error as Error).message}: ${(error as { detail?: string }).detail || 'Follow the exact output contract and copy source passages verbatim.'}`;
      if (attempt === 1) throw new Error(error instanceof ZodError ? 'AI_FORMAT' : (error as Error).message);
    }
  }
  throw new Error('AI_FORMAT');
}
