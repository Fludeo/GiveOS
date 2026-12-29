<script lang="ts">
	import { enhance } from '$app/forms';
	import {
		extractFlowNotificationTopicIds,
		hasUnpublishedFlowChanges,
		type AgentFlow
	} from '#lib/features/ai/domain/agent-flow.entity';
	import {
		NOTIFICATION_TOPIC_COLOR_STYLES,
		type NotificationTopic
	} from '#lib/features/notifications/domain/notification-topic.entity';
	import BellRing from '@lucide/svelte/icons/bell-ring';
	import { validateFlowGraph } from '#lib/features/ai/domain/agent-flow-validation';
	import { Card, CardContent, CardHeader } from '#lib/components/ui/card';
	import { Button } from '#lib/components/ui/button';
	import { Badge } from '#lib/components/ui/badge';
	import { HoldConfirmButton } from '#lib/components/ui/hold-confirm-button';
	import DiagramFlowHorizontal from '#lib/components/icons/diagram-flow-horizontal.svelte';
	import Star from '@lucide/svelte/icons/star';
	import Play from '@lucide/svelte/icons/play';
	import Copy from '@lucide/svelte/icons/copy';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import Pencil from '@lucide/svelte/icons/pencil';
	import AlertTriangle from '@lucide/svelte/icons/alert-triangle';
	import ArrowRight from '@lucide/svelte/icons/arrow-right';
	import Loader2 from '@lucide/svelte/icons/loader-2';

	interface Props {
		flows: AgentFlow[];
		allFlows?: AgentFlow[];
		resolvedMainFlowId: string | null;
		businessId: string;
		businessSuffix: string;
		salesProducts: Array<{ id: string; name: string; isActive?: boolean }>;
		notificationTopics?: NotificationTopic[];
		onTestFlow: (flowId: string) => void;
	}

	let {
		flows,
		allFlows = flows,
		resolvedMainFlowId,
		businessId,
		businessSuffix,
		salesProducts,
		notificationTopics = [],
		onTestFlow
	}: Props = $props();

	let duplicatingId = $state<string | null>(null);
	let settingDefaultId = $state<string | null>(null);
	let deletingId = $state<string | null>(null);

	const activeProductIds = $derived(
		new Set(salesProducts.filter((p) => p.isActive !== false).map((p) => p.id))
	);

	const flowNameById = $derived(new Map(allFlows.map((f) => [f.id, f.name])));
	const topicById = $derived(new Map(notificationTopics.map((t) => [t.id, t])));

	const sortedFlows = $derived.by(() => {
		const copy = [...flows];
		copy.sort((a, b) => {
			const aMain = a.id === resolvedMainFlowId ? 0 : 1;
			const bMain = b.id === resolvedMainFlowId ? 0 : 1;
			return aMain - bMain;
		});
		return copy;
	});

	function formatUpdatedAt(value: Date | string | null | undefined): string {
		if (!value) return '';
		const d = value instanceof Date ? value : new Date(value);
		if (Number.isNaN(d.getTime())) return '';
		return new Intl.DateTimeFormat('es-AR', {
			day: '2-digit',
			month: 'short',
			hour: '2-digit',
			minute: '2-digit'
		}).format(d);
	}

	function computeCardMeta(flow: AgentFlow) {
		const isMain = flow.id === resolvedMainFlowId;
		const hasPublished = Boolean(flow.publishedStates && flow.publishedStates.length > 0);
		const hasUnpublished = hasUnpublishedFlowChanges(flow);
		const otherFlowIds = new Set(allFlows.filter((f) => f.id !== flow.id).map((f) => f.id));
		const validation = validateFlowGraph(flow.states, flow.initialStateId, {
			activeProductIds,
			otherFlowIds
		});

		const enabledStatesCount = flow.states.filter((s) => s.enabled !== false).length;
		const disabledStatesCount = flow.states.length - enabledStatesCount;
		let transitionsCount = 0;
		const externalTargetNames = new Set<string>();

		for (const st of flow.states) {
			for (const tr of st.transitions) {
				if (tr.enabled === false) continue;
				transitionsCount++;
				if (tr.targetType === 'flow' && tr.targetId) {
					const targetName = flowNameById.get(tr.targetId);
					if (targetName) externalTargetNames.add(targetName);
				}
			}
		}

		return {
			isMain,
			hasPublished,
			hasUnpublished,
			validation,
			enabledStatesCount,
			disabledStatesCount,
			transitionsCount,
			externalTargets: Array.from(externalTargetNames),
			updatedLabel: formatUpdatedAt(flow.updatedAt)
		};
	}
