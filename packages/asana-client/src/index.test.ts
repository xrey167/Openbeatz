import { createCursor, type HttpRequest, type HttpTransport } from "@openbeatz/integration-core";
import { describe, expect, it } from "vitest";
import { AsanaClient } from "./api/index.js";

describe("AsanaClient", () => {
  it("uses offset pagination and parses full task details without exposing a write operation", async () => {
    const requests: HttpRequest[] = [];
    const transport: HttpTransport = {
      request: (request, schema) => {
        requests.push(request);
        return Promise.resolve(
          schema.parse(
            request.path === "/tasks/42"
              ? { data: { gid: "42", name: "Plan pilot", completed: false } }
              : {
                  data: [{ gid: "42", name: "Plan pilot", completed: false }],
                  next_page: { offset: "next" }
                }
          )
        );
      }
    };
    const client = new AsanaClient(transport);
    await expect(
      client.projects.tasks("project-1", { limit: 10, cursor: createCursor("cursor-1") })
    ).resolves.toMatchObject({ items: [{ gid: "42" }], nextCursor: "next" });
    await expect(client.tasks.get("42")).resolves.toMatchObject({ gid: "42", name: "Plan pilot" });
    expect(requests[0]).toMatchObject({
      method: "GET",
      path: "/projects/project-1/tasks",
      query: { limit: 10, offset: "cursor-1" }
    });
    expect(requests[0]?.query?.opt_fields).toContain("assignee.gid");
    expect(requests[1]).toMatchObject({ method: "GET", path: "/tasks/42" });
    expect(requests[1]?.query?.opt_fields).toContain("notes");
  });
});
