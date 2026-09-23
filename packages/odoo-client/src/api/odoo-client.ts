import {
  parseOdooAggregateRequest,
  parseOdooAggregateResult,
  parseOdooCurrentContext,
  type OdooDomain,
  type OdooAggregateRequest,
  type OdooAggregateGroup,
  type OdooAggregateResult,
  type OdooBinaryContent,
  type OdooCurrentContext,
  type OdooFields,
  type OdooId,
  type OdooPagination,
  type OdooValue,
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
const odooMajorVersion = (version: OdooServerVersion): number | undefined => {
  const match = version.serverVersion?.match(/^(\d+)/);
  return match === undefined || match === null ? undefined : Number(match[1]);
};
const relationId = (value: unknown): OdooId | undefined => {
  if (typeof value === "number" && Number.isInteger(value) && value > 0) return value;
  if (
    Array.isArray(value) &&
    typeof value[0] === "number" &&
    Number.isInteger(value[0]) &&
    value[0] > 0
  )
    return value[0];
  return undefined;
};
const relationIds = (value: unknown): readonly OdooId[] =>
  Array.isArray(value)
    ? value.filter(
        (item): item is OdooId => typeof item === "number" && Number.isInteger(item) && item > 0
      )
    : [];
const binarySize = (value: string): number => {
  const padding = value.endsWith("==") ? 2 : value.endsWith("=") ? 1 : 0;
  return Math.floor((value.length * 3) / 4) - padding;
};
const aggregateField = (expression: string): string => expression.split(":", 1)[0] ?? expression;
const aggregateGroups = (
  values: readonly OdooFields[],
  groupBy: readonly string[],
  aggregates: readonly string[]
): readonly OdooAggregateGroup[] =>
  values.map((row) => {
    const normalized: Record<string, OdooValue | readonly OdooFields[]> = {};
    for (const field of groupBy) {
      const value = row[field];
      if (value !== undefined) normalized[field] = value;
    }
    for (const expression of aggregates) {
      if (expression === "__count") continue;
      const field = aggregateField(expression);
      const value = row[expression] ?? row[field];
      if (value !== undefined) normalized[expression] = value;
    }
    const count = [
      row.__count,
      row.id_count,
      ...groupBy.map((field) => row[`${field}_count`]),
      row.count
    ].find((value): value is number => typeof value === "number" && Number.isInteger(value) && value >= 0);
    return { values: normalized, count: count ?? 0 };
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
  /** Returns the effective authenticated user and company context without exposing credentials. */
  public async currentContext(): Promise<OdooCurrentContext> {
    const userId = await this.authenticate();
    const values = await this.models.read(
      "res.users",
      [userId],
      ["name", "lang", "tz", "company_id", "company_ids"]
    );
    const user = values[0];
    if (user === undefined)
      throw new OdooApiError("Odoo did not return the authenticated user", "protocol", 200, false);
    return parseOdooCurrentContext({
      userId,
      ...(typeof user.name === "string" && user.name.trim() ? { name: user.name } : {}),
      ...(typeof user.lang === "string" && user.lang.trim() ? { language: user.lang } : {}),
      ...(typeof user.tz === "string" && user.tz.trim() ? { timeZone: user.tz } : {}),
      ...(relationId(user.company_id) === undefined
        ? {}
        : { companyId: relationId(user.company_id) }),
      companyIds: relationIds(user.company_ids)
    });
  }
  /** Aggregate on the Odoo server, normalizing Odoo 15–18 and Odoo 19 result pagination. */
  public async aggregate(request: OdooAggregateRequest): Promise<OdooAggregateResult> {
    const values = parseOdooAggregateRequest(request);
    const limit = values.limit ?? 100;
    const offset = values.offset ?? 0;
    const major = odooMajorVersion(await this.version());
    const groupBy = values.groupBy ?? [];
    const aggregates = values.aggregates?.length ? values.aggregates : ["__count"];
    const raw =
      major !== undefined && major >= 19
        ? await this.executeKw<unknown>(
            values.model,
            "formatted_read_group",
            [values.domain ?? []],
            {
              groupby: groupBy,
              aggregates,
              ...(values.order === undefined ? {} : { order: values.order }),
              limit: limit + 1,
              offset
            }
          )
        : await this.executeKw<unknown>(values.model, "read_group", [values.domain ?? []], {
            fields: aggregates.filter((item) => item !== "__count"),
            groupby: groupBy,
            ...(values.order === undefined ? {} : { orderby: values.order }),
            limit: limit + 1,
            offset,
            lazy: false
          });
    const groups = aggregateGroups(records(raw, `${values.model}.read_group`), groupBy, aggregates);
    const hasMore = groups.length > limit;
    return parseOdooAggregateResult({
      groups: hasMore ? groups.slice(0, limit) : groups,
      hasMore,
      ...(hasMore ? { nextOffset: offset + limit } : {})
    });
  }
  /** Reads a base64 Odoo binary field only when it fits the caller's explicit byte budget. */
  public async readBinaryField(
    model: string,
    recordId: OdooId,
    field: string,
    maxBytes: number
  ): Promise<OdooBinaryContent> {
    const row = (await this.models.read(model, [recordId], [field]))[0];
    const data = row?.[field];
    if (typeof data !== "string" || !data)
      throw new OdooApiError(
        `Odoo returned no binary data for ${model}.${field}`,
        "protocol",
        200,
        false
      );
    const size = binarySize(data);
    if (!Number.isSafeInteger(size) || size < 0 || size > maxBytes)
      throw new OdooApiError(
        `Odoo binary field exceeds the ${maxBytes}-byte limit`,
        "protocol",
        200,
        false
      );
    return { data, size };
  }
  /** Reads an ir.attachment payload and its declared MIME type under a byte budget. */
  public async readAttachment(recordId: OdooId, maxBytes: number): Promise<OdooBinaryContent> {
    const row = (await this.models.read("ir.attachment", [recordId], ["datas", "mimetype"]))[0];
    const data = row?.datas;
    if (typeof data !== "string" || !data)
      throw new OdooApiError("Odoo returned no attachment data", "protocol", 200, false);
    const size = binarySize(data);
    if (!Number.isSafeInteger(size) || size < 0 || size > maxBytes)
      throw new OdooApiError(
        `Odoo attachment exceeds the ${maxBytes}-byte limit`,
        "protocol",
        200,
        false
      );
    return {
      data,
      size,
      ...(typeof row.mimetype === "string" && row.mimetype.trim() ? { mimeType: row.mimetype } : {})
    };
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
