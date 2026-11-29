import OpenAI from 'openai';
import { readSecrets, readAiConfig, readBusinessConfig } from './config.js';
import { buildPrompt } from './prompt.js';
import { isVercel } from './runtime.js';

export async function getReply(messages) {
  const [apiKey, ai, business] = await Promise.all([
    isVercel ? Promise.resolve(process.env.OPENAI_API_KEY?.trim()) : readSecrets().then(secrets => secrets.openaiApiKey),
    readAiConfig(), readBusinessConfig()
  ]);
  if (!apiKey) {
    const error = new Error('OpenAI API-ключ не настроен');
    error.code = 'KEY_MISSING';
    throw error;
  }
  const client = new OpenAI({ apiKey, timeout: 30000, maxRetries: 0 });
  const response = await client.responses.create({
    model: ai.model,
    instructions: buildPrompt(business),
    input: messages.slice(-20),
    max_output_tokens: ai.maxOutputTokens,
    store: false
  });
  if (!response.output_text?.trim()) throw new Error('EMPTY_RESPONSE');
  return response.output_text;
}
