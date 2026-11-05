import { BadRequestException, Injectable } from '@nestjs/common';
import Ajv, { ValidateFunction } from 'ajv';
import addFormats from 'ajv-formats';
import { createHash } from 'node:crypto';

const MAX_SCHEMA_BYTES = 32 * 1024;

/**
 * Validates asset custom fields against the JSON Schema (draft-07) stored on the asset type.
 * Compiled validators are cached by schema hash.
 */
@Injectable()
export class JsonSchemaService {
  private readonly ajv: Ajv;
  private readonly cache = new Map<string, ValidateFunction>();

  constructor() {
    // strict:false lets administrators add UI hints such as "x-label" without breaking validation.
    this.ajv = new Ajv({ allErrors: true, strict: false, allowUnionTypes: true });
    addFormats(this.ajv);
  }

  /** Throws 400 unless `schema` is a valid, reasonably sized object schema. */
  assertValidSchemaDefinition(schema: unknown): asserts schema is Record<string, unknown> {
    if (typeof schema !== 'object' || schema === null || Array.isArray(schema)) {
      throw new BadRequestException('fieldSchema must be a JSON Schema object');
    }
    if (Buffer.byteLength(JSON.stringify(schema)) > MAX_SCHEMA_BYTES) {
      throw new BadRequestException('fieldSchema is too large (max 32 KB)');
    }
    const s = schema as Record<string, unknown>;
    if (s.type !== undefined && s.type !== 'object') {
      throw new BadRequestException('fieldSchema must describe an object (type: "object")');
    }
    if (s.$async) throw new BadRequestException('Async schemas are not supported');
    if (!this.ajv.validateSchema(schema)) {
      throw new BadRequestException(`fieldSchema is not a valid JSON Schema: ${this.ajv.errorsText(this.ajv.errors)}`);
    }
    try {
      this.compile(schema as Record<string, unknown>);
    } catch (err) {
      throw new BadRequestException(`fieldSchema cannot be compiled: ${(err as Error).message}`);
    }
  }

  private compile(schema: Record<string, unknown>): ValidateFunction {
    const key = createHash('sha1').update(JSON.stringify(schema)).digest('hex');
    let fn = this.cache.get(key);
    if (!fn) {
      fn = this.ajv.compile(schema);
      if (this.cache.size > 500) this.cache.clear();
      this.cache.set(key, fn);
    }
    return fn;
  }

  /** Returns human-readable errors (empty array = valid). */
  validate(schema: Record<string, unknown>, data: unknown): string[] {
    const fn = this.compile(schema);
    if (fn(data)) return [];
    return (fn.errors ?? []).map((e) => {
      const path = e.instancePath ? `customFields${e.instancePath.replace(/\//g, '.')}` : 'customFields';
      const extra = e.keyword === 'additionalProperties' ? ` ("${(e.params as { additionalProperty?: string }).additionalProperty}")` : '';
      return `${path} ${e.message}${extra}`;
    });
  }

  /** Validates or throws 400 with all problems listed. */
  assertValid(schema: Record<string, unknown>, data: unknown): void {
    const errors = this.validate(schema, data);
    if (errors.length) throw new BadRequestException({ message: errors, error: 'Invalid custom fields' });
  }
}
