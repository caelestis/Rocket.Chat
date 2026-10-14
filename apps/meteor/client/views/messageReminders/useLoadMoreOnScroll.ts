import { useCallback } from 'react';

const THRESHOLD_PX = 200;

/** Asks for the next page when the scroll container nears its bottom, or right away when it is not even full. */
export const useLoadMoreOnScroll = (onLoadMore: () => void, enabled: boolean) =>
	useCallback(
		(node: HTMLElement | null) => {
			if (!node || !enabled) {
				return;
			}
			const check = () => {
				if (node.scrollTop + node.clientHeight >= node.scrollHeight - THRESHOLD_PX) {
					onLoadMore();
				}
			};
			node.addEventListener('scroll', check, { passive: true });
			const initial = requestAnimationFrame(check);
			return () => {
				cancelAnimationFrame(initial);
				node.removeEventListener('scroll', check);
			};
		},
		[onLoadMore, enabled],
	);
