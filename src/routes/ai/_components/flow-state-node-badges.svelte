<script lang="ts">
	import Package from '@lucide/svelte/icons/package';
	import Wrench from '@lucide/svelte/icons/wrench';
	import Bell from '@lucide/svelte/icons/bell';
	import Check from '@lucide/svelte/icons/check';
	import Hand from '@lucide/svelte/icons/hand';
	import Play from '@lucide/svelte/icons/play';
	import Variable from '@lucide/svelte/icons/variable';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import Zap from '@lucide/svelte/icons/zap';
	import Activity from '@lucide/svelte/icons/activity';
	import RefreshCw from '@lucide/svelte/icons/refresh-cw';
	import {
		NOTIFICATION_TOPIC_COLOR_STYLES,
		type NotificationTopicColor
	} from '#lib/features/notifications/domain/notification-topic.entity';
	import {
		AGENT_FLOW_TOOL_LABELS,
		type AgentFlowCatalogMode,
		type AgentFlowToolId
	} from '#lib/features/ai/domain/agent-flow.entity';

	interface LifecycleBadge {
		label: string;
		color: NotificationTopicColor;
		icon: 'bell' | 'pause' | 'play' | 'var' | 'trash' | 'check' | 'reset' | 'activity';
		phase?: 'Al entrar' | 'Al salir' | 'Al recibir mensaje';
	}

	let {
		isStatic,
		catalogMode,
		productCount,
		productNames,
		allowedTools,
		lifecycleActions
	}: {
		isStatic: boolean;
		catalogMode: AgentFlowCatalogMode;
		productCount: number;
		productNames: string[];
		allowedTools: AgentFlowToolId[];
		lifecycleActions: LifecycleBadge[];
	} = $props();

	const toolCount = $derived(allowedTools.length);
	const actionCount = $derived(lifecycleActions.length);
</script>

