import type { AlertMessage } from './api';
import { DUE_SECONDS, formatClock } from './format';

/**
 * The text of the notification of an alert. It is written when the message arrives: on a phone
 * without a signal that can be minutes later. `now` is in epoch milliseconds.
 */
export function alertNotification(
  { type, stop, route, headsign, expectedArrival }: AlertMessage,
  now: number,
): { title: string; body: string } {
  const clock = formatClock(expectedArrival);
  const destination = headsign ? `, to ${headsign}` : '';

  switch (type) {
    case 'leave': {
      const seconds = (Date.parse(expectedArrival) - now) / 1000;
      const when = seconds < DUE_SECONDS ? 'is due' : `in ${Math.floor(seconds / 60)} min`;
      return {
        title: `Time to leave: ${route} ${when}`,
        body: `${clock} at ${stop.name}${destination}`,
      };
    }
    case 'canceled': {
      const bus = `The one due at ${clock} at ${stop.name}${destination}`;
      return {
        title: `${route} cancelled`,
        body: `${bus}${destination && ','} will not run.`,
      };
    }
    case 'skipped': {
      const bus = `The one due at ${clock}${destination}`;
      return {
        title: `${route} will not stop`,
        body: `${bus}${destination && ','} will not stop at ${stop.name}.`,
      };
    }
  }
}
