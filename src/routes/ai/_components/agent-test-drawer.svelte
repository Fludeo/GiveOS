<script lang="ts">
	import { dev } from '$app/env';
	import { Button } from '#lib/components/ui/button';
	import { Input } from '#lib/components/ui/input';
	import { Badge } from '#lib/components/ui/badge';
	import { toast } from '#lib/components/ui/toast';
	import Bot from '@lucide/svelte/icons/bot';
	import X from '@lucide/svelte/icons/x';
	import Send from '@lucide/svelte/icons/send';
	import RotateCcw from '@lucide/svelte/icons/rotate-ccw';
	import Sparkles from '@lucide/svelte/icons/sparkles';
	import ArrowRight from '@lucide/svelte/icons/arrow-right';
	import Cpu from '@lucide/svelte/icons/cpu';
	import ClipboardList from '@lucide/svelte/icons/clipboard-list';
	import ImageIcon from '@lucide/svelte/icons/image';
	import Mic from '@lucide/svelte/icons/mic';
	import Video from '@lucide/svelte/icons/video';
	import type { ChatOrderDraftSummary } from '#lib/features/messaging/domain/chat.entity';
	import type {
		AgentFlowState,
		ChatAgentFlowState
	} from '#lib/features/ai/domain/agent-flow.entity';
	import { renderSimpleMarkdown } from '#lib/utils/simple-markdown';
	import OrderDraftCard from '#lib/features/drafts/ui/order-draft-card.svelte';

	interface TokenUsage {
		inputTokens: number;
		uncachedInputTokens: number;
		cachedTokens: number;
		outputTokens: number;
		totalTokens: number;
	}

	interface FlowTrace {
		flowId: string;
		flowName: string;
		stateId: string;
		stateName: string;
		variables: Record<string, string>;
		lifecycleLogs?: string[];
		transitionedTo?: {
			flowId: string;
			flowName: string;
			stateId: string;
			stateName: string;
		};
	}

	interface ChatMessageItem {
		id: string;
		role: 'user' | 'assistant';
		text: string;
		toolExecuted?: string;
		usage?: TokenUsage;
		flowTrace?: FlowTrace;
		durationMs?: number;
		provider?: string;
		model?: string;
	}

	interface Props {
		open: boolean;
		businessId: string;
		defaultProvider: 'ollama' | 'gemini';
		flows?: Array<{ id: string; name: string; isDefault: boolean }>;
		initialFlowId?: string | null;
		initialStateId?: string | null;
		initialStateName?: string | null;
		draftFlowOverride?: {
			id: string;
			name: string;
			initialStateId: string;
			states: AgentFlowState[];
		} | null;
		hasUnsavedDraft?: boolean;
		onClose: () => void;
	}

	let {
		open = $bindable(),
		businessId,
		defaultProvider,
		flows = [],
		initialFlowId = null,
		initialStateId = null,
		initialStateName = null,
		draftFlowOverride = null,
		hasUnsavedDraft = false,
		onClose
	}: Props = $props();

	// svelte-ignore state_referenced_locally
	let selectedProvider = $state<'ollama' | 'gemini'>(defaultProvider);
	let selectedTestFlowId = $state<string>('');
	let mobileTab = $state<'chat' | 'state'>('chat');
	let messages = $state<ChatMessageItem[]>([]);
	let inputText = $state('');
	let isSending = $state(false);
	let isResetting = $state(false);
	let lastFlowTrace = $state<FlowTrace | null>(null);
	let lastModel = $state<string | null>(null);
	let liveDraft = $state<ChatOrderDraftSummary | null>(null);
	let sandboxFlowState = $state<ChatAgentFlowState | null>(null);
	let activeStartStateId = $state<string | null>(null);

	function buildInitialSandboxState(flowId: string, stateId: string | null): ChatAgentFlowState | null {
		if (!flowId || !stateId) return null;
		return {
			activeFlowId: flowId,
			currentStateId: stateId,
			variables: {},
			updatedAt: new Date().toISOString()
		};
	}

	let wasOpen = false;
	$effect(() => {
		if (open && !wasOpen) {
			wasOpen = true;
			mobileTab = 'chat';
			const preferred =
				(initialFlowId && flows.some((f) => f.id === initialFlowId) ? initialFlowId : null) ??
				flows.find((f) => f.isDefault)?.id ??
				flows[0]?.id ??
				'';
			const flowChanged = Boolean(preferred && preferred !== selectedTestFlowId);
			const startStateChanged = (initialStateId ?? null) !== activeStartStateId;
			if (flowChanged) {
				selectedTestFlowId = preferred;
			}
			if (flowChanged || startStateChanged) {
				activeStartStateId = initialStateId ?? null;
				messages = [];
				lastFlowTrace = null;
				lastModel = null;
				liveDraft = null;
				sandboxFlowState = buildInitialSandboxState(preferred, activeStartStateId);
			}
		} else if (!open && wasOpen) {
			wasOpen = false;
		}
	});

	function handleChangeTestFlow(nextFlowId: string) {
		selectedTestFlowId = nextFlowId;
		activeStartStateId = null;
		messages = [];
		lastFlowTrace = null;
		lastModel = null;
		liveDraft = null;
		sandboxFlowState = null;
	}

	function clearStartStateOverride() {
		activeStartStateId = null;
		messages = [];
		lastFlowTrace = null;
		lastModel = null;
		liveDraft = null;
		sandboxFlowState = null;
	}

	const totals = $derived.by(() => {
		let uncachedIn = 0;
		let cachedIn = 0;
		let out = 0;
		let total = 0;
		let costUsd = 0;

		for (const m of messages) {
			if (!m.usage) continue;
			uncachedIn += m.usage.uncachedInputTokens;
			cachedIn += m.usage.cachedTokens;
			out += m.usage.outputTokens;
			total += m.usage.totalTokens;

			if (m.provider === 'gemini') {
				costUsd +=
					(m.usage.uncachedInputTokens / 1_000_000) * 0.1 +
					(m.usage.cachedTokens / 1_000_000) * 0.025 +
					(m.usage.outputTokens / 1_000_000) * 0.4;
			}
		}

		return { uncachedIn, cachedIn, out, total, costUsd };
	});

	function formatNum(n: number): string {
		return new Intl.NumberFormat('es-AR').format(n);
	}

	async function sendMessage(overrideMedia?: {
		imageCount?: number;
		audioCount?: number;
		videoCount?: number;
	}) {
		const trimmed = inputText.trim();
		const media = {
			imageCount: overrideMedia?.imageCount ?? 0,
			audioCount: overrideMedia?.audioCount ?? 0,
			videoCount: overrideMedia?.videoCount ?? 0
		};
		const hasMedia = media.imageCount + media.audioCount + media.videoCount > 0;
		if ((!trimmed && !hasMedia) || isSending) return;

		const historyPayload = messages.map((m) => ({
			role: m.role,
			text: m.text
		}));

		const mediaBadge =
			media.imageCount > 0
				? '[Imagen adjunta]'
				: media.audioCount > 0
					? '[Audio adjunto]'
					: media.videoCount > 0
						? '[Video adjunto]'
						: '';
		const bubbleText = trimmed && mediaBadge ? `${trimmed}\n${mediaBadge}` : trimmed || mediaBadge;

		messages = [
			...messages,
			{
				id: `u_${Date.now()}`,
				role: 'user',
				text: bubbleText
			}
		];
		inputText = '';
		isSending = true;

		try {
			const res = await fetch('/api/agents/test', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					businessId,
					messageText: trimmed,
					incomingMedia: hasMedia ? media : undefined,
					chatHistory: historyPayload,
					aiProvider: selectedProvider,
					sandboxFlowState,
					sandboxDraft: liveDraft,
					initialFlowId: selectedTestFlowId || null,
					draftFlowOverride:
						draftFlowOverride && selectedTestFlowId === draftFlowOverride.id
							? draftFlowOverride
							: null,
					sessionContactId: 'agent-tester'
				})
			});
			const data = await res.json();
			if (!res.ok || !data.success) {
				toast.error('Error al probar agente', data.error || 'No se pudo obtener respuesta.');
				return;
			}

			const out = data.output;
			if (out.flowTrace) {
				lastFlowTrace = out.flowTrace;
			}
			if (out.model) {
				lastModel = out.model;
			}
			liveDraft = data.draft ?? null;
			if (data.flowState !== undefined) {
				sandboxFlowState = data.flowState;
			}

			messages = [
				...messages,
				{
					id: `a_${Date.now()}`,
					role: 'assistant',
					text: out.replyText || '(sin respuesta)',
					toolExecuted: out.toolExecuted,
					usage: out.usage,
					flowTrace: out.flowTrace,
					durationMs: data.durationMs,
					provider: out.provider,
					model: out.model
				}
			];
		} catch (e: any) {
			toast.error('Error de red', e?.message || 'No se pudo conectar con el servidor.');
		} finally {
			isSending = false;
		}
	}

	function resetTestSession() {
		if (isResetting) return;
		isResetting = true;
		messages = [];
		lastFlowTrace = null;
		lastModel = null;
		liveDraft = null;
		sandboxFlowState = buildInitialSandboxState(selectedTestFlowId, activeStartStateId);
		isResetting = false;
		toast.success('Simulación reiniciada', 'El estado del flujo, borrador y tokens volvieron a 0.');
	}
