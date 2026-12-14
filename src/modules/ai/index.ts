import { LLMProvider } from './provider';
import { DeterministicMockLLMProvider } from './mock-provider';
import { OpenAIProvider } from './openai-provider';
import { GeminiProvider } from './gemini-provider';

export interface AIProviderStatus {
  providerKey: 'openai' | 'gemini' | 'mock';
  modelName: string;
  isLiveExternal: boolean;
}

/**
 * Resolves the server-side AI provider from environment configuration.
 * Never exposes keys to the frontend; degrades safely to DeterministicMockLLMProvider
 * when external provider keys are unconfigured or during offline testing.
 */
export function getAIProvider(): LLMProvider {
  const preferred = (process.env.AI_PROVIDER || '').trim().toLowerCase();
  const openaiKey = process.env.OPENAI_API_KEY?.trim();
  const geminiKey = process.env.GEMINI_API_KEY?.trim();

  if (preferred === 'mock' || process.env.NODE_ENV === 'test') {
    return new DeterministicMockLLMProvider();
  }

  if ((preferred === 'openai' || !preferred) && openaiKey) {
    return new OpenAIProvider(openaiKey);
  }

  if ((preferred === 'gemini' || !preferred) && geminiKey) {
    return new GeminiProvider(geminiKey);
  }

  return new DeterministicMockLLMProvider();
}

export function getAIProviderStatus(): AIProviderStatus {
  const p = getAIProvider();
  if (p.name.startsWith('openai:')) {
    return { providerKey: 'openai', modelName: p.name, isLiveExternal: true };
  }
  if (p.name.startsWith('gemini:')) {
    return { providerKey: 'gemini', modelName: p.name, isLiveExternal: true };
  }
  return { providerKey: 'mock', modelName: p.name, isLiveExternal: false };
}

export * from './provider';
export * from './mock-provider';
export * from './openai-provider';
export * from './gemini-provider';
export * from './redaction';
