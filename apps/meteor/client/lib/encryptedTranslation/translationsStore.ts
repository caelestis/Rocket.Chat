import type { IMessage, IRoom } from '@rocket.chat/core-typings';
import { create } from 'zustand';

type TranslationRequest = {
	/** The text that was sent; an edited message no longer matches it. */
	source: string;
	/** Asked for by the room's automatic translation rather than by the reader. */
	auto: boolean;
};

export type EncryptedTranslation = TranslationRequest &
	(
		| { status: 'pending' }
		| {
				status: 'done';
				language: string;
				text: string;
				/** The provider gave the text back as it was: it is already in the reader's language. */
				unchanged: boolean;
		  }
		| { status: 'error'; error: string }
	);

const AUTO_ROOMS_KEY = 'rc-e2ee-autotranslate-rooms';

const readAutoRooms = (): Record<IRoom['_id'], true> => {
	try {
		const stored: unknown = JSON.parse(localStorage.getItem(AUTO_ROOMS_KEY) ?? '[]');
		if (!Array.isArray(stored)) {
			return {};
		}
		return Object.fromEntries(stored.filter((rid): rid is string => typeof rid === 'string').map((rid) => [rid, true]));
	} catch {
		return {};
	}
};

const writeAutoRooms = (rooms: Record<IRoom['_id'], true>): void => {
	try {
		localStorage.setItem(AUTO_ROOMS_KEY, JSON.stringify(Object.keys(rooms)));
	} catch {
		// The choice then lasts for this tab only.
	}
};

type EncryptedTranslationsState = {
	byMessage: Record<IMessage['_id'], EncryptedTranslation>;
	/** Encrypted rooms whose incoming messages this browser translates without being asked. */
	autoRooms: Record<IRoom['_id'], true>;
	set: (mid: IMessage['_id'], translation: EncryptedTranslation) => void;
	clear: (mid: IMessage['_id']) => void;
	setAuto: (rid: IRoom['_id'], enabled: boolean) => void;
};

/**
 * Translations of encrypted messages this browser has asked for. The text lives in memory
 * only, like the decrypted message it comes from; just the list of rooms translated
 * automatically is remembered across reloads.
 */
export const useEncryptedTranslationsStore = create<EncryptedTranslationsState>((set) => ({
	byMessage: {},
	autoRooms: readAutoRooms(),
	set: (mid, translation) => set((state) => ({ byMessage: { ...state.byMessage, [mid]: translation } })),
	clear: (mid) =>
		set((state) => {
			const { [mid]: _dropped, ...byMessage } = state.byMessage;
			return { byMessage };
		}),
	setAuto: (rid, enabled) =>
		set((state) => {
			const { [rid]: _dropped, ...others } = state.autoRooms;
			const autoRooms = enabled ? { ...others, [rid]: true as const } : others;
			writeAutoRooms(autoRooms);
			return { autoRooms };
		}),
}));