</script>

{#if open}
	<!-- svelte-ignore a11y_click_events_have_key_events -->
	<!-- svelte-ignore a11y_no_static_element_interactions -->
	<div
		class="fixed inset-0 z-50 flex justify-end bg-foreground/40 backdrop-blur-[1px]"
		role="dialog"
		aria-modal="true"
		tabindex="-1"
		aria-label="Probar Agente"
		onclick={(e) => {
			if (e.target === e.currentTarget) onClose();
		}}
	>
		<div class="flex h-full w-full max-w-4xl flex-col border-l border-border bg-card shadow-2xl pt-[env(safe-area-inset-top)] sm:pt-0">
			<!-- Header -->
			<div class="flex items-center justify-between gap-3 border-b border-border px-4 sm:px-5 py-3.5 sm:py-4">
				<div class="flex items-center gap-2.5 min-w-0">
					<div class="flex size-9 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
						<Bot class="size-5" />
					</div>
					<div class="min-w-0">
						<div class="flex flex-wrap items-center gap-1.5">
							<h2 class="text-sm font-bold text-foreground truncate">Simulador del Agente</h2>
							<Badge variant="outline" class="hidden sm:inline-flex text-[10px] border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300">
								Simulación · sin afectar producción
							</Badge>
							{#if hasUnsavedDraft && draftFlowOverride && selectedTestFlowId === draftFlowOverride.id}
								<Badge variant="outline" class="text-[10px] border-amber-500/50 bg-amber-500/10 text-amber-700 dark:text-amber-300">
									Borrador
								</Badge>
							{/if}
						</div>
						<p class="hidden sm:block text-[11px] text-muted-foreground truncate">
							Prueba tus flujos, estados, tools y consumo real de tokens
						</p>
					</div>
				</div>
				<div class="flex items-center gap-1.5 shrink-0">
					<Button
						type="button"
						variant="outline"
						size="sm"
						class="h-9 sm:h-8 gap-1 text-xs cursor-pointer"
						onclick={resetTestSession}
						disabled={isResetting || isSending}
					>
						<RotateCcw class="size-3.5" />
						<span class="hidden sm:inline">Reiniciar</span>
					</Button>
					<Button type="button" variant="ghost" size="icon" class="size-9 sm:size-8" onclick={onClose} aria-label="Cerrar">
						<X class="size-4" />
					</Button>
				</div>
			</div>

			<!-- Selector de Flujo / Proveedor (solo dev) + Tabs mobile -->
			<div class="border-b border-border bg-muted/25 px-4 sm:px-5 py-2.5 sm:py-3 space-y-2">
				<div class="flex flex-wrap items-center justify-between gap-2">
					{#if dev}
						<div class="inline-flex items-center gap-1 rounded-lg border border-border bg-background p-0.5">
							<button
								type="button"
								onclick={() => (selectedProvider = 'ollama')}
								class="inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-[11px] font-semibold transition-colors cursor-pointer {selectedProvider === 'ollama'
									? 'bg-primary text-primary-foreground'
									: 'text-muted-foreground hover:text-foreground'}"
							>
								<Cpu class="size-3" />
								<span>Ollama</span>
							</button>
							<button
								type="button"
								onclick={() => (selectedProvider = 'gemini')}
								class="inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-[11px] font-semibold transition-colors cursor-pointer {selectedProvider === 'gemini'
									? 'bg-primary text-primary-foreground'
									: 'text-muted-foreground hover:text-foreground'}"
							>
								<Sparkles class="size-3" />
								<span>Gemini</span>
							</button>
						</div>
					{/if}

					{#if flows.length > 0}
						<div class="flex items-center gap-1.5 min-w-0 flex-1 sm:flex-initial">
							<span class="text-[11px] font-medium text-muted-foreground shrink-0">Flujo:</span>
							<select
								aria-label="Flujo a probar en simulación"
								value={selectedTestFlowId}
								onchange={(e) => handleChangeTestFlow(e.currentTarget.value)}
								class="h-9 sm:h-7 flex-1 sm:max-w-[220px] rounded-lg border border-input bg-background px-2 text-base sm:text-[11px] font-semibold text-foreground shadow-2xs"
							>
								{#each flows as fl (fl.id)}
									<option value={fl.id}>
										{fl.name}{fl.isDefault ? ' (Inicial)' : ''}
									</option>
								{/each}
							</select>
						</div>
					{/if}

					{#if lastFlowTrace}
						{@const activeFlow = lastFlowTrace.transitionedTo?.flowName ?? lastFlowTrace.flowName}
						{@const activeState = lastFlowTrace.transitionedTo?.stateName ?? lastFlowTrace.stateName}
						<Badge variant="outline" class="text-[11px] border-secondary/40 bg-secondary/10 text-secondary font-medium truncate max-w-full">
							{activeFlow} · {activeState}
						</Badge>
					{:else}
						<span class="hidden sm:inline text-[11px] text-muted-foreground">Estado inicial al enviar</span>
					{/if}
				</div>

				{#if activeStartStateId}
					<div class="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-primary/35 bg-primary/10 px-2.5 py-1.5 text-[11px]">
						<span class="font-medium text-foreground">
							Iniciando en: <strong class="font-bold text-primary">{initialStateName || activeStartStateId}</strong>
						</span>
						<button
							type="button"
							onclick={clearStartStateOverride}
							class="font-semibold text-primary hover:underline cursor-pointer"
						>
							Volver al inicio
						</button>
					</div>
				{/if}

				<!-- Tabs mobile (< lg): Chat vs Estado y Borrador -->
				<div class="grid grid-cols-2 gap-1 rounded-xl border border-border bg-background p-0.5 lg:hidden">
					<button
						type="button"
						onclick={() => (mobileTab = 'chat')}
						class="h-8 rounded-lg text-xs font-semibold transition-colors cursor-pointer {mobileTab === 'chat'
							? 'bg-primary text-primary-foreground shadow-2xs'
							: 'text-muted-foreground hover:text-foreground'}"
					>
						Chat ({messages.length})
					</button>
					<button
						type="button"
						onclick={() => (mobileTab = 'state')}
						class="h-8 rounded-lg text-xs font-semibold transition-colors cursor-pointer {mobileTab === 'state'
							? 'bg-primary text-primary-foreground shadow-2xs'
							: 'text-muted-foreground hover:text-foreground'}"
					>
						Estado{liveDraft ? ` · Borrador (${liveDraft.items.length})` : ''}
					</button>
				</div>

				<!-- Medidor Acumulado de Tokens (visible en desktop o en tab Estado en mobile) -->
				<div class="{mobileTab === 'state' ? 'grid' : 'hidden lg:grid'} grid-cols-5 gap-1.5 rounded-xl border border-border bg-card p-2 text-center">
					<div>
						<span class="block text-[9px] uppercase tracking-wider text-muted-foreground">In</span>
						<span class="font-mono text-xs font-bold text-foreground">{formatNum(totals.uncachedIn)}</span>
					</div>
					<div>
						<span class="block text-[9px] uppercase tracking-wider text-muted-foreground">Cache</span>
						<span class="font-mono text-xs font-bold text-emerald-600 dark:text-emerald-400">{formatNum(totals.cachedIn)}</span>
					</div>
					<div>
						<span class="block text-[9px] uppercase tracking-wider text-muted-foreground">Out</span>
						<span class="font-mono text-xs font-bold text-foreground">{formatNum(totals.out)}</span>
					</div>
					<div>
						<span class="block text-[9px] uppercase tracking-wider text-muted-foreground">Total</span>
						<span class="font-mono text-xs font-bold text-primary">{formatNum(totals.total)}</span>
					</div>
					<div>
						<span class="block text-[9px] uppercase tracking-wider text-muted-foreground">Costo</span>
						<span class="font-mono text-xs font-bold text-foreground">
							${totals.costUsd.toFixed(4)}
						</span>
					</div>
				</div>
			</div>

			<!-- Cuerpo principal: Chat (izquierda) + Estado y Borrador en vivo (derecha) -->
			<div class="flex-1 min-h-0 flex flex-col lg:grid lg:grid-cols-12">
				<!-- Columna Izquierda: Chat -->
				<div class="{mobileTab === 'chat' ? 'flex' : 'hidden lg:flex'} flex-1 lg:col-span-7 flex-col min-h-0">
					<!-- Conversación -->
					<div class="flex-1 overflow-y-auto p-4 sm:p-5 space-y-3 bg-muted/10">
						{#if messages.length === 0}
							<div class="flex flex-col items-center justify-center h-full text-center py-10 space-y-2">
								<Bot class="size-8 text-muted-foreground/50" />
								<p class="text-xs font-semibold text-foreground">Envía un mensaje para probar tu agente</p>
								<p class="text-[11px] text-muted-foreground max-w-xs">
									Ej: "Hola, ¿qué tortas tienen?" o "Quiero encargar 1 torta para el sábado".
								</p>
							</div>
						{:else}
							{#each messages as msg (msg.id)}
								<div class="flex flex-col {msg.role === 'user' ? 'items-end' : 'items-start'} space-y-1">
									<div
										class="max-w-[85%] rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed {msg.role === 'user'
											? 'bg-primary text-primary-foreground rounded-br-sm whitespace-pre-wrap'
											: 'border border-border bg-card text-foreground rounded-bl-sm shadow-2xs break-words [&_strong]:font-bold [&_ul]:my-1 [&_ol]:my-1 [&_p]:mb-1.5 [&_p:last-child]:mb-0'}"
									>
										{#if msg.role === 'assistant'}
											{@html renderSimpleMarkdown(msg.text)}
										{:else}
											{msg.text}
										{/if}
									</div>

									{#if msg.role === 'assistant'}
										<div class="flex flex-wrap items-center gap-1.5 text-[10px] text-muted-foreground px-1">
											{#if msg.toolExecuted}
												<span class="rounded bg-secondary/15 px-1.5 py-0.5 font-mono font-semibold text-secondary">
													tool: {msg.toolExecuted}
												</span>
											{/if}
											{#if msg.flowTrace?.transitionedTo}
												<span class="inline-flex items-center gap-0.5 rounded bg-amber-500/15 px-1.5 py-0.5 font-medium text-amber-700 dark:text-amber-300">
													{msg.flowTrace.stateName}
													<ArrowRight class="size-2.5" />
													{msg.flowTrace.transitionedTo.stateName}
												</span>
											{/if}
											{#if msg.usage}
												<span class="font-mono">
													in:{msg.usage.uncachedInputTokens} cache:{msg.usage.cachedTokens} out:{msg.usage.outputTokens}
												</span>
											{/if}
											{#if msg.durationMs}
												<span class="font-mono">· {msg.durationMs}ms</span>
											{/if}
										</div>
									{/if}
									{#if msg.flowTrace?.lifecycleLogs && msg.flowTrace.lifecycleLogs.length > 0}
										<div class="mt-1 space-y-0.5 rounded-lg border border-indigo-500/25 bg-indigo-500/5 px-2.5 py-1.5 text-[10px] text-indigo-700 dark:text-indigo-300">
											{#each msg.flowTrace.lifecycleLogs as log, idx (idx)}
												<div class="font-mono">{log}</div>
											{/each}
										</div>
									{/if}
								</div>
							{/each}
						{/if}

						{#if isSending}
							<div class="flex items-start">
								<div class="rounded-2xl border border-border bg-card px-3.5 py-2 text-xs text-muted-foreground">
									Pensando...
								</div>
							</div>
						{/if}
					</div>

					<!-- Input responsivo sin desborde en 360px -->
					<div class="border-t border-border bg-card p-3 sm:p-4 pb-[calc(0.75rem+env(safe-area-inset-bottom))] space-y-2">
						<div class="flex items-center gap-1.5 overflow-x-auto">
							<span class="text-[10px] font-semibold text-muted-foreground shrink-0">Simular adjunto:</span>
							<Button
								type="button"
								variant="outline"
								size="sm"
								class="h-7 px-2 text-[11px] gap-1 shrink-0 text-muted-foreground hover:text-foreground cursor-pointer"
								disabled={isSending}
								onclick={() => sendMessage({ imageCount: 1 })}
							>
								<ImageIcon class="size-3.5" />
								<span>Imagen</span>
							</Button>
							<Button
								type="button"
								variant="outline"
								size="sm"
								class="h-7 px-2 text-[11px] gap-1 shrink-0 text-muted-foreground hover:text-foreground cursor-pointer"
								disabled={isSending}
								onclick={() => sendMessage({ audioCount: 1 })}
							>
								<Mic class="size-3.5" />
								<span>Audio</span>
							</Button>
							<Button
								type="button"
								variant="outline"
								size="sm"
								class="h-7 px-2 text-[11px] gap-1 shrink-0 text-muted-foreground hover:text-foreground cursor-pointer"
								disabled={isSending}
								onclick={() => sendMessage({ videoCount: 1 })}
							>
								<Video class="size-3.5" />
								<span>Video</span>
							</Button>
						</div>

						<form
							onsubmit={(e) => {
								e.preventDefault();
								sendMessage();
							}}
							class="flex items-center gap-2"
						>
							<Input
								bind:value={inputText}
								placeholder="Escribe un mensaje de prueba..."
								enterkeyhint="send"
								class="h-11 sm:h-10 text-base sm:text-xs flex-1"
								disabled={isSending}
							/>
							<Button type="submit" size="sm" class="h-11 sm:h-10 px-4 gap-1.5 shrink-0 cursor-pointer" disabled={isSending || !inputText.trim()} aria-label="Enviar">
								<Send class="size-4 sm:size-3.5" />
								<span class="hidden sm:inline">Enviar</span>
							</Button>
						</form>
					</div>
				</div>

				<!-- Columna Derecha: Borrador y Estado en Vivo -->
				<div class="{mobileTab === 'state' ? 'flex flex-col flex-1' : 'hidden lg:block'} lg:col-span-5 lg:border-l border-border bg-muted/15 overflow-y-auto p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] lg:pb-4 space-y-4">
					<!-- Estado y variables del flujo -->
					<div class="rounded-xl border border-border bg-card p-3.5 space-y-2 text-xs">
						<div class="flex items-center justify-between gap-2">
							<span class="font-bold text-foreground">Estado del Flujo</span>
							{#if lastFlowTrace}
								<Badge variant="outline" class="text-[10px] border-secondary/40 bg-secondary/10 text-secondary">
									{lastFlowTrace.transitionedTo?.stateName ?? lastFlowTrace.stateName}
								</Badge>
							{/if}
						</div>
						{#if lastFlowTrace}
							<p class="text-[11px] text-muted-foreground">
								Flujo: <strong class="text-foreground">{lastFlowTrace.transitionedTo?.flowName ?? lastFlowTrace.flowName}</strong>
							</p>
							{#if Object.keys(lastFlowTrace.variables).length > 0}
								<div class="pt-1 border-t border-border/50 space-y-1">
									<span class="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground block">
										Variables
									</span>
									<div class="flex flex-wrap gap-1">
										{#each Object.entries(lastFlowTrace.variables) as [k, v] (k)}
											<span class="rounded bg-muted px-1.5 py-0.5 font-mono text-[10px] text-foreground">
												{k}: {v}
											</span>
										{/each}
									</div>
								</div>
							{/if}
							{#if lastFlowTrace.lifecycleLogs && lastFlowTrace.lifecycleLogs.length > 0}
								<div class="pt-1 border-t border-border/50 space-y-1">
									<span class="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground block">
										Acciones simuladas
									</span>
									<div class="space-y-0.5">
										{#each lastFlowTrace.lifecycleLogs as log, idx (idx)}
											<div class="rounded bg-indigo-500/10 px-1.5 py-0.5 font-mono text-[10px] text-indigo-700 dark:text-indigo-300">
												{log}
											</div>
										{/each}
									</div>
								</div>
							{/if}
						{:else}
							<p class="text-[11px] text-muted-foreground">
								Envía un mensaje para ver el estado activo.
							</p>
						{/if}
					</div>

					<!-- Borrador en Vivo -->
					<div class="rounded-xl border border-border bg-card p-3.5 space-y-3 text-xs">
						<div class="flex items-center justify-between gap-2">
							<div class="flex items-center gap-1.5">
								<ClipboardList class="size-4 text-primary" />
								<span class="font-bold text-foreground">Borrador en Vivo</span>
							</div>
							{#if liveDraft}
								<Badge
									variant="outline"
									class="text-[10px] {liveDraft.readyForPayment
										? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
										: 'border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300'}"
								>
									{liveDraft.readyForPayment ? 'Listo para pago' : 'En armado'}
								</Badge>
							{/if}
						</div>

						{#if !liveDraft}
							<div class="rounded-lg border border-dashed border-border p-4 text-center text-[11px] text-muted-foreground">
								Sin borrador activo todavía. Se irá completando cuando el agente llame a <code class="font-mono">upsert_order_draft</code>.
							</div>
						{:else}
							<OrderDraftCard
								customerName={liveDraft.customerName || null}
								deliveryDate={liveDraft.deliveryDate || null}
								notes={liveDraft.notes || null}
								items={liveDraft.items}
								estimatedTotal={liveDraft.estimatedTotal}
								missingFields={liveDraft.missingFields}
								compact={true}
							/>
						{/if}
					</div>
				</div>
			</div>
		</div>
	</div>
{/if}
