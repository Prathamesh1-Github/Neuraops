import { ValidationPipe, type ValidationError } from '@nestjs/common';
import { ValidationFailedError, type FieldErrors } from '../errors/app-errors';

/** Flatten class-validator errors into Mongoose-style dotted paths: `rawMaterials.0.quantity`. */
export function flattenValidationErrors(errors: ValidationError[], parent = ''): FieldErrors {
  const out: FieldErrors = {};
  for (const e of errors) {
    const path = parent ? `${parent}.${e.property}` : e.property;
    const first = e.constraints ? Object.values(e.constraints)[0] : undefined;
    if (first) out[path] = first;
    if (e.children?.length) Object.assign(out, flattenValidationErrors(e.children, path));
  }
  return out;
}

/**
 * Global validation: casts and type-checks request DTOs, strips unknown properties (as Mongoose's
 * strict mode did) and reports failures as `{ message, fields }` with status 400.
 */
export const createValidationPipe = (expectedType?: new () => object): ValidationPipe =>
  new ValidationPipe({
    expectedType,
    transform: true,
    whitelist: true,
    forbidNonWhitelisted: false,
    forbidUnknownValues: false,
    transformOptions: { enableImplicitConversion: false },
    exceptionFactory: (errors) => {
      const fields = flattenValidationErrors(errors);
      const reversed: FieldErrors = {};
      for (const key of Object.keys(fields).reverse()) reversed[key] = fields[key];
      return new ValidationFailedError(reversed);
    },
  });
