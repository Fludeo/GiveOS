import { defineEnvVars } from '@sveltejs/kit/env';

export const variables = defineEnvVars({
	AI_PROVIDER: {
		schema: (value) => value ?? ''
	},
	GEMINI_API_KEY: {
		schema: (value) => value ?? ''
	},
	GEMINI_MODEL: {
		schema: (value) => value ?? ''
	},
	OLLAMA_URL: {
		schema: (value) => value ?? ''
	},
	OLLAMA_MODEL: {
		schema: (value) => value ?? ''
	}
});
