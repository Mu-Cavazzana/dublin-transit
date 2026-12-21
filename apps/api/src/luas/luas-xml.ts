import { XMLParser } from 'fast-xml-parser';
import { z } from 'zod';

export type LuasLine = 'red' | 'green';
export type LuasDirection = 'inbound' | 'outbound';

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

/** A tram on its way to a stop. */
export interface LuasTram {
  direction: LuasDirection;
  destination: string;
  /** Whole minutes until it arrives; 0 when the API says DUE. */
  dueMinutes: number;
}

/** The answer to `get.ashx?action=forecast`: the next trams at one stop. */
export interface LuasForecast {
  stopCode: string;
  stopName: string;
  /** Service message for the line, such as "Green Line services operating normally". */
  message: string | null;
  trams: LuasTram[];
}

export class LuasParseError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = 'LuasParseError';
  }
}

/** Elements that can repeat, so they always parse as arrays, even with a single child. */
const REPEATED = new Set(['line', 'stop', 'direction', 'tram']);

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '',
  textNodeName: 'text',
  // Keep every value as text; the schemas below convert and check them.
  parseTagValue: false,
  parseAttributeValue: false,
  isArray: (tagName, _path, _isLeaf, isAttribute) => !isAttribute && REPEATED.has(tagName),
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

const forecastSchema = z.object({
  stopInfo: z.object({
    stop: z.string(),
    stopAbv: z.string().trim().min(1),
    // An empty <message /> parses as an empty string.
    message: z.string().optional(),
    direction: z
      .array(
        z.object({
          name: z.string(),
          tram: z
            .array(z.object({ dueMins: z.string().optional(), destination: z.string().optional() }))
            .optional(),
        }),
      )
      .optional(),
  }),
});

/** Reads the line from names such as "Luas Red Line". */
function lineFromName(name: string): LuasLine {
  const lower = name.toLowerCase();
  if (lower.includes('red')) return 'red';
  if (lower.includes('green')) return 'green';
  throw new LuasParseError(`Unknown Luas line "${name}"`);
}

/** Parses XML and checks it against a schema. */
function parseWith<T>(schema: z.ZodType<T>, xml: string, what: string): T {
  let document: unknown;
  try {
    document = parser.parse(xml, true);
  } catch (error) {
    throw new LuasParseError(`The Luas ${what} is not valid XML`, { cause: error });
  }

  const result = schema.safeParse(document);
  if (!result.success) {
    throw new LuasParseError(`Unexpected Luas ${what}:\n${z.prettifyError(result.error)}`, {
      cause: result.error,
    });
  }
  return result.data;
}

/** Parses the answer to `get.ashx?action=stops`: every stop, grouped by line. */
export function parseLuasStops(xml: string): LuasStopData[] {
  return parseWith(stopsSchema, xml, 'stop list').stops.line.flatMap((line) => {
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

/** "DUE" is 0 minutes; anything else that is not a number means no tram. */
function parseDueMinutes(value: string | undefined): number | null {
  const text = (value ?? '').trim().toUpperCase();
  if (text === 'DUE') return 0;
  return /^\d+$/.test(text) ? Number(text) : null;
}

/**
 * Parses the answer to `get.ashx?action=forecast`. A direction with no trams lists a
 * placeholder such as "No trams forecast" with no minutes, which is left out.
 */
export function parseLuasForecast(xml: string): LuasForecast {
  const { stopInfo } = parseWith(forecastSchema, xml, 'forecast');

  const trams: LuasTram[] = [];
  for (const direction of stopInfo.direction ?? []) {
    const name = direction.name.trim().toLowerCase();
    if (name !== 'inbound' && name !== 'outbound') continue;
    for (const tram of direction.tram ?? []) {
      const dueMinutes = parseDueMinutes(tram.dueMins);
      const destination = (tram.destination ?? '').trim();
      if (dueMinutes === null || destination === '') continue;
      trams.push({ direction: name, destination, dueMinutes });
    }
  }

  const message = (stopInfo.message ?? '').trim();
  return {
    stopCode: stopInfo.stopAbv.toUpperCase(),
    stopName: stopInfo.stop,
    message: message === '' ? null : message,
    trams,
  };
}
