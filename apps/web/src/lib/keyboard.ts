/**
 * Opens the on-screen keyboard on the way to a page with a text field. iPhones only open it for a
 * field that gets the focus during the tap, and the page is not there yet. So a field that nobody
 * sees takes the focus first, and the keyboard stays open when the page's own field takes it over.
 */
export function openKeyboard(): void {
  const field = document.createElement('input');
  field.setAttribute('aria-label', 'Search stops');
  // iPhones zoom in on a field with smaller text.
  field.style.cssText =
    'position:fixed;top:0;left:0;width:1px;height:1px;opacity:0;font-size:16px;pointer-events:none';
  field.addEventListener('blur', () => field.remove(), { once: true });
  document.body.append(field);
  field.focus({ preventScroll: true });
}
