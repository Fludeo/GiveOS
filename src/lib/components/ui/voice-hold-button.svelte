<script lang="ts">
	import Mic from '@lucide/svelte/icons/mic';
	import Square from '@lucide/svelte/icons/square';
	import Lock from '@lucide/svelte/icons/lock';
	import ArrowUp from '@lucide/svelte/icons/arrow-up';
	import Settings2 from '@lucide/svelte/icons/settings-2';
	import X from '@lucide/svelte/icons/x';
	import { toast } from '#lib/components/ui/toast';

	interface Props {
		value: string;
		disabled?: boolean;
		lang?: string;
		onSubmit?: () => void;
		enableShortcuts?: boolean;
		showSettingsButton?: boolean;
		showSettings?: boolean;
		popoverPlacement?: 'top' | 'bottom';
		autoStartMode?: 'ptt' | 'lock' | null;
	}

	let {
		value = $bindable(''),
		disabled = false,
		lang = 'es-AR',
		onSubmit,
		enableShortcuts = false,
		showSettingsButton = false,
		showSettings = $bindable(false),
		popoverPlacement = 'top',
		autoStartMode = $bindable(null)
	}: Props = $props();

	const LOCK_THRESHOLD_PX = 42;
	const RELEASE_TAIL_MS = 280;
	const SILENCE_TIMEOUT_MS = 15_000;
	const SETTINGS_STORAGE_KEY = 'giveos_voice_settings_v2';

	interface VoiceSettings {
		sendPhrase: string;
		clearPhrase: string;
		pttShortcut: string;
		lockShortcut: string;
	}

	const DEFAULT_VOICE_SETTINGS: VoiceSettings = {
		sendPhrase: 'enviar',
		clearPhrase: 'borrar',
		pttShortcut: 'Ctrl+Space',
		lockShortcut: 'Ctrl+Shift+Space'
	};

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

	let settings = $state<VoiceSettings>({ ...DEFAULT_VOICE_SETTINGS });
	let capturingShortcut = $state<'ptt' | 'lock' | null>(null);

	let isSupported = $state(false);
	let isHolding = $state(false);
	let isRecording = $state(false);
	let isLocked = $state(false);
	let dragUpPx = $state(0);

	let sessionId = 0;
	let currentRecognition: any = null;
	let pointerStartY = 0;
	let activePointerId: number | null = null;
	let baseTextBeforeRecord = '';
	let shouldKeepRunning = false;
	let stopTailTimer: ReturnType<typeof setTimeout> | null = null;
	let restartTimer: ReturnType<typeof setTimeout> | null = null;
	let silenceTimer: ReturnType<typeof setTimeout> | null = null;
	let consecutiveAutoRestarts = 0;
	let keyboardPttActive = false;

	function loadSettings() {
		if (typeof window === 'undefined') return;
		try {
			const raw = localStorage.getItem(SETTINGS_STORAGE_KEY);
			if (!raw) return;
			const parsed = JSON.parse(raw);
			settings = {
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
			// Ignorar
		}
	}

	function saveSettings() {
		if (typeof window === 'undefined') return;
		try {
			localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings));
		} catch {
			// Ignorar
		}
	}

	function escapeRegExp(str: string): string {
		return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
	}

	function parseSpanishCount(raw: string): number | null {
		const clean = raw.trim().toLowerCase();
		if (/^\d+$/.test(clean)) {
			const n = Number(clean);
			return n > 0 && n <= 100 ? n : null;
		}
		return SPANISH_NUMBERS[clean] ?? null;
	}

	function formatKeyCombo(e: KeyboardEvent): string | null {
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

	function matchesShortcut(e: KeyboardEvent, combo: string): boolean {
		if (!combo) return false;
		const parts = combo.split('+').map((p) => p.trim().toLowerCase());
		const needCtrl = parts.includes('ctrl') || parts.includes('control');
		const needAlt = parts.includes('alt');
		const needShift = parts.includes('shift');
		const needMeta = parts.includes('meta');
		const mainKey = parts.find((p) => !['ctrl', 'control', 'alt', 'shift', 'meta'].includes(p));
		if (!mainKey) return false;

		if (e.ctrlKey !== needCtrl || e.altKey !== needAlt || e.shiftKey !== needShift || e.metaKey !== needMeta) {
			return false;
		}
		const eventKey = e.code === 'Space' ? 'space' : e.key.toLowerCase();
		return eventKey === mainKey;
	}

	function clearSilenceTimer() {
		if (silenceTimer) {
			clearTimeout(silenceTimer);
			silenceTimer = null;
		}
	}

	function resetSilenceTimer(mySession: number) {
		clearSilenceTimer();
		silenceTimer = setTimeout(() => {
			if (mySession !== sessionId || !isRecording) return;
			// Apagar automáticamente tras 15s de silencio sin enviar y conservando el texto en el input
			detachWindowPointerListeners();
			keyboardPttActive = false;
			stopRecognition(true);
			toast.info('Micrófono apagado por inactividad (15s). Tu texto se mantuvo en el input.');
		}, SILENCE_TIMEOUT_MS);
	}

	$effect(() => {
		if (typeof window !== 'undefined') {
			const w = window as any;
			isSupported = Boolean(w.SpeechRecognition || w.webkitSpeechRecognition);
			loadSettings();
		}
		return () => {
			detachWindowPointerListeners();
			abortRecognitionImmediate();
		};
	});

	// Atajos de teclado globales (PTT y Lock)
	$effect(() => {
		if (typeof window === 'undefined' || !enableShortcuts || !isSupported) return;

		const onKeyDown = (e: KeyboardEvent) => {
			if (capturingShortcut) {
				e.preventDefault();
				e.stopPropagation();
				const combo = formatKeyCombo(e);
				if (combo) {
					if (capturingShortcut === 'ptt') settings.pttShortcut = combo;
					else settings.lockShortcut = combo;
					saveSettings();
					capturingShortcut = null;
				}
				return;
			}
			if (disabled || e.repeat) return;

			if (matchesShortcut(e, settings.lockShortcut)) {
				e.preventDefault();
				if (isLocked && isRecording) {
					stopRecognition(false);
				} else {
					isLocked = true;
					isHolding = false;
					if (!isRecording) {
						startRecognition();
					}
				}
				return;
			}

			if (matchesShortcut(e, settings.pttShortcut)) {
				e.preventDefault();
				if (!isRecording) {
					keyboardPttActive = true;
					isHolding = true;
					isLocked = false;
					startRecognition();
				}
			}
		};

		const onKeyUp = (e: KeyboardEvent) => {
			if (!keyboardPttActive) return;
			const parts = settings.pttShortcut.split('+').map((p) => p.trim().toLowerCase());
			const mainKey = parts.find((p) => !['ctrl', 'control', 'alt', 'shift', 'meta'].includes(p));
			const eventKey = e.code === 'Space' ? 'space' : e.key.toLowerCase();
			if (eventKey === mainKey || e.key === 'Alt' || e.key === 'Control') {
				keyboardPttActive = false;
				isHolding = false;
				if (!isLocked && isRecording) {
					stopRecognition(false);
				}
			}
		};

		window.addEventListener('keydown', onKeyDown);
		window.addEventListener('keyup', onKeyUp);
		return () => {
			window.removeEventListener('keydown', onKeyDown);
			window.removeEventListener('keyup', onKeyUp);
		};
	});

	$effect(() => {
		if (autoStartMode && isSupported && !disabled) {
			const mode = autoStartMode;
			autoStartMode = null;
			if (mode === 'lock') {
				isLocked = true;
				isHolding = false;
			} else {
				keyboardPttActive = true;
				isHolding = true;
				isLocked = false;
			}
			if (!isRecording) {
				startRecognition();
			}
		}
	});

	// Si el input se deshabilita explícitamente, detener la grabación
	$effect(() => {
		if (disabled && (isRecording || isHolding || isLocked)) {
			detachWindowPointerListeners();
			stopRecognition(true);
		}
	});

	function clearTimers() {
		clearSilenceTimer();
		if (stopTailTimer) {
			clearTimeout(stopTailTimer);
			stopTailTimer = null;
		}
		if (restartTimer) {
			clearTimeout(restartTimer);
			restartTimer = null;
		}
	}

	function abortRecognitionImmediate() {
		clearTimers();
		sessionId += 1;
		shouldKeepRunning = false;
		keyboardPttActive = false;
		isHolding = false;
		isRecording = false;
		isLocked = false;
		dragUpPx = 0;
		activePointerId = null;

		const rec = currentRecognition;
		currentRecognition = null;
		if (rec) {
			try {
				rec.abort();
			} catch {
				// Ignorar
			}
		}
	}

	function restartBufferCleanly(rec: any) {
		if (shouldKeepRunning && !disabled) {
			try {
				rec.stop();
			} catch {
				// Ignorar
			}
		}
	}

	function createRecognitionInstance(mySession: number) {
		const w = window as any;
		const SpeechRecognitionCtor = w.SpeechRecognition || w.webkitSpeechRecognition;
		if (!SpeechRecognitionCtor) return null;

		const rec = new SpeechRecognitionCtor();
		rec.lang = lang;
		rec.continuous = true;
		rec.interimResults = true;
		rec.maxAlternatives = 1;

		rec.onstart = () => {
			if (mySession !== sessionId) return;
			consecutiveAutoRestarts = 0;
			resetSilenceTimer(mySession);
		};

		rec.onsoundstart = () => {
			if (mySession !== sessionId) return;
			clearSilenceTimer();
		};

		rec.onspeechstart = () => {
			if (mySession !== sessionId) return;
			clearSilenceTimer();
		};

		rec.onspeechend = () => {
			if (mySession !== sessionId) return;
			resetSilenceTimer(mySession);
		};

		rec.onsoundend = () => {
			if (mySession !== sessionId) return;
			resetSilenceTimer(mySession);
		};

		rec.onresult = (event: any) => {
			if (mySession !== sessionId) return;
			resetSilenceTimer(mySession);

			const parts: string[] = [];
			let lastIsFinal = false;
			for (let i = 0; i < event.results.length; i++) {
				const res = event.results[i];
				const text = (res?.[0]?.transcript ?? '').trim();
				if (text) {
					parts.push(text);
					lastIsFinal = Boolean(res?.isFinal);
				}
			}

			const spoken = parts.join(' ').trim();
			if (!spoken) return;

			const fullText = baseTextBeforeRecord ? `${baseTextBeforeRecord} ${spoken}` : spoken;
			const clearKey = escapeRegExp(settings.clearPhrase.trim() || 'borrar');
			const sendKey = escapeRegExp(settings.sendPhrase.trim() || 'enviar');

			if (lastIsFinal) {
				// 1. Comando "<clearPhrase> <N>" → borra las últimas N palabras
				const deleteNRegex = new RegExp(`\\b${clearKey}\\s+([\\p{L}\\d]+)\\s*[.,!?]*$`, 'iu');
				const deleteNMatch = fullText.match(deleteNRegex);
				if (deleteNMatch) {
					const count = parseSpanishCount(deleteNMatch[1]);
					if (count !== null) {
						const withoutCmd = fullText.slice(0, deleteNMatch.index).trim();
						const words = withoutCmd ? withoutCmd.split(/\s+/) : [];
						const remaining = words.slice(0, Math.max(0, words.length - count)).join(' ');
						value = remaining;
						baseTextBeforeRecord = remaining;
						restartBufferCleanly(rec);
						return;
					}
				}

				// 2. Comando "<clearPhrase>" → borra todo el input
				const clearAllRegex = new RegExp(`\\b${clearKey}\\s*[.,!?]*$`, 'iu');
				if (clearAllRegex.test(fullText)) {
					value = '';
					baseTextBeforeRecord = '';
					restartBufferCleanly(rec);
					return;
				}

				// 3. Comando "<sendPhrase>" → envía el mensaje manteniendo el micrófono encendido
				const sendRegex = new RegExp(`\\s*\\b${sendKey}\\s*[.,!?]*$`, 'iu');
				if (onSubmit && sendRegex.test(fullText)) {
					const cleaned = fullText.replace(sendRegex, '').trim();
					value = cleaned;
					baseTextBeforeRecord = '';
					if (cleaned) {
						onSubmit();
					}
					restartBufferCleanly(rec);
					return;
				}
			}

			value = fullText;
		};

		rec.onerror = (event: any) => {
			if (mySession !== sessionId) return;
			const code = event?.error;

			if (code === 'no-speech' || code === 'aborted') {
				return;
			}

			console.warn('[VoiceHoldButton] SpeechRecognition error:', code, event);

			if (code === 'not-allowed' || code === 'service-not-allowed') {
				toast.error('Permiso de micrófono denegado en el navegador.');
			} else if (code === 'audio-capture') {
				toast.error('No se detectó ningún micrófono disponible.');
			} else if (code === 'network') {
				toast.error(
					'El reconocimiento de voz del navegador falló por red (Chrome/Edge requieren conexión al servicio de voz).'
				);
			} else if (code === 'language-not-supported') {
				toast.error('El idioma de dictado no está soportado en este navegador.');
			} else {
				toast.error(`Error de reconocimiento de voz (${code ?? 'desconocido'}).`);
			}

			detachWindowPointerListeners();
			abortRecognitionImmediate();
		};

		rec.onend = () => {
			if (mySession !== sessionId) return;

			if (shouldKeepRunning && !disabled && consecutiveAutoRestarts < 20) {
				consecutiveAutoRestarts += 1;
				baseTextBeforeRecord = value.trim();
				restartTimer = setTimeout(() => {
					restartTimer = null;
					if (mySession !== sessionId || !shouldKeepRunning || disabled) return;
					try {
						const nextRec = createRecognitionInstance(mySession);
						currentRecognition = nextRec;
						nextRec?.start();
					} catch {
						abortRecognitionImmediate();
					}
				}, 100);
				return;
			}

			clearSilenceTimer();
			currentRecognition = null;
			isHolding = false;
			isRecording = false;
			isLocked = false;
			dragUpPx = 0;
		};

		return rec;
	}

	function startRecognition() {
		if (!isSupported || disabled) return;

		clearTimers();
		sessionId += 1;
		const mySession = sessionId;

		if (currentRecognition) {
			try {
				currentRecognition.abort();
			} catch {
				// Ignorar
			}
			currentRecognition = null;
		}

		baseTextBeforeRecord = value.trim();
		shouldKeepRunning = true;
		consecutiveAutoRestarts = 0;

		const rec = createRecognitionInstance(mySession);
		if (!rec) return;

		currentRecognition = rec;
		isRecording = true;
		resetSilenceTimer(mySession);

		try {
			rec.start();
		} catch (err) {
			console.warn('[VoiceHoldButton] No se pudo iniciar SpeechRecognition:', err);
			abortRecognitionImmediate();
		}
	}

	function stopRecognition(immediate = false) {
		clearTimers();
		shouldKeepRunning = false;
		keyboardPttActive = false;
		isHolding = false;
		isLocked = false;
		dragUpPx = 0;

		const rec = currentRecognition;
		if (!rec) {
			isRecording = false;
			return;
		}

		const finalize = () => {
			try {
				rec.stop();
			} catch {
				// Ignorar
			}
			isRecording = false;
		};

		if (immediate) {
			finalize();
		} else {
			stopTailTimer = setTimeout(() => {
				stopTailTimer = null;
				finalize();
			}, RELEASE_TAIL_MS);
		}
	}

	function attachWindowPointerListeners() {
		if (typeof window === 'undefined') return;
		window.addEventListener('pointermove', handleWindowPointerMove, { passive: false });
		window.addEventListener('pointerup', handleWindowPointerUp);
		window.addEventListener('pointercancel', handleWindowPointerCancel);
	}

	function detachWindowPointerListeners() {
		if (typeof window === 'undefined') return;
		window.removeEventListener('pointermove', handleWindowPointerMove);
		window.removeEventListener('pointerup', handleWindowPointerUp);
		window.removeEventListener('pointercancel', handleWindowPointerCancel);
	}

	function handlePointerDown(e: PointerEvent) {
		if (disabled || !isSupported) return;
		if (e.pointerType === 'mouse' && e.button !== 0) return;
		e.preventDefault();

		if (isLocked && isRecording) {
			stopRecognition(false);
			return;
		}

		activePointerId = e.pointerId;
		pointerStartY = e.clientY;
		dragUpPx = 0;
		isHolding = true;
		isLocked = false;

		attachWindowPointerListeners();
		startRecognition();
	}

	function handleWindowPointerMove(e: PointerEvent) {
		if (activePointerId !== e.pointerId || !isHolding || isLocked) return;
		if (e.cancelable) e.preventDefault();

		const deltaUp = Math.max(0, pointerStartY - e.clientY);
		dragUpPx = deltaUp;

		if (deltaUp >= LOCK_THRESHOLD_PX) {
			isLocked = true;
			isHolding = false;
			dragUpPx = 0;
			activePointerId = null;
			detachWindowPointerListeners();

			if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
				try {
					navigator.vibrate(25);
				} catch {
					// Ignorar
				}
			}
		}
	}

	function handleWindowPointerUp(e: PointerEvent) {
		if (activePointerId !== e.pointerId) return;

		activePointerId = null;
		isHolding = false;
		detachWindowPointerListeners();

		if (isLocked) return;

		if (isRecording) {
			stopRecognition(false);
		}
	}

	function handleWindowPointerCancel(e: PointerEvent) {
		if (activePointerId !== e.pointerId) return;

		activePointerId = null;
		isHolding = false;
		detachWindowPointerListeners();

		if (!isLocked && isRecording) {
			stopRecognition(true);
		}
	}

	const lockProgress = $derived(Math.min(1, dragUpPx / LOCK_THRESHOLD_PX));
