[CmdletBinding()]
param(
  [string]$OdooUrl,
  [string]$OdooDatabase,
  [string]$OdooLogin,
  [int]$Port = 3000,
  [string[]]$AllowedModel = @("res.partner")
)

$ErrorActionPreference = "Stop"

function Read-RequiredText([string]$Name, [string]$CurrentValue) {
  if ($CurrentValue) { return $CurrentValue.Trim() }
  $value = Read-Host $Name
  if (-not $value -or -not $value.Trim()) { throw "$Name is required." }
  return $value.Trim()
}

function Convert-SecureValue([Security.SecureString]$Value, [Collections.Generic.List[IntPtr]]$AllocatedBstrs) {
  $pointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($Value)
  $AllocatedBstrs.Add($pointer)
  return [Runtime.InteropServices.Marshal]::PtrToStringBSTR($pointer)
}

$OdooUrl = Read-RequiredText "Odoo demo URL (HTTPS)" $OdooUrl
$OdooDatabase = Read-RequiredText "Odoo database" $OdooDatabase
$OdooLogin = Read-RequiredText "Odoo integration login" $OdooLogin
try {
  $parsedUrl = [Uri]$OdooUrl
  if ($parsedUrl.Scheme -ne "https" -or $parsedUrl.UserInfo -or $parsedUrl.Query -or $parsedUrl.Fragment) {
    throw "OdooUrl must be a credential-free HTTPS URL without a query or fragment."
  }
} catch {
  throw "OdooUrl must be a valid credential-free HTTPS URL."
}
if ($Port -lt 1 -or $Port -gt 65535) { throw "Port must be between 1 and 65535." }
if ($AllowedModel.Count -lt 1 -or ($AllowedModel | Where-Object { $_ -notmatch '^[A-Za-z0-9_]+(\.[A-Za-z0-9_]+)+$' })) {
  throw "AllowedModel must contain one or more exact Odoo model names."
}

$credentialInput = Read-Host -AsSecureString "Odoo API key for the integration user"
$gatewayInput = Read-Host -AsSecureString "Temporary local MCP bearer token (at least 32 characters)"
$allocatedBstrs = [Collections.Generic.List[IntPtr]]::new()
$managedVariables = @("PORT", "BIND_HOST", "ODOO_URL", "ODOO_DATABASE", "ODOO_LOGIN", "ODOO_CREDENTIAL", "MCP_GATEWAY_BEARER_TOKEN", "ODOO_MCP_POLICY_JSON")
$previousValues = @{}
foreach ($name in $managedVariables) { $previousValues[$name] = [Environment]::GetEnvironmentVariable($name, "Process") }

try {
  $credential = Convert-SecureValue $credentialInput $allocatedBstrs
  $gatewayToken = Convert-SecureValue $gatewayInput $allocatedBstrs
  if ($gatewayToken.Length -lt 32) { throw "The temporary local MCP bearer token must contain at least 32 characters." }

  $policy = @{
    models = $AllowedModel
    allowCreate = $false
    allowWrite = $false
    allowDelete = $false
    allowModelMethods = $false
  } | ConvertTo-Json -Compress
  $env:PORT = $Port.ToString([Globalization.CultureInfo]::InvariantCulture)
  $env:BIND_HOST = "127.0.0.1"
  $env:ODOO_URL = $OdooUrl
  $env:ODOO_DATABASE = $OdooDatabase
  $env:ODOO_LOGIN = $OdooLogin
  $env:ODOO_CREDENTIAL = $credential
  $env:MCP_GATEWAY_BEARER_TOKEN = $gatewayToken
  $env:ODOO_MCP_POLICY_JSON = $policy

  Write-Host "Starting the read-only Odoo MCP bridge on http://127.0.0.1:$Port/mcp. Press Ctrl+C to stop."
  pnpm dev:odoo-demo-bridge
  exit $LASTEXITCODE
} finally {
  foreach ($name in $managedVariables) {
    if ($null -eq $previousValues[$name]) { Remove-Item "Env:$name" -ErrorAction SilentlyContinue }
    else { [Environment]::SetEnvironmentVariable($name, $previousValues[$name], "Process") }
  }
  foreach ($pointer in $allocatedBstrs) { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($pointer) }
}
