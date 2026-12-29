export const VOICE_SETTINGS_STORAGE_KEY = 'giveos_voice_settings_v2';

export interface VoiceSettings {
	sendPhrase: string;
	clearPhrase: string;
	pttShortcut: string;
	lockShortcut: string;
}

export const DEFAULT_VOICE_SETTINGS: VoiceSettings = {
	sendPhrase: 'enviar',
	clearPhrase: 'borrar',
	pttShortcut: 'Ctrl+Space',
	lockShortcut: 'Ctrl+Shift+Space'
};

export type VoiceTranscriptCommand =
	| { kind: 'delete_words'; remainingText: string }
	| { kind: 'clear_all' }
	| { kind: 'submit'; cleanedText: string }
	| { kind: 'append'; text: string };

const SPANISH_NUMBERS: Record<string, number> = {
	uno: 1,
	una: 1,
	un: 1,
	dos: 2,
	tres: 3,
	cuatro: 4,
	cinco: 5,
	seis: 6,
	siete: 7,
	ocho: 8,
	nueve: 9,
	diez: 10,
	once: 11,
	doce: 12,
	trece: 13,
	catorce: 14,
	quince: 15,
	dieciseis: 16,
	dieciséis: 16,
	diecisiete: 17,
	dieciocho: 18,
	diecinueve: 19,
	veinte: 20
};

export function loadVoiceSettings(): VoiceSettings {
	if (typeof window === 'undefined') return { ...DEFAULT_VOICE_SETTINGS };
	try {
		const raw = localStorage.getItem(VOICE_SETTINGS_STORAGE_KEY);
		if (!raw) return { ...DEFAULT_VOICE_SETTINGS };
		const parsed = JSON.parse(raw);
		return {
			sendPhrase:
				typeof parsed.sendPhrase === 'string' && parsed.sendPhrase.trim()
					? parsed.sendPhrase.trim()
					: DEFAULT_VOICE_SETTINGS.sendPhrase,
			clearPhrase:
				typeof parsed.clearPhrase === 'string' && parsed.clearPhrase.trim()
					? parsed.clearPhrase.trim()
					: DEFAULT_VOICE_SETTINGS.clearPhrase,
			pttShortcut:
				typeof parsed.pttShortcut === 'string' && parsed.pttShortcut.trim()
					? parsed.pttShortcut.trim()
					: DEFAULT_VOICE_SETTINGS.pttShortcut,
			lockShortcut:
				typeof parsed.lockShortcut === 'string' && parsed.lockShortcut.trim()
					? parsed.lockShortcut.trim()
					: DEFAULT_VOICE_SETTINGS.lockShortcut
		};
	} catch {
		return { ...DEFAULT_VOICE_SETTINGS };
	}
}

export function saveVoiceSettings(settings: VoiceSettings): void {
	if (typeof window === 'undefined') return;
	try {
		localStorage.setItem(VOICE_SETTINGS_STORAGE_KEY, JSON.stringify(settings));
	} catch {
		// Ignorar
	}
}

