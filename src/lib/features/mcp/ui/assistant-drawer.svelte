<script lang="ts">
	import { dev } from '$app/env';
	import { page } from '$app/state';
	import { tick } from 'svelte';
	import { Button } from '#lib/components/ui/button';
	import { Input } from '#lib/components/ui/input';
	import { Badge } from '#lib/components/ui/badge';
	import { toast } from '#lib/components/ui/toast';
	import VoiceHoldButton from '#lib/components/ui/voice-hold-button.svelte';
	import { renderSimpleMarkdown } from '#lib/utils/simple-markdown';
	import type { DraftSummaryStatus } from '#lib/features/drafts/domain/draft.entity';
	import { resolveAssistantSection } from '#lib/features/mcp/domain/assistant-sections';
	import Sparkles from '@lucide/svelte/icons/sparkles';
	import X from '@lucide/svelte/icons/x';
	import Send from '@lucide/svelte/icons/send';
	import Plus from '@lucide/svelte/icons/plus';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import CheckCircle2 from '@lucide/svelte/icons/check-circle-2';
	import AlertCircle from '@lucide/svelte/icons/alert-circle';
	import History from '@lucide/svelte/icons/history';
	import Layers from '@lucide/svelte/icons/layers';
	import RefreshCw from '@lucide/svelte/icons/refresh-cw';
	import ArrowRight from '@lucide/svelte/icons/arrow-right';
	import GitBranch from '@lucide/svelte/icons/git-branch';
	import Bot from '@lucide/svelte/icons/bot';
	import MessageSquareText from '@lucide/svelte/icons/message-square-text';
	import Zap from '@lucide/svelte/icons/zap';
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import ChevronUp from '@lucide/svelte/icons/chevron-up';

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

	let { businessId }: { businessId: string } = $props();

	let isOpen = $state(false);
	let isHoveringTrigger = $state(false);
	let showHistory = $state(false);
	let draftMinimized = $state(false);

	let messages = $state<ChatMsg[]>([]);
	let inputText = $state('');
	let isSending = $state(false);
	let chatContainer = $state<HTMLDivElement | null>(null);
	let drawerInputEl = $state<HTMLInputElement | null>(null);
	let hoverLeaveTimer: ReturnType<typeof setTimeout> | null = null;

	let sessions = $state<SessionSummary[]>([]);
	let activeSessionId = $state<string | null>(null);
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

	function handleWindowKeydown(e: KeyboardEvent) {
		if (e.key === 'Escape' && isOpen) {
			closeDrawer();
		}
	}

	$effect(() => {
		return () => {
			if (hoverLeaveTimer) clearTimeout(hoverLeaveTimer);
		};
	});

	$effect(() => {
		if (!businessId) return;
		messages = [];
		activeSessionId = null;
		sessions = [];
		refreshDraft();
	});

	$effect(() => {
		if (isOpen) {
			refreshDraft();
			loadSessions();
			window.dispatchEvent(new CustomEvent('giveos:ai-credits-updated'));
			scrollToBottom();
		}
	});

	async function scrollToBottom() {
		await tick();
		if (chatContainer) {
			chatContainer.scrollTop = chatContainer.scrollHeight;
		}
	}

	async function refreshDraft() {
		if (!businessId) return;
		loadingDraft = true;
		try {
			const res = await fetch(`/api/assistant/draft?businessId=${encodeURIComponent(businessId)}`);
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
				}
			}
		} catch {
			toast.error('No se pudo eliminar la conversación');
		}
	}

	function startNewChat() {
		activeSessionId = null;
		messages = [];
		showHistory = false;
	}

	async function handleSend(customText?: string) {
		const text = (customText ?? inputText).trim();
		if (!text || isSending) return;

		const historyForApi = messages.map((m) => ({ role: m.role, text: m.text }));
		messages = [
			...messages,
			{ id: `u_${Date.now()}`, role: 'user', text, createdAt: new Date().toISOString() }
		];
		if (!customText) inputText = '';
		isSending = true;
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
					draftMinimized = false;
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
				body: JSON.stringify({ businessId, action, ...(entryId ? { entryId } : {}) })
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

	const ENTITY_LABELS: Record<string, string> = {
		item: 'Insumo / Receta',
		recipe_line: 'Ingrediente',
		sales_product: 'Producto',
		order: 'Pedido / Venta',
		agent_flow: 'Flujo del Bot'
	};

	function getFlowStateName(states: any[], targetId: string): string {
		const found = states.find((s) => s?.id === targetId);
		return found?.name || targetId;
	}
</script>

<svelte:window onkeydown={handleWindowKeydown} />

{#if !isOpen}
	<!-- Acceso discreto abajo a la derecha: botón compacto en reposo, barra de input al hacer hover -->
	<div
		class="fixed bottom-3 right-3 z-40 flex items-end justify-end"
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
				class="group relative flex size-9 items-center justify-center rounded-full border border-border/70 bg-primary/90 text-primary-foreground opacity-75 shadow-md backdrop-blur-md transition-all duration-200 hover:scale-110 hover:bg-primary hover:opacity-100 hover:shadow-xl active:scale-95 cursor-pointer"
			>
				<Sparkles class="size-4 transition-transform duration-200 group-hover:scale-110" />
				{#if draftCount > 0}
					<span
						class="absolute -top-1 -right-1 flex size-4 items-center justify-center rounded-full bg-background text-[10px] font-bold text-foreground shadow-sm ring-1 ring-border"
					>
						{draftCount}
					</span>
				{/if}
			</button>
		{:else}
			<form
				class="flex w-[calc(100vw-1.5rem)] max-w-sm items-center gap-1.5 rounded-2xl border border-border/70 bg-background/85 p-2 shadow-2xl backdrop-blur-md transition-all duration-200"
				onsubmit={(e) => {
					e.preventDefault();
					openDrawer(false);
					handleSend();
				}}
			>
				<button
					type="button"
					onclick={() => openDrawer(true)}
					aria-label="Abrir drawer del asistente"
					title="Abrir asistente"
					class="relative flex size-9 shrink-0 items-center justify-center rounded-xl bg-primary/15 text-primary transition hover:bg-primary/25 cursor-pointer"
				>
					<Sparkles class="size-4" />
					{#if draftCount > 0}
						<span
							class="absolute -top-1 -right-1 flex size-4 items-center justify-center rounded-full bg-primary text-[9px] font-bold text-primary-foreground"
						>
							{draftCount}
						</span>
					{/if}
				</button>
				<Input
					bind:value={inputText}
					onfocus={() => openDrawer(true)}
					placeholder="Escribí al asistente..."
					disabled={isSending}
					class="h-9 flex-1 bg-background/70 text-xs backdrop-blur-sm"
				/>
				<VoiceHoldButton
					bind:value={inputText}
					disabled={isSending}
					onSubmit={() => {
						openDrawer(false);
						handleSend();
					}}
				/>
				<Button
					type="submit"
					size="icon"
					disabled={isSending || !inputText.trim()}
					class="h-9 w-9 shrink-0 cursor-pointer"
					aria-label="Enviar mensaje"
				>
					<Send class="size-3.5" />
				</Button>
			</form>
		{/if}
	</div>
{:else}
	<!-- Capa transparente para cerrar al tocar fuera del drawer -->
	<div
		class="fixed inset-0 z-40 bg-transparent"
		onclick={closeDrawer}
		aria-hidden="true"
	></div>

	<!-- Drawer lateral en una sola columna con fondo blurreado ajustado al alto del contenido -->
	<aside
		class="fixed bottom-0 right-0 z-50 flex max-h-screen w-[calc(100vw-1rem)] max-w-md flex-col gap-2 rounded-tl-2xl border-t border-l border-border/40 bg-background/25 p-3 backdrop-blur-md"
		role="region"
		aria-label="Asistente global"
	>
		<!-- Parte superior: Borrador (solo visible si tiene elementos) -->
		{#if hasDraft && draftSummary}
			<section
				class="shrink-0 flex flex-col overflow-hidden rounded-2xl border border-border/70 bg-background/75 shadow-lg backdrop-blur-md transition-all {draftMinimized
					? ''
					: 'max-h-[42vh]'}"
				aria-label="Borrador activo"
			>
				<div class="flex items-center justify-between px-3 py-2 {draftMinimized ? '' : 'border-b border-border/60'}">
					<button
						type="button"
						onclick={() => (draftMinimized = !draftMinimized)}
						class="flex items-center gap-1.5 text-xs font-semibold cursor-pointer"
					>
						<Layers class="size-3.5 text-primary" />
						<span>Borrador</span>
						<Badge variant="outline" class="text-[10px]">{draftCount}</Badge>
					</button>
					<div class="flex items-center gap-1">
						{#if !draftMinimized}
							<Button
								type="button"
								variant="ghost"
								size="icon"
								class="size-6 cursor-pointer"
								onclick={refreshDraft}
								disabled={loadingDraft}
								title="Actualizar borrador"
							>
								<RefreshCw class="size-3 {loadingDraft ? 'animate-spin' : ''}" />
							</Button>
						{/if}
						<Button
							type="button"
							variant="ghost"
							size="sm"
							class="h-6 gap-1 px-2 text-[11px] text-muted-foreground hover:text-foreground cursor-pointer"
							onclick={() => (draftMinimized = !draftMinimized)}
							title={draftMinimized ? 'Mostrar borrador' : 'Esconder borrador'}
						>
							<span>{draftMinimized ? 'Mostrar' : 'Esconder'}</span>
							{#if draftMinimized}
								<ChevronDown class="size-3.5" />
							{:else}
								<ChevronUp class="size-3.5" />
							{/if}
						</Button>
					</div>
				</div>

				{#if !draftMinimized}
					<div class="flex-1 overflow-y-auto p-2.5 space-y-2 text-xs">
						{#each draftEntries as entry (entry.entryId)}
							{@const issue = draftSummary.pendingQuestionsSummary.find(
								(p) => p.entryId === entry.entryId
							)}
							<div class="rounded-xl border border-border/70 bg-background/80 p-2.5 space-y-1">
								<div class="flex items-start justify-between gap-2">
									<div class="min-w-0">
										<span class="text-[10px] uppercase tracking-wide text-muted-foreground">
											{ENTITY_LABELS[entry.entityType] ?? entry.entityType} · {entry.action}
										</span>
										<p class="font-semibold text-foreground truncate">
											{entry.data?.name || entry.data?.customerName || entry.entryId}
										</p>
									</div>
									<div class="flex items-center gap-1 shrink-0">
										{#if issue}
											<AlertCircle class="size-3.5 text-amber-500" />
										{:else}
											<CheckCircle2 class="size-3.5 text-emerald-500" />
										{/if}
										<button
											type="button"
											onclick={() => handleDraftAction('remove_entry', entry.entryId)}
											class="text-muted-foreground hover:text-destructive cursor-pointer"
											title="Quitar del borrador"
										>
											<X class="size-3.5" />
										</button>
									</div>
								</div>

								{#if entry.entityType === 'agent_flow' && Array.isArray(entry.data?.states)}
									{@const flowStates = entry.data.states}
									{@const totalTransitions = flowStates.reduce(
										(acc: number, s: any) => acc + (Array.isArray(s?.transitions) ? s.transitions.length : 0),
										0
									)}
									{#if entry.data?.description}
										<p class="text-[11px] text-muted-foreground line-clamp-2">
											{entry.data.description}
										</p>
									{/if}
									<div class="flex items-center gap-1.5 pt-0.5 text-[10px] text-muted-foreground">
										<GitBranch class="size-3 text-primary shrink-0" />
										<span>
											{flowStates.length} {flowStates.length === 1 ? 'estado' : 'estados'} · {totalTransitions}
											{totalTransitions === 1 ? 'transición' : 'transiciones'}
										</span>
									</div>
									<div class="mt-1.5 space-y-1.5 border-t border-border/60 pt-1.5">
										{#each flowStates as st (st.id)}
											<div class="rounded-md bg-muted/50 px-2 py-1.5 space-y-1">
												<div class="flex items-center justify-between gap-1.5">
													<div class="flex items-center gap-1 min-w-0">
														{#if st.mode === 'static'}
															<MessageSquareText class="size-3 text-emerald-600 dark:text-emerald-400 shrink-0" />
														{:else}
															<Bot class="size-3 text-primary shrink-0" />
														{/if}
														<span class="font-medium text-[11px] text-foreground truncate">
															{st.name || st.id}
														</span>
													</div>
													<div class="flex items-center gap-1 shrink-0">
														{#if st.mode === 'static'}
															<Badge variant="outline" class="text-[9px] px-1.5 py-0 h-4 border-emerald-500/40 text-emerald-700 dark:text-emerald-300">
																Estático
															</Badge>
														{/if}
														{#if st.id === entry.data?.initialStateId}
															<Badge variant="secondary" class="text-[9px] px-1.5 py-0 h-4">
																Inicio
															</Badge>
														{/if}
													</div>
												</div>
												{#if st.mode === 'static' && st.staticMessage}
													<p class="text-[10px] text-muted-foreground line-clamp-2 leading-snug italic">
														"{st.staticMessage}"
													</p>
												{:else if st.objective}
													<p class="text-[10px] text-muted-foreground line-clamp-2 leading-snug">
														{st.objective}
													</p>
												{/if}
												{#if Array.isArray(st.transitions) && st.transitions.length > 0}
													<div class="space-y-0.5 pt-0.5">
														{#each st.transitions as tr (tr.id ?? `${st.id}-${tr.targetId}-${tr.when}`)}
															<div class="flex items-start gap-1 text-[10px] text-muted-foreground">
																{#if tr.mode === 'deterministic'}
																	<Zap class="size-2.5 mt-0.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
																{:else}
																	<ArrowRight class="size-2.5 mt-0.5 shrink-0 text-primary" />
																{/if}
																<span class="min-w-0 leading-snug">
																	<span class="font-medium text-foreground">
																		{tr.targetType === 'flow'
																			? `Flujo: ${tr.targetId}`
																			: getFlowStateName(flowStates, tr.targetId)}
																	</span>
																	{#if tr.mode === 'deterministic' && Array.isArray(tr.patterns) && tr.patterns.length > 0}
																		<span class="text-emerald-700 dark:text-emerald-300">
																			[{tr.patterns.join(', ')}]
																		</span>
																	{:else if tr.when}
																		<span> — {tr.when}</span>
																	{/if}
																</span>
															</div>
														{/each}
													</div>
												{/if}
											</div>
										{/each}
									</div>
								{/if}

								{#if issue}
									<p class="text-[11px] text-amber-600 dark:text-amber-400">
										Falta: {issue.issues.map((i) => i.message).join('; ')}
									</p>
								{/if}
							</div>
						{/each}
					</div>

					<div class="flex items-center gap-2 border-t border-border/60 p-2.5">
						<Button
							type="button"
							variant="outline"
							size="sm"
							class="h-8 text-xs cursor-pointer"
							onclick={() => handleDraftAction('clear')}
							disabled={committingDraft}
						>
							<Trash2 class="size-3.5 mr-1" />
							Vaciar
						</Button>
						<Button
							type="button"
							size="sm"
							class="h-8 flex-1 text-xs cursor-pointer"
							onclick={() => handleDraftAction('commit')}
							disabled={committingDraft || !draftSummary.readyToCommit}
						>
							<CheckCircle2 class="size-3.5 mr-1" />
							{committingDraft ? 'Guardando...' : 'Confirmar todo'}
						</Button>
					</div>
				{/if}
			</section>
		{/if}

		<!-- Parte inferior / principal: Chat ocupando todo el alto disponible -->
		<div class="flex min-h-0 flex-1 flex-col justify-end gap-2">
			<!-- Historial flotante (si está abierto) -->
			{#if showHistory}
				<div
					class="flex max-h-64 w-full flex-col overflow-hidden rounded-2xl border border-border/70 bg-card/90 shadow-xl backdrop-blur-md"
				>
					<div class="flex items-center justify-between border-b border-border/60 px-3 py-2 text-xs font-semibold">
						<span>Conversaciones</span>
						<button
							type="button"
							class="text-muted-foreground hover:text-foreground cursor-pointer"
							onclick={() => (showHistory = false)}
						>
							<X class="size-3.5" />
						</button>
					</div>
					<div class="flex-1 overflow-y-auto p-2 space-y-1">
						{#if loadingSessions}
							<p class="px-2 py-3 text-xs text-muted-foreground">Cargando...</p>
						{:else if sessions.length === 0}
							<p class="px-2 py-3 text-xs text-muted-foreground">Sin conversaciones guardadas.</p>
						{:else}
							{#each sessions as sess (sess.id)}
								<div
									class="group flex items-center justify-between gap-1 rounded-md px-2 py-1.5 text-xs transition {activeSessionId ===
									sess.id
										? 'bg-primary/15 text-primary font-semibold'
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
									>
										<Trash2 class="size-3.5" />
									</button>
								</div>
							{/each}
						{/if}
					</div>
				</div>
			{/if}

			<!-- Mensajes con degradado superior hacia transparente -->
			{#if messages.length > 0 || isSending}
				<div
					bind:this={chatContainer}
					class="assistant-fade-top min-h-0 flex-1 overflow-y-auto px-1 pt-10 pb-1 space-y-2"
				>
					{#each messages as msg (msg.id)}
						<div class="flex {msg.role === 'user' ? 'justify-end' : 'justify-start'}">
							<div
								class="max-w-[85%] rounded-2xl px-3.5 py-2 text-xs leading-relaxed shadow-sm backdrop-blur-md {msg.role === 'user'
									? 'border border-yellow-400 bg-background/80 text-foreground dark:border-yellow-400/80'
									: 'border border-border/60 bg-background/80 text-foreground'}"
							>
								{#if msg.role === 'assistant'}
									<div class="prose prose-xs dark:prose-invert max-w-none">
										{@html renderSimpleMarkdown(msg.text)}
									</div>
								{:else}
									<p class="whitespace-pre-wrap">{msg.text}</p>
								{/if}
							</div>
						</div>
					{/each}
					{#if isSending}
						<div class="flex justify-start">
							<div
								class="rounded-2xl border border-border/60 bg-background/80 px-3.5 py-2 text-xs text-muted-foreground backdrop-blur-md"
							>
								Pensando...
							</div>
						</div>
					{/if}
				</div>
			{:else if currentSection.suggestions.length > 0}
				<!-- Sugerencias rápidas sutiles -->
				<div class="flex flex-wrap justify-end gap-1.5 px-1">
					{#each currentSection.suggestions.slice(0, 3) as sug (sug)}
						<button
							type="button"
							onclick={() => handleSend(sug)}
							class="rounded-full border border-border/70 bg-background/75 px-3 py-1 text-[11px] text-foreground shadow-sm backdrop-blur-md transition hover:border-primary hover:text-primary cursor-pointer"
						>
							{sug}
						</button>
					{/each}
				</div>
			{/if}

			<!-- Caja de entrada inferior -->
			<div
				class="shrink-0 w-full rounded-2xl border border-border/70 bg-background/85 px-3 pt-2 pb-3 shadow-2xl backdrop-blur-md transition-all"
			>
				<!-- Mini barra de utilidades -->
				<div class="mb-2 flex items-center justify-between gap-2 text-[11px]">
					<div class="flex items-center gap-1.5 min-w-0">
						<Sparkles class="size-3.5 text-primary shrink-0" />
						<span class="font-semibold text-foreground/90 truncate">Asistente</span>
						<Badge variant="secondary" class="h-4 px-1.5 text-[10px]">{currentSection.label}</Badge>
					</div>

					<div class="flex items-center gap-1">
						{#if dev}
							<div class="inline-flex rounded-md border border-border/70 bg-muted/40 p-0.5 text-[10px]">
								<button
									type="button"
									onclick={() => (selectedAiProvider = 'gemini')}
									class="rounded px-1.5 py-0.5 font-medium cursor-pointer {selectedAiProvider === 'gemini'
										? 'bg-primary text-primary-foreground'
										: 'text-muted-foreground hover:text-foreground'}"
								>
									Gemini
								</button>
								<button
									type="button"
									onclick={() => (selectedAiProvider = 'ollama')}
									class="rounded px-1.5 py-0.5 font-medium cursor-pointer {selectedAiProvider === 'ollama'
										? 'bg-primary text-primary-foreground'
										: 'text-muted-foreground hover:text-foreground'}"
								>
									Ollama
								</button>
							</div>
						{/if}

						<Button
							type="button"
							variant="ghost"
							size="icon"
							class="size-6 cursor-pointer"
							onclick={() => (showHistory = !showHistory)}
							title="Historial"
							aria-label="Historial"
						>
							<History class="size-3.5" />
						</Button>

						<Button
							type="button"
							variant="ghost"
							size="icon"
							class="size-6 cursor-pointer"
							onclick={startNewChat}
							title="Nueva conversación"
							aria-label="Nueva conversación"
						>
							<Plus class="size-3.5" />
						</Button>

						<Button
							type="button"
							variant="ghost"
							size="icon"
							class="size-6 cursor-pointer"
							onclick={closeDrawer}
							title="Cerrar asistente"
							aria-label="Cerrar asistente"
						>
							<X class="size-3.5" />
						</Button>
					</div>
				</div>

				<!-- Input + Botón de audio + Enviar -->
				<form
					class="flex items-center gap-2"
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
						placeholder="Escribí o mantené el micrófono para hablar..."
						disabled={isSending}
						class="h-10 flex-1 bg-background/70 text-xs backdrop-blur-sm"
					/>
					<VoiceHoldButton
						bind:value={inputText}
						disabled={isSending}
						onSubmit={handleSend}
					/>
					<Button
						type="submit"
						size="icon"
						disabled={isSending || !inputText.trim()}
						class="h-10 w-10 shrink-0 cursor-pointer"
						aria-label="Enviar mensaje"
					>
						<Send class="size-4" />
					</Button>
				</form>
			</div>
		</div>
	</aside>
{/if}

<style>
	.assistant-fade-top {
		-webkit-mask-image: linear-gradient(
			to bottom,
			transparent 0%,
			rgba(0, 0, 0, 0.25) 18%,
			rgba(0, 0, 0, 0.85) 45%,
			black 70%,
			black 100%
		);
		mask-image: linear-gradient(
			to bottom,
			transparent 0%,
			rgba(0, 0, 0, 0.25) 18%,
			rgba(0, 0, 0, 0.85) 45%,
			black 70%,
			black 100%
		);
	}
</style>
