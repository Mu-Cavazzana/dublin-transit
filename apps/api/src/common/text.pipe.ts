import {
  type ArgumentMetadata,
  BadRequestException,
  Injectable,
  type PipeTransform,
} from '@nestjs/common';

/**
 * Checks that a parameter is one text. A repeated query parameter (`?q=a&q=b`) arrives as an
 * array, and PostgreSQL cannot store a null character. A missing parameter passes through, so
 * the controller decides whether it is optional.
 */
@Injectable()
export class TextPipe implements PipeTransform<unknown, string | undefined> {
  transform(value: unknown, { data }: ArgumentMetadata): string | undefined {
    if (value === undefined) {
      return undefined;
    }
    if (typeof value !== 'string' || value.includes('\0')) {
      throw new BadRequestException(`${data} must be a single text value`);
    }
    return value;
  }
}