export function escapeRegExp(str: string): string {
	return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function parseSpanishCount(raw: string): number | null {
	const clean = raw.trim().toLowerCase();
	if (/^\d+$/.test(clean)) {
		const n = Number(clean);
		return n > 0 && n <= 100 ? n : null;
	}
	return SPANISH_NUMBERS[clean] ?? null;
}

export function formatKeyCombo(e: KeyboardEvent): string | null {
	const key = e.code === 'Space' ? 'Space' : e.key.length === 1 ? e.key.toUpperCase() : e.key;
	if (['Control', 'Shift', 'Alt', 'Meta'].includes(key)) return null;
	const parts: string[] = [];
	if (e.ctrlKey) parts.push('Ctrl');
	if (e.altKey) parts.push('Alt');
	if (e.shiftKey) parts.push('Shift');
	if (e.metaKey) parts.push('Meta');
	parts.push(key);
	return parts.join('+');
}

export function matchesVoiceShortcut(e: KeyboardEvent, combo: string): boolean {
	if (!combo) return false;
	const parts = combo.split('+').map((p) => p.trim().toLowerCase());
	const needCtrl = parts.includes('ctrl') || parts.includes('control');
	const needAlt = parts.includes('alt');
	const needShift = parts.includes('shift');
	const needMeta = parts.includes('meta');
	const mainKey = parts.find((p) => !['ctrl', 'control', 'alt', 'shift', 'meta'].includes(p));
	if (!mainKey) return false;

	if (
		e.ctrlKey !== needCtrl ||
		e.altKey !== needAlt ||
		e.shiftKey !== needShift ||
		e.metaKey !== needMeta
	) {
		return false;
	}
	const eventKey = e.code === 'Space' ? 'space' : e.key.toLowerCase();
	return eventKey === mainKey;
}

export function isVoicePttReleaseKey(e: KeyboardEvent, pttShortcut: string): boolean {
	const parts = pttShortcut.split('+').map((p) => p.trim().toLowerCase());
	const mainKey = parts.find((p) => !['ctrl', 'control', 'alt', 'shift', 'meta'].includes(p));
	const eventKey = e.code === 'Space' ? 'space' : e.key.toLowerCase();
	return eventKey === mainKey || e.key === 'Alt' || e.key === 'Control';
}

export function evaluateVoiceTranscript(
	fullText: string,
	lastIsFinal: boolean,
	settings: VoiceSettings,
	hasSubmitHandler: boolean
): VoiceTranscriptCommand {
	if (lastIsFinal) {
		const clearKey = escapeRegExp(settings.clearPhrase.trim() || 'borrar');
		const sendKey = escapeRegExp(settings.sendPhrase.trim() || 'enviar');

		// 1. Comando "<clearPhrase> <N>" → borra las últimas N palabras
		const deleteNRegex = new RegExp(`\\b${clearKey}\\s+([\\p{L}\\d]+)\\s*[.,!?]*$`, 'iu');
		const deleteNMatch = fullText.match(deleteNRegex);
		if (deleteNMatch) {
			const count = parseSpanishCount(deleteNMatch[1]);
			if (count !== null) {
				const withoutCmd = fullText.slice(0, deleteNMatch.index).trim();
				const words = withoutCmd ? withoutCmd.split(/\s+/) : [];
				const remainingText = words.slice(0, Math.max(0, words.length - count)).join(' ');
				return { kind: 'delete_words', remainingText };
			}
		}

		// 2. Comando "<clearPhrase>" → borra todo el input
		const clearAllRegex = new RegExp(`\\b${clearKey}\\s*[.,!?]*$`, 'iu');
		if (clearAllRegex.test(fullText)) {
			return { kind: 'clear_all' };
		}

		// 3. Comando "<sendPhrase>" → envía el mensaje manteniendo el micrófono encendido
		const sendRegex = new RegExp(`\\s*\\b${sendKey}\\s*[.,!?]*$`, 'iu');
		if (hasSubmitHandler && sendRegex.test(fullText)) {
			return { kind: 'submit', cleanedText: fullText.replace(sendRegex, '').trim() };
		}
	}

	return { kind: 'append', text: fullText };
}

export function getSpeechErrorMessage(code: string | undefined): string {
	if (code === 'not-allowed' || code === 'service-not-allowed') {
		return 'Permiso de micrófono denegado en el navegador.';
	}
	if (code === 'audio-capture') {
		return 'No se detectó ningún micrófono disponible.';
	}
	if (code === 'network') {
		return 'El reconocimiento de voz del navegador falló por red (Chrome/Edge requieren conexión al servicio de voz).';
	}
	if (code === 'language-not-supported') {
		return 'El idioma de dictado no está soportado en este navegador.';
	}
	return `Error de reconocimiento de voz (${code ?? 'desconocido'}).`;
}
