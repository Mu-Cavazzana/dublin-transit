import { afterEach, describe, expect, it } from 'vitest';
import { openKeyboard } from './keyboard';

afterEach(() => document.body.replaceChildren());

describe('openKeyboard', () => {
  it('puts the focus on a text field at once, while the tap still counts', () => {
    openKeyboard();

    expect(document.activeElement).toBeInstanceOf(HTMLInputElement);
  });

  it('leaves nothing behind when the field of the page takes the focus', () => {
    openKeyboard();
    const field = document.body.appendChild(document.createElement('input'));

    field.focus();

    expect(document.activeElement).toBe(field);
    expect(document.querySelectorAll('input')).toHaveLength(1);
  });
});
