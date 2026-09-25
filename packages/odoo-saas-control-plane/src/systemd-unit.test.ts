import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";

describe("Odoo SaaS control-plane systemd unit", () => {
  it("uses a restricted service account, redacted preflight, and one explicit persistent-data path", async () => {
    const unit = await readFile(
      new URL("../../../infra/systemd/openbeatz-odoo-saas-control-plane.service", import.meta.url),
      "utf8"
    );

    expect(unit).toContain("User=openbeatz-ai");
    expect(unit).toContain("Group=openbeatz-ai");
    expect(unit).toContain("EnvironmentFile=/etc/openbeatz/odoo-ai-control-plane.env");
    expect(unit).toContain(
      "ExecStartPre=/usr/bin/node /opt/openbeatz/odoo-saas-control-plane/dist/preflight-cli.cjs"
    );
    expect(unit).toContain(
      "ExecStart=/usr/bin/node /opt/openbeatz/odoo-saas-control-plane/dist/cli.cjs"
    );
    expect(unit).toContain("Restart=on-failure");
    expect(unit).toContain("KillSignal=SIGTERM");
    expect(unit).toContain("TimeoutStopSec=30s");
    expect(unit).toContain("UMask=0077");
    expect(unit).toContain("NoNewPrivileges=true");
    expect(unit).toContain("ProtectSystem=strict");
    expect(unit).toContain("ProtectHome=true");
    expect(unit).toContain("ReadWritePaths=/var/lib/openbeatz-ai");
    expect(unit).not.toMatch(/^(?:Environment|EnvironmentFile)=.*(?:TOKEN|API_KEY|SECRET|KEY)=/m);
  });
});
