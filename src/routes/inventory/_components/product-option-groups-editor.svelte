<script lang="ts">
	import type {
		ProductOptionChoice,
		ProductOptionGroup,
		ProductOptionStockComponent
	} from '#lib/features/orders/domain/product-options.entity';
	import type { Item } from '#lib/features/items/domain/item.entity';
	import { Button } from '#lib/components/ui/button';
	import { Input } from '#lib/components/ui/input';
	import { Label } from '#lib/components/ui/label';
	import { Badge } from '#lib/components/ui/badge';
	import Plus from '@lucide/svelte/icons/plus';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import ArrowUp from '@lucide/svelte/icons/arrow-up';
	import ArrowDown from '@lucide/svelte/icons/arrow-down';
	import Package from '@lucide/svelte/icons/package';
	import ListChecks from '@lucide/svelte/icons/list-checks';
	import CircleDot from '@lucide/svelte/icons/circle-dot';
	import Type from '@lucide/svelte/icons/type';
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import ChevronRight from '@lucide/svelte/icons/chevron-right';

	let {
		optionGroups = $bindable<ProductOptionGroup[]>([]),
		linkableItems = []
	}: {
		optionGroups: ProductOptionGroup[];
		linkableItems?: Item[];
	} = $props();

	let collapsedGroups = $state<Record<string, boolean>>({});

	function toggleCollapsed(groupId: string) {
		collapsedGroups = { ...collapsedGroups, [groupId]: !collapsedGroups[groupId] };
	}

	function makeId(prefix: string): string {
		if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
			return `${prefix}_${crypto.randomUUID().slice(0, 8)}`;
		}
		return `${prefix}_${Math.random().toString(36).slice(2, 10)}`;
	}

	function addGroup(type: ProductOptionGroup['type']) {
		const id = makeId('grp');
		if (type === 'single_select') {
			optionGroups = [
				...optionGroups,
				{
					id,
					name: '',
					type: 'single_select',
					required: true,
					enabled: true,
					priceMode: 'add',
					stockMode: 'add',
					options: [
						{
							id: makeId('opt'),
							label: '',
							price: 0,
							isDefault: false,
							isActive: true,
							stockComponents: []
						}
					]
				}
			];
		} else if (type === 'multi_select') {
			optionGroups = [
				...optionGroups,
				{
					id,
					name: '',
					type: 'multi_select',
					required: false,
					enabled: true,
					options: [
						{
							id: makeId('opt'),
							label: '',
							price: 0,
							isDefault: false,
							isActive: true,
							stockComponents: []
						}
					]
				}
			];
		} else {
			optionGroups = [
				...optionGroups,
				{
					id,
					name: '',
					type: 'text_input',
					required: false,
					enabled: true,
					inputType: 'text',
					placeholder: '',
					priceDelta: 0
				}
			];
		}
	}

	function removeGroup(index: number) {
		optionGroups = optionGroups.filter((_, i) => i !== index);
	}

	function moveGroup(index: number, delta: -1 | 1) {
		const target = index + delta;
		if (target < 0 || target >= optionGroups.length) return;
		const next = [...optionGroups];
		const [moved] = next.splice(index, 1);
		next.splice(target, 0, moved);
		optionGroups = next;
	}

	function setPriceMode(groupIndex: number, mode: 'add' | 'override') {
		optionGroups = optionGroups.map((g, i) => {
			if (g.type !== 'single_select') return g;
			if (i === groupIndex) return { ...g, priceMode: mode };
			if (mode === 'override' && g.priceMode === 'override') {
				return { ...g, priceMode: 'add' };
			}
			return g;
		});
	}

	function setStockMode(groupIndex: number, mode: 'add' | 'replace') {
		optionGroups = optionGroups.map((g, i) => {
			if (g.type !== 'single_select') return g;
			if (i === groupIndex) return { ...g, stockMode: mode };
			if (mode === 'replace' && g.stockMode === 'replace') {
				return { ...g, stockMode: 'add' };
			}
			return g;
		});
	}

	function addChoice(groupIndex: number) {
		const group = optionGroups[groupIndex];
		if (!group || group.type === 'text_input') return;
		const newChoice: ProductOptionChoice = {
			id: makeId('opt'),
			label: '',
			price: 0,
			isDefault: false,
			isActive: true,
			stockComponents: []
		};
		const next = [...optionGroups];
		next[groupIndex] = { ...group, options: [...group.options, newChoice] };
		optionGroups = next;
	}

	function removeChoice(groupIndex: number, choiceIndex: number) {
		const group = optionGroups[groupIndex];
		if (!group || group.type === 'text_input') return;
		const next = [...optionGroups];
		next[groupIndex] = {
			...group,
			options: group.options.filter((_, i) => i !== choiceIndex)
		};
		optionGroups = next;
	}

	function setSingleDefault(groupIndex: number, choiceIndex: number, checked: boolean) {
		const group = optionGroups[groupIndex];
		if (!group || group.type === 'text_input') return;
		const next = [...optionGroups];
		next[groupIndex] = {
			...group,
			options: group.options.map((opt, i) => {
				if (group.type === 'single_select') {
					return { ...opt, isDefault: i === choiceIndex ? checked : false };
				}
				return i === choiceIndex ? { ...opt, isDefault: checked } : opt;
			})
		};
		optionGroups = next;
	}

	function addStockComponent(groupIndex: number, choiceIndex: number) {
		const group = optionGroups[groupIndex];
		if (!group || group.type === 'text_input') return;
		const firstItem = linkableItems[0];
		if (!firstItem) return;
		const choice = group.options[choiceIndex];
		if (!choice) return;
		const existing: ProductOptionStockComponent[] = choice.stockComponents ?? [];
		const nextOptions = [...group.options];
		nextOptions[choiceIndex] = {
			...choice,
			directStock: null,
			stockComponents: [...existing, { itemId: firstItem.id, quantity: 1 }]
		};
		const next = [...optionGroups];
		next[groupIndex] = { ...group, options: nextOptions };
		optionGroups = next;
	}

	function updateGroup(
		groupIndex: number,
		updater: (group: ProductOptionGroup) => ProductOptionGroup
	) {
		optionGroups = optionGroups.map((g, i) => (i === groupIndex ? updater(g) : g));
	}

	function updateChoice(
		groupIndex: number,
		choiceIndex: number,
		patch: Partial<ProductOptionChoice>
	) {
		updateGroup(groupIndex, (group) => {
			if (group.type === 'text_input') return group;
			return {
				...group,
				options: group.options.map((opt, i) =>
					i === choiceIndex ? { ...opt, ...patch } : opt
				)
			};
		});
	}

	function updateStockComponent(
		groupIndex: number,
		choiceIndex: number,
		compIndex: number,
		patch: Partial<ProductOptionStockComponent>
	) {
		updateGroup(groupIndex, (group) => {
			if (group.type === 'text_input') return group;
			return {
				...group,
				options: group.options.map((opt, i) => {
					if (i !== choiceIndex) return opt;
					return {
						...opt,
						stockComponents: (opt.stockComponents ?? []).map((comp, k) =>
							k === compIndex ? { ...comp, ...patch } : comp
						)
					};
				})
			};
		});
	}

	function removeStockComponent(groupIndex: number, choiceIndex: number, compIndex: number) {
		const group = optionGroups[groupIndex];
		if (!group || group.type === 'text_input') return;
		const choice = group.options[choiceIndex];
		if (!choice) return;
		const nextOptions = [...group.options];
		nextOptions[choiceIndex] = {
			...choice,
			stockComponents: (choice.stockComponents ?? []).filter((_, i) => i !== compIndex)
		};
		const next = [...optionGroups];
		next[groupIndex] = { ...group, options: nextOptions };
		optionGroups = next;
	}
