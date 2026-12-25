<script lang="ts">
	import { invalidateAll } from '$app/navigation';
	import type { PageProps } from './$types';
	import AppShell from '#lib/components/layout/app-shell.svelte';
	import { ActionMenu } from '#lib/components/ui/action-menu';
	import TablePagination from '#lib/components/ui/pagination/table-pagination.svelte';
	import { Button } from '#lib/components/ui/button';
	import { Input } from '#lib/components/ui/input';
	import { Label } from '#lib/components/ui/label';
	import { Badge } from '#lib/components/ui/badge';
	import { toast } from '#lib/components/ui/toast';
	import Users from '@lucide/svelte/icons/users';
	import UserPlus from '@lucide/svelte/icons/user-plus';
	import Search from '@lucide/svelte/icons/search';
	import Phone from '@lucide/svelte/icons/phone';
	import Mail from '@lucide/svelte/icons/mail';
	import MessageCircle from '@lucide/svelte/icons/message-circle';
	import ArrowUpRight from '@lucide/svelte/icons/arrow-up-right';
	import Pencil from '@lucide/svelte/icons/pencil';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import X from '@lucide/svelte/icons/x';
	import Loader2 from '@lucide/svelte/icons/loader-2';
	import {
		matchesCustomerQuery,
		type CustomerWithStats
	} from '#lib/features/customers/domain/customer.entity';
	import { readUrlParam, syncUrlParams } from '#lib/utils/url-params';

	let { data }: PageProps = $props();

	let searchQuery = $state(readUrlParam('q') ?? '');
	const initialCustomerPage = Number(readUrlParam('page') ?? '1');
	let currentPage = $state(
		Number.isFinite(initialCustomerPage) && initialCustomerPage >= 1
			? Math.floor(initialCustomerPage)
			: 1
	);
	let pageSize = $state(12);
	let filtersInitialized = false;
	let modalOpen = $state(false);
	let editingCustomer = $state<CustomerWithStats | null>(null);
	let formName = $state('');
	let formPhone = $state('');
	let formEmail = $state('');
	let formNotes = $state('');
	let isSaving = $state(false);
	let deletingId = $state<string | null>(null);

	const filteredCustomers = $derived(
		data.customers.filter((c) => matchesCustomerQuery(c, searchQuery))
	);

	$effect(() => {
		void searchQuery;
		if (filtersInitialized) {
			currentPage = 1;
		} else {
			filtersInitialized = true;
		}
	});

	$effect(() => {
		syncUrlParams({
			q: searchQuery.trim() || null,
			page: currentPage > 1 ? String(currentPage) : null
		});
	});

	const paginatedCustomers = $derived(
		filteredCustomers.slice((currentPage - 1) * pageSize, currentPage * pageSize)
	);

	function getWhatsAppDigits(phone: string | null | undefined): string {
		if (!phone) return '';
		return phone.replace(/[^\d]/g, '');
	}

	function openCreateModal() {
		editingCustomer = null;
		formName = '';
		formPhone = '';
		formEmail = '';
		formNotes = '';
		modalOpen = true;
	}

	function openEditModal(customer: CustomerWithStats) {
		editingCustomer = customer;
		formName = customer.name;
		formPhone = customer.phone ?? '';
		formEmail = customer.email ?? '';
		formNotes = customer.notes ?? '';
		modalOpen = true;
	}

	async function handleSave() {
		const name = formName.trim();
		if (!name) {
			toast.error('El nombre del cliente es obligatorio.');
			return;
		}
		isSaving = true;
		try {
			const isEdit = Boolean(editingCustomer);
			const url = isEdit
				? `/api/customers/${editingCustomer!.id}`
				: '/api/customers';
			const method = isEdit ? 'PATCH' : 'POST';
			const res = await fetch(url, {
				method,
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					businessId: data.activeBusiness.id,
					name,
					phone: formPhone.trim(),
					email: formEmail.trim() || null,
					notes: formNotes.trim() || null
				})
			});
			const body = await res.json();
			if (!res.ok) {
				toast.error(body.error || 'No se pudo guardar el cliente.');
				return;
			}
			toast.success(isEdit ? 'Cliente actualizado.' : 'Cliente creado.');
			modalOpen = false;
			await invalidateAll();
		} catch {
			toast.error('Error de conexión al guardar.');
		} finally {
			isSaving = false;
		}
	}

	async function handleDelete(customer: CustomerWithStats) {
		deletingId = customer.id;
		try {
			const res = await fetch(
				`/api/customers/${customer.id}?business=${encodeURIComponent(data.activeBusiness.id)}`,
				{ method: 'DELETE' }
			);
			const body = await res.json();
			if (!res.ok) {
				toast.error(body.error || 'No se pudo eliminar el cliente.');
				return;
			}
			toast.success(`Cliente "${customer.name}" eliminado.`);
			await invalidateAll();
		} catch {
			toast.error('Error de conexión al eliminar.');
		} finally {
			deletingId = null;
		}
	}

	function formatCurrency(val: number): string {
		return `$${new Intl.NumberFormat('es-AR', {
			minimumFractionDigits: 0,
			maximumFractionDigits: 0
		}).format(val)}`;
	}
