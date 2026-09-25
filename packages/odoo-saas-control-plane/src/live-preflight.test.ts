import { describe, expect, it } from "vitest";
import { ValidationError } from "@openbeatz/integration-core";
import { OdooJson2TransportError } from "@openbeatz/odoo-client";
import {
  classifyOdooSaasJson2LivePreflightFailure,
  parseOdooSaasJson2LivePreflightConfig,
  runOdooSaasJson2LivePreflight,
  type OdooSaasJson2LivePreflightTransport
} from "./live-preflight.js";
import { parseOdooSaasPolicy } from "./contracts.js";

const policy = parseOdooSaasPolicy({
  requestCapabilityField: "x_studio_capability",
  requestCampaignField: "x_studio_mailing",
  requestStatusField: "x_studio_status",
  requestApprovalField: "x_studio_approval_status",
  requestProposalField: "x_studio_proposal",
  requestEvidenceField: "x_studio_evidence",
  requestSuggestedActionsField: "x_studio_suggested_actions",
  requestProviderField: "x_studio_provider",
  requestCorrelationField: "x_studio_correlation_id",
  campaignFields: ["state", "total"]
});

const metadataFor = (field: string) => {
  if (field === "create_uid") return { type: "many2one", relation: "res.users", readonly: true };
  if (field === "x_studio_mailing")
    return { type: "many2one", relation: "mailing.mailing", readonly: false };
  if (["x_studio_status", "x_studio_approval_status", "state", "mailing_type"].includes(field))
    return { type: "selection", readonly: false };
  if (["x_studio_proposal", "x_studio_evidence", "x_studio_suggested_actions"].includes(field))
    return { type: "text", readonly: false };
  if (["total", "sent", "delivered", "opened", "clicked", "bounced"].includes(field))
    return { type: "integer", readonly: true };
  return { type: "char", readonly: false };
};

const expectedAccess = (
  request: Parameters<OdooSaasJson2LivePreflightTransport["execute"]>[0]
): boolean =>
  request.method === "has_access" &&
  (request.model === "x_openbeatz_ai_request"
    ? request.kwargs.operation === "read" || request.kwargs.operation === "write"
    : request.kwargs.operation === "read");

