<script lang="ts">
	import { Badge } from '#lib/components/ui/badge';
	import { Input } from '#lib/components/ui/input';
	import { Label } from '#lib/components/ui/label';
	import type { ProductOptionGroup } from '#lib/features/orders/domain/product-options.entity';
	import { formatCurrency } from '../../_components/utils';

	let {
		enabledOptionGroups,
		selectedSingle = $bindable<Record<string, string>>({}),
		selectedMulti = $bindable<Record<string, string[]>>({}),
		textInputs = $bindable<Record<string, string>>({}),
		hasMissingRequiredOptions,
		missingRequiredGroups,
		validationErrors
	}: {
		enabledOptionGroups: ProductOptionGroup[];
		selectedSingle?: Record<string, string>;
		selectedMulti?: Record<string, string[]>;
		textInputs?: Record<string, string>;
		hasMissingRequiredOptions: boolean;
		missingRequiredGroups: string[];
		validationErrors: string[];
	} = $props();

	function toggleMultiOption(groupId: string, optionId: string, maxSelections?: number) {
		const current = selectedMulti[groupId] ?? [];
		if (current.includes(optionId)) {
			selectedMulti = { ...selectedMulti, [groupId]: current.filter((id) => id !== optionId) };
			return;
		}
		if (maxSelections && current.length >= maxSelections) return;
		selectedMulti = { ...selectedMulti, [groupId]: [...current, optionId] };
	}
</script>

{#if enabledOptionGroups.length > 0}
	<div class="space-y-4 border-t border-border pt-4">
		<Label class="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
			Opciones y Personalización
		</Label>

		<div class="space-y-3">
			{#each enabledOptionGroups as group (group.id)}
				<div class="rounded-xl border border-border bg-muted/20 p-3 space-y-2">
					<div class="flex items-center justify-between gap-2">
						<span class="text-xs font-semibold text-foreground">{group.name}</span>
						{#if group.required}
							<Badge variant="default" class="text-[10px]">Requerido</Badge>
						{:else}
							<Badge variant="outline" class="text-[10px]">Opcional</Badge>
						{/if}
					</div>

					{#if group.type === 'single_select'}
						<div class="flex flex-wrap gap-1.5">
							{#each group.options.filter((o) => o.isActive !== false) as opt (opt.id)}
								{@const active = selectedSingle[group.id] === opt.id}
								<button
									type="button"
									onclick={() => {
										selectedSingle = {
											...selectedSingle,
											[group.id]: active && !group.required ? '' : opt.id
										};
									}}
									class="min-h-9 sm:min-h-8 rounded-lg border px-3 py-1.5 text-xs font-medium transition-all active:scale-95 cursor-pointer {active
										? 'border-primary bg-primary text-primary-foreground shadow-2xs'
										: 'border-border bg-background text-foreground hover:border-primary/50'}"
								>
									<span>{opt.label}</span>
									{#if group.priceMode === 'override'}
										<span class="ml-1 font-mono opacity-85">({formatCurrency(opt.price)})</span>
									{:else if opt.price !== 0}
										<span class="ml-1 font-mono opacity-85">
											({opt.price > 0 ? '+' : ''}{formatCurrency(opt.price)})
										</span>
									{/if}
									{#if !(opt.stockComponents?.length) && typeof opt.directStock === 'number'}
										<span class="ml-1 font-mono text-[10px] opacity-80">
											· {opt.directStock > 0 ? `${opt.directStock} u` : 'Agotado'}
										</span>
									{/if}
								</button>
							{/each}
						</div>
					{:else if group.type === 'multi_select'}
						<div class="flex flex-wrap gap-1.5">
							{#each group.options.filter((o) => o.isActive !== false) as opt (opt.id)}
								{@const active = (selectedMulti[group.id] ?? []).includes(opt.id)}
								<button
									type="button"
									onclick={() => toggleMultiOption(group.id, opt.id, group.maxSelections)}
									class="min-h-9 sm:min-h-8 rounded-lg border px-3 py-1.5 text-xs font-medium transition-all active:scale-95 cursor-pointer {active
										? 'border-primary bg-primary text-primary-foreground shadow-2xs'
										: 'border-border bg-background text-foreground hover:border-primary/50'}"
								>
									<span>{opt.label}</span>
									{#if opt.price !== 0}
										<span class="ml-1 font-mono opacity-85">
											({opt.price > 0 ? '+' : ''}{formatCurrency(opt.price)})
										</span>
									{/if}
									{#if !(opt.stockComponents?.length) && typeof opt.directStock === 'number'}
										<span class="ml-1 font-mono text-[10px] opacity-80">
											· {opt.directStock > 0 ? `${opt.directStock} u` : 'Agotado'}
										</span>
									{/if}
								</button>
							{/each}
						</div>
					{:else if group.inputType === 'textarea'}
						<textarea
							rows={2}
							value={textInputs[group.id] ?? ''}
							placeholder={group.placeholder ?? ''}
							maxlength={group.maxLength}
							oninput={(e) => {
								textInputs = { ...textInputs, [group.id]: e.currentTarget.value };
							}}
							class="w-full rounded-md border border-input bg-background px-3 py-2 text-base sm:text-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
						></textarea>
					{:else}
						<Input
							type={group.inputType === 'number' ? 'number' : 'text'}
							value={textInputs[group.id] ?? ''}
							placeholder={group.placeholder ?? ''}
							maxlength={group.maxLength}
							oninput={(e) => {
								textInputs = { ...textInputs, [group.id]: e.currentTarget.value };
							}}
							class="h-10 sm:h-9 text-base sm:text-sm"
						/>
					{/if}
				</div>
			{/each}
		</div>

		{#if hasMissingRequiredOptions}
			<div class="rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-900 dark:text-amber-200">
				{#if missingRequiredGroups.length > 0}
					Falta completar: <strong>{missingRequiredGroups.join(', ')}</strong>.
				{:else}
					{validationErrors.join(' · ')}
				{/if}
			</div>
		{/if}
	</div>
{/if}