</script>

{#if isSupported}
	<div class="relative flex shrink-0 items-center gap-1">
		<!-- Popover de configuración de comandos y atajos -->
		{#if showSettings}
			<div
				class="pointer-events-auto absolute right-0 z-50 w-64 rounded-2xl border border-border bg-card/95 p-3 text-xs shadow-2xl backdrop-blur-md space-y-2.5 {popoverPlacement === 'bottom'
					? 'top-full mt-2.5'
					: 'bottom-full mb-2.5'}"
			>
				<div class="flex items-center justify-between border-b border-border/60 pb-1.5">
					<span class="font-semibold text-foreground">Comandos y atajos de voz</span>
					<button
						type="button"
						onclick={() => {
							showSettings = false;
							capturingShortcut = null;
						}}
						class="rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground cursor-pointer"
						aria-label="Cerrar configuración"
					>
						<X class="size-3.5" />
					</button>
				</div>

				<div class="space-y-2">
					<label class="block space-y-1">
						<span class="text-[11px] text-muted-foreground">Palabra para enviar</span>
						<input
							type="text"
							bind:value={settings.sendPhrase}
							oninput={saveSettings}
							class="w-full rounded-lg border border-border bg-background px-2 py-1 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
							placeholder="enviar"
						/>
					</label>

					<label class="block space-y-1">
						<span class="text-[11px] text-muted-foreground">
							Palabra para borrar (también "{settings.clearPhrase} 3")
						</span>
						<input
							type="text"
							bind:value={settings.clearPhrase}
							oninput={saveSettings}
							class="w-full rounded-lg border border-border bg-background px-2 py-1 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
							placeholder="borrar"
						/>
					</label>

					{#if enableShortcuts}
						<div class="grid grid-cols-2 gap-1.5 pt-1">
							<div class="space-y-1">
								<span class="block text-[10px] text-muted-foreground">Mantener (PTT)</span>
								<button
									type="button"
									onclick={() => (capturingShortcut = capturingShortcut === 'ptt' ? null : 'ptt')}
									class="w-full truncate rounded-lg border px-2 py-1 text-[11px] font-mono cursor-pointer {capturingShortcut === 'ptt'
										? 'border-primary bg-primary/15 text-primary'
										: 'border-border bg-background text-foreground hover:bg-muted'}"
								>
									{capturingShortcut === 'ptt' ? 'Presioná...' : settings.pttShortcut}
								</button>
							</div>
							<div class="space-y-1">
								<span class="block text-[10px] text-muted-foreground">Trabar (Lock)</span>
								<button
									type="button"
									onclick={() => (capturingShortcut = capturingShortcut === 'lock' ? null : 'lock')}
									class="w-full truncate rounded-lg border px-2 py-1 text-[11px] font-mono cursor-pointer {capturingShortcut === 'lock'
										? 'border-primary bg-primary/15 text-primary'
										: 'border-border bg-background text-foreground hover:bg-muted'}"
								>
									{capturingShortcut === 'lock' ? 'Presioná...' : settings.lockShortcut}
								</button>
							</div>
						</div>
					{/if}
				</div>

				<p class="text-[10px] leading-snug text-muted-foreground">
					Se apaga solo tras 15s de silencio sin enviar y conserva tu texto.
				</p>
			</div>
		{:else if isHolding && isRecording && !isLocked}
			<!-- Indicador flotante superior centrado exactamente sobre el botón del micrófono -->
			<div
				class="pointer-events-none absolute bottom-full left-4.5 z-50 mb-2.5 flex flex-col items-center gap-1 rounded-full border border-border bg-card px-2 py-2 shadow-lg transition-transform"
				style="transform: translateX(-50%) translateY({-Math.min(12, dragUpPx * 0.25)}px);"
			>
				<div
					class="flex size-6 items-center justify-center rounded-full transition-colors {lockProgress > 0.65
						? 'bg-primary text-primary-foreground'
						: 'bg-muted text-muted-foreground'}"
				>
					<Lock class="size-3.5" />
				</div>
				<ArrowUp class="size-3 animate-bounce text-muted-foreground" />
			</div>
		{/if}

		<button
			type="button"
			{disabled}
			onpointerdown={handlePointerDown}
			oncontextmenu={(e) => e.preventDefault()}
			style="touch-action: none; -webkit-user-select: none; -webkit-touch-callout: none;"
			class="relative inline-flex size-9 shrink-0 select-none items-center justify-center rounded-full border transition-all cursor-pointer disabled:pointer-events-none disabled:opacity-50 {isLocked
				? 'border-red-500 bg-red-500 text-white shadow-md ring-4 ring-red-500/20'
				: isRecording
					? 'scale-105 border-red-500/70 bg-red-500/15 text-red-600 shadow-sm ring-4 ring-red-500/15 dark:text-red-400'
					: 'border-transparent bg-muted text-foreground/85 hover:bg-muted/80 hover:text-foreground'}"
			title={isLocked
				? `Grabación trabada (${settings.lockShortcut}): tocá para detener`
				: `Mantené (${settings.pttShortcut}) · Deslizá arriba para trabar (${settings.lockShortcut})`}
			aria-label={isLocked ? 'Detener dictado por voz' : 'Mantener presionado para hablar'}
		>
			{#if isLocked}
				<Square class="pointer-events-none size-4 fill-current" />
			{:else}
				<Mic class="pointer-events-none size-4 {isRecording ? 'animate-pulse' : ''}" />
			{/if}
		</button>

		{#if showSettingsButton}
			<button
				type="button"
				onclick={() => {
					showSettings = !showSettings;
					capturingShortcut = null;
				}}
				class="inline-flex size-7 shrink-0 items-center justify-center rounded-full border border-border/70 bg-card/90 text-muted-foreground shadow-sm transition hover:bg-muted hover:text-foreground cursor-pointer {showSettings
					? 'border-primary/50 text-primary'
					: ''}"
				title="Configurar comandos y atajos de voz"
				aria-label="Configurar comandos y atajos de voz"
			>
				<Settings2 class="size-3.5" />
			</button>
		{/if}
	</div>
{/if}
