<script lang="ts">
	import Mic from '@lucide/svelte/icons/mic';
	import Square from '@lucide/svelte/icons/square';
	import Lock from '@lucide/svelte/icons/lock';
	import ArrowUp from '@lucide/svelte/icons/arrow-up';
	import { toast } from '#lib/components/ui/toast';

	interface Props {
		value: string;
		disabled?: boolean;
		lang?: string;
		onSubmit?: () => void;
	}

	let {
		value = $bindable(''),
		disabled = false,
		lang = 'es-AR',
		onSubmit
	}: Props = $props();

	const LOCK_THRESHOLD_PX = 42;
	const RELEASE_TAIL_MS = 280;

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
	let consecutiveAutoRestarts = 0;

	$effect(() => {
		if (typeof window !== 'undefined') {
			const w = window as any;
			isSupported = Boolean(w.SpeechRecognition || w.webkitSpeechRecognition);
		}
		return () => {
			detachWindowPointerListeners();
			abortRecognitionImmediate();
		};
	});

	// Si el input se deshabilita (ej. al enviar el mensaje), detener la grabación automáticamente
	$effect(() => {
		if (disabled && (isRecording || isHolding || isLocked)) {
			detachWindowPointerListeners();
			stopRecognition(true);
		}
	});

	function clearTimers() {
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
		};

		rec.onresult = (event: any) => {
			// Aceptamos resultados mientras coincida el sessionId (incluso el flush final tras rec.stop())
			if (mySession !== sessionId) return;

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

			// Comando de voz: "borrar" limpia todo el input y reinicia el buffer de reconocimiento
			if (lastIsFinal && /\bborrar\s*[.,!?]*$/i.test(fullText)) {
				value = '';
				baseTextBeforeRecord = '';
				if (shouldKeepRunning && !disabled) {
					try {
						rec.stop();
					} catch {
						// Ignorar
					}
				}
				return;
			}

			// Comando de voz: "enviar" recorta la palabra clave y dispara el envío
			if (onSubmit && lastIsFinal && /\benviar\s*[.,!?]*$/i.test(fullText)) {
				const cleaned = fullText.replace(/\s*\benviar\s*[.,!?]*$/i, '').trim();
				value = cleaned;
				baseTextBeforeRecord = '';
				if (cleaned) {
					onSubmit();
				}
				return;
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

			// Si sigue manteniendo apretado o está trabado y el navegador cortó por silencio, reanudamos limpio
			if (shouldKeepRunning && !disabled && consecutiveAutoRestarts < 12) {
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
				}, 120);
				return;
			}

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
		// Si había una instancia previa cerrándose, la abortamos antes de abrir una nueva
		if (currentRecognition) {
			const prev = currentRecognition;
			currentRecognition = null;
			try {
				prev.abort();
			} catch {
				// Ignorar
			}
		}

		sessionId += 1;
		const mySession = sessionId;
		consecutiveAutoRestarts = 0;

		baseTextBeforeRecord = value.trim();
		shouldKeepRunning = true;
		isRecording = true;
		isLocked = false;
		dragUpPx = 0;

		try {
			const rec = createRecognitionInstance(mySession);
			currentRecognition = rec;
			rec?.start();
		} catch {
			abortRecognitionImmediate();
			toast.error('No se pudo iniciar el reconocimiento de voz.');
		}
	}

	function stopRecognition(immediate = false) {
		clearTimers();
		shouldKeepRunning = false;
		isHolding = false;
		isRecording = false;
		isLocked = false;
		dragUpPx = 0;
		activePointerId = null;

		const rec = currentRecognition;
		if (!rec) return;

		const mySession = sessionId;
		const finishStop = () => {
			stopTailTimer = null;
			if (mySession !== sessionId) return;
			try {
				rec.stop();
			} catch {
				// Ignorar si ya estaba detenido
			}
		};

		if (immediate) {
			finishStop();
		} else {
			// Pequeño margen para capturar la última sílaba antes de cerrar el micrófono
			stopTailTimer = setTimeout(finishStop, RELEASE_TAIL_MS);
		}
	}

	function attachWindowPointerListeners() {
		if (typeof window === 'undefined') return;
		window.addEventListener('pointermove', handleWindowPointerMove, { passive: true });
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

		// Si ya está trabado, un toque detiene la grabación
		if (isLocked && isRecording) {
			detachWindowPointerListeners();
			stopRecognition(false);
			return;
		}

		// Ignorar segundo dedo si ya hay un hold activo
		if (activePointerId !== null) return;

		const target = e.currentTarget as HTMLElement;
		try {
			target.setPointerCapture(e.pointerId);
		} catch {
			// Fallback cubierto por los listeners globales en window
		}

		activePointerId = e.pointerId;
		pointerStartY = e.clientY;
		dragUpPx = 0;
		isHolding = true;

		attachWindowPointerListeners();
		startRecognition();
	}

	function handleWindowPointerMove(e: PointerEvent) {
		if (!isHolding || isLocked || activePointerId !== e.pointerId) return;

		const deltaUp = Math.max(0, pointerStartY - e.clientY);
		dragUpPx = Math.min(deltaUp, LOCK_THRESHOLD_PX + 16);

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

		// Si ya quedó trabado, sigue grabando hasta el próximo toque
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
	<div class="relative flex shrink-0 items-center">
		<!-- Indicador flotante superior para deslizar y trabar (estilo WhatsApp) -->
		{#if isHolding && isRecording && !isLocked}
			<div
				class="pointer-events-none absolute bottom-full left-1/2 z-50 mb-2.5 flex flex-col items-center gap-1 rounded-full border border-border bg-card px-2 py-2 shadow-lg transition-transform"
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
		{:else if isLocked && isRecording}
			<div
				class="pointer-events-none absolute bottom-full left-1/2 z-50 mb-2 flex -translate-x-1/2 items-center gap-1 whitespace-nowrap rounded-full border border-red-500/40 bg-red-500 px-2.5 py-1 text-[10px] font-bold text-white shadow-md"
			>
				<Lock class="size-3" />
				<span>Trabado</span>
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
				? 'Grabación trabada: tocá para detener'
				: 'Mantené apretado para hablar · Deslizá hacia arriba para trabar'}
			aria-label={isLocked ? 'Detener dictado por voz' : 'Mantener presionado para hablar'}
		>
			{#if isLocked}
				<Square class="pointer-events-none size-4 fill-current" />
			{:else}
				<Mic class="pointer-events-none size-4 {isRecording ? 'animate-pulse' : ''}" />
			{/if}
		</button>
	</div>
{/if}
