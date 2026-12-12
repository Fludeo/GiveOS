<script lang="ts">
	import { dev } from '$app/env';
	import { page } from '$app/state';
	import { tick } from 'svelte';
	import { Button } from '#lib/components/ui/button';
	import { Input } from '#lib/components/ui/input';
	import { Badge } from '#lib/components/ui/badge';
	import { toast } from '#lib/components/ui/toast';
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

	let open = $state(false);
	let mobileTab = $state<'chat' | 'draft'>('chat');
	let showHistory = $state(false);

	let messages = $state<ChatMsg[]>([]);
	let inputText = $state('');
	let isSending = $state(false);
	let chatContainer = $state<HTMLDivElement | null>(null);

	let sessions = $state<SessionSummary[]>([]);
	let activeSessionId = $state<string | null>(null);
	let loadingSessions = $state(false);

	let draftSummary = $state<DraftSummaryStatus | null>(null);
	let loadingDraft = $state(false);
	let committingDraft = $state(false);

	let selectedAiProvider = $state<'gemini' | 'ollama'>('gemini');

	const currentRoute = $derived(page.url.pathname);
	const currentSection = $derived(resolveAssistantSection(currentRoute));
	const draftCount = $derived(draftSummary?.totalEntries ?? 0);

	$effect(() => {
		if (!businessId) return;
		// Al cambiar de negocio, limpiar estado local y recargar borrador.
		messages = [];
		activeSessionId = null;
		sessions = [];
		refreshDraft();
	});

	$effect(() => {
		if (open) {
			refreshDraft();
			loadSessions();
			window.dispatchEvent(new CustomEvent('giveos:ai-credits-updated'));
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

<!-- Botón flotante -->
<button
	type="button"
	onclick={() => (open = true)}
	aria-label="Abrir asistente"
	class="fixed bottom-20 right-4 z-40 flex items-center gap-2 rounded-full bg-primary px-4 py-3 text-sm font-semibold text-primary-foreground shadow-lg transition hover:brightness-110 active:scale-95 lg:bottom-6 lg:right-6 cursor-pointer"
>
	<Sparkles class="size-4" />
	<span class="hidden sm:inline">Asistente</span>
	{#if draftCount > 0}
		<span
			class="flex size-5 items-center justify-center rounded-full bg-background text-[11px] font-bold text-foreground"
		>
			{draftCount}
		</span>
	{/if}
</button>

{#if open}
	<!-- Backdrop -->
	<div
		class="fixed inset-0 z-50 bg-black/40 backdrop-blur-[1px]"
		role="presentation"
		onclick={() => (open = false)}
	></div>

	<!-- Drawer lateral derecho -->
	<aside
		class="fixed inset-y-0 right-0 z-50 flex w-full max-w-5xl flex-col border-l border-border bg-background shadow-2xl"
		aria-label="Asistente global"
	>
		<!-- Header superior con opciones -->
		<header class="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3">
			<div class="flex items-center gap-2 min-w-0">
				<Sparkles class="size-4 text-primary shrink-0" />
				<span class="font-semibold text-sm truncate">Asistente</span>
				<Badge variant="secondary" class="text-[11px]">{currentSection.label}</Badge>
			</div>

			<div class="flex items-center gap-1.5">
				{#if dev}
					<div class="inline-flex rounded-md border border-border bg-muted/40 p-0.5 text-[11px]">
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

				<Button
					type="button"
					variant="ghost"
					size="sm"
					class="h-7 px-2 text-xs gap-1 cursor-pointer"
					onclick={() => (showHistory = !showHistory)}
				>
					<History class="size-3.5" />
					<span class="hidden sm:inline">Historial</span>
				</Button>

				<Button
					type="button"
					variant="ghost"
					size="sm"
					class="h-7 px-2 text-xs gap-1 cursor-pointer"
					onclick={startNewChat}
				>
					<Plus class="size-3.5" />
					<span class="hidden sm:inline">Nueva</span>
				</Button>

				<Button
					type="button"
					variant="ghost"
					size="icon"
					class="size-7 cursor-pointer"
					onclick={() => (open = false)}
					aria-label="Cerrar asistente"
				>
					<X class="size-4" />
				</Button>
			</div>
		</header>

		<!-- Tabs móvil (Chat / Borrador) -->
		<div class="flex border-b border-border lg:hidden text-xs font-medium">
			<button
				type="button"
				onclick={() => (mobileTab = 'chat')}
				class="flex-1 py-2 text-center border-b-2 cursor-pointer {mobileTab === 'chat'
					? 'border-primary text-primary'
					: 'border-transparent text-muted-foreground'}"
			>
				Chat
			</button>
			<button
				type="button"
				onclick={() => (mobileTab = 'draft')}
				class="flex-1 py-2 text-center border-b-2 cursor-pointer {mobileTab === 'draft'
					? 'border-primary text-primary'
					: 'border-transparent text-muted-foreground'}"
			>
				Borrador ({draftCount})
			</button>
		</div>

		<!-- Cuerpo 2 columnas: Chat (izq) + Borrador (der) -->
		<div class="relative flex flex-1 min-h-0 overflow-hidden">
			<!-- Panel de historial desplegable -->
			{#if showHistory}
				<div
					class="absolute inset-y-0 left-0 z-20 flex w-72 flex-col border-r border-border bg-card shadow-lg"
				>
					<div class="flex items-center justify-between border-b border-border px-3 py-2 text-xs font-semibold">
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
							<p class="px-2 py-4 text-xs text-muted-foreground">Cargando...</p>
						{:else if sessions.length === 0}
							<p class="px-2 py-4 text-xs text-muted-foreground">Sin conversaciones guardadas.</p>
						{:else}
							{#each sessions as sess (sess.id)}
								<div
									class="group flex items-center justify-between gap-1 rounded-md px-2 py-1.5 text-xs transition {activeSessionId ===
									sess.id
										? 'bg-primary/10 text-primary font-semibold'
										: 'hover:bg-muted'}"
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

			<!-- Columna izquierda: Chat -->
			<div
				class="flex flex-1 flex-col min-w-0 {mobileTab === 'chat' ? 'flex' : 'hidden lg:flex'}"
			>
				<div bind:this={chatContainer} class="flex-1 overflow-y-auto p-4 space-y-3">
					{#if messages.length === 0}
						<div class="space-y-3 py-6">
							<p class="text-sm font-medium text-foreground">
								¿Qué hacemos en <span class="text-primary">{currentSection.label}</span>?
							</p>
							<p class="text-xs text-muted-foreground">
								Podés pedirme cualquier tarea de la app desde acá. Algunas ideas para esta sección:
							</p>
							<div class="flex flex-wrap gap-1.5">
								{#each currentSection.suggestions as sug (sug)}
									<button
										type="button"
										onclick={() => handleSend(sug)}
										class="rounded-full border border-border bg-card px-3 py-1.5 text-xs text-foreground hover:border-primary hover:text-primary transition cursor-pointer"
									>
										{sug}
									</button>
								{/each}
							</div>
						</div>
					{:else}
						{#each messages as msg (msg.id)}
							<div class="flex {msg.role === 'user' ? 'justify-end' : 'justify-start'}">
								<div
									class="max-w-[85%] rounded-2xl px-3.5 py-2 text-xs leading-relaxed {msg.role === 'user'
										? 'bg-primary text-primary-foreground'
										: 'bg-muted text-foreground'}"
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
								<div class="rounded-2xl bg-muted px-3.5 py-2 text-xs text-muted-foreground">
									Pensando...
								</div>
							</div>
						{/if}
					{/if}
				</div>

				<!-- Input -->
				<form
					class="flex items-center gap-2 border-t border-border p-3"
					onsubmit={(e) => {
						e.preventDefault();
						handleSend();
					}}
				>
					<Input
						bind:value={inputText}
						placeholder="Escribí lo que necesitás hacer..."
						disabled={isSending}
						class="h-9 text-xs"
					/>
					<Button
						type="submit"
						size="sm"
						disabled={isSending || !inputText.trim()}
						class="h-9 px-3 cursor-pointer"
					>
						<Send class="size-3.5" />
					</Button>
				</form>
			</div>

			<!-- Columna derecha: Borrador activo -->
			<div
				class="w-full lg:w-80 xl:w-96 shrink-0 flex-col border-l border-border bg-muted/20 {mobileTab ===
				'draft'
					? 'flex'
					: 'hidden lg:flex'}"
			>
				<div class="flex items-center justify-between border-b border-border px-3 py-2.5">
					<div class="flex items-center gap-1.5 text-xs font-semibold">
						<Layers class="size-3.5 text-primary" />
						<span>Borrador activo</span>
						<Badge variant="outline" class="text-[10px]">{draftCount}</Badge>
					</div>
					<Button
						type="button"
						variant="ghost"
						size="icon"
						class="size-7 cursor-pointer"
						onclick={refreshDraft}
						disabled={loadingDraft}
						title="Actualizar borrador"
					>
						<RefreshCw class="size-3.5 {loadingDraft ? 'animate-spin' : ''}" />
					</Button>
				</div>

				<div class="flex-1 overflow-y-auto p-3 space-y-2 text-xs">
					{#if !draftSummary || draftSummary.draft.payload.entries.length === 0}
						<p class="py-8 text-center text-muted-foreground">
							El borrador está vacío. Cuando cargues insumos, productos, pedidos o flujos desde el chat,
							aparecerán acá para revisarlos antes de guardar.
						</p>
					{:else}
						{#each draftSummary.draft.payload.entries as entry (entry.entryId)}
							{@const issue = draftSummary.pendingQuestionsSummary.find(
								(p) => p.entryId === entry.entryId
							)}
							<div class="rounded-lg border border-border bg-card p-2.5 space-y-1">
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
					{/if}
				</div>

				{#if draftSummary && draftCount > 0}
					<div class="flex items-center gap-2 border-t border-border p-3">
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
			</div>
		</div>
	</aside>
{/if}
