import { create } from 'zustand';

type BulkSelectionState = {
	/** True while selection mode was entered for bulk forward or delete, not for export. */
	active: boolean;
	start: () => void;
	stop: () => void;
};

/** Upstream's selection mode serves export; this flag tells the bar which set of buttons to show. */
export const useBulkSelection = create<BulkSelectionState>((set) => ({
	active: false,
	start: () => set({ active: true }),
	stop: () => set({ active: false }),
}));
