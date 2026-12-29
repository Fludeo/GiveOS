<script lang="ts">
	import { Badge } from '#lib/components/ui/badge';
	import { Button } from '#lib/components/ui/button';
	import type { ChatEvent } from '#lib/features/messaging/domain/chat-event.entity';
	import { formatFullDateTime, formatSmartDateTime } from '#lib/utils/format-date';
	import Activity from '@lucide/svelte/icons/activity';
	import ArrowRight from '@lucide/svelte/icons/arrow-right';
	import Bell from '@lucide/svelte/icons/bell';
	import Bot from '@lucide/svelte/icons/bot';
	import Check from '@lucide/svelte/icons/check';
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import CornerUpLeft from '@lucide/svelte/icons/corner-up-left';
	import ExternalLink from '@lucide/svelte/icons/external-link';
	import GitBranch from '@lucide/svelte/icons/git-branch';
	import Hand from '@lucide/svelte/icons/hand';
	import MessageSquare from '@lucide/svelte/icons/message-square';
	import Play from '@lucide/svelte/icons/play';
	import RefreshCw from '@lucide/svelte/icons/refresh-cw';
	import ShoppingBag from '@lucide/svelte/icons/shopping-bag';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import User from '@lucide/svelte/icons/user';
	import Wrench from '@lucide/svelte/icons/wrench';
	import {
		getChatEventActorLabel,
		getChatEventModeMeta,
		getChatEventVariableEntries,
		getChatEventVisual
	} from './chat-events-helpers';

	interface Props {
		event: ChatEvent;
		triggerQuote: string;
		linkedOrder: any | null;
		currencySymbol: string;
		onJumpToMessage: (messageId: string) => void;
		onOpenConfirmOrderModal: (order: any) => void;
	}

	let {
		event: ev,
		triggerQuote,
		linkedOrder,
		currencySymbol,
		onJumpToMessage,
		onOpenConfirmOrderModal
	}: Props = $props();

	const visual = $derived(getChatEventVisual(ev));
	const modeMeta = $derived(getChatEventModeMeta(ev.mode));
	const varEntries = $derived(getChatEventVariableEntries(ev));
</script>

