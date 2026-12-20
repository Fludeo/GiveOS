<script lang="ts">
	import { Button } from '#lib/components/ui/button';
	import { Input } from '#lib/components/ui/input';
	import { Label } from '#lib/components/ui/label';
	import { Badge } from '#lib/components/ui/badge';
	import { toast } from '#lib/components/ui/toast';
	import User from '@lucide/svelte/icons/user';
	import UserPlus from '@lucide/svelte/icons/user-plus';
	import Phone from '@lucide/svelte/icons/phone';
	import Search from '@lucide/svelte/icons/search';
	import X from '@lucide/svelte/icons/x';
	import Loader2 from '@lucide/svelte/icons/loader-2';
	import type { Customer } from '../domain/customer.entity';

	interface Props {
		businessId: string;
		customerId?: string | null;
		customerName?: string;
		customerPhone?: string;
		compact?: boolean;
		inputId?: string;
	}

	let {
		businessId,
		customerId = $bindable<string | null>(null),
		customerName = $bindable<string>('Cliente Mostrador'),
		customerPhone = $bindable<string>(''),
		compact = false,
		inputId = 'customer-picker-input'
	}: Props = $props();

	let searchResults = $state<Customer[]>([]);
	let isSearching = $state(false);
	let dropdownOpen = $state(false);
	let showCreateForm = $state(false);
	let isCreating = $state(false);
	let newName = $state('');
	let newPhone = $state('');
	let debounceTimer: ReturnType<typeof setTimeout> | null = null;

	async function fetchCustomers(query: string) {
		if (!businessId) return;
		isSearching = true;
		try {
			const res = await fetch(
				`/api/customers?business=${encodeURIComponent(businessId)}&q=${encodeURIComponent(query)}&limit=8`
			);
			if (!res.ok) return;
			const data = await res.json();
			searchResults = Array.isArray(data.customers) ? data.customers : [];
		} catch {
			// Silencioso para no interrumpir la carga
		} finally {
			isSearching = false;
		}
	}

	function scheduleSearch(query: string) {
		if (debounceTimer) clearTimeout(debounceTimer);
		const normalized =
			query.trim().toLowerCase() === 'cliente mostrador' ? '' : query.trim();
		debounceTimer = setTimeout(() => {
			void fetchCustomers(normalized);
		}, 180);
	}

	function handleFocus() {
		dropdownOpen = true;
		scheduleSearch(customerName);
	}

	function handleBlur() {
		setTimeout(() => {
			dropdownOpen = false;
		}, 160);
	}

	function handleInputChange(val: string) {
		customerName = val;
		if (customerId) {
			customerId = null;
			customerPhone = '';
		}
		dropdownOpen = true;
		scheduleSearch(val);
	}

	function selectCustomer(customer: Customer) {
		customerId = customer.id;
		customerName = customer.name;
		customerPhone = customer.phone ?? '';
		dropdownOpen = false;
		showCreateForm = false;
	}

	function clearLinkedCustomer() {
		customerId = null;
		customerName = 'Cliente Mostrador';
		customerPhone = '';
	}

	function openQuickCreate() {
		const raw = customerName.trim();
		const isGeneric = !raw || raw.toLowerCase() === 'cliente mostrador';
		const digitsOnly = raw.replace(/\D/g, '');
		if (!isGeneric && digitsOnly.length >= 4 && digitsOnly.length === raw.replace(/[\s+\-()]/g, '').length) {
			newName = '';
			newPhone = raw;
		} else {
			newName = isGeneric ? '' : raw;
			newPhone = customerPhone || '';
		}
		showCreateForm = true;
		dropdownOpen = false;
	}

	async function handleCreateCustomer() {
		const name = newName.trim();
		const phone = newPhone.trim();
		if (!name) {
			toast.error('Ingresa el nombre del cliente.');
			return;
		}
		isCreating = true;
		try {
			const res = await fetch('/api/customers', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					businessId,
					name,
					phone
				})
			});
			const data = await res.json();
			if (!res.ok) {
				toast.error(data.error || 'No se pudo crear el cliente.');
				return;
			}
			if (data.customer) {
				selectCustomer(data.customer as Customer);
				toast.success(`Cliente "${data.customer.name}" creado y vinculado.`);
			}
		} catch {
			toast.error('Error de conexión al crear el cliente.');
		} finally {
			isCreating = false;
		}
	}
</script>

