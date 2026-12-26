<script lang="ts">
	import { Badge } from '#lib/components/ui/badge';
	import {
		DRAFT_ACTION_LABELS,
		DRAFT_ENTITY_LABELS,
		type DraftEntry
	} from '#lib/features/drafts/domain/draft.entity';
	import {
		formatDraftScalarValue,
		getDraftEntrySubject,
		getDraftFieldLabel,
		getOptionalDraftHints
	} from '#lib/features/drafts/domain/draft-display';
	import OrderDraftCard from './order-draft-card.svelte';
	import Package from '@lucide/svelte/icons/package';
	import Layers from '@lucide/svelte/icons/layers';
	import ShoppingBag from '@lucide/svelte/icons/shopping-bag';
	import ReceiptText from '@lucide/svelte/icons/receipt-text';
	import User from '@lucide/svelte/icons/user';
	import GitBranch from '@lucide/svelte/icons/git-branch';
	import Bot from '@lucide/svelte/icons/bot';
	import MessageSquareText from '@lucide/svelte/icons/message-square-text';
	import Zap from '@lucide/svelte/icons/zap';
	import ArrowRight from '@lucide/svelte/icons/arrow-right';
	import CircleAlert from '@lucide/svelte/icons/circle-alert';
	import CircleCheck from '@lucide/svelte/icons/circle-check';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import X from '@lucide/svelte/icons/x';

	interface Props {
		entry: DraftEntry;
		currencySymbol?: string;
		onRemove?: (entryId: string) => void;
		compact?: boolean;
	}

	let { entry, currencySymbol = '$', onRemove, compact = false }: Props = $props();

	const ENTITY_SHORT_LABELS: Record<string, string> = {
		item: 'Insumo / Receta',
		recipe_line: 'Ingrediente',
		sales_product: 'Producto',
		order: 'Pedido',
		customer: 'Cliente',
		agent_flow: 'Flujo del Bot'
	};

	const OPTION_GROUP_TYPE_LABELS: Record<string, string> = {
		single_select: 'Selección única',
		multi_select: 'Selección múltiple',
		text_input: 'Campo de texto'
	};

	const ACTION_BADGE_CLASSES: Record<string, string> = {
		create:
			'border-emerald-500/35 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300',
		update: 'border-sky-500/35 bg-sky-500/10 text-sky-700 dark:text-sky-300',
		delete: 'border-destructive/40 bg-destructive/10 text-destructive'
	};

	const ICON_BOX_CLASSES: Record<string, string> = {
		create: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
		update: 'bg-sky-500/15 text-sky-700 dark:text-sky-300',
		delete: 'bg-destructive/15 text-destructive'
	};

	const subject = $derived(getDraftEntrySubject(entry));
	const actionLabel = $derived(DRAFT_ACTION_LABELS[entry.action] || entry.action);
	const entityLabel = $derived(
		ENTITY_SHORT_LABELS[entry.entityType] || DRAFT_ENTITY_LABELS[entry.entityType]
	);
	const currentValues = $derived<Record<string, any> | null>(
		entry.targetPreview?.currentValues ?? null
	);
	const data = $derived<Record<string, any>>(entry.data ?? {});
	const optionalHints = $derived(getOptionalDraftHints(entry));

	const containerBorderClass = $derived(
		entry.action === 'delete'
			? 'border-destructive/35'
			: !entry.isValid
				? 'border-amber-500/45'
				: 'border-border/80'
	);

	function getFlowStateName(states: any[], targetId: string): string {
		const found = states.find((s) => s?.id === targetId);
		return found?.name || targetId;
	}

	function formatMoney(val: unknown): string {
		const num = Number(val);
		if (!Number.isFinite(num)) return String(val ?? '0');
		return `${currencySymbol}${num.toLocaleString('es-AR')}`;
	}

	function hasScalarDiff(key: string, nextVal: unknown): boolean {
		if (entry.action !== 'update' || !currentValues) return false;
		if (!(key in currentValues)) return false;
		const prevVal = currentValues[key];
		return String(prevVal ?? '') !== String(nextVal ?? '');
	}

	function buildScalarRows(keys: string[], skipUnchanged = false): Array<{
		key: string;
		label: string;
		value: string;
		oldValue: string | null;
		highlight: boolean;
	}> {
		const rows: Array<{
			key: string;
			label: string;
			value: string;
			oldValue: string | null;
			highlight: boolean;
		}> = [];
		for (const key of keys) {
			if (key === 'shelfLifeValue' && data.shelfLifePolicy) continue;
			const nextVal = data[key];
			if (nextVal === undefined || nextVal === null || nextVal === '') continue;
			if (typeof nextVal === 'object') continue;
			const changed = hasScalarDiff(key, nextVal);
			if (skipUnchanged && entry.action === 'update' && currentValues && key in currentValues && !changed) {
				continue;
			}
			rows.push({
				key,
				label: getDraftFieldLabel(key),
				value: formatDraftScalarValue(key, nextVal, currencySymbol, data),
				oldValue: changed
					? formatDraftScalarValue(key, currentValues?.[key], currencySymbol, currentValues ?? undefined)
					: null,
				highlight: key === 'salePrice' || key === 'referenceCost' || key === 'totalAmount'
			});
		}
		return rows;
	}

	const KNOWN_SCALAR_KEYS = new Set([
		'name',
		'customerName',
		'customerPhone',
		'customerRef',
		'deliveryDate',
		'paymentStatus',
		'paidAmount',
		'status',
		'notes',
		'description',
		'replenishmentMode',
		'baseUnit',
		'referenceCost',
		'purchaseQuantity',
		'yieldQuantity',
		'currentStock',
		'minStock',
		'prepTimeMinutes',
		'passiveTimeMinutes',
		'lotSizingMode',
		'batchStep',
		'minBatchQuantity',
		'isPhantom',
		'batchMode',
		'shelfLifePolicy',
		'shelfLifeValue',
		'parentRef',
		'componentRef',
		'quantity',
		'unit',
		'salePrice',
		'directCost',
		'directStock',
		'isShortcut',
		'isActive',
		'phone',
		'email',
		'reason',
		'initialStateId'
	]);

	const deletePreviewRows = $derived.by(() => {
		if (entry.action !== 'delete' || !currentValues) return [];
		const order = [
			'salePrice',
			'referenceCost',
			'replenishmentMode',
			'baseUnit',
			'currentStock',
			'phone',
			'email',
			'deliveryDate',
			'totalAmount',
			'status',
			'componentsCount',
			'optionGroupsCount',
			'statesCount'
		];
		return order
			.filter((k) => currentValues[k] !== undefined && currentValues[k] !== null && currentValues[k] !== '')
			.slice(0, 6)
			.map((k) => ({
				key: k,
				label: getDraftFieldLabel(k),
				value: formatDraftScalarValue(k, currentValues[k], currencySymbol, currentValues)
			}));
	});

	const productScalarRows = $derived(
		entry.entityType === 'sales_product'
			? buildScalarRows(
					['name', 'salePrice', 'directCost', 'directStock', 'isActive', 'isShortcut'],
					entry.action === 'update'
				)
			: []
	);

	const itemScalarRows = $derived(
		entry.entityType === 'item'
			? buildScalarRows([
					'name',
					'referenceCost',
					'purchaseQuantity',
					'yieldQuantity',
					'currentStock',
					'minStock',
					'prepTimeMinutes',
					'passiveTimeMinutes',
					'lotSizingMode',
					'batchStep',
					'minBatchQuantity'
				])
			: []
	);

	const customerScalarRows = $derived(
		entry.entityType === 'customer'
			? buildScalarRows(
					entry.action === 'update'
						? ['name', 'phone', 'email', 'notes']
						: ['phone', 'email', 'notes']
				)
			: []
	);

	const orderUpdateRows = $derived(
		entry.entityType === 'order' && entry.action === 'update'
			? buildScalarRows([
					'customerName',
					'customerRef',
					'customerPhone',
					'deliveryDate',
					'paymentStatus',
					'paidAmount',
					'status',
					'notes'
				])
			: []
	);

	const fallbackScalarRows = $derived.by(() => {
		if (entry.action === 'delete') return [];
		const rendered = new Set<string>();
		if (entry.entityType === 'sales_product') {
			['name', 'salePrice', 'directCost', 'directStock', 'isActive', 'isShortcut', 'description'].forEach((k) =>
				rendered.add(k)
			);
		} else if (entry.entityType === 'item') {
			[
				'name',
				'replenishmentMode',
				'baseUnit',
				'shelfLifePolicy',
				'shelfLifeValue',
				'isPhantom',
				'referenceCost',
				'purchaseQuantity',
				'yieldQuantity',
				'currentStock',
				'minStock',
				'prepTimeMinutes',
				'passiveTimeMinutes',
				'lotSizingMode',
				'batchStep',
				'minBatchQuantity',
				'notes'
			].forEach((k) => rendered.add(k));
		} else if (entry.entityType === 'customer') {
			['name', 'phone', 'email', 'notes'].forEach((k) => rendered.add(k));
		} else if (entry.entityType === 'recipe_line') {
			['parentRef', 'componentRef', 'quantity', 'unit', 'notes'].forEach((k) => rendered.add(k));
		} else if (entry.entityType === 'order') {
			[
				'customerName',
				'customerRef',
				'customerPhone',
				'deliveryDate',
				'paymentStatus',
				'paidAmount',
				'status',
				'notes',
				'totalAmount',
				'fulfillmentType'
			].forEach((k) => rendered.add(k));
		} else if (entry.entityType === 'agent_flow') {
			['name', 'description', 'initialStateId'].forEach((k) => rendered.add(k));
		}
		return Object.entries(data)
			.filter(
				([k, v]) =>
					!rendered.has(k) &&
					v !== undefined &&
					v !== null &&
					v !== '' &&
					typeof v !== 'object' &&
					(KNOWN_SCALAR_KEYS.has(k) || !k.startsWith('_'))
			)
			.map(([k, v]) => ({
				key: k,
				label: getDraftFieldLabel(k),
				value: formatDraftScalarValue(k, v, currencySymbol, data),
				oldValue: hasScalarDiff(k, v)
					? formatDraftScalarValue(k, currentValues?.[k], currencySymbol, currentValues ?? undefined)
					: null
			}));
	});