{#snippet lifecycleActionsPill()}
	<div class="relative group/actions">
		<span
			class="inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[10px] font-semibold transition-colors {actionCount > 0
				? 'border-indigo-500/35 bg-indigo-500/10 text-indigo-700 dark:text-indigo-300'
				: 'border-border/50 bg-muted/20 text-muted-foreground/60'}"
		>
			<Zap class="size-3 shrink-0" />
			<span>{actionCount}</span>
		</span>
		<div
			class="pointer-events-none invisible opacity-0 group-hover/actions:visible group-hover/actions:opacity-100 transition-opacity duration-150 absolute bottom-full left-0 z-50 mb-1.5 w-56 rounded-lg border border-border bg-popover p-2 text-[10px] text-popover-foreground shadow-lg"
		>
			<div class="font-semibold text-foreground mb-1 flex items-center justify-between gap-1">
				<span>Acciones automáticas</span>
				<span class="text-muted-foreground font-mono">({actionCount})</span>
			</div>
			{#if lifecycleActions.length === 0}
				<p class="text-muted-foreground italic">Sin acciones automáticas</p>
			{:else}
				<ul class="space-y-1 max-h-40 overflow-hidden">
					{#each lifecycleActions as lb, i (`act-${i}`)}
						<li class="flex items-center justify-between gap-1.5 text-muted-foreground">
							<span class="inline-flex items-center gap-1 min-w-0">
								<span
									class="inline-flex size-4 shrink-0 items-center justify-center rounded border {NOTIFICATION_TOPIC_COLOR_STYLES[lb.color].badge}"
								>
									{#if lb.icon === 'bell'}
										<Bell class="size-2.5" />
									{:else if lb.icon === 'pause'}
										<Hand class="size-2.5" />
									{:else if lb.icon === 'play'}
										<Play class="size-2.5" />
									{:else if lb.icon === 'var'}
										<Variable class="size-2.5" />
									{:else if lb.icon === 'check'}
										<Check class="size-2.5" />
									{:else if lb.icon === 'reset'}
										<RefreshCw class="size-2.5" />
									{:else if lb.icon === 'activity'}
										<Activity class="size-2.5" />
									{:else}
										<Trash2 class="size-2.5" />
									{/if}
								</span>
								<span class="truncate text-foreground/90">{lb.label}</span>
							</span>
							{#if lb.phase}
								<span class="shrink-0 text-[9px] text-muted-foreground/80">
									{lb.phase}
								</span>
							{/if}
						</li>
					{/each}
				</ul>
			{/if}
		</div>
	</div>
{/snippet}

{#if isStatic}
	<div class="flex items-center gap-1.5 pt-0.5">
		<span class="rounded border border-emerald-500/30 bg-emerald-500/10 px-1.5 py-0 text-[9px] leading-4 font-medium text-emerald-700 dark:text-emerald-300">
			Estático
		</span>
		{@render lifecycleActionsPill()}
	</div>
{:else}
	<div class="flex items-center gap-1.5 pt-0.5">
		<!-- Productos disponibles con listado al hacer hover -->
		<div class="relative group/products">
			<span
				class="inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[10px] font-semibold transition-colors {productCount > 0
					? 'border-border/80 bg-muted/50 text-foreground/85'
					: 'border-border/50 bg-muted/20 text-muted-foreground/60'}"
			>
				<Package class="size-3 shrink-0" />
				<span>{productCount}</span>
			</span>
			<div
				class="pointer-events-none invisible opacity-0 group-hover/products:visible group-hover/products:opacity-100 transition-opacity duration-150 absolute bottom-full left-0 z-50 mb-1.5 w-48 rounded-lg border border-border bg-popover p-2 text-[10px] text-popover-foreground shadow-lg"
			>
				<div class="font-semibold text-foreground mb-1 flex items-center justify-between gap-1">
					<span>
						{catalogMode === 'all'
							? 'Todos los productos'
							: catalogMode === 'selected'
								? 'Productos seleccionados'
								: 'Sin catálogo'}
					</span>
					<span class="text-muted-foreground font-mono">({productCount})</span>
				</div>
				{#if productNames.length === 0}
					<p class="text-muted-foreground italic">Sin productos disponibles</p>
				{:else}
					<ul class="space-y-0.5 max-h-36 overflow-hidden">
						{#each productNames.slice(0, 10) as name (name)}
							<li class="truncate text-muted-foreground">• {name}</li>
						{/each}
						{#if productNames.length > 10}
							<li class="text-muted-foreground/80 font-medium pt-0.5">
								+{productNames.length - 10} más...
							</li>
						{/if}
					</ul>
				{/if}
			</div>
		</div>

		<!-- Herramientas (Tools) con listado al hacer hover -->
		<div class="relative group/tools">
			<span
				class="inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[10px] font-semibold transition-colors {toolCount > 0
					? 'border-secondary/35 bg-secondary/10 text-secondary'
					: 'border-border/50 bg-muted/20 text-muted-foreground/60'}"
			>
				<Wrench class="size-3 shrink-0" />
				<span>{toolCount}</span>
			</span>
			<div
				class="pointer-events-none invisible opacity-0 group-hover/tools:visible group-hover/tools:opacity-100 transition-opacity duration-150 absolute bottom-full left-0 z-50 mb-1.5 w-48 rounded-lg border border-border bg-popover p-2 text-[10px] text-popover-foreground shadow-lg"
			>
				<div class="font-semibold text-foreground mb-1 flex items-center justify-between gap-1">
					<span>Herramientas</span>
					<span class="text-muted-foreground font-mono">({toolCount})</span>
				</div>
				{#if allowedTools.length === 0}
					<p class="text-muted-foreground italic">Sin herramientas habilitadas</p>
				{:else}
					<ul class="space-y-0.5">
						{#each allowedTools as toolId (toolId)}
							<li class="truncate text-muted-foreground">
								• {AGENT_FLOW_TOOL_LABELS[toolId] ?? toolId}
							</li>
						{/each}
					</ul>
				{/if}
			</div>
		</div>

		{@render lifecycleActionsPill()}
	</div>
{/if}