</script>

<svelte:head>
	<title>Clientes — {data.activeBusiness.name}</title>
</svelte:head>

<AppShell
	user={data.user}
	activeBusiness={data.activeBusiness}
	businesses={data.businesses}
	currentSection="customers"
	title="Clientes"
	description="Gestiona tus clientes frecuentes para asociar ventas, pedidos y futuras funciones de fidelidad."
>
	{#snippet headerActions()}
		<Button onclick={openCreateModal} size="sm" class="h-9 sm:h-8 gap-1.5 text-xs font-semibold">
			<UserPlus class="size-4" />
			<span>Nuevo cliente</span>
		</Button>
	{/snippet}

	<div class="space-y-4">
		<!-- Buscador -->
		<div class="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
			<div class="relative w-full sm:max-w-sm">
				<Search
					class="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 size-4 text-muted-foreground"
				/>
				<Input
					type="search"
					bind:value={searchQuery}
					placeholder="Buscar por nombre, código o teléfono..."
					class="pl-9"
				/>
			</div>
			<span class="text-xs text-muted-foreground">
				{filteredCustomers.length} {filteredCustomers.length === 1 ? 'cliente' : 'clientes'}
			</span>
		</div>

		{#if filteredCustomers.length === 0}
			<div class="rounded-2xl border border-dashed border-border bg-card p-10 text-center">
				<Users class="mx-auto size-10 text-muted-foreground/40" />
				<h3 class="mt-3 text-sm font-semibold text-foreground">
					{searchQuery.trim() ? 'No encontramos clientes con esa búsqueda' : 'Todavía no hay clientes cargados'}
				</h3>
				<p class="mt-1 text-xs text-muted-foreground">
					Creá un cliente con su nombre y teléfono para asociarlo rápido al cargar ventas o pedidos.
				</p>
				{#if !searchQuery.trim()}
					<Button onclick={openCreateModal} class="mt-4 gap-1.5" size="sm">
						<UserPlus class="size-4" />
						<span>Crear primer cliente</span>
					</Button>
				{/if}
			</div>
		{:else}
			<div class="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
				{#each paginatedCustomers as customer (customer.id)}
					{@const waDigits = getWhatsAppDigits(customer.phone)}
					<div
						class="flex flex-col justify-between rounded-2xl border border-border bg-card p-4 shadow-2xs transition-colors hover:border-primary/40"
					>
						<div class="space-y-2">
							<div class="flex items-start justify-between gap-2">
								<div class="min-w-0 flex-1">
									<button
										type="button"
										onclick={() => openEditModal(customer)}
										class="flex items-center gap-2 text-left max-w-full cursor-pointer group"
									>
										<Badge variant="outline" class="font-mono text-[10px] shrink-0">
											{customer.code}
										</Badge>
										<h3 class="truncate text-sm font-bold text-foreground group-hover:text-primary transition-colors">
											{customer.name}
										</h3>
									</button>
									{#if customer.phone}
										<div class="mt-2 flex flex-wrap items-center gap-1.5">
											<a
												href="tel:{customer.phone}"
												class="inline-flex h-8 sm:h-7 items-center gap-1.5 rounded-lg border border-border bg-muted/40 px-2.5 text-xs font-mono text-foreground hover:border-primary/40 hover:text-primary transition-colors"
											>
												<Phone class="size-3.5 text-muted-foreground" />
												<span>{customer.phone}</span>
											</a>
											{#if waDigits.length >= 8}
												<a
													href="https://wa.me/{waDigits}"
													target="_blank"
													rel="noopener noreferrer"
													class="inline-flex h-8 sm:h-7 items-center gap-1 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-2.5 text-xs font-semibold text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/20 transition-colors"
													title="Escribir por WhatsApp"
												>
													<MessageCircle class="size-3.5" />
													<span>WhatsApp</span>
												</a>
											{/if}
										</div>
									{:else}
										<p class="mt-1.5 text-xs text-muted-foreground/70 italic">
											Sin teléfono cargado
										</p>
									{/if}
									{#if customer.email}
										<a
											href="mailto:{customer.email}"
											class="mt-1.5 inline-flex items-center gap-1.5 text-xs text-muted-foreground hover:text-primary transition-colors max-w-full"
										>
											<Mail class="size-3.5 shrink-0" />
											<span class="truncate">{customer.email}</span>
										</a>
									{/if}
								</div>
								<ActionMenu
									size="sm"
									items={[
										{
											label: 'Editar cliente',
											icon: Pencil,
											onclick: () => openEditModal(customer)
										},
										{
											label: deletingId === customer.id ? 'Eliminando...' : 'Eliminar cliente',
											icon: deletingId === customer.id ? Loader2 : Trash2,
											variant: 'destructive',
											holdToConfirm: true,
											disabled: deletingId === customer.id,
											separatorBefore: true,
											onclick: () => handleDelete(customer)
										}
									]}
								/>
							</div>

							{#if customer.notes}
								<p class="rounded-lg bg-muted/40 px-2.5 py-1.5 text-xs text-muted-foreground">
									{customer.notes}
								</p>
							{/if}
						</div>

						<a
							href="/orders?q={encodeURIComponent(customer.name)}"
							class="mt-4 flex items-center justify-between border-t border-border/60 pt-3 text-xs group"
							title="Ver órdenes de {customer.name}"
						>
							<span class="inline-flex items-center gap-1 text-muted-foreground group-hover:text-primary transition-colors">
								<span>{customer.ordersCount} {customer.ordersCount === 1 ? 'orden' : 'órdenes'}</span>
								<ArrowUpRight class="size-3.5 opacity-60 group-hover:opacity-100" />
							</span>
							<span class="font-mono font-semibold text-foreground">
								{formatCurrency(customer.totalSpent)}
							</span>
						</a>
					</div>
				{/each}
			</div>

			<TablePagination
				bind:currentPage
				bind:pageSize
				totalItems={filteredCustomers.length}
				itemLabel="clientes"
			/>
		{/if}
	</div>

	{#if modalOpen}
		<!-- svelte-ignore a11y_click_events_have_key_events -->
		<!-- svelte-ignore a11y_no_static_element_interactions -->
		<div
			class="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-foreground/40 p-0 sm:p-4 backdrop-blur-[1px]"
			role="dialog"
			aria-modal="true"
			tabindex="-1"
			onclick={(e) => {
				if (e.target === e.currentTarget && !isSaving) modalOpen = false;
			}}
		>
			<div
				class="w-full max-w-md max-h-[92dvh] overflow-y-auto rounded-t-2xl sm:rounded-2xl border-t sm:border border-border bg-card p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] sm:pb-5 shadow-2xl space-y-4"
			>
				<div class="flex items-center justify-between">
					<h2 class="text-base font-bold text-foreground">
						{editingCustomer ? `Editar cliente (${editingCustomer.code})` : 'Nuevo cliente'}
					</h2>
					<button
						type="button"
						onclick={() => (modalOpen = false)}
						class="flex size-9 sm:size-8 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground cursor-pointer"
						aria-label="Cerrar"
					>
						<X class="size-4" />
					</button>
				</div>

				<div class="space-y-3">
					<div class="space-y-1">
						<Label for="cust-name" class="text-xs font-semibold">Nombre *</Label>
						<Input
							id="cust-name"
							bind:value={formName}
							placeholder="Ej. María Gómez"
						/>
					</div>
					<div class="space-y-1">
						<Label for="cust-phone" class="text-xs font-semibold">Teléfono de contacto</Label>
						<Input
							id="cust-phone"
							type="tel"
							bind:value={formPhone}
							placeholder="Ej. +54 9 11 4567-8901"
							class="font-mono"
						/>
					</div>
					<div class="space-y-1">
						<Label for="cust-email" class="text-xs font-semibold">Email (opcional)</Label>
						<Input
							id="cust-email"
							type="email"
							bind:value={formEmail}
							placeholder="maria@ejemplo.com"
						/>
					</div>
					<div class="space-y-1">
						<Label for="cust-notes" class="text-xs font-semibold">Notas (opcional)</Label>
						<Input
							id="cust-notes"
							bind:value={formNotes}
							placeholder="Preferencias, dirección habitual, etc."
						/>
					</div>
				</div>

				<div class="flex justify-end gap-2 border-t border-border pt-3">
					<Button
						type="button"
						variant="outline"
						onclick={() => (modalOpen = false)}
					>
						Cancelar
					</Button>
					<Button type="button" disabled={isSaving} onclick={handleSave}>
						{#if isSaving}
							<Loader2 class="mr-1.5 size-4 animate-spin" />
						{/if}
						{editingCustomer ? 'Guardar cambios' : 'Crear cliente'}
					</Button>
				</div>
			</div>
		</div>
	{/if}
</AppShell>
