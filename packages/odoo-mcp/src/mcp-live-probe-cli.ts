import {
  classifyOdooMcpLiveProbeFailure,
  createOdooMcpLiveProbeClient,
  parseOdooMcpLiveProbeConfig,
  runOdooMcpLiveProbe
} from "./mcp-live-probe.js";

const main = async (): Promise<void> => {
  try {
    const config = parseOdooMcpLiveProbeConfig();
    const report = await runOdooMcpLiveProbe({
      client: createOdooMcpLiveProbeClient(config),
      odooUrl: config.odooUrl
    });
    process.stdout.write(
      `${JSON.stringify({ event: "openbeatz.odoo_mcp_live_probe", ...report })}\n`
    );
  } catch (error) {
    process.stdout.write(
      `${JSON.stringify({
        event: "openbeatz.odoo_mcp_live_probe_failed",
        failureCode: classifyOdooMcpLiveProbeFailure(error)
      })}\n`
    );
    process.exitCode = 1;
  }
};

void main();
