import { useStableCallback } from '@rocket.chat/fuselage-hooks';
import { hashKey } from '@tanstack/react-query';
import { useState } from 'react';

const NONE: ReadonlySet<string> = new Set();

/**
 * The ids ticked on one page of a list. The selection empties itself as soon as `pageKey` changes,
 * so an action never reaches a row that is no longer on screen.
 */
export const usePageSelection = (pageKey: readonly unknown[]) => {
	const pageHash = hashKey(pageKey);
	const [selection, setSelection] = useState({ ids: NONE, pageHash });

	const selectedIds = selection.pageHash === pageHash ? selection.ids : NONE;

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
