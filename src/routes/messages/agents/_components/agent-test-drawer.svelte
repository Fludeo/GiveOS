<script lang="ts">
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
	import type { ChatOrderDraftSummary } from '#lib/features/messaging/domain/chat.entity';
	import type {
		AgentFlowState,
		ChatAgentFlowState
	} from '#lib/features/ai/domain/agent-flow.entity';
	import { renderSimpleMarkdown } from '#lib/utils/simple-markdown';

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
		draftFlowOverride = null,
		hasUnsavedDraft = false,
		onClose
	}: Props = $props();

	// svelte-ignore state_referenced_locally
	let selectedProvider = $state<'ollama' | 'gemini'>(defaultProvider);
	let selectedTestFlowId = $state<string>('');
	let messages = $state<ChatMessageItem[]>([]);
	let inputText = $state('');
	let isSending = $state(false);
	let isResetting = $state(false);
	let lastFlowTrace = $state<FlowTrace | null>(null);
	let lastModel = $state<string | null>(null);
	let liveDraft = $state<ChatOrderDraftSummary | null>(null);
	let sandboxFlowState = $state<ChatAgentFlowState | null>(null);

	let wasOpen = false;
	$effect(() => {
		if (open && !wasOpen) {
			wasOpen = true;
			const preferred =
				(initialFlowId && flows.some((f) => f.id === initialFlowId) ? initialFlowId : null) ??
				flows.find((f) => f.isDefault)?.id ??
				flows[0]?.id ??
				'';
			if (preferred && preferred !== selectedTestFlowId) {
				selectedTestFlowId = preferred;
				messages = [];
				lastFlowTrace = null;
				liveDraft = null;
				sandboxFlowState = null;
			}
		} else if (!open && wasOpen) {
			wasOpen = false;
		}
	});

	function handleChangeTestFlow(nextFlowId: string) {
		selectedTestFlowId = nextFlowId;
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

	async function sendMessage() {
		const trimmed = inputText.trim();
		if (!trimmed || isSending) return;

		const historyPayload = messages.map((m) => ({
			role: m.role,
			text: m.text
		}));

		messages = [
			...messages,
			{
				id: `u_${Date.now()}`,
				role: 'user',
				text: trimmed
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
		sandboxFlowState = null;
		isResetting = false;
		toast.success('Simulación reiniciada', 'El estado del flujo, borrador y tokens volvieron a 0.');
	}
</script>

{#if open}
	<div
		class="fixed inset-0 z-50 flex justify-end bg-foreground/40 backdrop-blur-[1px]"
		role="dialog"
		aria-modal="true"
		aria-label="Probar Agente"
	>
		<div class="flex h-full w-full max-w-4xl flex-col border-l border-border bg-card shadow-2xl">
			<!-- Header -->
			<div class="flex items-center justify-between gap-3 border-b border-border px-5 py-4">
				<div class="flex items-center gap-2.5 min-w-0">
					<div class="flex size-9 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
						<Bot class="size-5" />
					</div>
					<div class="min-w-0">
						<div class="flex flex-wrap items-center gap-2">
							<h2 class="text-sm font-bold text-foreground truncate">Simulador del Agente</h2>
							<Badge variant="outline" class="text-[10px] border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300">
								Simulación · sin afectar producción
							</Badge>
							{#if hasUnsavedDraft && draftFlowOverride && selectedTestFlowId === draftFlowOverride.id}
								<Badge variant="outline" class="text-[10px] border-amber-500/50 bg-amber-500/10 text-amber-700 dark:text-amber-300">
									Probando cambios sin guardar
								</Badge>
							{/if}
						</div>
						<p class="text-[11px] text-muted-foreground truncate">
							Prueba tus flujos, estados, tools y consumo real de tokens
						</p>
					</div>
				</div>
				<div class="flex items-center gap-1.5 shrink-0">
					<Button
						type="button"
						variant="outline"
						size="sm"
						class="h-8 gap-1 text-xs cursor-pointer"
						onclick={resetTestSession}
						disabled={isResetting || isSending}
					>
						<RotateCcw class="size-3.5" />
						<span>Reiniciar</span>
					</Button>
					<Button type="button" variant="ghost" size="icon" class="size-8" onclick={onClose}>
						<X class="size-4" />
					</Button>
				</div>
			</div>

			<!-- Selector de Proveedor + Estado Activo -->
			<div class="border-b border-border bg-muted/25 px-5 py-3 space-y-2.5">
				<div class="flex flex-wrap items-center justify-between gap-2">
					<div class="inline-flex items-center gap-1 rounded-lg border border-border bg-background p-0.5">
						<button
							type="button"
							onclick={() => (selectedProvider = 'ollama')}
							class="inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-[11px] font-semibold transition-colors cursor-pointer {selectedProvider === 'ollama'
								? 'bg-primary text-primary-foreground'
								: 'text-muted-foreground hover:text-foreground'}"
						>
							<Cpu class="size-3" />
							<span>Ollama (Local)</span>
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

					{#if flows.length > 0}
						<div class="flex items-center gap-1.5">
							<span class="text-[11px] font-medium text-muted-foreground">Flujo:</span>
							<select
								aria-label="Flujo a probar en simulación"
								value={selectedTestFlowId}
								onchange={(e) => handleChangeTestFlow(e.currentTarget.value)}
								class="h-7 max-w-[220px] rounded-lg border border-input bg-background px-2 text-[11px] font-semibold text-foreground shadow-2xs"
							>
								{#each flows as fl (fl.id)}
									<option value={fl.id}>
										{fl.name}{fl.isDefault ? ' (Inicial)' : ''}
									</option>
								{/each}
							</select>
						</div>
					{/if}

					{#if lastModel}
						<span class="rounded-md bg-muted px-2 py-0.5 font-mono text-[10px] font-medium text-muted-foreground">
							{lastModel}
						</span>
					{/if}

					{#if lastFlowTrace}
						{@const activeFlow = lastFlowTrace.transitionedTo?.flowName ?? lastFlowTrace.flowName}
						{@const activeState = lastFlowTrace.transitionedTo?.stateName ?? lastFlowTrace.stateName}
						<Badge variant="outline" class="text-[11px] border-secondary/40 bg-secondary/10 text-secondary font-medium">
							{activeFlow} · {activeState}
						</Badge>
					{:else}
						<span class="text-[11px] text-muted-foreground">Estado inicial al enviar</span>
					{/if}
				</div>

				<!-- Medidor Acumulado de Tokens y Costo -->
				<div class="grid grid-cols-5 gap-1.5 rounded-xl border border-border bg-card p-2 text-center">
					<div>
						<span class="block text-[9px] uppercase tracking-wider text-muted-foreground">In (no cache)</span>
						<span class="font-mono text-xs font-bold text-foreground">{formatNum(totals.uncachedIn)}</span>
					</div>
					<div>
						<span class="block text-[9px] uppercase tracking-wider text-muted-foreground">In (cache)</span>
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
						<span class="block text-[9px] uppercase tracking-wider text-muted-foreground">Costo est.</span>
						<span class="font-mono text-xs font-bold text-foreground">
							${totals.costUsd.toFixed(4)}
						</span>
					</div>
				</div>
			</div>

			<!-- Cuerpo principal: Chat (izquierda) + Estado y Borrador en vivo (derecha) -->
			<div class="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12">
				<!-- Columna Izquierda: Chat -->
				<div class="lg:col-span-7 flex flex-col min-h-0">
					<!-- Conversación -->
					<div class="flex-1 overflow-y-auto p-5 space-y-3 bg-muted/10">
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
									Pensando con {selectedProvider === 'ollama' ? 'Ollama' : 'Gemini'}...
								</div>
							</div>
						{/if}
					</div>

					<!-- Input -->
					<form
						onsubmit={(e) => {
							e.preventDefault();
							sendMessage();
						}}
						class="flex items-center gap-2 border-t border-border bg-card p-4 pb-[calc(1rem+env(safe-area-inset-bottom))]"
					>
						<Input
							bind:value={inputText}
							placeholder="Escribe un mensaje de prueba..."
							class="h-10 text-xs flex-1"
							disabled={isSending}
						/>
						<Button type="submit" size="sm" class="h-10 px-4 gap-1.5 cursor-pointer" disabled={isSending || !inputText.trim()}>
							<Send class="size-3.5" />
							<span>Enviar</span>
						</Button>
					</form>
				</div>

				<!-- Columna Derecha: Borrador y Estado en Vivo -->
				<div class="lg:col-span-5 border-t lg:border-t-0 lg:border-l border-border bg-muted/15 overflow-y-auto p-4 space-y-4 max-h-64 lg:max-h-none">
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
							<div class="space-y-2 text-[11px]">
								<div class="flex items-center justify-between gap-2">
									<span class="text-muted-foreground">Cliente:</span>
									<span class="font-semibold text-foreground">{liveDraft.customerName || '—'}</span>
								</div>
								<div class="flex items-center justify-between gap-2">
									<span class="text-muted-foreground">Entrega:</span>
									<span class="font-mono text-foreground">{liveDraft.deliveryDate || '—'}</span>
								</div>

								<div class="pt-2 border-t border-border/60 space-y-1.5">
									<span class="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground block">
										Ítems ({liveDraft.items.length})
									</span>
									{#if liveDraft.items.length === 0}
										<p class="text-muted-foreground italic">Sin productos aún</p>
									{:else}
										<div class="space-y-1">
											{#each liveDraft.items as item, idx (idx)}
												<div class="rounded-md bg-muted/40 px-2 py-1.5 space-y-0.5">
													<div class="flex items-center justify-between gap-2">
														<span class="font-medium text-foreground truncate">
															{item.quantity}× {item.productName}
														</span>
														<span class="font-mono font-semibold text-foreground shrink-0">
															${new Intl.NumberFormat('es-AR').format(item.unitPrice * item.quantity)}
														</span>
													</div>
													{#if item.notes}
														<p class="text-[10px] text-muted-foreground leading-snug">
															{item.notes}
														</p>
													{/if}
												</div>
											{/each}
										</div>
									{/if}
								</div>

								{#if liveDraft.notes}
									<div class="pt-1 text-muted-foreground">
										<span class="font-semibold text-foreground">Notas:</span> {liveDraft.notes}
									</div>
								{/if}

								<div class="pt-2 border-t border-border/60 flex items-center justify-between">
									<span class="font-semibold text-foreground">Total estimado</span>
									<span class="font-mono text-sm font-bold text-primary">
										${new Intl.NumberFormat('es-AR').format(liveDraft.estimatedTotal)}
									</span>
								</div>

								{#if liveDraft.missingFields.length > 0}
									<div class="pt-1 space-y-1">
										<span class="text-[10px] font-semibold uppercase tracking-wider text-amber-700 dark:text-amber-400 block">
											Faltan completar:
										</span>
										<div class="flex flex-wrap gap-1">
											{#each liveDraft.missingFields as field (field)}
												<span class="rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-medium text-amber-800 dark:text-amber-300">
													{field}
												</span>
											{/each}
										</div>
									</div>
								{/if}
							</div>
						{/if}
					</div>
				</div>
			</div>
		</div>
	</div>
{/if}
