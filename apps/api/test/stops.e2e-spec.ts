import type { StopList } from '@dublin-transit/contract';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import { PrismaService } from '../src/prisma/prisma.service';

// A box in the Atlantic, far from any real stop, so imported data cannot interfere.
const BOX = '-20.1,50.0,-19.9,50.2';

// Needs PostgreSQL and Redis running with migrations applied (`docker compose up -d`).
describe('GET /stops (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;

  const ids = (body: unknown) => (body as StopList).stops.map((stop) => stop.id);
  const clean = () => prisma.stop.deleteMany({ where: { id: { startsWith: 'E2E_STOPS_' } } });

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
    prisma = app.get(PrismaService);
    await clean();

    await prisma.stop.createMany({
      data: [
        // Closest to the centre of BOX.
        { id: 'E2E_STOPS_A', code: '990001', name: 'Zzqx Dún Road', lat: 50.1, lon: -20.0 },
        { id: 'E2E_STOPS_B', code: '990002', name: 'Upper Zzqx Dun Road', lat: 50.15, lon: -20.0 },
        // A station and its platform: only the station is listed.
        {
          id: 'E2E_STOPS_STATION',
          name: 'Zzqx Station',
          lat: 50.05,
          lon: -19.95,
          locationType: 1,
        },
        {
          id: 'E2E_STOPS_PLATFORM',
          code: '990004',
          name: 'Zzqx Station platform 1',
          lat: 50.05,
          lon: -19.95,
          parentStation: 'E2E_STOPS_STATION',
        },
        // Outside BOX.
        { id: 'E2E_STOPS_FAR', code: '990003', name: 'Zzqx Far', lat: 51, lon: -20.0 },
      ],
    });
  });

  afterAll(async () => {
    await clean();
    await app.close();
  });

  it('finds stops by name, ignoring case and accents, prefix matches first', async () => {
    const response = await request(app.getHttpServer())
      .get('/stops')
      .query({ q: 'zzqx dun' })
      .expect(200);

    expect(response.body).toEqual({
      stops: [
        {
          id: 'E2E_STOPS_A',
          code: '990001',
          name: 'Zzqx Dún Road',
          lat: 50.1,
          lon: -20.0,
          isStation: false,
          luas: null,
        },
        {
          id: 'E2E_STOPS_B',
          code: '990002',
          name: 'Upper Zzqx Dun Road',
          lat: 50.15,
          lon: -20.0,
          isStation: false,
          luas: null,
        },
      ],
      truncated: false,
    });
  });

  it('finds a stop by its exact code', async () => {
    const response = await request(app.getHttpServer()).get('/stops?q=990002').expect(200);

    expect(ids(response.body)).toEqual(['E2E_STOPS_B']);
  });

  it('lists stations but not their platforms', async () => {
    const response = await request(app.getHttpServer()).get('/stops?q=zzqx station').expect(200);

    expect(ids(response.body)).toEqual(['E2E_STOPS_STATION']);
    expect((response.body as StopList).stops[0].isStation).toBe(true);
  });

  it('finds a station by the number of one of its platforms', async () => {
    const response = await request(app.getHttpServer()).get('/stops?q=990004').expect(200);

    expect(ids(response.body)).toEqual(['E2E_STOPS_STATION']);
  });

  it('treats LIKE wildcards as plain text', async () => {
    const response = await request(app.getHttpServer()).get('/stops?q=zzqx%25').expect(200);

    expect(ids(response.body)).toEqual([]);
  });

  it('lists the stops in a bounding box, closest to its centre first', async () => {
    const response = await request(app.getHttpServer()).get(`/stops?bbox=${BOX}`).expect(200);

    expect(ids(response.body)).toEqual(['E2E_STOPS_A', 'E2E_STOPS_B', 'E2E_STOPS_STATION']);
    expect((response.body as StopList).truncated).toBe(false);
  });

  it('says when the limit cut the list', async () => {
    const response = await request(app.getHttpServer())
      .get(`/stops?bbox=${BOX}&limit=1`)
      .expect(200);

    expect(response.body).toMatchObject({ stops: [{ id: 'E2E_STOPS_A' }], truncated: true });
  });

  it.each([
    ['neither q nor bbox', '/stops'],
    ['a one-letter search', '/stops?q=z'],
    ['an invalid bbox', '/stops?bbox=1,2,3'],
    ['a limit that is not a number', `/stops?bbox=${BOX}&limit=abc`],
    ['a limit over 500', `/stops?bbox=${BOX}&limit=501`],
    ['a repeated q', '/stops?q=dun&q=road'],
    ['a repeated bbox', `/stops?bbox=${BOX}&bbox=${BOX}`],
    ['a null character in q', '/stops?q=dun%00'],
    ['a null character in a stop id', '/stops/E2E%00/arrivals'],
  ])('answers 400 for %s', async (_label, url) => {
    await request(app.getHttpServer()).get(url).expect(400);
  });

  it('allows the web app origin to call the API', async () => {
    const response = await request(app.getHttpServer())
      .get('/stops?q=990001')
      .set('Origin', 'http://localhost:3001')
      .expect(200);

    expect(response.headers['access-control-allow-origin']).toBe('http://localhost:3001');
  });

  it('does not allow other origins', async () => {
    const response = await request(app.getHttpServer())
      .get('/stops?q=990001')
      .set('Origin', 'https://evil.example')
      .expect(200);

    expect(response.headers['access-control-allow-origin']).toBeUndefined();
  });
});
