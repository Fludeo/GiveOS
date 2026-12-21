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
	import Shield from '@lucide/svelte/icons/shield';
	import ArrowLeft from '@lucide/svelte/icons/arrow-left';
	import Building2 from '@lucide/svelte/icons/building-2';
	import Users from '@lucide/svelte/icons/users';
	import UserCheck from '@lucide/svelte/icons/user-check';
	import CreditCard from '@lucide/svelte/icons/credit-card';
	import Globe from '@lucide/svelte/icons/globe';
	import Layers from '@lucide/svelte/icons/layers';
	import Webhook from '@lucide/svelte/icons/webhook';

	let { data }: PageProps = $props();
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
		<!-- Métricas de plataforma -->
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

		<!-- Módulos preparados para Billing -->
		<div class="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
			<Card class="border-dashed">
				<CardHeader>
					<CardTitle class="flex items-center gap-2 text-sm">
						<Layers class="size-4 text-muted-foreground" />
						<span>Planes y Features</span>
					</CardTitle>
					<CardDescription class="text-xs">
						Definición global de planes, límites y packs de créditos IA (próxima etapa).
					</CardDescription>
				</CardHeader>
			</Card>
			<Card class="border-dashed">
				<CardHeader>
					<CardTitle class="flex items-center gap-2 text-sm">
						<Globe class="size-4 text-muted-foreground" />
						<span>Precios por País</span>
					</CardTitle>
					<CardDescription class="text-xs">
						Listas versionadas (ARS / USD) y campañas de ajuste de precios (próxima etapa).
					</CardDescription>
				</CardHeader>
			</Card>
			<Card class="border-dashed">
				<CardHeader>
					<CardTitle class="flex items-center gap-2 text-sm">
						<CreditCard class="size-4 text-muted-foreground" />
						<span>Cuentas y Suscripciones</span>
					</CardTitle>
					<CardDescription class="text-xs">
						Cortesías, overrides de límites y saldo de créditos (próxima etapa).
					</CardDescription>
				</CardHeader>
			</Card>
			<Card class="border-dashed">
				<CardHeader>
					<CardTitle class="flex items-center gap-2 text-sm">
						<Webhook class="size-4 text-muted-foreground" />
						<span>Pagos y Webhooks</span>
					</CardTitle>
					<CardDescription class="text-xs">
						Auditoría de cobros y eventos de Mercado Pago / pasarelas (próxima etapa).
					</CardDescription>
				</CardHeader>
			</Card>
		</div>

		<!-- Últimos negocios -->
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
	</main>
</div>
