import type { AiProvider } from '../domain/ai-provider.interface';
import { OllamaAiProvider } from '../infrastructure/ollama-ai-provider';
import { GeminiAiProvider } from '../infrastructure/gemini-ai-provider';

export type AiProviderType = 'ollama' | 'gemini';

export function getDefaultAiProviderType(): AiProviderType {
	const raw = (process.env.AI_PROVIDER || 'ollama').toLowerCase().trim();
	return raw === 'gemini' ? 'gemini' : 'ollama';
}

export function getAiProvider(overrideProvider?: AiProviderType): AiProvider {
	const providerType = overrideProvider || getDefaultAiProviderType();

	switch (providerType) {
		case 'gemini':
			return new GeminiAiProvider({
				apiKey: process.env.GEMINI_API_KEY,
				model: process.env.GEMINI_MODEL || 'gemini-2.0-flash'
			});

		case 'ollama':
		default:
			return new OllamaAiProvider({
				baseUrl: process.env.OLLAMA_URL || 'http://127.0.0.1:11434',
				model: process.env.OLLAMA_MODEL || 'gemma4:e2b'
			});
	}
}
