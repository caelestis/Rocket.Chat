import { act, renderHook } from '@testing-library/react';

import { usePageSelection } from './usePageSelection';

describe('usePageSelection', () => {
	it('does not restore a previous selection after navigating back', () => {
		const page = { queryKey: ['rooms'], current: 0, itemsPerPage: 25, total: 26, setCurrent: jest.fn() };
		const { result, rerender } = renderHook(usePageSelection, { initialProps: page });
		act(() => result.current.toggle('first'));
		expect(result.current.selectedIds.has('first')).toBe(true);
		rerender({ ...page, current: 25 });
		rerender(page);
		expect(result.current.selectedIds.size).toBe(0);
	});

	it.each([
		[25, 0],
		[26, 25],
		[0, 0],
		[50, 25],
	])('moves to a valid page when the list shrinks to %d rooms', (total, offset) => {
		const setCurrent = jest.fn();
		renderHook(() => usePageSelection({ queryKey: ['rooms'], current: 50, itemsPerPage: 25, total, setCurrent }));
		expect(setCurrent).toHaveBeenCalledWith(offset);
	});
});
