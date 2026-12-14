import { AICompletionOptions, LLMProvider } from './provider';

export class GeminiProvider implements LLMProvider {
  public readonly name: string;
  private readonly apiKey: string;
  private readonly model: string;

  constructor(apiKey: string, model?: string) {
    this.apiKey = apiKey;
    this.model = model || process.env.GEMINI_MODEL || 'gemini-2.5-flash';
    this.name = `gemini:${this.model}`;
  }

  async complete(prompt: string, options?: AICompletionOptions): Promise<string> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 20000);

    try {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
        this.model
      )}:generateContent?key=${encodeURIComponent(this.apiKey)}`;

      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          contents: [
            {
              role: 'user',
              parts: [
                {
                  text:
                    'SYSTEM INSTRUCTION: You are LabLink AI, an assistive laboratory operations & safety assistant. Never diagnose patients or invent numbers not present in the context.\n\n' +
                    prompt
                }
              ]
            }
          ],
          generationConfig: {
            temperature: options?.temperature ?? 0.2,
            maxOutputTokens: options?.maxTokens ?? 700,
            responseMimeType: options?.jsonSchema ? 'application/json' : 'text/plain'
          }
        })
      });

      if (!res.ok) {
        const text = await res.text().catch(() => '');
        throw new Error(`Gemini request failed (${res.status}): ${text.slice(0, 200)}`);
      }

      const data = await res.json();
      return data?.candidates?.[0]?.content?.parts?.[0]?.text || '';
    } finally {
      clearTimeout(timer);
    }
  }
}
