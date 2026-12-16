export type AiRole = 'system' | 'user' | 'assistant' | 'tool';

export interface AiToolParameterProperty {
	type: string;
	description?: string;
	enum?: string[];
	items?: {
		type: string;
		properties?: Record<string, any>;
	};
}

export interface AiToolParameters {
	type: 'object';
	properties: Record<string, AiToolParameterProperty>;
	required?: string[];
}

export interface AiTool {
	name: string;
	description: string;
	parameters: AiToolParameters;
}

export interface AiToolCall {
	id: string;
	name: string;
	arguments: Record<string, any>;
}

export interface AiMessage {
	role: AiRole;
	content: string;
	toolCallId?: string;
	toolCalls?: AiToolCall[];
}

export type AiThinkingLevel = 'MINIMAL' | 'LOW' | 'MEDIUM' | 'HIGH';

export interface AiChatRequest {
	messages: AiMessage[];
	tools?: AiTool[];
	temperature?: number;
	topP?: number;
	maxOutputTokens?: number;
	/** TTL deseado (en segundos) para el caché explícito del prefijo (systemPrompt + tools). */
	cacheTtlSeconds?: number;
	/** Nivel de razonamiento (thinking) para modelos compatibles. */
	thinkingLevel?: AiThinkingLevel;
}

export interface AiTokenUsage {
	inputTokens: number;
	outputTokens: number;
	cachedTokens: number;
	totalTokens: number;
}

export interface AiChatResponse {
	content: string;
	toolCalls?: AiToolCall[];
	usage?: AiTokenUsage;
}

export interface AiProvider {
	readonly id: string; // 'ollama' | 'gemini' | 'openai'
	readonly model: string;
	chat(request: AiChatRequest): Promise<AiChatResponse>;
}
