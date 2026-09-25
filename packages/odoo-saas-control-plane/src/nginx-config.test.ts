import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";

describe("Odoo SaaS control-plane Nginx reference configuration", () => {
  it("terminates TLS, proxies only the documented routes, and rejects every other path", async () => {
    const config = await readFile(
      new URL("../../../infra/nginx/openbeatz-odoo-saas-control-plane.conf", import.meta.url),
      "utf8"
    );

    expect(config).toContain("listen 443 ssl http2;");
    expect(config).toContain("ssl_protocols TLSv1.2 TLSv1.3;");
    expect(config).toContain("client_max_body_size 16k;");
    expect(config).toContain("location = /healthz");
    expect(config).toContain("location = /readyz");
    expect(config).toContain("location ~ ^/v1/webhooks/odoo/[A-Za-z0-9_-]{32,512}$");
    expect(config).toContain("location ~ ^/v1/oauth/callback/[a-z0-9][a-z0-9_-]{0,63}$");
    expect(config).toContain("location ~ ^/v1/oauth/connections/[a-z0-9][a-z0-9_-]{0,63}$");
    expect(config).toContain("location / {\n        return 404;");
    expect(config).toContain("proxy_pass http://127.0.0.1:3000;");
    expect(config).not.toMatch(/location\s+\/\s*\{\s*proxy_pass/m);
  });
});
