import { applyDecorators } from '@nestjs/common';
import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsArray,
  IsBoolean,
  IsIn,
  IsNumber,
  IsOptional,
  IsString,
  Matches,
  ValidateBy,
  ValidateNested,
  type ValidationOptions,
} from 'class-validator';
import type { EnumCodec } from '../enums';
import { castBoolean, castDate, castId, castNumber, castString, castStringArray, isValidDate } from './cast';

/**
 * Field decorators for request DTOs. Each one casts the raw JSON value the way the legacy API did
 * (see cast.ts) and then checks its type. "Required" and range rules are business rules that are
 * checked on the complete record by each module's validator, because updates are partial and the
 * legacy API validated the merged record.
 */

interface FieldDoc {
  description?: string;
  example?: unknown;
}

const doc = (d: FieldDoc & Record<string, unknown> = {}) => ApiPropertyOptional(d);

export const NumberField = (d: FieldDoc = {}) =>
  applyDecorators(
    doc({ type: Number, nullable: true, ...d }),
    Transform(({ value }) => castNumber(value)),
    IsOptional(),
    IsNumber({ allowNaN: false, allowInfinity: false }, { message: 'Must be a number' }),
  );

export const StringField = (
  opts: { trim?: boolean; upper?: boolean; lower?: boolean } = { trim: true },
  d: FieldDoc = {},
) =>
  applyDecorators(
    doc({ type: String, ...d }),
    Transform(({ value }) => castString(value, opts)),
    IsOptional(),
    IsString({ message: 'Must be text' }),
  );

export const BooleanField = (d: FieldDoc = {}) =>
  applyDecorators(
    doc({ type: Boolean, ...d }),
    Transform(({ value }) => castBoolean(value)),
    IsOptional(),
    IsBoolean({ message: 'Must be true or false' }),
  );

const IsValidDate = (options?: ValidationOptions) =>
  ValidateBy({ name: 'isValidDate', validator: { validate: (v: unknown) => isValidDate(v) } }, options);

export const DateField = (d: FieldDoc = {}) =>
  applyDecorators(
    doc({ type: String, format: 'date-time', nullable: true, ...d }),
    Transform(({ value }) => castDate(value)),
    IsOptional(),
    IsValidDate({ message: 'Must be a valid date' }),
  );

/**
 * Enum value (API label). The DTO checks the type; membership is checked with the record's other
 * business rules so every invalid field is reported in one response, as the legacy API did.
 * Use `strict: true` for standalone inputs that are not validated as part of a record.
 */
export const EnumField = <K extends string, L extends string>(
  codec: EnumCodec<K, L>,
  d: FieldDoc & { strict?: boolean } = {},
) => {
  const { strict, ...rest } = d;
  return applyDecorators(
    doc({ enum: [...codec.labels], ...rest }),
    Transform(({ value }) => castString(value)),
    IsOptional(),
    strict ? IsIn([...codec.labels], { message: codec.choiceMessage }) : IsString({ message: codec.choiceMessage }),
  );
};

/** Reference to another record by id (24-hex). A populated `{ _id }` object is accepted too. */
export const IdField = (d: FieldDoc = {}) =>
  applyDecorators(
    doc({ type: String, pattern: '^[0-9a-f]{24}$', ...d }),
    Transform(({ value }) => castId(value)),
    IsOptional(),
    Matches(/^[0-9a-f]{24}$/, { message: 'Invalid value' }),
  );

export const StringArrayField = (d: FieldDoc = {}) =>
  applyDecorators(
    doc({ type: [String], ...d }),
    Transform(({ value }) => castStringArray(value, { trim: true })),
    IsOptional(),
    IsArray({ message: 'Must be a list' }),
    IsString({ each: true, message: 'Must be text' }),
  );

/** Free-form list kept as-is (the service normalises it, e.g. "a, b; c" → ["a","b","c"]). */
export const LooseListField = (d: FieldDoc = {}) =>
  applyDecorators(
    doc({ oneOf: [{ type: 'array', items: { type: 'string' } }, { type: 'string' }], ...d }),
    IsOptional(),
  );

export const NestedArrayField = (cls: () => new () => object, d: FieldDoc = {}) =>
  applyDecorators(
    doc({ type: () => [cls()], ...d }),
    IsOptional(),
    IsArray({ message: 'Must be a list' }),
    ValidateNested({ each: true }),
    Type(cls),
  );

export const NestedField = (cls: () => new () => object, d: FieldDoc = {}) =>
  applyDecorators(doc({ type: () => cls(), ...d }), IsOptional(), ValidateNested(), Type(cls));
