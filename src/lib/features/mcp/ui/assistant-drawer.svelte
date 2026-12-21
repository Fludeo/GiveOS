<script lang="ts">
	import { dev } from '$app/env';
	import { page } from '$app/state';
	import { tick, untrack } from 'svelte';
	import { Button } from '#lib/components/ui/button';
	import { Input } from '#lib/components/ui/input';
	import { Badge } from '#lib/components/ui/badge';
	import { toast } from '#lib/components/ui/toast';
	import VoiceHoldButton from '#lib/components/ui/voice-hold-button.svelte';
	import { renderSimpleMarkdown } from '#lib/utils/simple-markdown';
	import type { DraftSummaryStatus } from '#lib/features/drafts/domain/draft.entity';
	import AssistantDraftPanel from './assistant-draft-panel.svelte';
	import { resolveAssistantSection } from '#lib/features/mcp/domain/assistant-sections';
	import Sparkles from '@lucide/svelte/icons/sparkles';
	import X from '@lucide/svelte/icons/x';
	import Send from '@lucide/svelte/icons/send';
	import Maximize2 from '@lucide/svelte/icons/maximize-2';
	import Minimize2 from '@lucide/svelte/icons/minimize-2';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import History from '@lucide/svelte/icons/history';
	import Settings2 from '@lucide/svelte/icons/settings-2';
	import Layers from '@lucide/svelte/icons/layers';
	import SquarePen from '@lucide/svelte/icons/square-pen';
	import Copy from '@lucide/svelte/icons/copy';
	import Check from '@lucide/svelte/icons/check';

	interface ChatMsg {
		id: string;
		role: 'user' | 'assistant';
		text: string;
		createdAt?: string;
		durationMs?: number;
	}

	interface SessionSummary {
		id: string;
		title: string;
		messagesCount: number;
		updatedAt: string;
	}

	let {
		businessId,
		sidebarCollapsed = false,
		isOpen = $bindable(false),
		hideMobileTrigger = false
	}: {
		businessId: string;
		sidebarCollapsed?: boolean;
		isOpen?: boolean;
		hideMobileTrigger?: boolean;
	} = $props();

	let isHoveringTrigger = $state(false);
	let showHistory = $state(false);
	let showVoiceSettings = $state(false);
	let isFullscreen = $state(true);
	let showDraftPanel = $state(true);
	let copiedMsgId = $state<string | null>(null);

	let messages = $state<ChatMsg[]>([]);
	let inputText = $state('');
	let isSending = $state(false);
	let chatContainer = $state<HTMLDivElement | null>(null);
	let drawerInputEl = $state<HTMLInputElement | null>(null);
	let hoverLeaveTimer: ReturnType<typeof setTimeout> | null = null;

	let sessions = $state<SessionSummary[]>([]);
	let activeSessionId = $state<string | null>(null);

	type AssistantDockPosition = 'bottom-center' | 'top-center' | 'bottom-left';
	const LAYOUT_STORAGE_KEY = 'giveos_assistant_layout_v1';
	let dockPosition = $state<AssistantDockPosition>('bottom-center');
	let pendingVoiceStart = $state<'ptt' | 'lock' | null>(null);

	$effect(() => {
		if (typeof window === 'undefined') return;
		try {
			const raw = localStorage.getItem(LAYOUT_STORAGE_KEY);
			if (!raw) return;
			const parsed = JSON.parse(raw);
			if (
				parsed.dockPosition === 'bottom-center' ||
				parsed.dockPosition === 'top-center' ||
				parsed.dockPosition === 'bottom-left'
			) {
				dockPosition = parsed.dockPosition;
			}
			if (typeof parsed.isFullscreen === 'boolean') {
				isFullscreen = parsed.isFullscreen;
			}
		} catch {
			// Ignorar
		}
	});

	function saveLayoutPrefs() {
		if (typeof window === 'undefined') return;
		try {
			localStorage.setItem(
				LAYOUT_STORAGE_KEY,
				JSON.stringify({ dockPosition, isFullscreen })
			);
		} catch {
			// Ignorar
		}
	}

	function toggleFullscreen() {
		isFullscreen = !isFullscreen;
		saveLayoutPrefs();
	}

	const dockPositionClass = $derived(
		dockPosition === 'top-center'
			? 'lg:top-4 lg:bottom-auto lg:left-1/2 lg:-translate-x-1/2'
			: dockPosition === 'bottom-left'
				? sidebarCollapsed
					? 'lg:bottom-4 lg:top-auto lg:left-[6rem] lg:translate-x-0'
					: 'lg:bottom-4 lg:top-auto lg:left-[17rem] xl:left-[19rem] lg:translate-x-0'
				: 'lg:bottom-4 lg:top-auto lg:left-1/2 lg:-translate-x-1/2'
	);

	let loadingSessions = $state(false);
	let draftSummary = $state<DraftSummaryStatus | null>(null);
	let loadingDraft = $state(false);
	let committingDraft = $state(false);
	let selectedAiProvider = $state<'gemini' | 'ollama'>('gemini');

	const currentRoute = $derived(page.url.pathname);
	const currentSection = $derived(resolveAssistantSection(currentRoute));
	const draftEntries = $derived(draftSummary?.draft?.payload?.entries ?? []);
	const draftCount = $derived(draftSummary?.totalEntries ?? 0);
	const hasDraft = $derived(draftCount > 0 && draftEntries.length > 0);

	function handleTriggerEnter() {
		if (hoverLeaveTimer) {
			clearTimeout(hoverLeaveTimer);
			hoverLeaveTimer = null;
		}
		isHoveringTrigger = true;
	}

	function handleTriggerLeave() {
		if (hoverLeaveTimer) clearTimeout(hoverLeaveTimer);
		hoverLeaveTimer = setTimeout(() => {
			isHoveringTrigger = false;
			hoverLeaveTimer = null;
		}, 260);
	}

	async function openDrawer(focusInput = false) {
		if (hoverLeaveTimer) {
			clearTimeout(hoverLeaveTimer);
			hoverLeaveTimer = null;
		}
		isHoveringTrigger = false;
		isOpen = true;
		if (focusInput) {
			await tick();
			drawerInputEl?.focus();
		}
	}

	function closeDrawer() {
		isOpen = false;
		isHoveringTrigger = false;
		showHistory = false;
	}

	function matchesVoiceShortcut(e: KeyboardEvent, combo: string): boolean {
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

	function handleWindowKeydown(e: KeyboardEvent) {
		if (e.key === 'Escape' && isOpen) {
			if (showHistory) {
				showHistory = false;
				return;
			}
			closeDrawer();
			return;
		}
		if (!isOpen && !isHoveringTrigger && !e.repeat) {
			let ptt = 'Ctrl+Space';
			let lock = 'Ctrl+Shift+Space';
			try {
				const raw = localStorage.getItem('giveos_voice_settings_v2');
				if (raw) {
					const parsed = JSON.parse(raw);
					if (typeof parsed.pttShortcut === 'string' && parsed.pttShortcut.trim()) ptt = parsed.pttShortcut;
					if (typeof parsed.lockShortcut === 'string' && parsed.lockShortcut.trim()) lock = parsed.lockShortcut;
				}
			} catch {
				// Ignorar
			}
			if (matchesVoiceShortcut(e, lock)) {
				e.preventDefault();
				pendingVoiceStart = 'lock';
				openDrawer(true);
			} else if (matchesVoiceShortcut(e, ptt)) {
				e.preventDefault();
				pendingVoiceStart = 'ptt';
				openDrawer(true);
			}
		}
	}

	$effect(() => {
		return () => {
			if (hoverLeaveTimer) clearTimeout(hoverLeaveTimer);
		};
	});

	$effect(() => {
		const _biz = businessId;
		if (!_biz) return;
		untrack(() => {
			messages = [];
			activeSessionId = null;
			sessions = [];
			draftSummary = null;
		});
	});

	$effect(() => {
		if (isOpen) {
			untrack(() => {
				refreshDraft();
				loadSessions();
				window.dispatchEvent(new CustomEvent('giveos:ai-credits-updated'));
				scrollToBottom();
			});
		}
	});

	async function scrollToBottom() {
		await tick();
		if (chatContainer) {
			chatContainer.scrollTop = chatContainer.scrollHeight;
		}
	}

	const draftSessionId = $derived(activeSessionId ? `assistant:${activeSessionId}` : null);

	async function refreshDraft() {
		if (!businessId) return;
		if (!draftSessionId) {
			draftSummary = null;
			return;
		}
		loadingDraft = true;
		try {
			const res = await fetch(
				`/api/assistant/draft?businessId=${encodeURIComponent(businessId)}&sessionId=${encodeURIComponent(draftSessionId)}`
			);
			if (res.ok) {
				const data = await res.json();
				draftSummary = data.summary ?? null;
			}
		} catch {
			// silencioso
		} finally {
			loadingDraft = false;
		}
	}

	async function loadSessions() {
		if (!businessId) return;
		loadingSessions = true;
		try {
			const res = await fetch(`/api/assistant/sessions?businessId=${encodeURIComponent(businessId)}`);
			if (res.ok) {
				const data = await res.json();
				sessions = Array.isArray(data.sessions) ? data.sessions : [];
			}
		} catch {
			// silencioso
		} finally {
			loadingSessions = false;
		}
	}

	async function openSession(id: string) {
		try {
			const res = await fetch(
				`/api/assistant/sessions?businessId=${encodeURIComponent(businessId)}&sessionId=${encodeURIComponent(id)}`
			);
			if (!res.ok) return;
			const data = await res.json();
			activeSessionId = data.session.id;
			messages = Array.isArray(data.session.messages) ? data.session.messages : [];
			showHistory = false;
			await refreshDraft();
			await scrollToBottom();
		} catch {
			toast.error('No se pudo cargar la conversación');
		}
	}

	async function deleteSession(id: string) {
		try {
			const res = await fetch('/api/assistant/sessions', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ businessId, action: 'delete', sessionId: id })
			});
			if (res.ok) {
				sessions = sessions.filter((s) => s.id !== id);
				if (activeSessionId === id) {
					activeSessionId = null;
					messages = [];
					draftSummary = null;
				}
			}
		} catch {
			toast.error('No se pudo eliminar la conversación');
		}
	}

	function startNewChat() {
		activeSessionId = null;
		messages = [];
		draftSummary = null;
		showHistory = false;
		requestAnimationFrame(() => drawerInputEl?.focus());
	}

	async function handleSend(customText?: string) {
		const text = (customText ?? inputText).trim();
		if (!text || isSending) return;

		const wasInputFocused =
			typeof document !== 'undefined' && document.activeElement === drawerInputEl;
		const historyForApi = messages.map((m) => ({ role: m.role, text: m.text }));
		messages = [
			...messages,
			{ id: `u_${Date.now()}`, role: 'user', text, createdAt: new Date().toISOString() }
		];
		if (!customText) inputText = '';
		isSending = true;
		if (wasInputFocused) {
			requestAnimationFrame(() => drawerInputEl?.focus());
		}
		await scrollToBottom();

		try {
			const res = await fetch('/api/assistant/chat', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					businessId,
					messageText: text,
					chatHistory: historyForApi,
					currentRoute,
					assistantSessionId: activeSessionId,
					persistSession: true,
					...(dev ? { aiProvider: selectedAiProvider } : {})
				})
			});
			const data = await res.json();
			if (!res.ok) throw new Error(data.error || 'Error al consultar al asistente');

			if (data.assistantSessionId) {
				activeSessionId = data.assistantSessionId;
			}
			if (data.output?.draftSummary) {
				draftSummary = data.output.draftSummary;
				if ((data.output.draftSummary?.totalEntries ?? 0) > 0) {
					showDraftPanel = true;
				}
			}
			messages = [
				...messages,
				{
					id: `a_${Date.now()}`,
					role: 'assistant',
					text: data.output?.replyText || 'Listo.',
					createdAt: new Date().toISOString(),
					durationMs: data.durationMs
				}
			];
			loadSessions();
			window.dispatchEvent(new CustomEvent('giveos:ai-credits-updated'));
		} catch (err: any) {
			toast.error(err?.message || 'Error al enviar mensaje');
		} finally {
			isSending = false;
			await scrollToBottom();
		}
	}

	async function handleDraftAction(action: 'commit' | 'clear' | 'remove_entry', entryId?: string) {
		if (action === 'commit') committingDraft = true;
		try {
			const res = await fetch('/api/assistant/draft', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					businessId,
					sessionId: draftSessionId,
					action,
					...(entryId ? { entryId } : {})
				})
			});
			const data = await res.json();
			if (!res.ok) throw new Error(data.error || 'Error en el borrador');
			if (data.summary) draftSummary = data.summary;
			if (action === 'commit') toast.success('Borrador confirmado y guardado');
			if (action === 'clear') toast.success('Borrador vaciado');
		} catch (err: any) {
			toast.error(err?.message || 'Error al actualizar el borrador');
		} finally {
			committingDraft = false;
		}
	}

	async function copyMessage(msg: ChatMsg) {
		if (typeof navigator === 'undefined' || !navigator.clipboard) return;
		try {
			await navigator.clipboard.writeText(msg.text);
			copiedMsgId = msg.id;
			setTimeout(() => {
				if (copiedMsgId === msg.id) copiedMsgId = null;
			}, 1600);
		} catch {
			toast.error('No se pudo copiar');
		}
	}

	function formatTime(iso?: string): string {
		if (!iso) return '';
		try {
			return new Date(iso).toLocaleTimeString('es-AR', {
				hour: '2-digit',
				minute: '2-digit'
			});
		} catch {
			return '';
		}
	}
