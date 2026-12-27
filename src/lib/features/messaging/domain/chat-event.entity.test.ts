import { describe, expect, it } from 'vitest';
import {
	CHAT_EVENT_COLORS,
	CHAT_EVENT_COLOR_STYLES,
	CHAT_EVENT_TYPES,
	getChatEventCategory,
	isValidChatEventColor
} from './chat-event.entity';

describe('chat-event.entity', () => {
	it('clasifica todos los CHAT_EVENT_TYPES en una categoría válida', () => {
		const validCategories = new Set(['flow', 'team', 'business']);
		for (const type of CHAT_EVENT_TYPES) {
			expect(validCategories.has(getChatEventCategory(type))).toBe(true);
		}

		expect(getChatEventCategory('flow_transition')).toBe('flow');
		expect(getChatEventCategory('flow_reset')).toBe('flow');
		expect(getChatEventCategory('flow_on_message')).toBe('flow');
		expect(getChatEventCategory('bot_action')).toBe('flow');

		expect(getChatEventCategory('bot_paused')).toBe('team');
		expect(getChatEventCategory('bot_resumed')).toBe('team');
		expect(getChatEventCategory('human_message')).toBe('team');
		expect(getChatEventCategory('alert_acknowledged')).toBe('team');

		expect(getChatEventCategory('alert_triggered')).toBe('business');
		expect(getChatEventCategory('draft_discarded')).toBe('business');
		expect(getChatEventCategory('order_created')).toBe('business');
		expect(getChatEventCategory('order_confirmed')).toBe('business');
		expect(getChatEventCategory('order_cancelled')).toBe('business');
		expect(getChatEventCategory('custom_event')).toBe('business');
	});

	it('valida colores permitidos y define estilos completos para cada color', () => {
		for (const color of CHAT_EVENT_COLORS) {
			expect(isValidChatEventColor(color)).toBe(true);
			const style = CHAT_EVENT_COLOR_STYLES[color];
			expect(style.dot).toBeTruthy();
			expect(style.badge).toBeTruthy();
			expect(style.border).toBeTruthy();
			expect(style.label).toBeTruthy();
		}

		expect(isValidChatEventColor('neon')).toBe(false);
		expect(isValidChatEventColor('')).toBe(false);
		expect(isValidChatEventColor(null)).toBe(false);
		expect(isValidChatEventColor(123)).toBe(false);
	});
});
