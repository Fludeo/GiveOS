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
	},
	ZERNIO_API_KEY: {
		schema: (value) => value ?? ''
	},
	ZERNIO_WEBHOOK_SECRET: {
		schema: (value) => value ?? ''
	},
	ENABLE_CHAT_TEST: {
		schema: (value) => value ?? ''
	},
	VAPID_PUBLIC_KEY: {
		schema: (value) => value ?? ''
	},
	VAPID_PRIVATE_KEY: {
		schema: (value) => value ?? ''
	},
	VAPID_SUBJECT: {
		schema: (value) => value ?? ''
	},
	SUPERADMIN_EMAIL: {
		schema: (value) => value ?? ''
	},
	SUPERADMIN_BOOTSTRAP_PASSWORD: {
		schema: (value) => value ?? ''
	}
});
