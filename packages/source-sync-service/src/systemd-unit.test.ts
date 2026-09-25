import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";

describe("source sync systemd unit", () => {
  it("runs the daemon as a restricted service user with graceful restart and secret injection", async () => {
    const unit = await readFile(
      new URL("../../../infra/systemd/openbeatz-source-sync.service", import.meta.url),
      "utf8"
    );

    expect(unit).toContain("User=openbeatz-source-sync");
    expect(unit).toContain("Group=openbeatz-source-sync");
    expect(unit).toContain("EnvironmentFile=/etc/openbeatz/source-sync.env");
    expect(unit).toContain(
      "ExecStart=/usr/bin/node /opt/openbeatz/source-sync-service/dist/cli.cjs daemon"
    );
    expect(unit).toContain("Restart=on-failure");
    expect(unit).toContain("KillSignal=SIGTERM");
    expect(unit).toContain("NoNewPrivileges=true");
    expect(unit).toContain("ProtectSystem=strict");
    expect(unit).toContain("ProtectHome=true");
    expect(unit).not.toMatch(/^(?:Environment|EnvironmentFile)=.*(?:TOKEN|API_KEY)=/m);
  });
});
