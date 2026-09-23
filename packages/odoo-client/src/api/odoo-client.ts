import {
  type OdooDomain,
  type OdooFields,
  type OdooId,
  type OdooPagination,
  type OdooServerVersion
} from "../models/index.js";
import { OdooApiError, OdooJsonRpcTransport, type OdooClientOptions } from "../transport/index.js";

const record = (value: unknown): Record<string, unknown> | undefined =>
  typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
const id = (value: unknown, operation: string): OdooId => {
  if (typeof value !== "number" || !Number.isInteger(value) || value <= 0)
    throw new OdooApiError(`Odoo returned an invalid ID for ${operation}`, "protocol", 200, false);
  return value;
};
const ids = (value: unknown, operation: string): readonly OdooId[] => {
  if (!Array.isArray(value))
    throw new OdooApiError(`Odoo returned invalid IDs for ${operation}`, "protocol", 200, false);
  return value.map((item) => id(item, operation));
};
const records = (value: unknown, operation: string): readonly OdooFields[] => {
  if (!Array.isArray(value))
    throw new OdooApiError(
      `Odoo returned invalid records for ${operation}`,
      "protocol",
      200,
      false
    );
  return value.map((item) => {
    const result = record(item);
    if (result === undefined)
      throw new OdooApiError(
        `Odoo returned an invalid record for ${operation}`,
        "protocol",
        200,
        false
      );
    return result as OdooFields;
  });
};
const pagination = (value: OdooPagination): Record<string, unknown> => ({
  ...(value.limit === undefined ? {} : { limit: value.limit }),
  ...(value.offset === undefined ? {} : { offset: value.offset }),
  ...(value.order === undefined ? {} : { order: value.order })
});

/** Typed facade for generic Odoo model operations and named model services. */
export class OdooClient {
  private readonly transport: OdooJsonRpcTransport;
  public constructor(options: OdooClientOptions | OdooJsonRpcTransport) {
    this.transport =
      options instanceof OdooJsonRpcTransport ? options : new OdooJsonRpcTransport(options);
  }
  public version(): Promise<OdooServerVersion> {
    return this.transport.version();
  }
  public authenticate(): Promise<OdooId> {
    return this.transport.authenticate();
  }
  public invalidateSession(): void {
    this.transport.invalidateSession();
  }
  public executeKw<T>(
    model: string,
    method: string,
    args: readonly unknown[] = [],
    kwargs: Readonly<Record<string, unknown>> = {}
  ): Promise<T> {
    return this.transport.executeKw<T>(model, method, args, kwargs);
  }
  public readonly models = {
    search: async (model: string, domain: OdooDomain = [], options: OdooPagination = {}) =>
      ids(
        await this.executeKw<unknown>(model, "search", [domain], pagination(options)),
        `${model}.search`
      ),
    searchCount: async (model: string, domain: OdooDomain = []) => {
      const result = await this.executeKw<unknown>(model, "search_count", [domain]);
      if (typeof result !== "number" || !Number.isInteger(result) || result < 0)
        throw new OdooApiError(
          `Odoo returned an invalid count for ${model}`,
          "protocol",
          200,
          false
        );
      return result;
    },
    read: async (model: string, values: readonly OdooId[], fields?: readonly string[]) =>
      records(
        await this.executeKw<unknown>(
          model,
          "read",
          [values],
          fields === undefined ? {} : { fields }
        ),
        `${model}.read`
      ),
    searchRead: async (
      model: string,
      domain: OdooDomain = [],
      fields?: readonly string[],
      options: OdooPagination = {}
    ) =>
      records(
        await this.executeKw<unknown>(model, "search_read", [domain], {
          ...(fields === undefined ? {} : { fields }),
          ...pagination(options)
        }),
        `${model}.search_read`
      ),
    create: async (model: string, values: OdooFields) =>
      id(await this.executeKw<unknown>(model, "create", [values]), `${model}.create`),
    write: async (model: string, values: readonly OdooId[], changes: OdooFields): Promise<void> => {
      if ((await this.executeKw<unknown>(model, "write", [values, changes])) !== true)
        throw new OdooApiError(`Odoo did not confirm ${model}.write`, "protocol", 200, false);
    },
    unlink: async (model: string, values: readonly OdooId[]): Promise<void> => {
      if ((await this.executeKw<unknown>(model, "unlink", [values])) !== true)
        throw new OdooApiError(`Odoo did not confirm ${model}.unlink`, "protocol", 200, false);
    },
    fieldsGet: async (model: string, fields?: readonly string[]) => {
      const result = record(
        await this.executeKw<unknown>(
          model,
          "fields_get",
          [],
          fields === undefined ? {} : { allfields: fields }
        )
      );
      if (result === undefined)
        throw new OdooApiError(
          `Odoo returned invalid metadata for ${model}`,
          "protocol",
          200,
          false
        );
      return result;
    },
    checkAccessRights: async (model: string, operation: "read" | "create" | "write" | "unlink") => {
      const result = await this.executeKw<unknown>(model, "check_access_rights", [
        operation,
        false
      ]);
      if (typeof result !== "boolean")
        throw new OdooApiError(
          `Odoo returned invalid access metadata for ${model}`,
          "protocol",
          200,
          false
        );
      return result;
    },
    defaultGet: async (model: string, fields: readonly string[]) => {
      const result = record(await this.executeKw<unknown>(model, "default_get", [fields]));
      if (result === undefined)
        throw new OdooApiError(
          `Odoo returned invalid defaults for ${model}`,
          "protocol",
          200,
          false
        );
      return result as OdooFields;
    }
  };
  public readonly partners = new OdooModelService(this, "res.partner");
  public readonly productTemplates = new OdooModelService(this, "product.template");
  public readonly productVariants = new OdooModelService(this, "product.product");
  public readonly projects = new OdooModelService(this, "project.project");
  public readonly tasks = new OdooModelService(this, "project.task");
  public readonly analyticAccounts = new OdooModelService(this, "account.analytic.account");
  public readonly accountMoves = new OdooModelService(this, "account.move");
  public readonly attachments = new OdooModelService(this, "ir.attachment");
}

export class OdooModelService {
  public constructor(
    private readonly client: OdooClient,
    public readonly model: string
  ) {}
  public search(domain: OdooDomain = [], options: OdooPagination = {}): Promise<readonly OdooId[]> {
    return this.client.models.search(this.model, domain, options);
  }
  public searchRead(
    domain: OdooDomain = [],
    fields?: readonly string[],
    options: OdooPagination = {}
  ): Promise<readonly OdooFields[]> {
    return this.client.models.searchRead(this.model, domain, fields, options);
  }
  public read(
    values: readonly OdooId[],
    fields?: readonly string[]
  ): Promise<readonly OdooFields[]> {
    return this.client.models.read(this.model, values, fields);
  }
  public create(values: OdooFields): Promise<OdooId> {
    return this.client.models.create(this.model, values);
  }
  public write(values: readonly OdooId[], changes: OdooFields): Promise<void> {
    return this.client.models.write(this.model, values, changes);
  }
  public unlink(values: readonly OdooId[]): Promise<void> {
    return this.client.models.unlink(this.model, values);
  }
}

export const createOdooClient = (options: OdooClientOptions): OdooClient => new OdooClient(options);