</script>

<div class="space-y-4">
	<div class="flex flex-col gap-2.5 rounded-xl border border-border bg-muted/30 p-3">
		<div class="text-xs text-muted-foreground">
			Configura variantes, extras o campos de texto. Cualquier grupo puede marcarse como
			<strong>obligatorio</strong> para que el POS y el bot lo soliciten al tomar pedidos.
		</div>
		<div class="flex flex-wrap gap-1.5">
			<Button type="button" variant="outline" size="sm" class="h-9 sm:h-8 text-xs" onclick={() => addGroup('single_select')}>
				<CircleDot class="mr-1.5 size-3.5" />
				Selección única / Variante
			</Button>
			<Button type="button" variant="outline" size="sm" class="h-9 sm:h-8 text-xs" onclick={() => addGroup('multi_select')}>
				<ListChecks class="mr-1.5 size-3.5" />
				Selección múltiple
			</Button>
			<Button type="button" variant="outline" size="sm" class="h-9 sm:h-8 text-xs" onclick={() => addGroup('text_input')}>
				<Type class="mr-1.5 size-3.5" />
				Campo de texto
			</Button>
		</div>
	</div>

	{#if optionGroups.length === 0}
		<div class="rounded-xl border border-dashed border-border p-6 text-center text-sm text-muted-foreground">
			Este producto no tiene opciones configuradas todavía. Agrega una variante, selección múltiple o campo de texto arriba.
		</div>
	{:else}
		<div class="space-y-3">
			{#each optionGroups as group, gi (group.id)}
				{@const isCollapsed = collapsedGroups[group.id] === true}
				<div class="rounded-xl border border-border bg-card p-3.5 space-y-3 {group.enabled === false ? 'opacity-65' : ''}">
					<div class="flex flex-wrap items-center justify-between gap-2">
						<button
							type="button"
							onclick={() => toggleCollapsed(group.id)}
							class="flex flex-wrap items-center gap-2 text-left cursor-pointer hover:opacity-80 min-w-0 py-1"
						>
							{#if isCollapsed}
								<ChevronRight class="size-4 text-muted-foreground shrink-0" />
							{:else}
								<ChevronDown class="size-4 text-muted-foreground shrink-0" />
							{/if}
							<span class="text-sm font-semibold text-foreground truncate">
								{group.name.trim() || 'Grupo sin nombre'}
							</span>
							<Badge variant="secondary" class="text-[11px]">
								{#if group.type === 'single_select'}
									Selección única
								{:else if group.type === 'multi_select'}
									Selección múltiple
								{:else}
									Campo de texto
								{/if}
							</Badge>
							{#if group.required}
								<Badge variant="default" class="text-[11px]">Obligatorio</Badge>
							{:else}
								<Badge variant="outline" class="text-[11px]">Opcional</Badge>
							{/if}
							{#if group.type !== 'text_input'}
								<span class="text-[11px] text-muted-foreground">
									({group.options.length} {group.options.length === 1 ? 'opción' : 'opciones'})
								</span>
							{/if}
						</button>

						<div class="flex items-center gap-1">
							<Button
								type="button"
								variant="ghost"
								size="icon"
								class="size-9 sm:size-7"
								disabled={gi === 0}
								onclick={() => moveGroup(gi, -1)}
								title="Subir"
							>
								<ArrowUp class="size-4 sm:size-3.5" />
							</Button>
							<Button
								type="button"
								variant="ghost"
								size="icon"
								class="size-9 sm:size-7"
								disabled={gi === optionGroups.length - 1}
								onclick={() => moveGroup(gi, 1)}
								title="Bajar"
							>
								<ArrowDown class="size-4 sm:size-3.5" />
							</Button>
							<Button
								type="button"
								variant="ghost"
								size="icon"
								class="size-9 sm:size-7 text-destructive hover:text-destructive"
								onclick={() => removeGroup(gi)}
								title="Eliminar grupo"
							>
								<Trash2 class="size-4 sm:size-3.5" />
							</Button>
						</div>
					</div>

					{#if !isCollapsed}
					<div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
						<div class="space-y-1">
							<Label class="text-xs">Nombre del grupo *</Label>
							<Input
								value={group.name}
								oninput={(e) => {
									const val = e.currentTarget.value;
									updateGroup(gi, (g) => ({ ...g, name: val }));
								}}
								placeholder={group.type === 'single_select'
									? 'Ej: Tamaño, Sabor, Porciones'
									: group.type === 'multi_select'
										? 'Ej: Toppings, Extras'
										: 'Ej: Dedicatoria en la torta'}
							/>
						</div>

						<div class="flex flex-wrap items-end gap-4 pb-1.5">
							<label class="flex items-center gap-2 text-xs cursor-pointer py-1">
								<input
									type="checkbox"
									checked={group.required}
									onchange={(e) => {
										const checked = e.currentTarget.checked;
										updateGroup(gi, (g) => ({ ...g, required: checked }));
									}}
									class="size-4 rounded border-input accent-primary"
								/>
								<span>Obligatorio</span>
							</label>
							<label class="flex items-center gap-2 text-xs cursor-pointer py-1">
								<input
									type="checkbox"
									checked={group.enabled !== false}
									onchange={(e) => {
										const checked = e.currentTarget.checked;
										updateGroup(gi, (g) => ({ ...g, enabled: checked }));
									}}
									class="size-4 rounded border-input accent-primary"
								/>
								<span>Habilitado</span>
							</label>
						</div>
					</div>

					{#if group.type === 'single_select'}
						<div class="grid grid-cols-1 gap-3 rounded-md bg-muted/30 p-2.5 sm:grid-cols-2">
							<div class="space-y-1">
								<Label class="text-xs">Modo de precio</Label>
								<select
									value={group.priceMode}
									onchange={(e) =>
										setPriceMode(gi, e.currentTarget.value === 'override' ? 'override' : 'add')}
									class="h-10 sm:h-9 w-full rounded-md border border-input bg-background px-2.5 text-base sm:text-xs"
								>
									<option value="add">Sumar / restar al precio base</option>
									<option value="override">Reemplazar precio base (Variante)</option>
								</select>
							</div>
							<div class="space-y-1">
								<Label class="text-xs">Modo de stock</Label>
								<select
									value={group.stockMode}
									onchange={(e) =>
										setStockMode(gi, e.currentTarget.value === 'replace' ? 'replace' : 'add')}
									class="h-10 sm:h-9 w-full rounded-md border border-input bg-background px-2.5 text-base sm:text-xs"
								>
									<option value="add">Sumar al stock / receta base</option>
									<option value="replace">Reemplazar stock / receta base</option>
								</select>
							</div>
						</div>
					{:else if group.type === 'multi_select'}
						<div class="grid grid-cols-2 gap-3 rounded-md bg-muted/30 p-2.5">
							<div class="space-y-1">
								<Label class="text-xs">Mínimo de selecciones</Label>
								<Input
									type="number"
									min="0"
									step="1"
									value={group.minSelections ?? ''}
									oninput={(e) => {
										const raw = e.currentTarget.value.trim();
										const minSelections =
											raw === '' ? undefined : Math.max(0, parseInt(raw, 10) || 0);
										updateGroup(gi, (g) =>
											g.type === 'multi_select' ? { ...g, minSelections } : g
										);
									}}
									placeholder="Opcional"
								/>
							</div>
							<div class="space-y-1">
								<Label class="text-xs">Máximo de selecciones</Label>
								<Input
									type="number"
									min="1"
									step="1"
									value={group.maxSelections ?? ''}
									oninput={(e) => {
										const raw = e.currentTarget.value.trim();
										const maxSelections =
											raw === '' ? undefined : Math.max(1, parseInt(raw, 10) || 1);
										updateGroup(gi, (g) =>
											g.type === 'multi_select' ? { ...g, maxSelections } : g
										);
									}}
									placeholder="Sin límite"
								/>
							</div>
						</div>
					{:else}
						<div class="grid grid-cols-1 gap-3 rounded-lg border border-border/60 bg-muted/30 p-2.5 sm:grid-cols-3">
							<div class="space-y-1">
								<Label class="text-xs">Tipo de entrada</Label>
								<select
									value={group.inputType ?? 'text'}
									onchange={(e) => {
										const val = e.currentTarget.value;
										const inputType =
											val === 'textarea' || val === 'number' ? val : 'text';
										updateGroup(gi, (g) =>
											g.type === 'text_input' ? { ...g, inputType } : g
										);
									}}
									class="h-10 sm:h-9 w-full rounded-md border border-input bg-background px-2.5 text-base sm:text-xs"
								>
									<option value="text">Texto corto</option>
									<option value="textarea">Texto largo</option>
									<option value="number">Número</option>
								</select>
							</div>
							<div class="space-y-1 sm:col-span-2">
								<Label class="text-xs">Placeholder / ayuda</Label>
								<Input
									value={group.placeholder ?? ''}
									oninput={(e) => {
										const placeholder = e.currentTarget.value;
										updateGroup(gi, (g) =>
											g.type === 'text_input' ? { ...g, placeholder } : g
										);
									}}
									placeholder="Ej: Feliz cumpleaños María"
								/>
							</div>
						</div>
					{/if}

					{#if group.type !== 'text_input'}
						<div class="space-y-2 pt-1">
							<div class="flex items-center justify-between gap-2">
								<Label class="text-xs font-medium text-muted-foreground">
									Opciones ({group.options.length})
								</Label>
								<Button type="button" variant="outline" size="sm" class="h-9 sm:h-8 text-xs" onclick={() => addChoice(gi)}>
									<Plus class="mr-1 size-3.5" />
									Agregar opción
								</Button>
							</div>

							<div class="space-y-2.5">
								{#each group.options as choice, ci (choice.id)}
									<div class="rounded-lg border border-border/80 bg-muted/15 p-3 space-y-2.5">
										<!-- Fila 1: Nombre completo + eliminar (evita colapso en mobile 360px) -->
										<div class="flex items-end gap-2">
											<div class="flex-1 min-w-0 space-y-1">
												<Label class="text-[11px] text-muted-foreground">Nombre *</Label>
												<Input
													value={choice.label}
													oninput={(e) => {
														updateChoice(gi, ci, { label: e.currentTarget.value });
													}}
													placeholder="Ej: Grande (20 porciones)"
												/>
											</div>
											<Button
												type="button"
												variant="ghost"
												size="icon"
												class="size-10 sm:size-9 shrink-0 text-destructive hover:bg-destructive/10 hover:text-destructive"
												disabled={group.options.length <= 1}
												onclick={() => removeChoice(gi, ci)}
												title="Eliminar opción"
											>
												<Trash2 class="size-4" />
											</Button>
										</div>

										<!-- Fila 2: Precio, Costo y Stock en grid responsivo -->
										<div class="grid {(choice.stockComponents ?? []).length === 0 ? 'grid-cols-3' : 'grid-cols-1 sm:grid-cols-2'} gap-2">
											<div class="space-y-1">
												<Label class="text-[11px] text-muted-foreground truncate block">
													{group.type === 'single_select' && group.priceMode === 'override'
														? 'Precio ($)'
														: 'Dif. ($)'}
												</Label>
												<Input
													type="number"
													step="0.01"
													value={choice.price}
													class="font-mono"
													oninput={(e) => {
														const n = Number(e.currentTarget.value);
														updateChoice(gi, ci, {
															price: Number.isFinite(n) ? n : 0
														});
													}}
												/>
											</div>
											{#if (choice.stockComponents ?? []).length === 0}
												<div class="space-y-1">
													<Label class="text-[11px] text-muted-foreground truncate block">
														{group.type === 'single_select' &&
														(group.priceMode === 'override' || group.stockMode === 'replace')
															? 'Costo ($)'
															: '+ Costo ($)'}
													</Label>
													<Input
														type="number"
														min="0"
														step="0.01"
														value={choice.directCost ?? ''}
														placeholder="Opcional"
														class="font-mono"
														oninput={(e) => {
															const raw = e.currentTarget.value.trim();
															if (!raw) {
																updateChoice(gi, ci, { directCost: null });
																return;
															}
															const n = Number(raw);
															updateChoice(gi, ci, {
																directCost:
																	Number.isFinite(n) && n >= 0 ? n : null
															});
														}}
													/>
												</div>
												<div class="space-y-1">
													<Label class="text-[11px] text-muted-foreground truncate block">Stock (un)</Label>
													<Input
														type="number"
														min="0"
														step="any"
														value={choice.directStock ?? ''}
														placeholder="∞"
														class="font-mono"
														oninput={(e) => {
															const raw = e.currentTarget.value.trim();
															if (!raw) {
																updateChoice(gi, ci, { directStock: null });
																return;
															}
															const n = Number(raw);
															updateChoice(gi, ci, {
																directStock:
																	Number.isFinite(n) && n >= 0 ? n : null
															});
														}}
													/>
												</div>
											{/if}
										</div>

										<div class="flex flex-wrap items-center gap-4">
											<label class="flex items-center gap-2 text-xs cursor-pointer py-0.5">
												<input
													type="checkbox"
													checked={choice.isDefault === true}
													onchange={(e) => setSingleDefault(gi, ci, e.currentTarget.checked)}
													class="size-4 rounded border-input accent-primary"
												/>
												<span>Default</span>
											</label>
											<label class="flex items-center gap-2 text-xs cursor-pointer py-0.5">
												<input
													type="checkbox"
													checked={choice.isActive !== false}
													onchange={(e) => {
														updateChoice(gi, ci, { isActive: e.currentTarget.checked });
													}}
													class="size-4 rounded border-input accent-primary"
												/>
												<span>Activa</span>
											</label>
										</div>

										<!-- Stock components per choice -->
										<div class="border-t border-border/60 pt-2 space-y-2">
											<div class="flex flex-wrap items-center justify-between gap-2">
												<span class="flex items-center gap-1 text-[11px] text-muted-foreground">
													<Package class="size-3" />
													Inventario vinculado ({(choice.stockComponents ?? []).length})
												</span>
												{#if linkableItems.length > 0}
													<Button
														type="button"
														variant="outline"
														size="sm"
														class="h-8 sm:h-7 px-2.5 text-[11px]"
														onclick={() => addStockComponent(gi, ci)}
													>
														<Plus class="mr-1 size-3" />
														Vincular artículo
													</Button>
												{:else}
													<span class="text-[11px] text-muted-foreground">
														Crea ítems en Inventario → Stock para vincular
													</span>
												{/if}
											</div>

											{#if (choice.stockComponents ?? []).length > 0}
												<div class="space-y-2">
													{#each choice.stockComponents ?? [] as comp, ki}
														<div class="flex flex-wrap sm:flex-nowrap items-center gap-2">
															<select
																value={comp.itemId}
																onchange={(e) => {
																	updateStockComponent(gi, ci, ki, {
																		itemId: e.currentTarget.value
																	});
																}}
																class="h-10 sm:h-8 min-w-[160px] flex-1 rounded-md border border-input bg-background px-2.5 text-base sm:text-xs"
															>
																{#each linkableItems as item (item.id)}
																	<option value={item.id}>
																		{item.name} ({item.baseUnit})
																	</option>
																{/each}
															</select>
															<div class="flex items-center gap-1.5 w-full sm:w-auto">
																<Input
																	type="number"
																	min="0.001"
																	step="any"
																	value={comp.quantity}
																	oninput={(e) => {
																		const n = Number(e.currentTarget.value);
																		if (Number.isFinite(n) && n > 0) {
																			updateStockComponent(gi, ci, ki, {
																				quantity: n
																			});
																		}
																	}}
																	onblur={(e) => {
																		const n = Number(e.currentTarget.value);
																		if (!Number.isFinite(n) || n <= 0) {
																			updateStockComponent(gi, ci, ki, {
																				quantity: 0.001
																			});
																		}
																	}}
																	class="h-10 sm:h-8 flex-1 sm:w-24 font-mono text-base sm:text-xs"
																	placeholder="Cant."
																/>
																<Button
																	type="button"
																	variant="ghost"
																	size="icon"
																	class="size-10 sm:size-8 shrink-0 text-destructive hover:bg-destructive/10 hover:text-destructive"
																	onclick={() => removeStockComponent(gi, ci, ki)}
																>
																	<Trash2 class="size-4 sm:size-3.5" />
																</Button>
															</div>
														</div>
													{/each}
												</div>
											{/if}
										</div>
									</div>
								{/each}
							</div>
						</div>
					{/if}
					{/if}
				</div>
			{/each}
		</div>
	{/if}
</div>
