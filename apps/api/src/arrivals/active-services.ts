import type { PrismaService } from '../prisma/prisma.service';
import { type LocalDate, toDbDate, weekdayOf } from './service-day';

/** Services that run on a date: calendar.txt, plus or minus the calendar_dates.txt exceptions. */
export async function activeServiceIds(prisma: PrismaService, date: LocalDate): Promise<string[]> {
  const dbDate = toDbDate(date);
  const [regular, exceptions] = await Promise.all([
    prisma.calendar.findMany({
      where: { [weekdayOf(date)]: true, startDate: { lte: dbDate }, endDate: { gte: dbDate } },
      select: { serviceId: true },
    }),
    prisma.calendarDate.findMany({
      where: { date: dbDate },
      select: { serviceId: true, exceptionType: true },
    }),
  ]);

  const services = new Set(regular.map((row) => row.serviceId));
  for (const { serviceId, exceptionType } of exceptions) {
    if (exceptionType === 1) {
      services.add(serviceId);
    } else if (exceptionType === 2) {
      services.delete(serviceId);
    }
  }
  return [...services];
}
