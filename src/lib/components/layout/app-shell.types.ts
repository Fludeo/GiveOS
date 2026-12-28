import type { Component } from 'svelte';

export type AppShellSection =
	| 'dashboard'
	| 'orders'
	| 'products'
	| 'customers'
	| 'recipes'
	| 'inventory'
	| 'planning'
	| 'production'
	| 'assistant'
	| 'ai'
	| 'settings'
	| 'integrations'
	| 'messages';

export interface SidebarSubItem {
	label: string;
	href: string;
	icon: Component<any>;
	active: boolean;
}

export interface SidebarNavItem {
	id: string;
	group: 'operations' | 'management' | 'automation';
	label: string;
	mobileLabel: string;
	href: string;
	icon: Component<any>;
	isActive?: boolean;
	subItems?: SidebarSubItem[];
}

export interface MobileMoreItem {
	id: string;
	label: string;
	mobileLabel: string;
	href: string;
	icon: Component<any>;
}
