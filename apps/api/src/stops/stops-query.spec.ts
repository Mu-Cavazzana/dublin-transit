import { BadRequestException } from '@nestjs/common';
import { checkLimit, escapeLike, parseBoundingBox, parseSearchQuery } from './stops-query';

describe('parseSearchQuery', () => {
  it('trims the query', () => {
    expect(parseSearchQuery('  Heuston ')).toBe('Heuston');
  });

  it('accepts a one-digit stop number', () => {
    expect(parseSearchQuery('7')).toBe('7');
  });

  it.each(['', ' ', 'a'])('rejects %j', (query) => {
    expect(() => parseSearchQuery(query)).toThrow(BadRequestException);
  });

  it('rejects a query over 100 characters', () => {
    expect(() => parseSearchQuery('a'.repeat(101))).toThrow(BadRequestException);
  });
});

describe('parseBoundingBox', () => {
  it('parses minLon,minLat,maxLon,maxLat', () => {
    expect(parseBoundingBox('-6.30,53.33,-6.24,53.36')).toEqual({
      minLon: -6.3,
      minLat: 53.33,
      maxLon: -6.24,
      maxLat: 53.36,
    });
  });

  it.each([
    ['three numbers', '-6.30,53.33,-6.24'],
    ['an empty part', '-6.30,,-6.24,53.36'],
    ['a word', '-6.30,53.33,east,53.36'],
    ['a latitude past 90', '-6.30,53.33,-6.24,95'],
    ['a longitude past -180', '-181,53.33,-6.24,53.36'],
    ['minimums above maximums', '-6.24,53.36,-6.30,53.33'],
    ['an empty box', '-6.30,53.33,-6.30,53.36'],
  ])('rejects %s', (_label, bbox) => {
    expect(() => parseBoundingBox(bbox)).toThrow(BadRequestException);
  });
});

describe('escapeLike', () => {
  it('escapes LIKE wildcards and backslashes', () => {
    expect(escapeLike('50%_off\\')).toBe('50\\%\\_off\\\\');
  });
});

describe('checkLimit', () => {
  it('accepts a limit within range', () => {
    expect(checkLimit(10, 50)).toBe(10);
  });

  it.each([0, 51, 1.5])('rejects %p', (limit) => {
    expect(() => checkLimit(limit, 50)).toThrow(BadRequestException);
  });
});
