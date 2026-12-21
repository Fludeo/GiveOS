<script lang="ts">
	import type { BusinessRole, BusinessTeamMember } from '#lib/features/businesses/domain/business.entity';
	import {
		MEMBER_PERMISSION_PRESETS,
		MEMBER_SECTION_OPTIONS,
		type MemberSection
	} from '#lib/features/businesses/domain/permissions';
	import { Button } from '#lib/components/ui/button';
	import { Input } from '#lib/components/ui/input';
	import { Label } from '#lib/components/ui/label';
	import { Badge } from '#lib/components/ui/badge';
	import {
		Card,
		CardContent,
		CardDescription,
		CardHeader,
		CardTitle
	} from '#lib/components/ui/card';
	import { toast } from '#lib/components/ui/toast/toast.svelte';
	import Users from '@lucide/svelte/icons/users';
	import UserPlus from '@lucide/svelte/icons/user-plus';
	import Copy from '@lucide/svelte/icons/copy';
	import KeyRound from '@lucide/svelte/icons/key-round';
	import Pencil from '@lucide/svelte/icons/pencil';
	import Power from '@lucide/svelte/icons/power';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import Eye from '@lucide/svelte/icons/eye';
	import EyeOff from '@lucide/svelte/icons/eye-off';
	import LoaderCircle from '@lucide/svelte/icons/loader-circle';
	import X from '@lucide/svelte/icons/x';

	let {
		businessId,
		businessSlug,
		currentUserId,
		actorRole
	}: {
		businessId: string;
		businessSlug: string | null;
		currentUserId: string;
		actorRole: BusinessRole;
	} = $props();

	let members = $state<BusinessTeamMember[]>([]);
	let loading = $state(true);
	let loadError = $state<string | null>(null);

	// Modal crear
	let showCreateModal = $state(false);
	let createName = $state('');
	let createUsername = $state('');
	let createPassword = $state('');
	let createShowPassword = $state(false);
	let createRole = $state<'admin' | 'member'>('member');
	let createPermissions = $state<MemberSection[]>(['orders', 'customers', 'messages']);
	let creating = $state(false);

	// Modal editar
	let editingMember = $state<BusinessTeamMember | null>(null);
	let editName = $state('');
	let editRole = $state<'admin' | 'member'>('member');
	let editPermissions = $state<MemberSection[]>([]);
	let savingEdit = $state(false);

	// Modal resetear contraseña
	let resettingMember = $state<BusinessTeamMember | null>(null);
	let resetPasswordValue = $state('');
	let resetShowPassword = $state(false);
	let savingReset = $state(false);

	const sectionLabelMap = Object.fromEntries(
		MEMBER_SECTION_OPTIONS.map((opt) => [opt.key, opt.label])
	) as Record<MemberSection, string>;

	const staffLoginUrl = $derived.by(() => {
		if (!businessSlug) return '';
		const origin = typeof window !== 'undefined' ? window.location.origin : '';
		return `${origin}/login?mode=staff&shop=${encodeURIComponent(businessSlug)}`;
	});

	async function loadMembers() {
		if (!businessId) return;
		loading = true;
		loadError = null;
		try {
			const res = await fetch(`/api/team?businessId=${encodeURIComponent(businessId)}`);
			const data = await res.json();
			if (!res.ok) {
				loadError = data?.error || 'No se pudo cargar el equipo.';
			} else {
				members = Array.isArray(data.members) ? data.members : [];
			}
		} catch {
			loadError = 'Error de conexión cargando el equipo.';
		} finally {
			loading = false;
		}
	}

	$effect(() => {
		if (businessId) {
			void loadMembers();
		}
	});

	function copyStaffLink() {
		if (!staffLoginUrl) return;
		navigator.clipboard.writeText(staffLoginUrl);
		toast.success('Enlace copiado', 'Comparte este acceso directo con tus empleados.');
	}

	function togglePermission(list: MemberSection[], key: MemberSection): MemberSection[] {
		return list.includes(key) ? list.filter((p) => p !== key) : [...list, key];
	}

	function openCreateModal() {
		createName = '';
		createUsername = '';
		createPassword = '';
		createShowPassword = false;
		createRole = 'member';
		createPermissions = [...MEMBER_PERMISSION_PRESETS.sales.permissions];
		showCreateModal = true;
	}

	async function handleCreateMember(e: SubmitEvent) {
		e.preventDefault();
		if (creating) return;
		creating = true;
		try {
			const res = await fetch('/api/team', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					businessId,
					name: createName.trim(),
					username: createUsername.trim().toLowerCase(),
					password: createPassword,
					role: createRole,
					permissions: createRole === 'member' ? createPermissions : []
				})
			});
			const data = await res.json();
			if (!res.ok) {
				toast.error('No se pudo crear', data?.error || 'Revisa los datos ingresados.');
				return;
			}
			toast.success('Miembro creado', `La cuenta @${data.member.staffUsername} ya está activa.`);
			showCreateModal = false;
			await loadMembers();
		} catch {
			toast.error('Error de red', 'No se pudo conectar con el servidor.');
		} finally {
			creating = false;
		}
	}

	function openEditModal(member: BusinessTeamMember) {
		editingMember = member;
		editName = member.name;
		editRole = member.role === 'admin' ? 'admin' : 'member';
		editPermissions = [...member.permissions];
	}

	async function handleSaveEdit(e: SubmitEvent) {
		e.preventDefault();
		if (!editingMember || savingEdit) return;
		savingEdit = true;
		try {
			const res = await fetch(`/api/team/${encodeURIComponent(editingMember.userId)}`, {
				method: 'PATCH',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					businessId,
					action: 'update',
					name: editName.trim(),
					role: editRole,
					permissions: editRole === 'member' ? editPermissions : []
				})
			});
			const data = await res.json();
			if (!res.ok) {
				toast.error('No se pudo guardar', data?.error || 'Error actualizando miembro.');
				return;
			}
			toast.success('Permisos actualizados', `Se actualizó el acceso de ${editName.trim()}.`);
			editingMember = null;
			await loadMembers();
		} catch {
			toast.error('Error de red', 'No se pudo actualizar el miembro.');
		} finally {
			savingEdit = false;
		}
	}

	async function handleToggleActive(member: BusinessTeamMember) {
		const nextActive = !member.isActive;
		try {
			const res = await fetch(`/api/team/${encodeURIComponent(member.userId)}`, {
				method: 'PATCH',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					businessId,
					action: 'update',
					isActive: nextActive
				})
			});
			const data = await res.json();
			if (!res.ok) {
				toast.error('No se pudo cambiar el estado', data?.error || 'Error.');
				return;
			}
			toast.success(
				nextActive ? 'Cuenta activada' : 'Cuenta desactivada',
				nextActive
					? `${member.name} ya puede iniciar sesión nuevamente.`
					: `Se cerró la sesión de ${member.name}.`
			);
			await loadMembers();
		} catch {
			toast.error('Error de red', 'No se pudo cambiar el estado.');
		}
	}

	function openResetModal(member: BusinessTeamMember) {
		resettingMember = member;
		resetPasswordValue = '';
		resetShowPassword = false;
	}

	async function handleResetPassword(e: SubmitEvent) {
		e.preventDefault();
		if (!resettingMember || savingReset) return;
		savingReset = true;
		try {
			const res = await fetch(`/api/team/${encodeURIComponent(resettingMember.userId)}`, {
				method: 'PATCH',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					businessId,
					action: 'reset_password',
					newPassword: resetPasswordValue
				})
			});
			const data = await res.json();
			if (!res.ok) {
				toast.error('No se pudo cambiar', data?.error || 'Error cambiando contraseña.');
				return;
			}
			toast.success('Contraseña actualizada', 'Se cerraron las sesiones activas de esta cuenta.');
			resettingMember = null;
		} catch {
			toast.error('Error de red', 'No se pudo cambiar la contraseña.');
		} finally {
			savingReset = false;
		}
	}

	async function handleDeleteMember(member: BusinessTeamMember) {
		const label = member.staffUsername ? `@${member.staffUsername}` : member.name;
		if (!confirm(`¿Eliminar a ${label} del equipo? Esta acción no se puede deshacer.`)) {
			return;
		}
		try {
			const res = await fetch(`/api/team/${encodeURIComponent(member.userId)}`, {
				method: 'DELETE',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ businessId })
			});
			const data = await res.json();
			if (!res.ok) {
				toast.error('No se pudo eliminar', data?.error || 'Error eliminando miembro.');
				return;
			}
			toast.success('Miembro eliminado', `${label} fue removido del negocio.`);
			await loadMembers();
		} catch {
			toast.error('Error de red', 'No se pudo eliminar el miembro.');
		}
	}

	function canModifyTarget(member: BusinessTeamMember): boolean {
		if (member.userId === currentUserId) return false;
		if (member.role === 'owner') return false;
		if (actorRole === 'admin' && member.role === 'admin') return false;
		return actorRole === 'owner' || actorRole === 'admin';
	}
