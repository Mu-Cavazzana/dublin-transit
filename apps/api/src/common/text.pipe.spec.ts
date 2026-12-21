import { BadRequestException } from '@nestjs/common';
import { TextPipe } from './text.pipe';

describe('TextPipe', () => {
  const transform = (value: unknown) =>
    new TextPipe().transform(value, { type: 'query', data: 'q' });

  it('passes a text through as it is', () => {
    expect(transform(' Dún Laoghaire ')).toBe(' Dún Laoghaire ');
  });

  it('leaves a missing value to the controller', () => {
    expect(transform(undefined)).toBeUndefined();
  });

  it.each([
    ['a repeated parameter', ['a', 'b']],
    ['a null character, which PostgreSQL cannot store', 'ab\0c'],
  ])('rejects %s', (_label, value) => {
    expect(() => transform(value)).toThrow(BadRequestException);
    expect(() => transform(value)).toThrow('q must be a single text value');
  });
});
