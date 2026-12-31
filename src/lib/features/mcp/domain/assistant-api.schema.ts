import { z } from 'zod';
import {
	draftActionSchema,
	draftEntityTypeSchema,
	draftScopeSchema
} from '#lib/features/drafts/domain/draft.entity';

export const assistantDraftGetQuerySchema = z.object({
	businessId: z.string().min(1).optional(),
	sessionId: z.string().min(1).nullable().optional(),
	scope: draftScopeSchema.optional()
});

export const assistantDraftEntryInputSchema = z.object({
	entryId: z.string().optional(),
	entityType: draftEntityTypeSchema,
	action: draftActionSchema.default('create'),
	targetId: z.string().nullable().optional(),
	data: z.record(z.string(), z.any()).default({}),
	merge: z.boolean().optional()
});

export const assistantDraftPostSchema = z.discriminatedUnion('action', [
	z.object({
		action: z.literal('generate_mcp_key'),
		businessId: z.string().optional(),
		durationDays: z.coerce.number().positive().nullable().optional()
	}),
	z.object({
		action: z.literal('rotate_mcp_key'),
		businessId: z.string().optional(),
		durationDays: z.coerce.number().positive().nullable().optional()
	}),
	z.object({
		action: z.literal('revoke_mcp_key'),
		businessId: z.string().optional()
	}),
	z.object({
		action: z.literal('commit'),
		businessId: z.string().optional(),
		sessionId: z.string().nullable().optional(),
		draftId: z.string().min(1).nullable().optional(),
		scope: draftScopeSchema.nullable().optional()
	}),
	z.object({
		action: z.literal('clear'),
		businessId: z.string().optional(),
		sessionId: z.string().nullable().optional(),
		draftId: z.string().min(1).nullable().optional(),
		scope: draftScopeSchema.nullable().optional()
	}),
	z.object({
		action: z.literal('remove_entry'),
		businessId: z.string().optional(),
		sessionId: z.string().nullable().optional(),
		draftId: z.string().min(1).nullable().optional(),
		scope: draftScopeSchema.nullable().optional(),
		entryId: z.string().min(1, 'entryId es requerido')
	}),
	z.object({
		action: z.literal('upsert_entry'),
		businessId: z.string().optional(),
		sessionId: z.string().nullable().optional(),
		draftId: z.string().min(1).nullable().optional(),
		scope: draftScopeSchema.nullable().optional(),
		entry: assistantDraftEntryInputSchema
	}),
	z.object({
		action: z.literal('upsert_batch'),
		businessId: z.string().optional(),
		sessionId: z.string().nullable().optional(),
		entries: z.array(assistantDraftEntryInputSchema).min(1)
	})
]);

export const assistantChatHistoryMessageSchema = z.object({
	role: z.enum(['user', 'assistant']),
	text: z.string()
});

export const assistantChatPostSchema = z.object({
	businessId: z.string().min(1, 'businessId es requerido'),
	messageText: z.string().trim().min(1, 'messageText es requerido'),
	chatHistory: z.array(assistantChatHistoryMessageSchema).default([]),
	sessionId: z.string().nullable().optional(),
	assistantSessionId: z.string().nullable().optional(),
	persistSession: z.boolean().default(false),
	aiProvider: z.enum(['ollama', 'gemini']).optional(),
	currentRoute: z.string().max(200).nullable().optional(),
	activeDraftScope: draftScopeSchema.nullable().optional()
});

export type AssistantDraftPostInput = z.input<typeof assistantDraftPostSchema>;
export type AssistantDraftPostPayload = z.infer<typeof assistantDraftPostSchema>;
export type AssistantChatPostInput = z.input<typeof assistantChatPostSchema>;
export type AssistantChatPostPayload = z.infer<typeof assistantChatPostSchema>;
