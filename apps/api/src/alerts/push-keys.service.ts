import { Injectable } from '@nestjs/common';
import { generateVAPIDKeys, type VapidKeys } from 'web-push';
import { PrismaService } from '../prisma/prisma.service';

/** The only row of the table. */
const ROW_ID = 1;

/**
 * The keys that tell the push services which server sends the notifications. They are made the
 * first time and stay in the database: with other keys, every browser would have to subscribe
 * again.
 */
@Injectable()
export class PushKeysService {
  constructor(private readonly prisma: PrismaService) {}

  async get(): Promise<VapidKeys> {
    const keys = await this.prisma.pushKeys.findUnique({ where: { id: ROW_ID } });
    if (keys) {
      return keys;
    }
    // Two requests can get here together. The first one writes its keys, and both use them.
    await this.prisma.pushKeys.createMany({
      data: { id: ROW_ID, ...generateVAPIDKeys() },
      skipDuplicates: true,
    });
    return this.prisma.pushKeys.findUniqueOrThrow({ where: { id: ROW_ID } });
  }
}