</script>

<div class="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
	{#each sortedFlows as flow (flow.id)}
		{@const meta = computeCardMeta(flow)}
		{@const editHref = `/ai/flows/${encodeURIComponent(flow.id)}${businessSuffix}`}
		<Card
			class="flex flex-col justify-between transition-colors shadow-2xs hover:shadow-xs {meta.isMain
				? 'border-amber-500/45 bg-card'
				: 'border-border bg-card hover:border-primary/35'}"
		>
			<CardHeader class="p-4 pb-3 space-y-2.5">
				<div class="flex items-start justify-between gap-2">
					<div class="flex items-start gap-2.5 min-w-0">
						<div
							class="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-xl border {meta.isMain
								? 'border-amber-500/40 bg-amber-500/10 text-amber-600 dark:text-amber-400'
								: 'border-border bg-muted/40 text-primary'}"
						>
							<DiagramFlowHorizontal class="size-4" />
						</div>
						<div class="min-w-0">
							<a
								href={editHref}
								class="block truncate text-sm font-bold text-foreground hover:text-primary transition-colors"
							>
								{flow.name}
							</a>
							{#if meta.updatedLabel}
								<p class="text-[11px] text-muted-foreground">
									Actualizado {meta.updatedLabel}
								</p>
							{/if}
						</div>
					</div>

					{#if meta.validation.errors.length > 0}
						<Badge
							variant="destructive"
							class="shrink-0 gap-1 text-[10px] px-1.5 py-0.5"
							title={meta.validation.errors[0]}
						>
							<AlertTriangle class="size-3" />
							<span>{meta.validation.errors.length}</span>
						</Badge>
					{:else if meta.validation.warnings.length > 0}
						<Badge
							variant="outline"
							class="shrink-0 gap-1 text-[10px] px-1.5 py-0.5 border-amber-500/50 bg-amber-500/10 text-amber-700 dark:text-amber-300"
							title={meta.validation.warnings[0]}
						>
							<AlertTriangle class="size-3" />
							<span>{meta.validation.warnings.length}</span>
						</Badge>
					{/if}
				</div>

				<div class="flex flex-wrap items-center gap-1.5">
					{#if meta.isMain}
						<Badge
							variant="outline"
							class="gap-1 text-[10px] border-amber-500/50 bg-amber-500/12 text-amber-700 dark:text-amber-300 font-semibold"
						>
							<Star class="size-3 fill-current" />
							<span>Flujo inicial</span>
						</Badge>
					{/if}

					{#if !meta.hasPublished}
						<Badge variant="secondary" class="text-[10px]">
							Solo borrador
						</Badge>
					{:else if meta.hasUnpublished}
						<Badge
							variant="outline"
							class="text-[10px] border-amber-500/50 bg-amber-500/10 text-amber-700 dark:text-amber-300"
						>
							Cambios sin publicar
						</Badge>
					{:else}
						<Badge
							variant="outline"
							class="text-[10px] border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
						>
							Publicado
						</Badge>
					{/if}
				</div>
			</CardHeader>

			<CardContent class="px-4 pb-3 pt-0 space-y-3 flex-1">
				<p
					class="line-clamp-2 min-h-[2rem] text-xs leading-relaxed {flow.description
						? 'text-muted-foreground'
						: 'text-muted-foreground/60 italic'}"
				>
					{flow.description || 'Sin descripción'}
				</p>

				<div class="flex flex-wrap items-center gap-1.5 text-[11px]">
					<span class="inline-flex items-center rounded-md border border-border bg-muted/35 px-2 py-0.5 font-medium text-foreground">
						{meta.enabledStatesCount} {meta.enabledStatesCount === 1 ? 'estado' : 'estados'}
					</span>
					{#if meta.disabledStatesCount > 0}
						<span class="inline-flex items-center rounded-md border border-border/70 bg-muted/20 px-2 py-0.5 text-muted-foreground">
							+{meta.disabledStatesCount} inact.
						</span>
					{/if}
					<span class="inline-flex items-center rounded-md border border-border bg-muted/35 px-2 py-0.5 font-medium text-foreground">
						{meta.transitionsCount} {meta.transitionsCount === 1 ? 'salto' : 'saltos'}
					</span>
					{#each meta.externalTargets as targetName (targetName)}
						<span
							class="inline-flex items-center gap-1 rounded-md border border-amber-500/40 bg-amber-500/10 px-2 py-0.5 font-medium text-amber-800 dark:text-amber-300 max-w-full"
							title="Salta al flujo {targetName}"
						>
							<ArrowRight class="size-3 shrink-0" />
							<span class="truncate max-w-[130px]">{targetName}</span>
						</span>
					{/each}
					{#each extractFlowNotificationTopicIds(flow) as topicId (topicId)}
						{@const topic = topicById.get(topicId)}
						{@const dotClass = topic ? NOTIFICATION_TOPIC_COLOR_STYLES[topic.color].dot : 'bg-muted-foreground/50'}
						<span
							class="inline-flex items-center gap-1 rounded-md border border-border bg-muted/30 px-2 py-0.5 font-medium text-foreground max-w-full"
							title={`Alerta usada: ${topic?.name ?? topicId}`}
						>
							<span class="size-1.5 rounded-full shrink-0 {dotClass}"></span>
							<BellRing class="size-2.5 shrink-0 text-muted-foreground" />
							<span class="truncate max-w-[130px]">{topic?.name ?? topicId}</span>
						</span>
					{/each}
				</div>
			</CardContent>

			<div class="flex items-center gap-1.5 border-t border-border/60 p-3">
				<Button
					href={editHref}
					size="sm"
					class="h-8 flex-1 gap-1.5 text-xs font-semibold cursor-pointer"
				>
					<Pencil class="size-3.5" />
					<span>Editar</span>
				</Button>

				<Button
					type="button"
					variant="outline"
					size="icon"
					class="size-8 shrink-0 cursor-pointer"
					onclick={() => onTestFlow(flow.id)}
					title="Probar flujo"
					aria-label="Probar flujo {flow.name}"
				>
					<Play class="size-3.5" />
				</Button>

				<form
					method="POST"
					action="?/duplicateFlow"
					use:enhance={() => {
						duplicatingId = flow.id;
						return async ({ update }) => {
							await update();
							duplicatingId = null;
						};
					}}
				>
					<input type="hidden" name="businessId" value={businessId} />
					<input type="hidden" name="flowId" value={flow.id} />
					<Button
						type="submit"
						variant="outline"
						size="icon"
						disabled={duplicatingId === flow.id}
						class="size-8 shrink-0 cursor-pointer"
						title="Duplicar flujo"
						aria-label="Duplicar flujo {flow.name}"
					>
						{#if duplicatingId === flow.id}
							<Loader2 class="size-3.5 animate-spin" />
						{:else}
							<Copy class="size-3.5" />
						{/if}
					</Button>
				</form>

				{#if !meta.isMain}
					<form
						method="POST"
						action="?/setDefaultFlow"
						use:enhance={() => {
							settingDefaultId = flow.id;
							return async ({ update }) => {
								await update();
								settingDefaultId = null;
							};
						}}
					>
						<input type="hidden" name="businessId" value={businessId} />
						<input type="hidden" name="flowId" value={flow.id} />
						<Button
							type="submit"
							variant="outline"
							size="icon"
							disabled={settingDefaultId === flow.id}
							class="size-8 shrink-0 text-muted-foreground hover:text-amber-600 dark:hover:text-amber-400 hover:border-amber-500/50 cursor-pointer"
							title="Marcar como flujo inicial"
							aria-label="Marcar {flow.name} como flujo inicial"
						>
							{#if settingDefaultId === flow.id}
								<Loader2 class="size-3.5 animate-spin" />
							{:else}
								<Star class="size-3.5" />
							{/if}
						</Button>
					</form>
				{/if}

				<form
					method="POST"
					action="?/deleteFlow"
					use:enhance={() => {
						deletingId = flow.id;
						return async ({ update }) => {
							await update();
							deletingId = null;
						};
					}}
				>
					<input type="hidden" name="businessId" value={businessId} />
					<input type="hidden" name="flowId" value={flow.id} />
					<HoldConfirmButton
						submit
						variant="ghost"
						size="icon"
						durationMs={1000}
						disabled={deletingId === flow.id}
						loading={deletingId === flow.id}
						class="size-8 shrink-0"
						title="Mantené presionado para eliminar este flujo"
						aria-label="Eliminar flujo {flow.name}"
					>
						<Trash2 class="size-3.5" />
					</HoldConfirmButton>
				</form>
			</div>
		</Card>
	{/each}
</div>