</script>

<div class="overflow-hidden rounded-xl border bg-card shadow-2xs transition-colors {containerBorderClass}">
	<!-- Header -->
	<div class="flex items-start justify-between gap-2 border-b border-border/60 bg-muted/20 px-3 py-2.5">
		<div class="flex items-start gap-2 min-w-0 flex-1">
			<div
				class="flex size-7 shrink-0 items-center justify-center rounded-lg {ICON_BOX_CLASSES[entry.action] ?? 'bg-primary/15 text-primary'}"
			>
				{#if entry.entityType === 'item'}
					<Package class="size-3.5" />
				{:else if entry.entityType === 'recipe_line'}
					<Layers class="size-3.5" />
				{:else if entry.entityType === 'sales_product'}
					<ShoppingBag class="size-3.5" />
				{:else if entry.entityType === 'order'}
					<ReceiptText class="size-3.5" />
				{:else if entry.entityType === 'customer'}
					<User class="size-3.5" />
				{:else}
					<GitBranch class="size-3.5" />
				{/if}
			</div>

			<div class="min-w-0 flex-1 space-y-1">
				<div class="flex flex-wrap items-center gap-1.5">
					<p class="font-bold text-foreground leading-snug break-words {compact ? 'text-xs' : 'text-sm'}">
						{subject}
					</p>
					{#if entry.targetPreview?.code}
						<span class="rounded bg-muted px-1.5 py-0.5 font-mono text-[10px] font-semibold text-muted-foreground">
							{entry.targetPreview.code}
						</span>
					{/if}
				</div>
				<div class="flex flex-wrap items-center gap-1">
					<Badge
						variant="outline"
						class="h-4 px-1.5 text-[9px] font-semibold {ACTION_BADGE_CLASSES[entry.action] ?? ''}"
					>
						{actionLabel}
					</Badge>
					<span class="text-[10px] text-muted-foreground">
						{entityLabel}
					</span>
				</div>
			</div>
		</div>

		<div class="flex items-center gap-1 shrink-0">
			{#if entry.isValid}
				<span
					class="inline-flex items-center gap-0.5 rounded-full border border-emerald-500/35 bg-emerald-500/10 px-1.5 py-0.5 text-[9px] font-semibold text-emerald-700 dark:text-emerald-300"
				>
					<CircleCheck class="size-2.5" />
					Listo
				</span>
			{:else}
				<span
					class="inline-flex items-center gap-0.5 rounded-full border border-amber-500/40 bg-amber-500/10 px-1.5 py-0.5 text-[9px] font-semibold text-amber-800 dark:text-amber-300"
				>
					<CircleAlert class="size-2.5" />
					Pendiente
				</span>
			{/if}
			{#if onRemove}
				<button
					type="button"
					onclick={() => onRemove(entry.entryId)}
					class="flex size-6 items-center justify-center rounded-md text-muted-foreground hover:bg-destructive/10 hover:text-destructive cursor-pointer"
					title="Quitar del borrador"
					aria-label="Quitar del borrador"
				>
					<X class="size-3.5" />
				</button>
			{/if}
		</div>
	</div>

	<!-- Body -->
	<div class="p-3 space-y-2.5 {compact ? 'text-[11px]' : 'text-xs'}">
		{#if entry.action === 'delete'}
			<div class="rounded-lg border border-destructive/30 bg-destructive/10 p-2.5 space-y-1">
				<div class="flex items-center gap-1.5 font-semibold text-destructive">
					<Trash2 class="size-3.5 shrink-0" />
					<span>Se eliminará permanentemente</span>
				</div>
				<p class="text-[11px] text-foreground/90">
					<strong>{subject}</strong>{#if entry.targetPreview?.code} <span class="font-mono text-muted-foreground">({entry.targetPreview.code})</span>{/if}
				</p>
			</div>

			{#if deletePreviewRows.length > 0}
				<div class="space-y-1 rounded-lg border border-border/60 bg-muted/20 px-2.5 py-2">
					{#each deletePreviewRows as row (row.key)}
						<div class="flex items-center justify-between gap-2">
							<span class="text-muted-foreground">{row.label}:</span>
							<span class="font-medium text-foreground text-right">{row.value}</span>
						</div>
					{/each}
				</div>
			{/if}

			{#if data.reason}
				<div class="rounded-lg border border-border/60 bg-muted/20 px-2.5 py-1.5 text-[11px]">
					<span class="font-semibold text-muted-foreground">Motivo:</span>
					<span class="ml-1 text-foreground">{data.reason}</span>
				</div>
			{/if}
		{:else if entry.entityType === 'order'}
			{#if entry.action === 'update' && orderUpdateRows.length > 0}
				<div class="space-y-1 rounded-lg border border-border/60 bg-muted/20 px-2.5 py-2">
					{#each orderUpdateRows as row (row.key)}
						<div class="flex items-start justify-between gap-2">
							<span class="text-muted-foreground shrink-0">{row.label}:</span>
							<span class="text-right font-medium text-foreground break-words">
								{#if row.oldValue}
									<span class="line-through text-muted-foreground mr-1">{row.oldValue}</span>
									<span class="text-muted-foreground mr-1">→</span>
								{/if}
								<span>{row.value}</span>
							</span>
						</div>
					{/each}
				</div>
			{/if}
			{#if entry.action === 'create' || Array.isArray(data.lines)}
				<OrderDraftCard
					customerName={data.customerName ?? null}
					customerPhone={data.customerPhone ?? null}
					deliveryDate={data.deliveryDate ?? null}
					fulfillmentType={data.fulfillmentType ?? null}
					paymentStatus={data.paymentStatus ?? null}
					notes={data.notes ?? null}
					items={Array.isArray(data.lines) ? data.lines : []}
					estimatedTotal={typeof data.totalAmount === 'number' ? data.totalAmount : null}
					{currencySymbol}
					{compact}
				/>
			{/if}
		{:else if entry.entityType === 'sales_product'}
			{#if productScalarRows.length > 0}
				<div class="space-y-1 rounded-lg border border-border/60 bg-muted/20 px-2.5 py-2">
					{#each productScalarRows as row (row.key)}
						<div class="flex items-start justify-between gap-2">
							<span class="text-muted-foreground shrink-0">{row.label}:</span>
							<span class="text-right font-medium break-words {row.highlight ? 'font-mono font-bold text-primary' : 'text-foreground'}">
								{#if row.oldValue}
									<span class="line-through font-normal text-muted-foreground mr-1">{row.oldValue}</span>
									<span class="text-muted-foreground font-normal mr-1">→</span>
								{/if}
								<span>{row.value}</span>
							</span>
						</div>
					{/each}
				</div>
			{/if}

			{#if data.description}
				<div class="rounded-lg border border-border/60 bg-muted/20 px-2.5 py-1.5 text-[11px] text-foreground">
					{#if hasScalarDiff('description', data.description)}
						<span class="font-semibold text-muted-foreground">Descripción:</span>
						<span class="line-through text-muted-foreground mx-1">{currentValues?.description || '—'}</span>
						<span class="text-muted-foreground mr-1">→</span>
						<span>{data.description}</span>
					{:else}
						<span class="font-semibold text-muted-foreground">Descripción:</span>
						<span class="ml-1">{data.description}</span>
					{/if}
				</div>
			{/if}

			{#if Array.isArray(data.components) && data.components.length > 0}
				<div class="space-y-1.5">
					<span class="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground block">
						Composición ({data.components.length})
					</span>
					<div class="space-y-1 rounded-lg border border-border/60 bg-muted/30 p-2">
						{#each data.components as comp, idx (`comp-${idx}`)}
							<div class="flex items-center justify-between gap-2 text-[11px]">
								<span class="font-medium text-foreground truncate">{comp.itemRef || 'Ítem'}</span>
								<span class="shrink-0 font-mono font-semibold text-primary">×{comp.quantity ?? 1}</span>
							</div>
						{/each}
					</div>
				</div>
			{/if}

			{#if Array.isArray(data.optionGroups) && data.optionGroups.length > 0}
				<div class="space-y-1.5">
					<span class="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground block">
						Opciones y variantes ({data.optionGroups.length})
					</span>
					<div class="space-y-1.5">
						{#each data.optionGroups as grp, gi (`grp-${gi}`)}
							<div class="rounded-lg border border-border/60 bg-muted/30 p-2 space-y-1.5">
								<div class="flex flex-wrap items-center justify-between gap-1.5">
									<div class="min-w-0">
										<span class="font-semibold text-foreground">{grp.name || 'Grupo'}</span>
										<span class="ml-1 text-[10px] text-muted-foreground">
											· {OPTION_GROUP_TYPE_LABELS[String(grp.type)] ?? grp.type}
										</span>
									</div>
									<Badge
										variant={grp.required ? 'default' : 'outline'}
										class="h-4 px-1.5 text-[9px]"
									>
										{grp.required ? 'Requerido' : 'Opcional'}
									</Badge>
								</div>

								{#if grp.type === 'text_input'}
									<p class="text-[10px] text-muted-foreground">
										{grp.placeholder ? `Ej: ${grp.placeholder}` : 'Campo de texto libre'}
										{#if typeof grp.maxLength === 'number'}
											· Máx. {grp.maxLength} car.
										{/if}
										{#if typeof grp.priceDelta === 'number' && grp.priceDelta > 0}
											· +{formatMoney(grp.priceDelta)}
										{/if}
									</p>
								{:else if Array.isArray(grp.options) && grp.options.length > 0}
									<div class="space-y-1 border-t border-border/40 pt-1">
										{#each grp.options as opt, oi (`opt-${oi}`)}
											<div class="flex items-start justify-between gap-2 text-[10px]">
												<div class="min-w-0">
													<span class="font-medium text-foreground">{opt.label || 'Opción'}</span>
													{#if Array.isArray(opt.stockComponents) && opt.stockComponents.length > 0}
														<span class="block text-[9px] text-muted-foreground">
															Consume: {opt.stockComponents.map((c: any) => `${c.quantity ?? 1}× ${c.itemRef}`).join(', ')}
														</span>
													{/if}
												</div>
												<span class="shrink-0 font-mono text-muted-foreground">
													{#if grp.type === 'single_select' && grp.priceMode === 'override'}
														{formatMoney(opt.price ?? 0)}
													{:else if Number(opt.price) > 0}
														+{formatMoney(opt.price)}
													{:else}
														incluido
													{/if}
												</span>
											</div>
										{/each}
									</div>
								{/if}
							</div>
						{/each}
					</div>
				</div>
			{/if}
		{:else if entry.entityType === 'item'}
			{#if data.replenishmentMode || data.baseUnit || data.shelfLifePolicy || data.isPhantom}
				<div class="flex flex-wrap items-center gap-1">
					{#if data.replenishmentMode}
						<Badge variant="secondary" class="h-4.5 px-1.5 text-[10px]">
							{formatDraftScalarValue('replenishmentMode', data.replenishmentMode, currencySymbol)}
						</Badge>
					{/if}
					{#if data.baseUnit}
						<Badge variant="outline" class="h-4.5 px-1.5 text-[10px] font-mono">
							{formatDraftScalarValue('baseUnit', data.baseUnit, currencySymbol)}
						</Badge>
					{/if}
					{#if data.shelfLifePolicy}
						<Badge variant="outline" class="h-4.5 px-1.5 text-[10px]">
							{formatDraftScalarValue('shelfLifePolicy', data.shelfLifePolicy, currencySymbol, data)}
						</Badge>
					{/if}
					{#if data.isPhantom}
						<Badge variant="outline" class="h-4.5 px-1.5 text-[10px]">
							Al vuelo
						</Badge>
					{/if}
				</div>
			{/if}

			{#if itemScalarRows.length > 0}
				<div class="space-y-1 rounded-lg border border-border/60 bg-muted/20 px-2.5 py-2">
					{#each itemScalarRows as row (row.key)}
						<div class="flex items-start justify-between gap-2">
							<span class="text-muted-foreground shrink-0">{row.label}:</span>
							<span class="text-right font-medium break-words {row.highlight ? 'font-mono font-bold text-primary' : 'text-foreground'}">
								{#if row.oldValue}
									<span class="line-through font-normal text-muted-foreground mr-1">{row.oldValue}</span>
									<span class="text-muted-foreground font-normal mr-1">→</span>
								{/if}
								<span>{row.value}</span>
							</span>
						</div>
					{/each}
				</div>
			{/if}

			{#if Array.isArray(data.ingredients) && data.ingredients.length > 0}
				<div class="space-y-1.5">
					<span class="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground block">
						Ingredientes ({data.ingredients.length})
					</span>
					<div class="space-y-1 rounded-lg border border-border/60 bg-muted/30 p-2">
						{#each data.ingredients as ing, idx (`ing-${idx}`)}
							<div class="flex items-center justify-between gap-2 text-[11px]">
								<span class="truncate text-foreground font-medium">
									{ing.componentRef || ing.itemName || ing.name || ing.itemId || 'Insumo'}
								</span>
								<span class="shrink-0 font-mono text-muted-foreground">
									{ing.quantity ?? ''} {ing.unit ?? ''}
								</span>
							</div>
						{/each}
					</div>
				</div>
			{/if}

			{#if data.notes}
				<div class="rounded-lg border border-border/60 bg-muted/20 px-2.5 py-1.5 text-[11px] text-foreground">
					<span class="font-semibold text-muted-foreground">Notas:</span>
					<span class="ml-1 whitespace-pre-wrap">{data.notes}</span>
				</div>
			{/if}
		{:else if entry.entityType === 'recipe_line'}
			<div class="space-y-1.5 rounded-lg border border-border/60 bg-muted/20 px-2.5 py-2">
				<div class="flex flex-wrap items-center gap-1.5 text-foreground font-medium">
					<span>{currentValues?.parentName || data.parentRef || 'Elaboración'}</span>
					<ArrowRight class="size-3 text-muted-foreground shrink-0" />
					<span class="text-primary">{currentValues?.componentName || data.componentRef || 'Ingrediente'}</span>
				</div>
				{#if data.quantity !== undefined && data.quantity !== null}
					<div class="flex items-center justify-between gap-2">
						<span class="text-muted-foreground">Cantidad:</span>
						<span class="font-mono font-semibold text-foreground">
							{#if hasScalarDiff('quantity', data.quantity)}
								<span class="line-through font-normal text-muted-foreground mr-1">{currentValues?.quantity}</span>
								<span class="text-muted-foreground font-normal mr-1">→</span>
							{/if}
							{data.quantity} {data.unit ? formatDraftScalarValue('unit', data.unit, currencySymbol) : ''}
						</span>
					</div>
				{/if}
				{#if data.notes}
					<p class="text-[10px] text-muted-foreground italic">{data.notes}</p>
				{/if}
			</div>
		{:else if entry.entityType === 'customer'}
			{#if customerScalarRows.length > 0}
				<div class="space-y-1 rounded-lg border border-border/60 bg-muted/20 px-2.5 py-2">
					{#each customerScalarRows as row (row.key)}
						<div class="flex items-start justify-between gap-2">
							<span class="text-muted-foreground shrink-0">{row.label}:</span>
							<span class="text-right font-medium text-foreground break-words {row.key === 'phone' ? 'font-mono' : ''}">
								{#if row.oldValue}
									<span class="line-through font-normal text-muted-foreground mr-1">{row.oldValue}</span>
									<span class="text-muted-foreground font-normal mr-1">→</span>
								{/if}
								<span>{row.value}</span>
							</span>
						</div>
					{/each}
				</div>
			{/if}
		{:else if entry.entityType === 'agent_flow' && Array.isArray(data.states)}
			{@const flowStates = data.states}
			{@const totalTransitions = flowStates.reduce(
				(acc: number, s: any) => acc + (Array.isArray(s?.transitions) ? s.transitions.length : 0),
				0
			)}
			{#if data.description}
				<p class="text-[11px] text-muted-foreground line-clamp-2">{data.description}</p>
			{/if}
			<div class="flex items-center gap-1.5 text-[10px] text-muted-foreground">
				<GitBranch class="size-3 text-primary shrink-0" />
				<span>
					{flowStates.length} {flowStates.length === 1 ? 'estado' : 'estados'} · {totalTransitions}
					{totalTransitions === 1 ? 'transición' : 'transiciones'}
				</span>
			</div>
			<div class="space-y-1.5">
				{#each flowStates as st (st.id)}
					<div class="rounded-lg border border-border/50 bg-muted/35 px-2.5 py-1.5 space-y-1">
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
								{#if st.id === data.initialStateId}
									<Badge variant="secondary" class="text-[9px] px-1.5 py-0 h-4">Inicio</Badge>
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

		{#if fallbackScalarRows.length > 0}
			<div class="space-y-1 rounded-lg border border-border/60 bg-muted/20 px-2.5 py-2">
				{#each fallbackScalarRows as row (row.key)}
					<div class="flex items-start justify-between gap-2">
						<span class="text-muted-foreground shrink-0">{row.label}:</span>
						<span class="text-right font-medium text-foreground break-words">
							{#if row.oldValue}
								<span class="line-through font-normal text-muted-foreground mr-1">{row.oldValue}</span>
								<span class="text-muted-foreground font-normal mr-1">→</span>
							{/if}
							<span>{row.value}</span>
						</span>
					</div>
				{/each}
			</div>
		{/if}

		{#if !entry.isValid && entry.missingOrInvalidFields.length > 0}
			<div class="rounded-lg border border-amber-500/30 bg-amber-500/10 p-2 space-y-1">
				<span class="text-[10px] font-semibold uppercase tracking-wider text-amber-800 dark:text-amber-300 block">
					Falta completar
				</span>
				<ul class="space-y-0.5 text-[10px] text-amber-900 dark:text-amber-200 list-disc list-inside">
					{#each entry.missingOrInvalidFields as issue (issue.field)}
						<li>
							<strong class="font-semibold">{getDraftFieldLabel(issue.field)}:</strong>
							{issue.message}
						</li>
					{/each}
				</ul>
			</div>
		{/if}

		{#if optionalHints.length > 0}
			<p class="text-[10px] text-muted-foreground">
				<span class="font-medium">Opcionales:</span>
				{optionalHints.join(' · ')}
			</p>
		{/if}
	</div>
</div>