describe("runOdooSaasJson2LivePreflight", () => {
  it("classifies unavailable JSON-2 endpoints without serializing transport details", () => {
    expect(
      classifyOdooSaasJson2LivePreflightFailure(
        new OdooJson2TransportError("Odoo JSON-2 request failed with HTTP 404", 404, "transport")
      )
    ).toBe("odoo_json2_endpoint_not_found");
  });

  it("accepts the minimum secret-manager environment without provider credentials", () => {
    expect(
      parseOdooSaasJson2LivePreflightConfig({
        OPENBEATZ_ODOO_URL: "https://openbeatz.odoo.com",
        OPENBEATZ_ODOO_BOT_API_KEY: "odoo-api-key-not-in-report",
        OPENBEATZ_AI_ODOO_POLICY_JSON: JSON.stringify(policy)
      })
    ).toMatchObject({
      odooUrl: "https://openbeatz.odoo.com",
      odooDatabase: undefined,
      policy: { requestModel: "x_openbeatz_ai_request", campaignModel: "mailing.mailing" }
    });
  });

  it("checks ACLs and configured fields without reading records or exposing metadata", async () => {
    const calls: unknown[] = [];
    const transport: OdooSaasJson2LivePreflightTransport = {
      execute: (request) => {
        calls.push(request);
        if (request.method === "has_access") return Promise.resolve(expectedAccess(request));
        const fields = request.kwargs.allfields;
        return Promise.resolve(
          Object.fromEntries(fields.map((field) => [field, metadataFor(field)]))
        );
      }
    };

    await expect(
      runOdooSaasJson2LivePreflight({
        transport,
        policy,
        odooUrl: "https://openbeatz.odoo.com",
        databaseConfigured: false
      })
    ).resolves.toEqual({
      status: "ready",
      odoo: { origin: "https://openbeatz.odoo.com", databaseConfigured: false },
      permissions: {
        requestRead: true,
        requestWrite: true,
        campaignRead: true,
        requestCreate: false,
        requestUnlink: false,
        campaignCreate: false,
        campaignWrite: false,
        campaignUnlink: false
      }
    });

    expect(calls).toEqual([
      {
        model: "x_openbeatz_ai_request",
        method: "has_access",
        kwargs: { ids: [], operation: "read" }
      },
      {
        model: "x_openbeatz_ai_request",
        method: "has_access",
        kwargs: { ids: [], operation: "write" }
      },
      {
        model: "mailing.mailing",
        method: "has_access",
        kwargs: { ids: [], operation: "read" }
      },
      {
        model: "x_openbeatz_ai_request",
        method: "has_access",
        kwargs: { ids: [], operation: "create" }
      },
      {
        model: "x_openbeatz_ai_request",
        method: "has_access",
        kwargs: { ids: [], operation: "unlink" }
      },
      {
        model: "mailing.mailing",
        method: "has_access",
        kwargs: { ids: [], operation: "create" }
      },
      {
        model: "mailing.mailing",
        method: "has_access",
        kwargs: { ids: [], operation: "write" }
      },
      {
        model: "mailing.mailing",
        method: "has_access",
        kwargs: { ids: [], operation: "unlink" }
      },
      {
        model: "x_openbeatz_ai_request",
        method: "fields_get",
        kwargs: {
          allfields: [
            "create_uid",
            "x_studio_capability",
            "x_studio_mailing",
            "x_studio_status",
            "x_studio_approval_status",
            "x_studio_proposal",
            "x_studio_evidence",
            "x_studio_suggested_actions",
            "x_studio_provider",
            "x_studio_correlation_id"
          ],
          attributes: ["type", "relation", "readonly"]
        }
      },
      {
        model: "mailing.mailing",
        method: "fields_get",
        kwargs: {
          allfields: ["state", "total"],
          attributes: ["type", "relation", "readonly"]
        }
      }
    ]);
  });

  it("fails closed when a configured Studio request field is absent", async () => {
    const transport: OdooSaasJson2LivePreflightTransport = {
      execute: (request) => {
        if (request.method === "has_access") return Promise.resolve(expectedAccess(request));
        const fields = request.kwargs.allfields.filter((field) => field !== "x_studio_proposal");
        return Promise.resolve(
          Object.fromEntries(fields.map((field) => [field, metadataFor(field)]))
        );
      }
    };
    await expect(
      runOdooSaasJson2LivePreflight({
        transport,
        policy,
        odooUrl: "https://openbeatz.odoo.com",
        databaseConfigured: false
      })
    ).rejects.toBeInstanceOf(ValidationError);
  });

  it("fails closed when an approved campaign metric disappears", async () => {
    const transport: OdooSaasJson2LivePreflightTransport = {
      execute: (request) => {
        if (request.method === "has_access") return Promise.resolve(expectedAccess(request));
        const fields = request.kwargs.allfields.filter(
          (field) => request.model !== "mailing.mailing" || field !== "total"
        );
        return Promise.resolve(
          Object.fromEntries(fields.map((field) => [field, metadataFor(field)]))
        );
      }
    };
    await expect(
      runOdooSaasJson2LivePreflight({
        transport,
        policy,
        odooUrl: "https://openbeatz.odoo.com",
        databaseConfigured: false
      })
    ).rejects.toBeInstanceOf(ValidationError);
  });

  it("rejects a Studio campaign link pointing at the wrong model", async () => {
    const transport: OdooSaasJson2LivePreflightTransport = {
      execute: (request) => {
        if (request.method === "has_access") return Promise.resolve(expectedAccess(request));
        return Promise.resolve(
          Object.fromEntries(
            request.kwargs.allfields.map((field) => [
              field,
              field === "x_studio_mailing"
                ? { type: "many2one", relation: "res.partner" }
                : { type: "char" }
            ])
          )
        );
      }
    };
    await expect(
      runOdooSaasJson2LivePreflight({
        transport,
        policy,
        odooUrl: "https://openbeatz.odoo.com",
        databaseConfigured: false
      })
    ).rejects.toBeInstanceOf(ValidationError);
  });

  it("rejects a Studio output field with the wrong type", async () => {
    const transport: OdooSaasJson2LivePreflightTransport = {
      execute: (request) => {
        if (request.method === "has_access") return Promise.resolve(expectedAccess(request));
        return Promise.resolve(
          Object.fromEntries(
            request.kwargs.allfields.map((field) => [
              field,
              field === "x_studio_evidence"
                ? { type: "binary", readonly: false }
                : metadataFor(field)
            ])
          )
        );
      }
    };
    await expect(
      runOdooSaasJson2LivePreflight({
        transport,
        policy,
        odooUrl: "https://openbeatz.odoo.com",
        databaseConfigured: false
      })
    ).rejects.toBeInstanceOf(ValidationError);
  });

  it("rejects a read-only proposal target despite model write access", async () => {
    const transport: OdooSaasJson2LivePreflightTransport = {
      execute: (request) => {
        if (request.method === "has_access") return Promise.resolve(expectedAccess(request));
        return Promise.resolve(
          Object.fromEntries(
            request.kwargs.allfields.map((field) => [
              field,
              field === "x_studio_proposal" ? { type: "text", readonly: true } : metadataFor(field)
            ])
          )
        );
      }
    };
    await expect(
      runOdooSaasJson2LivePreflight({
        transport,
        policy,
        odooUrl: "https://openbeatz.odoo.com",
        databaseConfigured: false
      })
    ).rejects.toBeInstanceOf(ValidationError);
  });

  it("rejects a campaign metric that is not numeric", async () => {
    const transport: OdooSaasJson2LivePreflightTransport = {
      execute: (request) => {
        if (request.method === "has_access") return Promise.resolve(expectedAccess(request));
        return Promise.resolve(
          Object.fromEntries(
            request.kwargs.allfields.map((field) => [
              field,
              field === "total" ? { type: "char", readonly: true } : metadataFor(field)
            ])
          )
        );
      }
    };
    await expect(
      runOdooSaasJson2LivePreflight({
        transport,
        policy,
        odooUrl: "https://openbeatz.odoo.com",
        databaseConfigured: false
      })
    ).rejects.toBeInstanceOf(ValidationError);
  });

  it("fails closed when a required permission is not granted", async () => {
    const transport: OdooSaasJson2LivePreflightTransport = {
      execute: () => Promise.resolve(false)
    };
    await expect(
      runOdooSaasJson2LivePreflight({
        transport,
        policy,
        odooUrl: "https://openbeatz.odoo.com",
        databaseConfigured: false
      }).catch(classifyOdooSaasJson2LivePreflightFailure)
    ).resolves.toBe("odoo_json2_permission_missing");
  });

  it("rejects a non-boolean model access response", async () => {
    const transport: OdooSaasJson2LivePreflightTransport = {
      execute: () => Promise.resolve("true")
    };
    await expect(
      runOdooSaasJson2LivePreflight({
        transport,
        policy,
        odooUrl: "https://openbeatz.odoo.com",
        databaseConfigured: false
      }).catch(classifyOdooSaasJson2LivePreflightFailure)
    ).resolves.toBe("configuration_or_policy_invalid");
  });

  it.each([
    ["request create", "x_openbeatz_ai_request", "create"],
    ["request unlink", "x_openbeatz_ai_request", "unlink"],
    ["campaign create", "mailing.mailing", "create"],
    ["campaign write", "mailing.mailing", "write"],
    ["campaign unlink", "mailing.mailing", "unlink"]
  ] as const)("rejects unexpected %s access", async (_label, model, operation) => {
    const transport: OdooSaasJson2LivePreflightTransport = {
      execute: (request) =>
        Promise.resolve(
          request.method === "has_access"
            ? expectedAccess(request) ||
                (request.model === model && request.kwargs.operation === operation)
            : Object.fromEntries(
                request.kwargs.allfields.map((field) => [field, metadataFor(field)])
              )
        )
    };
    await expect(
      runOdooSaasJson2LivePreflight({
        transport,
        policy,
        odooUrl: "https://openbeatz.odoo.com",
        databaseConfigured: false
      }).catch(classifyOdooSaasJson2LivePreflightFailure)
    ).resolves.toBe("odoo_json2_excessive_permission");
  });
});
