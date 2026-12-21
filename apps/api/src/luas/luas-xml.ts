import { XMLParser } from 'fast-xml-parser';
import { z } from 'zod';

export type LuasLine = 'red' | 'green';

/** A Luas stop as the forecasting API lists it. */
export interface LuasStopData {
  /** Code the API takes for forecasts, e.g. RAN for Ranelagh. */
  code: string;
  name: string;
  line: LuasLine;
  lat: number;
  lon: number;
  parkRide: boolean;
  cycleRide: boolean;
}

export class LuasParseError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = 'LuasParseError';
  }
}

/** Elements that can repeat, so they always parse as arrays, even with a single child. */
const REPEATED = new Set(['line', 'stop']);

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '',
  textNodeName: 'text',
  // Keep every value as text; the schemas below convert and check them.
  parseTagValue: false,
  parseAttributeValue: false,
  isArray: (tagName) => REPEATED.has(tagName),
});

const flag = z.enum(['0', '1']).transform((value) => value === '1');
const coordinate = z.coerce.number().refine(Number.isFinite, 'must be a number');

const stopsSchema = z.object({
  stops: z.object({
    line: z
      .array(
        z.object({
          name: z.string(),
          stop: z.array(
            z.object({
              abrev: z.string().trim().min(1),
              text: z.string().trim().min(1),
              lat: coordinate,
              long: coordinate,
              isParkRide: flag,
              isCycleRide: flag,
            }),
          ),
        }),
      )
      .min(1),
  }),
});

/** Reads the line from names such as "Luas Red Line". */
function lineFromName(name: string): LuasLine {
  const lower = name.toLowerCase();
  if (lower.includes('red')) return 'red';
  if (lower.includes('green')) return 'green';
  throw new LuasParseError(`Unknown Luas line "${name}"`);
}

/** Parses the answer to `get.ashx?action=stops`: every stop, grouped by line. */
export function parseLuasStops(xml: string): LuasStopData[] {
  let document: unknown;
  try {
    document = parser.parse(xml, true);
  } catch (error) {
    throw new LuasParseError('The Luas stop list is not valid XML', { cause: error });
  }

  const result = stopsSchema.safeParse(document);
  if (!result.success) {
    throw new LuasParseError(`Unexpected Luas stop list:\n${z.prettifyError(result.error)}`, {
      cause: result.error,
    });
  }

  return result.data.stops.line.flatMap((line) => {
    const lineName = lineFromName(line.name);
    return line.stop.map((stop): LuasStopData => ({
      code: stop.abrev.toUpperCase(),
      name: stop.text,
      line: lineName,
      lat: stop.lat,
      lon: stop.long,
      parkRide: stop.isParkRide,
      cycleRide: stop.isCycleRide,
    }));
  });
}
