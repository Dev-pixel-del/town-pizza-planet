$ErrorActionPreference = 'Stop'
Set-Location (Split-Path -Parent $PSScriptRoot)
$secret = Read-Host 'Enter password for tpp_staging (not production)' -AsSecureString
$ptr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secret)
try { $encoded = [Uri]::EscapeDataString([Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr)) } finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr) }
$vars = @{
  TPP_STAGING='1'; NODE_ENV='development'; PORT='3100'; REQUIRE_MONGODB='true';
  MONGODB_URI="mongodb+srv://tpp_staging:${encoded}@townpizzaplanet.tvydrgd.mongodb.net/tpp_staging?authSource=admin&appName=TPPStaging";
  ADMIN_PASSWORD=''; OWNER_PHONE=''; STORE_PHONE=''; WEBHOOK_NOTIFIER_URL=''; WEBHOOK_NOTIFIER_SECRET='';
  TPP_LEGACY_WEBHOOK='0'; TPP_PRODUCTION_STAFF='1'; TPP_LOCAL_STAFF='0'; TPP_LOCAL_OTP='0';
  PUBLIC_ORDER_URL='http://localhost:3100'; TPP_PUBLIC_ORIGIN='http://localhost:3100'; STORE_NAME='Town Pizza Planet STAGING';
  RENDER=''; RENDER_SERVICE_ID=''; RENDER_EXTERNAL_URL=''; RESTRICT_HOURS='false'; TPP_LOCAL_OSRM_URL='';
}
# Random, ephemeral local-only admin password; display it to the operator, not in logs sent to support.
$vars.ADMIN_PASSWORD = [Guid]::NewGuid().ToString('N')
$prior=@{}
try {
 foreach($key in $vars.Keys){$prior[$key]=[Environment]::GetEnvironmentVariable($key,'Process');[Environment]::SetEnvironmentVariable($key,$vars[$key],'Process')}
 # Preflight verifies the local .env contains no unexpected keys.
 node scripts/staging-preflight-v15.cjs
 if($LASTEXITCODE -ne 0){throw 'Staging preflight failed. Server not started.'}
 Write-Host 'Staging admin password (keep private):' $vars.ADMIN_PASSWORD
 Write-Host 'Staging is at http://localhost:3100/order/ ; Ctrl+C stops it.'
 node scripts/staging-server-v15.cjs
} finally {
 foreach($key in $prior.Keys){[Environment]::SetEnvironmentVariable($key,$prior[$key],'Process')}
 $encoded=$null; $secret.Dispose(); $vars.Clear()
}
