import { lineOf } from './luas-line';

describe('lineOf', () => {
  it.each([
    ['Green', 'green'],
    ['Luas Red Line', 'red'],
    ['RED', 'red'],
    ['46A', null],
    ['', null],
    [null, null],
  ])('reads the line from %j', (name, line) => {
    expect(lineOf(name)).toBe(line);
  });
});
