<script lang="ts">
	import type { PageProps } from './$types';
	import { Button } from '#lib/components/ui/button';
	import { Badge } from '#lib/components/ui/badge';
	import {
		Card,
		CardContent,
		CardDescription,
		CardHeader,
		CardTitle
	} from '#lib/components/ui/card';
	import AdminPlansPanel from '#lib/features/subscriptions/ui/admin-plans-panel.svelte';
	import AdminPricesPanel from '#lib/features/subscriptions/ui/admin-prices-panel.svelte';
	import AdminAccountsPanel from '#lib/features/subscriptions/ui/admin-accounts-panel.svelte';
	import AdminPaymentsPanel from '#lib/features/subscriptions/ui/admin-payments-panel.svelte';
	import Shield from '@lucide/svelte/icons/shield';
	import ArrowLeft from '@lucide/svelte/icons/arrow-left';
	import Building2 from '@lucide/svelte/icons/building-2';
	import Users from '@lucide/svelte/icons/users';
	import UserCheck from '@lucide/svelte/icons/user-check';

	let { data }: PageProps = $props();

	type AdminTab = 'overview' | 'plans' | 'prices' | 'accounts' | 'payments';
	let activeTab = $state<AdminTab>('overview');
</script>

<svelte:head>
	<title>SuperAdmin — GiveOS</title>
</svelte:head>

<div class="min-h-screen bg-muted/20">
	<header class="border-b border-border bg-background">
		<div class="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-4 sm:px-6">
			<div class="flex items-center gap-3">
				<div class="flex size-10 items-center justify-center rounded-xl bg-primary/10 text-primary">
					<Shield class="size-5" />
				</div>
				<div>
					<div class="flex items-center gap-2">
						<h1 class="text-lg font-bold tracking-tight text-foreground">GiveOS SuperAdmin</h1>
						<Badge variant="secondary" class="text-[10px]">Plataforma</Badge>
					</div>
					<p class="text-xs text-muted-foreground">{data.adminUser.email}</p>
				</div>
			</div>

			<Button href="/dashboard" variant="outline" size="sm" class="gap-1.5">
				<ArrowLeft class="size-4" />
				<span>Volver a GiveOS</span>
			</Button>
		</div>
	</header>

	<main class="mx-auto max-w-6xl space-y-6 px-4 py-6 sm:px-6">
		<div class="flex flex-wrap gap-1.5 rounded-2xl border border-border bg-card p-1.5 shadow-xs">
			{#each [
				{ id: 'overview', label: 'Resumen' },
				{ id: 'plans', label: 'Planes y Packs' },
				{ id: 'prices', label: 'Precios por País' },
				{ id: 'accounts', label: `Cuentas (${data.accounts.length})` },
				{ id: 'payments', label: 'Pagos y Auditoría' }
			] as tab (tab.id)}
				<button
					type="button"
					onclick={() => (activeTab = tab.id as AdminTab)}
					class="rounded-xl px-3.5 py-2 text-xs font-medium transition-colors cursor-pointer {activeTab ===
					tab.id
						? 'bg-primary text-primary-foreground shadow-xs font-semibold'
						: 'text-muted-foreground hover:text-foreground'}"
				>
					{tab.label}
				</button>
			{/each}
		</div>

		{#if activeTab === 'overview'}
			<div class="grid gap-4 sm:grid-cols-3">
				<Card>
					<CardHeader class="pb-2">
						<CardDescription class="flex items-center gap-2 text-xs">
							<Building2 class="size-4 text-primary" />
							<span>Negocios creados</span>
						</CardDescription>
						<CardTitle class="text-2xl tabular-nums">{data.overview.totalBusinesses}</CardTitle>
					</CardHeader>
				</Card>
				<Card>
					<CardHeader class="pb-2">
						<CardDescription class="flex items-center gap-2 text-xs">
							<Users class="size-4 text-primary" />
							<span>Usuarios dueños / email</span>
						</CardDescription>
						<CardTitle class="text-2xl tabular-nums">{data.overview.totalRegularUsers}</CardTitle>
					</CardHeader>
				</Card>
				<Card>
					<CardHeader class="pb-2">
						<CardDescription class="flex items-center gap-2 text-xs">
							<UserCheck class="size-4 text-primary" />
							<span>Cuentas operativas (staff)</span>
						</CardDescription>
						<CardTitle class="text-2xl tabular-nums">{data.overview.totalStaffAccounts}</CardTitle>
					</CardHeader>
				</Card>
			</div>

			<Card>
				<CardHeader>
					<CardTitle class="text-base">Últimos negocios registrados</CardTitle>
				</CardHeader>
				<CardContent>
					{#if data.overview.recentBusinesses.length === 0}
						<p class="text-xs text-muted-foreground">Todavía no hay negocios registrados.</p>
					{:else}
						<div class="divide-y divide-border/70">
							{#each data.overview.recentBusinesses as biz (biz.id)}
								<div class="flex items-center justify-between gap-4 py-2.5 text-xs first:pt-0 last:pb-0">
									<div class="min-w-0">
										<p class="truncate font-semibold text-foreground">{biz.name}</p>
										<p class="text-muted-foreground font-mono">
											{biz.slug ? `/${biz.slug}` : 'sin slug'}
										</p>
									</div>
									<span class="shrink-0 text-muted-foreground tabular-nums">
										{new Date(biz.createdAt).toLocaleDateString('es-AR')}
									</span>
								</div>
							{/each}
						</div>
					{/if}
				</CardContent>
			</Card>
		{:else if activeTab === 'plans'}
			<AdminPlansPanel catalog={data.catalog} />
		{:else if activeTab === 'prices'}
			<AdminPricesPanel catalog={data.catalog} />
		{:else if activeTab === 'accounts'}
			<AdminAccountsPanel accounts={data.accounts} catalog={data.catalog} />
		{:else if activeTab === 'payments'}
			<AdminPaymentsPanel payments={data.payments} auditLogs={data.auditLogs} />
		{/if}
	</main>
</div>