<div class="rounded-xl border bg-background p-2.5 space-y-2 shadow-2xs {visual.borderClass}">
	<div class="flex items-start gap-2">
		<div class="flex size-6 items-center justify-center rounded-md shrink-0 mt-0.5 {visual.iconBg}">
			{#if ev.type === 'flow_transition'}
				<GitBranch class="size-3.5" />
			{:else if ev.type === 'flow_reset'}
				<RefreshCw class="size-3.5" />
			{:else if ev.type === 'flow_on_message'}
				<MessageSquare class="size-3.5" />
			{:else if ev.type === 'bot_action'}
				<Wrench class="size-3.5" />
			{:else if ev.type === 'bot_paused'}
				<Hand class="size-3.5" />
			{:else if ev.type === 'bot_resumed'}
				<Play class="size-3.5" />
			{:else if ev.type === 'human_message'}
				<User class="size-3.5" />
			{:else if ev.type === 'alert_triggered'}
				<Bell class="size-3.5" />
			{:else if ev.type === 'alert_acknowledged'}
				<Check class="size-3.5" />
			{:else if ev.type === 'draft_discarded'}
				<Trash2 class="size-3.5" />
			{:else if ev.type === 'order_created' || ev.type === 'order_confirmed' || ev.type === 'order_cancelled'}
				<ShoppingBag class="size-3.5" />
			{:else}
				<Activity class="size-3.5" />
			{/if}
		</div>

		<div class="min-w-0 flex-1 space-y-1">
			<div class="flex items-start justify-between gap-2">
				<p class="text-[11px] font-bold text-foreground leading-snug break-words">
					{ev.title}
				</p>
				<span
					class="text-[10px] text-muted-foreground whitespace-nowrap shrink-0"
					title={formatFullDateTime(ev.createdAt)}
				>
					{formatSmartDateTime(ev.createdAt)}
				</span>
			</div>

			<div class="flex flex-wrap items-center gap-1">
				{#if modeMeta}
					<Badge variant="outline" class="text-[9.5px] px-1.5 py-0 h-4 font-semibold {modeMeta.className}">
						{modeMeta.label}
					</Badge>
				{/if}
				<span class="inline-flex items-center gap-1 rounded-full border border-border bg-muted/40 px-1.5 py-0 text-[9.5px] font-medium text-muted-foreground h-4">
					{#if ev.actorType === 'bot'}
						<Bot class="size-2.5" />
					{:else if ev.actorType === 'user'}
						<User class="size-2.5" />
					{/if}
					<span>{getChatEventActorLabel(ev)}</span>
				</span>
				{#if ev.payload?.eventKey}
					<span class="rounded border border-border/70 bg-muted/30 px-1.5 py-0 text-[9.5px] font-mono text-muted-foreground h-4 inline-flex items-center">
						{ev.payload.eventKey}
					</span>
				{/if}
			</div>
		</div>
	</div>

	{#if ev.type === 'flow_transition' || ev.type === 'flow_reset'}
		<div class="rounded-lg border border-border/60 bg-muted/20 px-2 py-1.5 space-y-1">
			{#if ev.fromStateName || ev.toStateName}
				<div class="flex flex-wrap items-center gap-1 text-[10.5px] font-semibold text-foreground">
					{#if ev.fromStateName}
						<span class="text-muted-foreground">{ev.fromStateName}</span>
						<ArrowRight class="size-3 text-muted-foreground shrink-0" />
					{/if}
					<span>{ev.toStateName || 'Inicio del flujo'}</span>
				</div>
			{/if}
			<div class="flex items-center justify-between gap-2 text-[10px]">
				<span class="text-muted-foreground truncate">
					{ev.flowName ? `Flujo: ${ev.flowName}` : ''}
				</span>
				{#if ev.flowId && ev.toStateId}
					<a
						href="/ai/flows/{encodeURIComponent(ev.flowId)}?state={encodeURIComponent(ev.toStateId)}"
						class="inline-flex items-center gap-1 font-semibold text-primary hover:underline shrink-0"
					>
						<span>Editar estado</span>
						<ExternalLink class="size-2.5" />
					</a>
				{/if}
			</div>
		</div>
	{/if}

	{#if ev.summary && ev.summary !== ev.payload?.trigger}
		<p class="text-[11px] text-foreground/85 leading-snug break-words">
			{ev.summary}
		</p>
	{/if}

	{#if ev.payload?.trigger}
		<p class="text-[10.5px] text-muted-foreground leading-snug">
			<span class="font-semibold text-foreground/80">Disparador:</span>
			{ev.payload.trigger}
		</p>
	{/if}

	{#if Array.isArray(ev.payload?.actions) && ev.payload.actions.length > 0}
		<div class="flex flex-wrap gap-1">
			{#each ev.payload.actions as actLabel}
				<span class="rounded border border-sky-500/30 bg-sky-500/10 px-1.5 py-0.5 text-[9.5px] font-medium text-sky-800 dark:text-sky-300">
					{actLabel}
				</span>
			{/each}
		</div>
	{/if}

	{#if Array.isArray(ev.payload?.toolsUsed) && ev.payload.toolsUsed.length > 0}
		<div class="flex flex-wrap gap-1">
			{#each ev.payload.toolsUsed as toolName}
				<span class="rounded border border-border bg-muted/50 px-1.5 py-0.5 text-[9.5px] font-mono text-muted-foreground">
					{toolName}
				</span>
			{/each}
		</div>
	{/if}

	{#if triggerQuote || ev.messageId}
		<div class="rounded-lg border border-border/60 bg-muted/25 px-2 py-1.5 flex items-start justify-between gap-2">
			<p class="text-[10.5px] text-muted-foreground italic line-clamp-2 min-w-0 flex-1">
				{triggerQuote ? `"${triggerQuote}"` : 'Mensaje disparador vinculado'}
			</p>
			{#if ev.messageId}
				<button
					type="button"
					onclick={() => onJumpToMessage(ev.messageId!)}
					class="inline-flex items-center gap-1 rounded-md border border-primary/30 bg-primary/10 px-1.5 py-0.5 text-[10px] font-semibold text-primary hover:bg-primary/20 transition-colors cursor-pointer shrink-0"
					title="Saltar y resaltar este mensaje en el chat"
				>
					<CornerUpLeft class="size-2.5" />
					<span>Ir al mensaje</span>
				</button>
			{/if}
		</div>
	{/if}

	{#if ev.type === 'order_created' || ev.type === 'order_confirmed' || ev.type === 'order_cancelled'}
		<div class="flex items-center justify-between gap-2 pt-1 border-t border-border/40">
			<div class="text-[10.5px] min-w-0">
				{#if ev.payload?.orderNumber}
					<span class="font-mono font-bold text-foreground">#{ev.payload.orderNumber}</span>
				{/if}
				{#if typeof ev.payload?.totalAmount === 'number'}
					<span class="ml-1.5 font-mono text-muted-foreground">
						{currencySymbol}{ev.payload.totalAmount.toLocaleString('es-AR')}
					</span>
				{/if}
				{#if typeof ev.payload?.paidAmount === 'number' && ev.payload.paidAmount > 0}
					<span class="ml-1.5 text-[10px] text-emerald-700 dark:text-emerald-400 font-medium">
						(Pagado {currencySymbol}{ev.payload.paidAmount.toLocaleString('es-AR')})
					</span>
				{/if}
			</div>
			<div class="flex items-center gap-1.5 shrink-0">
				{#if linkedOrder && linkedOrder.status === 'unconfirmed'}
					<Button
						type="button"
						size="sm"
						class="h-6 px-2 text-[10px] bg-emerald-600 hover:bg-emerald-700 text-white font-semibold cursor-pointer"
						onclick={() => onOpenConfirmOrderModal(linkedOrder)}
					>
						Confirmar
					</Button>
				{/if}
				<a
					href="/orders"
					class="inline-flex items-center gap-1 text-[10px] font-semibold text-primary hover:underline"
				>
					<span>Pedidos</span>
					<ExternalLink class="size-2.5" />
				</a>
			</div>
		</div>
	{/if}

	{#if varEntries.length > 0}
		<details class="group pt-1 border-t border-border/40">
			<summary class="flex items-center justify-between gap-1 cursor-pointer list-none select-none text-[10px] font-semibold text-muted-foreground hover:text-foreground [&::-webkit-details-marker]:hidden">
				<span>Variables ({varEntries.length})</span>
				<ChevronDown class="size-3 transition-transform group-open:rotate-180" />
			</summary>
			<div class="mt-1.5 rounded-md bg-muted/40 p-2 space-y-1 font-mono text-[10px]">
				{#each varEntries as [k, v] (k)}
					<div class="flex items-start justify-between gap-2">
						<span class="text-muted-foreground shrink-0">{k}:</span>
						<span class="text-foreground break-all text-right">{v}</span>
					</div>
				{/each}
			</div>
		</details>
	{/if}
</div>
