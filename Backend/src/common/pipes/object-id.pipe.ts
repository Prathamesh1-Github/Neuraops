import { Injectable, type PipeTransform } from '@nestjs/common';
import { BadRequestError } from '../errors/app-errors';
import { isObjectId, normalizeId } from '../utils/object-id';

/**
 * Validates an `:id` route parameter. A malformed id answers 400 `Invalid value for _id`,
 * exactly as the legacy API did (Mongoose CastError).
 */
@Injectable()
export class ObjectIdPipe implements PipeTransform<string, string> {
  transform(value: string): string {
    if (!isObjectId(value)) throw new BadRequestError('Invalid value for _id');
    return normalizeId(value);
  }
}

/** Same check for ids that arrive inside a request body or query (`path` names the field). */
export function assertObjectId(value: unknown, path = '_id'): string {
  if (!isObjectId(value)) throw new BadRequestError(`Invalid value for ${path}`);
  return normalizeId(value);
}
