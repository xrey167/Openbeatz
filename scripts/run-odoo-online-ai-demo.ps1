[CmdletBinding()]
param(
  [ValidatePattern("^https://")]
  [string]$OdooUrl = "https://openbeatz.odoo.com",
  [string]$EnvironmentFile = ".env"
)

$ErrorActionPreference = "Stop"

if (-not (Test-Path -LiteralPath $EnvironmentFile -PathType Leaf)) {
  throw "The environment file '$EnvironmentFile' was not found. Store only the Odoo MCP bot credential there."
}

# This is configuration, not a secret. It mirrors the reviewed, aggregate-only Studio schema on
# openbeatz.odoo.com. Keep it in source control so a presentation cannot accidentally broaden it.
$policy = [ordered]@{
  requestCapabilityField = "x_studio_capability"
  requestCampaignField = "x_studio_mailing"
  requestStatusField = "x_studio_status"
  requestApprovalField = "x_studio_approval_status"
  requestProposalField = "x_studio_proposal"
  requestEvidenceField = "x_studio_evidence"
  requestSuggestedActionsField = "x_studio_suggested_actions"
  requestProviderField = "x_studio_provider"
  requestCorrelationField = "x_studio_correlation_id"
  campaignFields = @("state", "mailing_type", "total", "sent", "delivered", "opened", "clicked", "bounced")
  maximumContextBytes = 16384
} | ConvertTo-Json -Compress

$env:OPENBEATZ_ODOO_URL = $OdooUrl
$env:OPENBEATZ_ODOO_MCP_URL = $OdooUrl
$env:OPENBEATZ_AI_ODOO_POLICY_JSON = $policy

pnpm --filter @openbeatz/odoo-mcp build
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

pnpm --filter @openbeatz/odoo-saas-control-plane build
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

node --env-file=$EnvironmentFile packages/odoo-mcp/dist/mcp-live-probe-cli.js
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

node --env-file=$EnvironmentFile packages/odoo-saas-control-plane/dist/native-mcp-live-preflight-cli.js
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

node packages/odoo-saas-control-plane/dist/demo-cli.js
exit $LASTEXITCODE
