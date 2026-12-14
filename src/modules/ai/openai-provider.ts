import { AICompletionOptions, LLMProvider } from './provider';

export class OpenAIProvider implements LLMProvider {
  public readonly name: string;
  private readonly apiKey: string;
  private readonly model: string;

  constructor(apiKey: string, model?: string) {
    this.apiKey = apiKey;
    this.model = model || process.env.OPENAI_MODEL || 'gpt-4o-mini';
    this.name = `openai:${this.model}`;
  }

  async complete(prompt: string, options?: AICompletionOptions): Promise<string> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 20000);

    try {
      const res = await fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${this.apiKey}`
        },
        signal: controller.signal,
        body: JSON.stringify({
          model: this.model,
          temperature: options?.temperature ?? 0.2,
          max_tokens: options?.maxTokens ?? 700,
          response_format: options?.jsonSchema ? { type: 'json_object' } : undefined,
          messages: [
            {
              role: 'system',
              content:
                'You are LabLink AI, an assistive healthcare diagnostics operations assistant. Never diagnose patients, prescribe drugs, or fabricate statistics. Answer strictly using the provided structured data.'
            },
            { role: 'user', content: prompt }
          ]
        })
      });

      if (!res.ok) {
        const text = await res.text().catch(() => '');
        throw new Error(`OpenAI request failed (${res.status}): ${text.slice(0, 200)}`);
      }

      const data = await res.json();
      return data?.choices?.[0]?.message?.content || '';
    } finally {
      clearTimeout(timer);
    }
  }
}