</script>

<div class="space-y-5">
	<!-- Acceso rápido para empleados -->
	<Card class="border-border shadow-xs">
		<CardHeader class="pb-3">
			<div class="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
				<div>
					<CardTitle class="flex items-center gap-2 text-base">
						<Users class="size-4.5 text-primary" />
						<span>Equipo y Permisos</span>
					</CardTitle>
					<CardDescription>
						Crea cuentas operativas con usuario y contraseña sin usar emails personales.
					</CardDescription>
				</div>

				<Button
					type="button"
					size="sm"
					onclick={openCreateModal}
					disabled={!businessSlug}
					class="gap-1.5 cursor-pointer"
				>
					<UserPlus class="size-4" />
					<span>Nuevo miembro</span>
				</Button>
			</div>
		</CardHeader>
		<CardContent class="space-y-3">
			{#if !businessSlug}
				<div class="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3.5 text-xs text-amber-700 dark:text-amber-300">
					Para crear cuentas de empleados, primero configura el <strong>Enlace de tu tienda</strong> en la pestaña <strong>General</strong>.
				</div>
			{:else}
				<div class="flex flex-col gap-2 rounded-xl border border-border bg-muted/30 p-3.5 sm:flex-row sm:items-center sm:justify-between">
					<div class="min-w-0 space-y-0.5">
						<p class="text-xs font-semibold text-foreground">
							Acceso para empleados · Código de tienda: <span class="font-mono text-primary">{businessSlug}</span>
						</p>
						<p class="truncate text-[11px] text-muted-foreground">{staffLoginUrl}</p>
					</div>
					<Button
						type="button"
						variant="outline"
						size="sm"
						onclick={copyStaffLink}
						class="gap-1.5 shrink-0 cursor-pointer"
					>
						<Copy class="size-3.5" />
						<span>Copiar enlace</span>
					</Button>
				</div>
			{/if}
		</CardContent>
	</Card>

	<!-- Lista de miembros -->
	<Card class="border-border shadow-xs">
		<CardHeader class="pb-3">
			<CardTitle class="text-base">Miembros del negocio</CardTitle>
		</CardHeader>
		<CardContent>
			{#if loading}
				<div class="flex items-center justify-center py-8 text-xs text-muted-foreground gap-2">
					<LoaderCircle class="size-4 animate-spin" />
					<span>Cargando equipo...</span>
				</div>
			{:else if loadError}
				<p class="py-4 text-xs text-destructive">{loadError}</p>
			{:else if members.length === 0}
				<p class="py-4 text-xs text-muted-foreground">No hay miembros registrados.</p>
			{:else}
				<div class="divide-y divide-border/70">
					{#each members as member (member.userId)}
						{@const editable = canModifyTarget(member)}
						<div class="flex flex-col gap-3 py-3.5 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between">
							<div class="min-w-0 space-y-1.5">
								<div class="flex flex-wrap items-center gap-2">
									<span class="text-sm font-semibold text-foreground">{member.name}</span>
									{#if member.role === 'owner'}
										<Badge variant="default" class="text-[10px]">Dueño</Badge>
									{:else if member.role === 'admin'}
										<Badge variant="secondary" class="text-[10px]">Encargado</Badge>
									{:else}
										<Badge variant="outline" class="text-[10px]">Operador</Badge>
									{/if}
									{#if !member.isActive}
										<Badge variant="destructive" class="text-[10px]">Desactivado</Badge>
									{/if}
								</div>

								<p class="text-xs text-muted-foreground">
									{#if member.isStaffAccount && member.staffUsername}
										Usuario: <span class="font-mono font-medium text-foreground">@{member.staffUsername}</span>
									{:else}
										{member.email}
									{/if}
								</p>

								{#if member.role === 'member'}
									<div class="flex flex-wrap gap-1 pt-0.5">
										{#if member.permissions.length === 0}
											<span class="text-[11px] italic text-amber-600 dark:text-amber-400">
												Sin secciones habilitadas
											</span>
										{:else}
											{#each member.permissions as perm (perm)}
												<span class="rounded-md border border-border bg-muted/40 px-2 py-0.5 text-[10px] font-medium text-foreground">
													{sectionLabelMap[perm] ?? perm}
												</span>
											{/each}
										{/if}
									</div>
								{:else}
									<p class="text-[11px] text-muted-foreground">
										{member.role === 'owner'
											? 'Acceso completo al negocio, equipo y facturación.'
											: 'Acceso completo operativo e integraciones.'}
									</p>
								{/if}
							</div>

							{#if editable}
								<div class="flex flex-wrap items-center gap-1.5 shrink-0">
									<Button
										type="button"
										variant="outline"
										size="sm"
										onclick={() => openEditModal(member)}
										class="h-8 gap-1 text-xs cursor-pointer"
									>
										<Pencil class="size-3.5" />
										<span>Permisos</span>
									</Button>
									{#if member.isStaffAccount}
										<Button
											type="button"
											variant="outline"
											size="sm"
											onclick={() => openResetModal(member)}
											class="h-8 gap-1 text-xs cursor-pointer"
											title="Cambiar contraseña"
										>
											<KeyRound class="size-3.5" />
											<span>Clave</span>
										</Button>
									{/if}
									<Button
										type="button"
										variant="outline"
										size="icon"
										onclick={() => handleToggleActive(member)}
										class="size-8 cursor-pointer {member.isActive
											? 'text-muted-foreground hover:text-amber-600'
											: 'text-emerald-600'}"
										title={member.isActive ? 'Desactivar acceso' : 'Reactivar acceso'}
									>
										<Power class="size-3.5" />
									</Button>
									<Button
										type="button"
										variant="ghost"
										size="icon"
										onclick={() => handleDeleteMember(member)}
										class="size-8 text-muted-foreground hover:text-destructive cursor-pointer"
										title="Eliminar miembro"
									>
										<Trash2 class="size-3.5" />
									</Button>
								</div>
							{/if}
						</div>
					{/each}
				</div>
			{/if}
		</CardContent>
	</Card>
</div>

<!-- Modal Crear Miembro -->
{#if showCreateModal}
	<div
		class="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-foreground/40 p-0 sm:p-4 backdrop-blur-[1px]"
		role="dialog"
		aria-modal="true"
	>
		<div class="w-full max-w-lg max-h-[92vh] flex flex-col overflow-hidden rounded-t-2xl sm:rounded-2xl border border-border bg-card shadow-xl">
			<div class="flex items-center justify-between border-b border-border px-5 py-4">
				<h3 class="text-base font-bold text-foreground">Crear cuenta de equipo</h3>
				<Button
					type="button"
					variant="ghost"
					size="icon"
					class="size-8"
					onclick={() => (showCreateModal = false)}
				>
					<X class="size-4" />
				</Button>
			</div>

			<form onsubmit={handleCreateMember} class="flex-1 overflow-y-auto p-5 space-y-4">
				<div class="grid gap-3 sm:grid-cols-2">
					<div class="space-y-1.5">
						<Label for="staff-create-name">Nombre</Label>
						<Input
							id="staff-create-name"
							bind:value={createName}
							placeholder="ej: Caja Tarde"
							required
						/>
					</div>
					<div class="space-y-1.5">
						<Label for="staff-create-username">Usuario</Label>
						<Input
							id="staff-create-username"
							bind:value={createUsername}
							placeholder="ej: caja"
							autocapitalize="none"
							spellcheck="false"
							required
						/>
					</div>
				</div>

				<div class="space-y-1.5">
					<Label for="staff-create-password">Contraseña (mín. 6 caracteres)</Label>
					<div class="relative">
						<Input
							id="staff-create-password"
							type={createShowPassword ? 'text' : 'password'}
							bind:value={createPassword}
							placeholder="Contraseña inicial"
							class="pr-10"
							required
						/>
						<button
							type="button"
							onclick={() => (createShowPassword = !createShowPassword)}
							class="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground cursor-pointer"
							tabindex={-1}
						>
							{#if createShowPassword}
								<EyeOff class="size-4" />
							{:else}
								<Eye class="size-4" />
							{/if}
						</button>
					</div>
				</div>

				{#if actorRole === 'owner'}
					<div class="space-y-1.5">
						<Label>Rol</Label>
						<div class="grid grid-cols-2 gap-2">
							<button
								type="button"
								onclick={() => (createRole = 'member')}
								class="rounded-xl border p-3 text-left transition-colors cursor-pointer {createRole ===
								'member'
									? 'border-primary bg-primary/5'
									: 'border-border hover:bg-muted/40'}"
							>
								<p class="text-xs font-semibold text-foreground">Operador</p>
								<p class="text-[11px] text-muted-foreground">Eliges qué secciones ve</p>
							</button>
							<button
								type="button"
								onclick={() => (createRole = 'admin')}
								class="rounded-xl border p-3 text-left transition-colors cursor-pointer {createRole ===
								'admin'
									? 'border-primary bg-primary/5'
									: 'border-border hover:bg-muted/40'}"
							>
								<p class="text-xs font-semibold text-foreground">Encargado</p>
								<p class="text-[11px] text-muted-foreground">Acceso operativo completo</p>
							</button>
						</div>
					</div>
				{/if}

				{#if createRole === 'member'}
					<div class="space-y-2.5">
						<div class="flex flex-wrap items-center justify-between gap-2">
							<Label>Secciones habilitadas</Label>
							<div class="flex flex-wrap gap-1">
								{#each Object.entries(MEMBER_PERMISSION_PRESETS) as [presetKey, preset] (presetKey)}
									<button
										type="button"
										onclick={() => (createPermissions = [...preset.permissions])}
										class="rounded-lg border border-border bg-muted/40 px-2 py-1 text-[10px] font-medium text-foreground hover:bg-muted cursor-pointer"
									>
										{preset.label}
									</button>
								{/each}
							</div>
						</div>

						<div class="grid gap-2 sm:grid-cols-2">
							{#each MEMBER_SECTION_OPTIONS as opt (opt.key)}
								{@const checked = createPermissions.includes(opt.key)}
								<label
									class="flex items-start gap-2.5 rounded-xl border p-2.5 cursor-pointer transition-colors {checked
										? 'border-primary/60 bg-primary/5'
										: 'border-border hover:bg-muted/30'}"
								>
									<input
										type="checkbox"
										checked={checked}
										onchange={() =>
											(createPermissions = togglePermission(createPermissions, opt.key))}
										class="mt-0.5 rounded border-border text-primary"
									/>
									<div class="min-w-0">
										<p class="text-xs font-semibold text-foreground">{opt.label}</p>
										<p class="text-[11px] text-muted-foreground">{opt.description}</p>
									</div>
								</label>
							{/each}
						</div>
					</div>
				{/if}

				<div class="flex justify-end gap-2 border-t border-border pt-4">
					<Button
						type="button"
						variant="outline"
						onclick={() => (showCreateModal = false)}
						disabled={creating}
					>
						Cancelar
					</Button>
					<Button type="submit" disabled={creating} class="gap-1.5 cursor-pointer">
						{#if creating}
							<LoaderCircle class="size-4 animate-spin" />
							<span>Creando...</span>
						{:else}
							<span>Crear miembro</span>
						{/if}
					</Button>
				</div>
			</form>
		</div>
	</div>
{/if}

<!-- Modal Editar Permisos -->
{#if editingMember}
	<div
		class="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-foreground/40 p-0 sm:p-4 backdrop-blur-[1px]"
		role="dialog"
		aria-modal="true"
	>
		<div class="w-full max-w-lg max-h-[92vh] flex flex-col overflow-hidden rounded-t-2xl sm:rounded-2xl border border-border bg-card shadow-xl">
			<div class="flex items-center justify-between border-b border-border px-5 py-4">
				<h3 class="text-base font-bold text-foreground">Editar permisos · {editingMember.name}</h3>
				<Button
					type="button"
					variant="ghost"
					size="icon"
					class="size-8"
					onclick={() => (editingMember = null)}
				>
					<X class="size-4" />
				</Button>
			</div>

			<form onsubmit={handleSaveEdit} class="flex-1 overflow-y-auto p-5 space-y-4">
				<div class="space-y-1.5">
					<Label for="staff-edit-name">Nombre</Label>
					<Input id="staff-edit-name" bind:value={editName} required />
				</div>

				{#if actorRole === 'owner'}
					<div class="space-y-1.5">
						<Label>Rol</Label>
						<div class="grid grid-cols-2 gap-2">
							<button
								type="button"
								onclick={() => (editRole = 'member')}
								class="rounded-xl border p-3 text-left transition-colors cursor-pointer {editRole ===
								'member'
									? 'border-primary bg-primary/5'
									: 'border-border hover:bg-muted/40'}"
							>
								<p class="text-xs font-semibold text-foreground">Operador</p>
								<p class="text-[11px] text-muted-foreground">Secciones personalizadas</p>
							</button>
							<button
								type="button"
								onclick={() => (editRole = 'admin')}
								class="rounded-xl border p-3 text-left transition-colors cursor-pointer {editRole ===
								'admin'
									? 'border-primary bg-primary/5'
									: 'border-border hover:bg-muted/40'}"
							>
								<p class="text-xs font-semibold text-foreground">Encargado</p>
								<p class="text-[11px] text-muted-foreground">Acceso operativo completo</p>
							</button>
						</div>
					</div>
				{/if}

				{#if editRole === 'member'}
					<div class="space-y-2.5">
						<Label>Secciones habilitadas</Label>
						<div class="grid gap-2 sm:grid-cols-2">
							{#each MEMBER_SECTION_OPTIONS as opt (opt.key)}
								{@const checked = editPermissions.includes(opt.key)}
								<label
									class="flex items-start gap-2.5 rounded-xl border p-2.5 cursor-pointer transition-colors {checked
										? 'border-primary/60 bg-primary/5'
										: 'border-border hover:bg-muted/30'}"
								>
									<input
										type="checkbox"
										checked={checked}
										onchange={() =>
											(editPermissions = togglePermission(editPermissions, opt.key))}
										class="mt-0.5 rounded border-border text-primary"
									/>
									<div class="min-w-0">
										<p class="text-xs font-semibold text-foreground">{opt.label}</p>
										<p class="text-[11px] text-muted-foreground">{opt.description}</p>
									</div>
								</label>
							{/each}
						</div>
					</div>
				{/if}

				<div class="flex justify-end gap-2 border-t border-border pt-4">
					<Button
						type="button"
						variant="outline"
						onclick={() => (editingMember = null)}
						disabled={savingEdit}
					>
						Cancelar
					</Button>
					<Button type="submit" disabled={savingEdit} class="gap-1.5 cursor-pointer">
						{#if savingEdit}
							<LoaderCircle class="size-4 animate-spin" />
							<span>Guardando...</span>
						{:else}
							<span>Guardar cambios</span>
						{/if}
					</Button>
				</div>
			</form>
		</div>
	</div>
{/if}

<!-- Modal Resetear Contraseña -->
{#if resettingMember}
	<div
		class="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-foreground/40 p-0 sm:p-4 backdrop-blur-[1px]"
		role="dialog"
		aria-modal="true"
	>
		<div class="w-full max-w-sm overflow-hidden rounded-t-2xl sm:rounded-2xl border border-border bg-card shadow-xl">
			<div class="flex items-center justify-between border-b border-border px-5 py-4">
				<h3 class="text-base font-bold text-foreground">
					Cambiar clave · @{resettingMember.staffUsername}
				</h3>
				<Button
					type="button"
					variant="ghost"
					size="icon"
					class="size-8"
					onclick={() => (resettingMember = null)}
				>
					<X class="size-4" />
				</Button>
			</div>

			<form onsubmit={handleResetPassword} class="p-5 space-y-4">
				<div class="space-y-1.5">
					<Label for="staff-reset-password">Nueva contraseña (mín. 6 caracteres)</Label>
					<div class="relative">
						<Input
							id="staff-reset-password"
							type={resetShowPassword ? 'text' : 'password'}
							bind:value={resetPasswordValue}
							placeholder="Nueva contraseña"
							class="pr-10"
							required
						/>
						<button
							type="button"
							onclick={() => (resetShowPassword = !resetShowPassword)}
							class="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground cursor-pointer"
							tabindex={-1}
						>
							{#if resetShowPassword}
								<EyeOff class="size-4" />
							{:else}
								<Eye class="size-4" />
							{/if}
						</button>
					</div>
				</div>

				<div class="flex justify-end gap-2">
					<Button
						type="button"
						variant="outline"
						onclick={() => (resettingMember = null)}
						disabled={savingReset}
					>
						Cancelar
					</Button>
					<Button type="submit" disabled={savingReset} class="gap-1.5 cursor-pointer">
						{#if savingReset}
							<LoaderCircle class="size-4 animate-spin" />
							<span>Actualizando...</span>
						{:else}
							<span>Actualizar clave</span>
						{/if}
					</Button>
				</div>
			</form>
		</div>
	</div>
{/if}
