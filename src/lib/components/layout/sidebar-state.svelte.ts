class SidebarState {
	collapsed = $state(false);
	private initialized = false;

	init() {
		if (this.initialized || typeof window === 'undefined') return;
		this.initialized = true;
		const saved = localStorage.getItem('giveos_sidebar_collapsed');
		if (saved !== null) {
			this.collapsed = saved === 'true';
		} else if (window.innerWidth < 1280) {
			this.collapsed = true;
		}
	}

	toggle() {
		this.collapsed = !this.collapsed;
		if (typeof window !== 'undefined') {
			localStorage.setItem('giveos_sidebar_collapsed', String(this.collapsed));
		}
	}
}

export const sidebarState = new SidebarState();
