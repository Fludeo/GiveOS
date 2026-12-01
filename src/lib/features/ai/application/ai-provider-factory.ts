import {
	AI_PROVIDER,
	GEMINI_API_KEY,
	GEMINI_MODEL,
	OLLAMA_MODEL,
	OLLAMA_URL
} from '$app/env/private';
import type { AiProvider } from '../domain/ai-provider.interface';
import { OllamaAiProvider } from '../infrastructure/ollama-ai-provider';
import { GeminiAiProvider } from '../infrastructure/gemini-ai-provider';

export type AiProviderType = 'ollama' | 'gemini';

export function getDefaultAiProviderType(): AiProviderType {
	const raw = (AI_PROVIDER || process.env.AI_PROVIDER || 'ollama').toLowerCase().trim();
	return raw === 'gemini' ? 'gemini' : 'ollama';
}

export function getAiProvider(overrideProvider?: AiProviderType): AiProvider {
	const providerType = overrideProvider || getDefaultAiProviderType();

	switch (providerType) {
		case 'gemini':
			return new GeminiAiProvider({
				apiKey: GEMINI_API_KEY || process.env.GEMINI_API_KEY,
				model: GEMINI_MODEL || process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite'
			});

		case 'ollama':
		default:
			return new OllamaAiProvider({
				baseUrl: OLLAMA_URL || process.env.OLLAMA_URL || 'http://127.0.0.1:11434',
				model: OLLAMA_MODEL || process.env.OLLAMA_MODEL || 'gemma4:e2b'
			});
	}
}
