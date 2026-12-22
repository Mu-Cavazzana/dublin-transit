import { BadRequestException, StandardSchemaValidationPipe } from '@nestjs/common';

/**
 * Checks the body of a request: `@Body({ schema, pipes: [bodyPipe] })`. The error has every
 * mistake in one text, because `message` is a text in the other errors of the API too.
 */
export const bodyPipe = new StandardSchemaValidationPipe({
  exceptionFactory: (issues) =>
    new BadRequestException(
      issues
        .map(({ path, message }) =>
          [path?.map(String).join('.'), message].filter(Boolean).join(': '),
        )
        .join('; '),
    ),
});
