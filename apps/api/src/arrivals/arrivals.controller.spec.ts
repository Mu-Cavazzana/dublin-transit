import { BadRequestException } from '@nestjs/common';
import { ArrivalsController } from './arrivals.controller';
import type { ArrivalsService } from './arrivals.service';

describe('ArrivalsController', () => {
  const getArrivals = jest.fn().mockResolvedValue({ arrivals: [] });
  const controller = new ArrivalsController({ getArrivals } as unknown as ArrivalsService);

  beforeEach(() => getArrivals.mockClear());

  it('passes the stop id and limit to the service', async () => {
    await controller.getArrivals('S1', 5);

    expect(getArrivals).toHaveBeenCalledWith('S1', 5);
  });

  it('can give every arrival of the next two hours at the busiest stops', async () => {
    await controller.getArrivals('S1', 200);

    expect(getArrivals).toHaveBeenCalledWith('S1', 200);
  });

  it.each([0, 201])('rejects limit=%i', (limit) => {
    expect(() => controller.getArrivals('S1', limit)).toThrow(BadRequestException);
    expect(getArrivals).not.toHaveBeenCalled();
  });
});
