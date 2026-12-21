import { BadRequestException } from '@nestjs/common';
import { StopsController } from './stops.controller';
import type { StopsService } from './stops.service';

describe('StopsController', () => {
  const search = jest.fn().mockResolvedValue({ stops: [], truncated: false });
  const inBoundingBox = jest.fn().mockResolvedValue({ stops: [], truncated: false });
  const controller = new StopsController({ search, inBoundingBox } as unknown as StopsService);

  beforeEach(() => jest.clearAllMocks());

  it('searches with the default limit', async () => {
    await controller.find(' heuston ');

    expect(search).toHaveBeenCalledWith('heuston', 10);
  });

  it('lists the stops in a bounding box with the default limit', async () => {
    await controller.find(undefined, '-6.3,53.33,-6.24,53.36');

    expect(inBoundingBox).toHaveBeenCalledWith(
      { minLon: -6.3, minLat: 53.33, maxLon: -6.24, maxLat: 53.36 },
      200,
    );
  });

  it('passes a custom limit', async () => {
    await controller.find('heuston', undefined, 3);

    expect(search).toHaveBeenCalledWith('heuston', 3);
  });

  it('rejects a request with neither q nor bbox', () => {
    expect(() => controller.find()).toThrow(BadRequestException);
  });

  it('rejects a request with both q and bbox', () => {
    expect(() => controller.find('heuston', '-6.3,53.33,-6.24,53.36')).toThrow(BadRequestException);
  });

  it('rejects a search limit over 50', () => {
    expect(() => controller.find('heuston', undefined, 51)).toThrow(BadRequestException);
    expect(search).not.toHaveBeenCalled();
  });
});
