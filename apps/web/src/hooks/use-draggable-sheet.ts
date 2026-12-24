'use client';

import {
  type RefObject,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { flushSync } from 'react-dom';

/** How much of the sheet stays on screen when it is down: its handle and the search field. */
export const SHEET_PEEK_PX = 104;
/** How long the sheet takes to get to its place. The home page's `duration-250` is the same. */
export const SHEET_SETTLE_MS = 250;

/** A finger that moves less than this is a tap. */
const TAP_PX = 6;
/** A slow drag has to cover this part of the way, or the sheet goes back to its place. */
const FAR_ENOUGH = 0.25;
/** A drag that ends faster than this, in pixels per millisecond, goes on in its direction. */
const FLICK_SPEED = 0.4;
/** A finger that stays still for this long before it leaves the screen did not flick. */
const FLICK_PAUSE_MS = 80;

export type SheetMotion = 'resting' | 'dragging' | 'settling';

interface Drag {
  startX: number;
  startY: number;
  /** The height of the whole sheet, and how much of it was on screen when the drag started. */
  height: number;
  startShown: number;
  shown: number;
  moving: boolean;
  lastY: number;
  lastTime: number;
  /** In pixels per millisecond. Positive is down. */
  speed: number;
}

/**
 * Lets a finger drag a sheet between its open place and the bottom of the screen, where only
 * SHEET_PEEK_PX of it can be seen.
 *
 * While the finger moves, the sheet follows it with inline styles, so that the page does not render
 * again for each move. `--sheet-down` goes from 0 (open) to 1 (down) for what is inside the sheet.
 */
export function useDraggableSheet({
  sheet,
  handle,
  down,
  onSettle,
}: {
  sheet: RefObject<HTMLElement | null>;
  /** Hidden where the sheet does not move, such as on a wide screen. */
  handle: RefObject<HTMLElement | null>;
  down: boolean;
  onSettle: (down: boolean) => void;
}): { motion: SheetMotion; settle: (down: boolean) => void } {
  const [motion, setMotion] = useState<SheetMotion>('resting');
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const settle = (next: boolean) => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setMotion('resting'), SHEET_SETTLE_MS);
    setMotion('settling');
    onSettle(next);
  };

  // From here on the classes place the sheet, starting from where the finger left it.
  useLayoutEffect(() => {
    if (motion === 'dragging') return;
    sheet.current?.style.removeProperty('translate');
    sheet.current?.style.removeProperty('--sheet-down');
  }, [motion, sheet]);

  const isDown = useEffectEvent(() => down);
  const release = useEffectEvent(settle);

  useEffect(() => {
    const element = sheet.current;
    if (!element) return;
    let drag: Drag | null = null;

    const place = ({ height, shown }: Drag) => {
      const range = height - SHEET_PEEK_PX;
      element.style.translate = `0 calc(100% - ${shown}px)`;
      element.style.setProperty('--sheet-down', String(range > 0 ? (height - shown) / range : 0));
    };

    const end = (event: TouchEvent) => {
      const last = drag;
      drag = null;
      if (!last?.moving) return;
      // Without this, a drag that starts on a link could also open it.
      if (event.cancelable) event.preventDefault();
      const flicked =
        Math.abs(last.speed) > FLICK_SPEED && event.timeStamp - last.lastTime < FLICK_PAUSE_MS;
      const pulled = last.startShown - last.shown;
      const far = Math.abs(pulled) > (last.height - SHEET_PEEK_PX) * FAR_ENOUGH;
      release(flicked ? last.speed > 0 : far ? pulled > 0 : isDown());
    };

    const start = (event: TouchEvent) => {
      if (event.touches.length > 1) {
        end(event);
        return;
      }
      if (!handle.current || getComputedStyle(handle.current).display === 'none') return;
      const { clientX, clientY } = event.touches[0];
      const box = element.getBoundingClientRect();
      const bottom = element.parentElement?.getBoundingClientRect().bottom ?? box.bottom;
      drag = {
        startX: clientX,
        startY: clientY,
        height: box.height,
        startShown: bottom - box.top,
        shown: bottom - box.top,
        moving: false,
        lastY: clientY,
        lastTime: event.timeStamp,
        speed: 0,
      };
    };

    const move = (event: TouchEvent) => {
      if (!drag) return;
      const { clientX, clientY } = event.touches[0];
      const x = clientX - drag.startX;
      const y = clientY - drag.startY;
      if (!drag.moving) {
        // An open sheet only moves when it is pulled down from the top of its list. Any other
        // move scrolls the list. Browsers want to know on the first move, before it is a drag.
        const pulls = isDown() || (y > 0 && y >= Math.abs(x) && element.scrollTop <= 0);
        if (!pulls || !event.cancelable) {
          drag = null;
          return;
        }
      }
      event.preventDefault();
      if (!drag.moving) {
        if (Math.abs(y) < TAP_PX) return;
        drag.moving = true;
        clearTimeout(timer.current);
        // The map has to be under the sheet before the sheet moves away from it.
        flushSync(() => setMotion('dragging'));
      }
      const elapsed = event.timeStamp - drag.lastTime;
      if (elapsed > 0) drag.speed = (clientY - drag.lastY) / elapsed;
      drag.lastY = clientY;
      drag.lastTime = event.timeStamp;
      drag.shown = Math.min(drag.height, Math.max(SHEET_PEEK_PX, drag.startShown - y));
      place(drag);
    };

    element.addEventListener('touchstart', start, { passive: true });
    // React's own touch listeners cannot stop the page from scrolling.
    element.addEventListener('touchmove', move, { passive: false });
    element.addEventListener('touchend', end);
    element.addEventListener('touchcancel', end);
    return () => {
      element.removeEventListener('touchstart', start);
      element.removeEventListener('touchmove', move);
      element.removeEventListener('touchend', end);
      element.removeEventListener('touchcancel', end);
    };
  }, [sheet, handle]);

  return { motion, settle };
}
