import { Body, Delete, Get, HttpCode, HttpStatus, Param, Patch, Post, Put, type Type } from '@nestjs/common';
import { ApiBody, ApiCreatedResponse, ApiOkResponse } from '@nestjs/swagger';
import { ObjectIdPipe } from '../../common/pipes/object-id.pipe';
import type { JsonObject } from '../../common/serialization/json';
import { ApiDuplicate, ApiIdParam, ApiNotFound, ApiOp, ApiValidationErrors } from '../../common/swagger';
import { createValidationPipe } from '../../common/validation/validation.pipe';

export interface CrudService<D> {
  list(): Promise<JsonObject>;
  get(id: string): Promise<JsonObject>;
  create(input: Partial<D>): Promise<JsonObject>;
  update(id: string, input: Partial<D>): Promise<JsonObject>;
  remove(id: string): Promise<JsonObject>;
}

export interface CrudControllerOptions<D> {
  dto: Type<D>;
  label: string;
  listKey: string;
  itemKey: string;
  sortedBy: string;
  /** Extra Swagger note for create/update (calculated fields, normalisation…). */
  writeNote?: string;
  /** Swagger note describing when deletion is blocked. */
  deleteNote?: string;
}

/**
 * Base class providing the six standard routes of a master-data resource — the same set the legacy
 * `resource()` helper mounted: list, create, get, update (PUT and PATCH) and delete.
 * The concrete controller adds `@Controller(path)` / `@ApiTags`, injects its service as `service`,
 * and may declare extra routes (declared routes on the subclass are registered first).
 */
export function CrudController<D extends object>(o: CrudControllerOptions<D>) {
  // Body validation against the concrete DTO class (generic parameter types are erased at runtime).
  const body = () => Body(createValidationPipe(o.dto));

  abstract class BaseCrudController {
    protected abstract readonly service: CrudService<D>;

    @Get()
    @ApiOp(`List ${o.listKey}`, `Sorted by ${o.sortedBy}. Response: \`{ ${o.listKey}, count }\`.`)
    @ApiOkResponse({ description: `{ ${o.listKey}: ${o.label}[], count }` })
    list() {
      return this.service.list();
    }

    @Post()
    @HttpCode(HttpStatus.CREATED)
    @ApiOp(`Create a ${o.label.toLowerCase()}`, o.writeNote)
    @ApiBody({ type: o.dto })
    @ApiCreatedResponse({ description: `{ message: "${o.label} saved", ${o.itemKey} }` })
    @ApiValidationErrors()
    @ApiDuplicate()
    create(@body() input: D) {
      return this.service.create(input);
    }

    @Get(':id')
    @ApiOp(`Get a ${o.label.toLowerCase()}`)
    @ApiIdParam()
    @ApiOkResponse({ description: `{ ${o.itemKey} }` })
    @ApiNotFound(o.label)
    get(@Param('id', ObjectIdPipe) id: string) {
      return this.service.get(id);
    }

    @Put(':id')
    @ApiOp(
      `Update a ${o.label.toLowerCase()}`,
      `Only the provided fields change; the merged record is validated. ${o.writeNote ?? ''}`,
    )
    @ApiIdParam()
    @ApiBody({ type: o.dto })
    @ApiOkResponse({ description: `{ message: "${o.label} updated", ${o.itemKey} }` })
    @ApiValidationErrors()
    @ApiNotFound(o.label)
    @ApiDuplicate()
    update(@Param('id', ObjectIdPipe) id: string, @body() input: D) {
      return this.service.update(id, input);
    }

    @Patch(':id')
    @ApiOp(`Update a ${o.label.toLowerCase()} (same as PUT)`)
    @ApiIdParam()
    @ApiBody({ type: o.dto })
    @ApiOkResponse({ description: `{ message: "${o.label} updated", ${o.itemKey} }` })
    @ApiValidationErrors()
    @ApiNotFound(o.label)
    patch(@Param('id', ObjectIdPipe) id: string, @body() input: D) {
      return this.service.update(id, input);
    }

    @Delete(':id')
    @ApiOp(`Delete a ${o.label.toLowerCase()}`, o.deleteNote)
    @ApiIdParam()
    @ApiOkResponse({ description: `{ message: "${o.label} deleted" }` })
    @ApiValidationErrors()
    @ApiNotFound(o.label)
    remove(@Param('id', ObjectIdPipe) id: string) {
      return this.service.remove(id);
    }
  }
  return BaseCrudController;
}
