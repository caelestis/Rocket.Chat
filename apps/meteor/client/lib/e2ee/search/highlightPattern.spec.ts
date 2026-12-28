import { highlightPatternOf } from './highlightPattern';

const compile = (query: string) => new RegExp(`(${highlightPatternOf(query)})(?![^<]*>)`, 'gi');

describe('highlightPatternOf', () => {
	it('marks every word of the query on its own', () => {
		expect('Deploy on Friday'.split(compile('friday deploy')).filter(Boolean)).toEqual(['Deploy', ' on ', 'Friday']);
	});

	it.each(['(', '[', 'a)(b', '*', '+?', '\\', 'price (usd', '{1,', 'c++'])('compiles whatever is typed: %s', (query) => {
		expect(() => compile(query)).not.toThrow();
	});

	it('takes special characters literally', () => {
		expect('is 2+2 (really) 4?'.match(compile('(really) 2+2'))).toEqual(['2+2', '(really)']);
		expect('abc'.match(compile('a.c'))).toBeNull();
	});
});