<div class="space-y-2">
	<div class="flex items-center justify-between gap-2">
		<Label for={inputId} class="text-xs font-semibold">Cliente</Label>
		<div class="flex items-center gap-2">
			{#if !customerId && !showCreateForm}
				<button
					type="button"
					onclick={openQuickCreate}
					class="inline-flex items-center gap-1 text-[11px] font-semibold text-primary hover:underline cursor-pointer"
				>
					<UserPlus class="size-3" />
					<span>Nuevo cliente</span>
				</button>
			{/if}
			<span class="text-[10px] text-muted-foreground">Opcional</span>
		</div>
	</div>

	{#if customerId}
		<div
			class="flex items-center justify-between gap-2 rounded-xl border border-primary/30 bg-primary/5 px-3 {compact
				? 'py-1.5'
				: 'py-2'}"
		>
			<div class="min-w-0 flex-1">
				<div class="flex items-center gap-1.5">
					<User class="size-3.5 shrink-0 text-primary" />
					<span class="truncate text-xs font-bold text-foreground">{customerName}</span>
					<Badge variant="secondary" class="h-4 px-1.5 text-[9px]">Vinculado</Badge>
				</div>
				{#if customerPhone}
					<div class="mt-0.5 flex items-center gap-1 text-[11px] text-muted-foreground font-mono">
						<Phone class="size-3" />
						<span>{customerPhone}</span>
					</div>
				{/if}
			</div>
			<button
				type="button"
				onclick={clearLinkedCustomer}
				title="Desvincular cliente"
				aria-label="Desvincular cliente"
				class="rounded-lg p-1 text-muted-foreground hover:bg-muted hover:text-foreground transition-colors cursor-pointer"
			>
				<X class="size-3.5" />
			</button>
		</div>
	{:else if showCreateForm}
		<div class="rounded-xl border border-border bg-muted/20 p-3 space-y-2.5">
			<div class="flex items-center justify-between">
				<span class="text-xs font-semibold text-foreground">Crear y vincular cliente</span>
				<button
					type="button"
					onclick={() => (showCreateForm = false)}
					class="text-muted-foreground hover:text-foreground cursor-pointer"
					aria-label="Cancelar"
				>
					<X class="size-3.5" />
				</button>
			</div>
			<div class="grid grid-cols-1 gap-2 sm:grid-cols-2">
				<div class="space-y-1">
					<Label for={`${inputId}-new-name`} class="text-[11px]">Nombre *</Label>
					<Input
						id={`${inputId}-new-name`}
						bind:value={newName}
						placeholder="Ej. María Gómez"
						class="h-8 text-xs"
					/>
				</div>
				<div class="space-y-1">
					<Label for={`${inputId}-new-phone`} class="text-[11px]">Teléfono</Label>
					<Input
						id={`${inputId}-new-phone`}
						bind:value={newPhone}
						placeholder="Ej. 11 4567-8901"
						class="h-8 text-xs font-mono"
					/>
				</div>
			</div>
			<div class="flex justify-end gap-1.5">
				<Button
					type="button"
					variant="ghost"
					size="sm"
					class="h-7 text-xs"
					onclick={() => (showCreateForm = false)}
				>
					Cancelar
				</Button>
				<Button
					type="button"
					size="sm"
					class="h-7 text-xs"
					disabled={isCreating}
					onclick={handleCreateCustomer}
				>
					{#if isCreating}
						<Loader2 class="mr-1 size-3 animate-spin" />
					{/if}
					Guardar y asignar
				</Button>
			</div>
		</div>
	{:else}
		<div class="relative">
			<Search
				class="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 size-3.5 text-muted-foreground"
			/>
			<Input
				id={inputId}
				value={customerName}
				onfocus={handleFocus}
				onblur={handleBlur}
				oninput={(e) => handleInputChange((e.currentTarget as HTMLInputElement).value)}
				placeholder="Buscar por nombre o teléfono, o escribir nombre"
				class="{compact ? 'h-9 text-sm' : 'h-10 sm:h-9 text-base sm:text-sm'} pl-8 pr-8"
			/>
			{#if isSearching}
				<Loader2
					class="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 size-3.5 animate-spin text-muted-foreground"
				/>
			{/if}

			{#if dropdownOpen}
				<div
					class="absolute left-0 right-0 top-full z-40 mt-1 max-h-56 overflow-y-auto rounded-xl border border-border bg-popover p-1 shadow-lg"
				>
					{#if searchResults.length > 0}
						{#each searchResults as c (c.id)}
							<button
								type="button"
								onmousedown={(e) => {
									e.preventDefault();
									selectCustomer(c);
								}}
								class="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs hover:bg-muted transition-colors cursor-pointer"
							>
								<div class="min-w-0">
									<div class="font-semibold text-foreground truncate">{c.name}</div>
									{#if c.phone}
										<div class="text-[11px] font-mono text-muted-foreground">{c.phone}</div>
									{/if}
								</div>
								<span class="shrink-0 font-mono text-[10px] text-muted-foreground">{c.code}</span>
							</button>
						{/each}
					{:else if !isSearching}
						<div class="px-2.5 py-2 text-[11px] text-muted-foreground">
							Sin coincidencias. Podés dejarlo como nombre libre o crear un cliente.
						</div>
					{/if}

					<button
						type="button"
						onmousedown={(e) => {
							e.preventDefault();
							openQuickCreate();
						}}
						class="mt-0.5 flex w-full items-center gap-1.5 rounded-lg border-t border-border/60 px-2.5 py-2 text-left text-xs font-semibold text-primary hover:bg-primary/5 transition-colors cursor-pointer"
					>
						<UserPlus class="size-3.5" />
						<span>
							Crear nuevo cliente{customerName.trim() &&
							customerName.trim().toLowerCase() !== 'cliente mostrador'
								? `: "${customerName.trim()}"`
								: ''}
						</span>
					</button>
				</div>
			{/if}
		</div>
	{/if}
</div>
