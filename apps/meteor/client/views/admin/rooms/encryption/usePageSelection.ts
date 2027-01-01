import { useStableCallback } from '@rocket.chat/fuselage-hooks';
import { hashKey } from '@tanstack/react-query';
import { useEffect, useState } from 'react';

const NONE: ReadonlySet<string> = new Set();

type Page = {
	queryKey: readonly unknown[];
	current: number;
	itemsPerPage: number;
	setCurrent: (offset: number) => void;
	total?: number;
};

/**
 * The ids ticked on one page of a list. The selection empties itself as soon as the page changes,
 * so an action never reaches a row that is no longer on screen.
 */
export const usePageSelection = ({ queryKey, current, itemsPerPage, setCurrent, total }: Page) => {
	const pageHash = hashKey([queryKey, current, itemsPerPage]);
	const [selection, setSelection] = useState({ ids: NONE, pageHash });

	if (selection.pageHash !== pageHash) {
		setSelection({ ids: NONE, pageHash });
	}
	const selectedIds = selection.pageHash === pageHash ? selection.ids : NONE;

	// An enablement can remove the last room on this page while earlier pages still have results.
	useEffect(() => {
		if (total !== undefined && current > 0 && current >= total) {
			setCurrent(Math.floor(Math.max(total - 1, 0) / itemsPerPage) * itemsPerPage);
		}
	}, [current, total, itemsPerPage, setCurrent]);

	const toggle = useStableCallback((id: string) => {
		const ids = new Set(selectedIds);
		if (!ids.delete(id)) {
			ids.add(id);
		}
		setSelection({ ids, pageHash });
	});

	const replace = useStableCallback((ids: Iterable<string>) => setSelection({ ids: new Set(ids), pageHash }));

	const clear = useStableCallback(() => setSelection({ ids: NONE, pageHash }));

	return { selectedIds, toggle, replace, clear };
};