</script>

<svelte:window onkeydown={handleWindowKeydown} />

{#if !isOpen}
	<!-- Acceso discreto según posición guardada (en mobile se abre desde el dock central) -->
	<div
		class="fixed bottom-4 left-1/2 -translate-x-1/2 z-40 items-end justify-center {hideMobileTrigger
			? 'hidden lg:flex'
			: 'flex'} {dockPositionClass}"
		role="region"
		aria-label="Acceso rápido al asistente"
		onmouseenter={handleTriggerEnter}
		onmouseleave={handleTriggerLeave}
	>
		{#if !isHoveringTrigger}
			<button
				type="button"
				onclick={() => openDrawer(true)}
				aria-label="Abrir asistente"
				title="Abrir asistente"
				class="group relative flex items-center gap-2 rounded-full border border-border/70 bg-card/95 px-3.5 py-2 text-xs font-semibold text-foreground shadow-xl backdrop-blur-md transition-all duration-200 hover:scale-105 hover:border-primary/50 active:scale-95 cursor-pointer"
			>
				<Sparkles class="size-4 text-primary transition-transform duration-200 group-hover:scale-110" />
				<span>Asistente</span>
				{#if draftCount > 0}
					<span
						class="flex size-4 items-center justify-center rounded-full bg-primary text-[10px] font-bold text-primary-foreground"
					>
						{draftCount}
					</span>
				{/if}
			</button>
		{:else}
			<div class="flex max-w-[calc(100vw-2rem)] items-center gap-2 lg:w-[360px]">
				<form
					class="flex min-w-0 flex-1 items-center rounded-full border border-border/70 bg-card/95 p-1.5 shadow-xl backdrop-blur-md transition-all duration-200"
					onsubmit={(e) => {
						e.preventDefault();
						openDrawer(false);
						handleSend();
					}}
				>
					<Input
						bind:value={inputText}
						onfocus={() => openDrawer(true)}
						placeholder="Preguntame..."
						class="h-8 flex-1 border-0 bg-transparent px-2.5 text-xs shadow-none focus-visible:ring-0"
					/>
				</form>
				<button
					type="button"
					onclick={() => {
						openDrawer(false);
						handleSend();
					}}
					disabled={isSending || !inputText.trim()}
					class="inline-flex size-9 shrink-0 items-center justify-center rounded-full border border-transparent bg-primary text-primary-foreground shadow-xl transition hover:opacity-90 disabled:pointer-events-none disabled:opacity-50 cursor-pointer"
					aria-label="Enviar mensaje"
				>
					<Send class="size-4" />
				</button>
				<VoiceHoldButton
					bind:value={inputText}
					enableShortcuts={true}
					showSettingsButton={true}
					popoverPlacement={dockPosition === 'top-center' ? 'bottom' : 'top'}
					onSubmit={() => {
						openDrawer(false);
						handleSend();
					}}
				/>
			</div>
		{/if}
	</div>
{:else}
	<!-- Backdrop cuando está en modo panel lateral compacto en desktop -->
	{#if !isFullscreen}
		<button
			type="button"
			aria-label="Cerrar asistente"
			onclick={closeDrawer}
			class="fixed inset-0 z-40 bg-background/40 backdrop-blur-[2px]"
		></button>
	{/if}

	<!-- Asistente minimalista: pantalla completa o panel lateral -->
	<div
		class={isFullscreen
			? 'fixed inset-0 z-50 flex flex-col bg-background'
			: 'fixed inset-0 z-50 flex flex-col bg-background lg:inset-y-4 lg:left-auto lg:right-4 lg:w-[460px] lg:max-w-[calc(100vw-2rem)] lg:rounded-2xl lg:border lg:border-border lg:shadow-2xl lg:overflow-hidden'}
		role="dialog"
		aria-modal="true"
		aria-label="Asistente global"
	>
		<!-- Barra superior minimalista -->
		<header class="flex h-14 shrink-0 items-center justify-between px-4 sm:px-6">
			<div class="flex items-center gap-2">
				<Sparkles class="size-4 text-primary" />
				<span class="text-sm font-bold tracking-tight text-foreground">Asistente</span>
				<Badge variant="secondary" class="h-5 px-1.5 text-[10px] font-medium">Beta</Badge>
			</div>

			<div class="flex items-center gap-1.5">
				{#if dev}
					<div class="hidden sm:inline-flex rounded-lg border border-border/70 bg-muted/40 p-0.5 text-[10px] mr-1">
						<button
							type="button"
							onclick={() => (selectedAiProvider = 'gemini')}
							class="rounded px-2 py-0.5 font-medium cursor-pointer {selectedAiProvider === 'gemini'
								? 'bg-primary text-primary-foreground'
								: 'text-muted-foreground hover:text-foreground'}"
						>
							Gemini
						</button>
						<button
							type="button"
							onclick={() => (selectedAiProvider = 'ollama')}
							class="rounded px-2 py-0.5 font-medium cursor-pointer {selectedAiProvider === 'ollama'
								? 'bg-primary text-primary-foreground'
								: 'text-muted-foreground hover:text-foreground'}"
						>
							Ollama
						</button>
					</div>
				{/if}

				{#if hasDraft}
					<Button
						type="button"
						variant={showDraftPanel ? 'secondary' : 'outline'}
						size="sm"
						onclick={() => (showDraftPanel = !showDraftPanel)}
						class="h-8 gap-1.5 rounded-xl px-2.5 text-xs font-medium cursor-pointer"
						title={showDraftPanel ? 'Ocultar borrador' : 'Ver borrador'}
					>
						<Layers class="size-3.5 text-primary" />
						<span>Borrador</span>
						<span class="rounded-full bg-primary/15 px-1.5 py-0.2 text-[10px] font-bold text-primary tabular-nums">
							{draftCount}
						</span>
					</Button>
				{/if}

				<Button
					type="button"
					variant="ghost"
					size="icon"
					class="size-8 rounded-xl cursor-pointer {showVoiceSettings
						? 'bg-primary/15 text-primary'
						: 'text-muted-foreground hover:text-foreground'}"
					onclick={() => (showVoiceSettings = !showVoiceSettings)}
					title="Configurar comandos y atajos de voz"
					aria-label="Configurar comandos y atajos de voz"
					aria-pressed={showVoiceSettings}
				>
					<Settings2 class="size-4" />
				</Button>

				<Button
					type="button"
					variant="ghost"
					size="icon"
					class="hidden lg:inline-flex size-8 rounded-xl text-muted-foreground hover:text-foreground cursor-pointer"
					onclick={toggleFullscreen}
					title={isFullscreen ? 'Modo compacto lateral' : 'Pantalla completa'}
					aria-label={isFullscreen ? 'Modo compacto lateral' : 'Pantalla completa'}
				>
					{#if isFullscreen}
						<Minimize2 class="size-4" />
					{:else}
						<Maximize2 class="size-4" />
					{/if}
				</Button>

				<Button
					type="button"
					variant="ghost"
					size="icon"
					class="size-8 rounded-xl text-muted-foreground hover:text-foreground cursor-pointer"
					onclick={closeDrawer}
					title="Cerrar asistente"
					aria-label="Cerrar asistente"
				>
					<X class="size-4" />
				</Button>
			</div>
		</header>

		<!-- Área principal dividida: Chat centrado + Panel derecho opcional de Borrador -->
		<div class="relative flex flex-1 min-h-0 overflow-hidden">
			<!-- Columna de Chat -->
			<div class="relative flex flex-1 min-w-0 flex-col">
				<!-- Botones flotantes arriba a la derecha: Nuevo chat + Historial -->
				<div class="absolute top-2 right-4 sm:right-6 z-10 flex items-center gap-2">
					<button
						type="button"
						onclick={startNewChat}
						title="Nueva conversación"
						aria-label="Nueva conversación"
						class="flex size-9 items-center justify-center rounded-xl bg-primary/8 text-primary transition-colors hover:bg-primary/15 cursor-pointer"
					>
						<SquarePen class="size-4" />
					</button>
					<button
						type="button"
						onclick={() => (showHistory = !showHistory)}
						title="Historial de conversaciones"
						aria-label="Historial de conversaciones"
						aria-pressed={showHistory}
						class="flex size-9 items-center justify-center rounded-xl transition-colors cursor-pointer {showHistory
							? 'bg-primary text-primary-foreground'
							: 'bg-primary/8 text-primary hover:bg-primary/15'}"
					>
						<History class="size-4" />
					</button>
				</div>

				<!-- Popover flotante de Historial -->
				{#if showHistory}
					<div class="absolute top-13 right-4 sm:right-6 z-20 w-72 max-h-80 overflow-y-auto rounded-2xl border border-border bg-popover p-2 shadow-xl space-y-1">
						<p class="px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
							Conversaciones recientes
						</p>
						{#if loadingSessions}
							<p class="px-2.5 py-3 text-xs text-muted-foreground">Cargando...</p>
						{:else if sessions.length === 0}
							<p class="px-2.5 py-3 text-xs text-muted-foreground">Sin conversaciones guardadas.</p>
						{:else}
							{#each sessions as sess (sess.id)}
								<div
									class="group flex items-center justify-between gap-1 rounded-xl px-2.5 py-2 text-xs transition {activeSessionId ===
									sess.id
										? 'bg-primary/12 text-primary font-semibold'
										: 'hover:bg-muted/70'}"
								>
									<button
										type="button"
										onclick={() => openSession(sess.id)}
										class="flex-1 truncate text-left cursor-pointer"
										title={sess.title}
									>
										{sess.title}
									</button>
									<button
										type="button"
										onclick={() => deleteSession(sess.id)}
										class="opacity-0 group-hover:opacity-100 text-muted-foreground hover:text-destructive cursor-pointer"
										title="Eliminar"
										aria-label="Eliminar conversación"
									>
										<Trash2 class="size-3.5" />
									</button>
								</div>
							{/each}
						{/if}
					</div>
				{/if}

				<!-- Hilo de mensajes -->
				<div
					bind:this={chatContainer}
					class="flex-1 overflow-y-auto {messages.length > 0 ? 'assistant-fade-top' : ''}"
				>
					<div class="mx-auto flex w-full max-w-2xl flex-col gap-6 px-4 sm:px-6 pt-14 pb-6">
						{#if messages.length === 0 && !isSending}
							<div class="flex flex-col items-center justify-center py-12 sm:py-20 text-center space-y-5">
								<div class="flex size-12 items-center justify-center rounded-2xl bg-primary/10 text-primary">
									<Sparkles class="size-6" />
								</div>
								<div class="space-y-1">
									<h2 class="text-lg font-semibold tracking-tight text-foreground">
										¿En qué te ayudo hoy?
									</h2>
									<p class="text-xs text-muted-foreground">
										{currentSection.label} · Preguntá, creá pedidos, recetas o insumos
									</p>
								</div>

								{#if currentSection.suggestions.length > 0}
									<div class="flex flex-wrap justify-center gap-2 pt-2">
										{#each currentSection.suggestions.slice(0, 4) as sug (sug)}
											<button
												type="button"
												onclick={() => handleSend(sug)}
												class="rounded-full border border-border bg-card px-3.5 py-2 text-xs font-medium text-foreground shadow-2xs transition hover:border-primary/50 hover:bg-muted/40 cursor-pointer"
											>
												{sug}
											</button>
										{/each}
									</div>
								{/if}
							</div>
						{:else}
							{#each messages as msg (msg.id)}
								{#if msg.role === 'user'}
									<div class="flex flex-col items-end">
										<div class="max-w-[85%] rounded-2xl bg-muted/70 px-4 py-2.5 text-sm leading-relaxed text-foreground">
											<p class="whitespace-pre-wrap">{msg.text}</p>
										</div>
										{#if msg.createdAt}
											<span class="mt-1 px-1 text-[11px] text-muted-foreground tabular-nums">
												{formatTime(msg.createdAt)}
											</span>
										{/if}
									</div>
								{:else}
									<div class="flex flex-col items-start gap-2">
										<div class="prose prose-sm dark:prose-invert max-w-none leading-relaxed text-foreground">
											{@html renderSimpleMarkdown(msg.text)}
										</div>
										<button
											type="button"
											onclick={() => copyMessage(msg)}
											class="inline-flex items-center gap-1 rounded-lg px-1.5 py-1 text-[11px] text-muted-foreground hover:bg-muted hover:text-foreground transition-colors cursor-pointer"
											title="Copiar respuesta"
											aria-label="Copiar respuesta"
										>
											{#if copiedMsgId === msg.id}
												<Check class="size-3.5 text-emerald-500" />
												<span class="text-emerald-600 dark:text-emerald-400">Copiado</span>
											{:else}
												<Copy class="size-3.5" />
											{/if}
										</button>
									</div>
								{/if}
							{/each}

							{#if isSending}
								<div class="flex items-center gap-2 text-sm text-muted-foreground">
									<Sparkles class="size-4 animate-pulse text-primary" />
									<span>Pensando...</span>
								</div>
							{/if}
						{/if}
					</div>
				</div>

				<!-- Píldora inferior flotante (estilo Preguntame) -->
				<div class="shrink-0 px-4 sm:px-6 pt-2 pb-[calc(1.25rem+env(safe-area-inset-bottom))]">
					<div class="mx-auto w-full max-w-2xl">
						<form
							class="flex items-center gap-2 rounded-full border border-border/90 bg-card px-4 py-1.5 shadow-md transition-all focus-within:border-primary/40 focus-within:ring-2 focus-within:ring-primary/10"
							onsubmit={(e) => {
								e.preventDefault();
								handleSend();
							}}
						>
							<Input
								bind:ref={drawerInputEl}
								bind:value={inputText}
								onkeydown={(e) => {
									if (e.key === 'Escape') closeDrawer();
								}}
								placeholder="Preguntame"
								class="h-10 flex-1 border-0 bg-transparent px-1 text-sm shadow-none focus-visible:ring-0"
							/>

							{#if inputText.trim()}
								<button
									type="button"
									onclick={() => handleSend()}
									disabled={isSending}
									class="inline-flex size-9 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground transition hover:opacity-90 disabled:pointer-events-none disabled:opacity-50 cursor-pointer"
									aria-label="Enviar mensaje"
								>
									<Send class="size-4" />
								</button>
							{/if}

							<VoiceHoldButton
								bind:value={inputText}
								bind:autoStartMode={pendingVoiceStart}
								bind:showSettings={showVoiceSettings}
								enableShortcuts={true}
								showSettingsButton={false}
								popoverPlacement="top"
								onSubmit={handleSend}
							/>
						</form>
					</div>
				</div>
			</div>

			<!-- Panel derecho: Borrador con los cambios (en fullscreen desktop va lado a lado; en mobile o compacto cubre con botón volver) -->
			{#if hasDraft && draftSummary && showDraftPanel}
				<aside
					class={isFullscreen
						? 'absolute inset-0 z-30 bg-background lg:static lg:inset-auto lg:w-[380px] xl:w-[420px] lg:shrink-0 lg:border-l lg:border-border'
						: 'absolute inset-0 z-30 bg-background'}
					aria-label="Panel de borrador"
				>
					<AssistantDraftPanel
						{draftSummary}
						{loadingDraft}
						{committingDraft}
						onRefresh={refreshDraft}
						onAction={handleDraftAction}
						onClose={() => (showDraftPanel = false)}
					/>
				</aside>
			{/if}
		</div>
	</div>
{/if}

<style>
	.assistant-fade-top {
		-webkit-mask-image: linear-gradient(
			to bottom,
			transparent 0%,
			rgba(0, 0, 0, 0.35) 3%,
			black 8%,
			black 100%
		);
		mask-image: linear-gradient(
			to bottom,
			transparent 0%,
			rgba(0, 0, 0, 0.35) 3%,
			black 8%,
			black 100%
		);
	}
</style>
