import { applyDecorators } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiConflictResponse,
  ApiNotFoundResponse,
  ApiOperation,
  ApiParam,
  getSchemaPath,
} from '@nestjs/swagger';
import type { SchemaObject } from '@nestjs/swagger/dist/interfaces/open-api-spec.interface';

/** Schema of every error body: `{ message, fields? }`. */
export const ERROR_SCHEMA: SchemaObject = {
  type: 'object',
  required: ['message'],
  properties: {
    message: { type: 'string', example: 'Machine ID is required' },
    fields: {
      type: 'object',
      additionalProperties: { type: 'string' },
      example: { machineId: 'Machine ID is required' },
    },
    code: {
      type: 'string',
      description:
        'Set on authentication and access errors, e.g. INVALID_CREDENTIALS, COMPANY_SUSPENDED, MODULE_NOT_ENABLED',
      example: 'MODULE_NOT_ENABLED',
    },
  },
};

export const ApiValidationErrors = () =>
  ApiBadRequestResponse({ description: 'Validation or business-rule failure', schema: ERROR_SCHEMA });

export const ApiNotFound = (what: string) =>
  ApiNotFoundResponse({ description: `${what} not found`, schema: ERROR_SCHEMA });

export const ApiDuplicate = () =>
  ApiConflictResponse({ description: 'A unique value (code, email, GST…) is already used', schema: ERROR_SCHEMA });

/** `:id` path parameter (24-character hex id). Malformed ids answer 400 `Invalid value for _id`. */
export const ApiIdParam = (name = 'id', description = 'Record id (24-character hex)') =>
  ApiParam({ name, description, schema: { type: 'string', pattern: '^[0-9a-fA-F]{24}$' } });

export const ApiOp = (summary: string, description?: string) => ApiOperation({ summary, description });

/** Free-form JSON object response (shape documented in API_DOCUMENTATION.md). */
export const objectSchema = (example?: Record<string, unknown>) => ({ type: 'object' as const, example });

export const ApiStandardErrors = (what: string) => applyDecorators(ApiValidationErrors(), ApiNotFound(what));

export { getSchemaPath };
