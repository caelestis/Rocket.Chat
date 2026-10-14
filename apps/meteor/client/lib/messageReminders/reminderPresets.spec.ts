import { reminderPresets } from './reminderPresets';

const preset = (id: string) => {
	const found = reminderPresets.find((candidate) => candidate.id === id);
	if (!found) {
		throw new Error(`missing preset ${id}`);
	}
	return found;
};

describe('reminderPresets', () => {
	it('offsets relative presets from now', () => {
		const now = new Date(2026, 9, 13, 15, 30);
		expect(preset('20m').at(now).getTime() - now.getTime()).toBe(20 * 60 * 1000);
		expect(preset('1h').at(now).getTime() - now.getTime()).toBe(60 * 60 * 1000);
		expect(preset('3h').at(now).getTime() - now.getTime()).toBe(3 * 60 * 60 * 1000);
	});

	it('points tomorrow at nine in the morning', () => {
		const result = preset('tomorrow').at(new Date(2026, 9, 13, 23, 45));
		expect(result).toEqual(new Date(2026, 9, 14, 9, 0, 0, 0));
	});

	it('points next week at the following Monday, never today', () => {
		expect(preset('next-week').at(new Date(2026, 9, 12, 8, 0))).toEqual(new Date(2026, 9, 19, 9, 0, 0, 0));
		expect(preset('next-week').at(new Date(2026, 9, 15, 8, 0))).toEqual(new Date(2026, 9, 19, 9, 0, 0, 0));
		expect(preset('next-week').at(new Date(2026, 9, 18, 8, 0))).toEqual(new Date(2026, 9, 19, 9, 0, 0, 0));
	});
});
