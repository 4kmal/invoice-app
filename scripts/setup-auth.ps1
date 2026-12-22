# One-time setup for Better Auth (worker/auth.ts). Run from the project folder:
#   powershell -ExecutionPolicy Bypass -File scripts\setup-auth.ps1
#
# It asks for each secret (input is hidden), then:
#   1. writes .dev.vars for local dev (gitignored)
#   2. creates the Hyperdrive connection to Supabase and puts its id in wrangler.jsonc
#   3. stores the secrets in the live invoice-app Worker
# Nothing is printed or saved anywhere else.

$ErrorActionPreference = 'Stop'
Set-Location (Split-Path $PSScriptRoot -Parent)

function Read-Secret([string]$prompt, [bool]$optional = $false) {
  while ($true) {
    $secure = Read-Host -AsSecureString $prompt
    $bstr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
    try { $value = [Runtime.InteropServices.Marshal]::PtrToStringAuto($bstr).Trim() }
    finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr) }
    if ($value -or $optional) { return $value }
    Write-Host '  This one is required.' -ForegroundColor Yellow
  }
}

Write-Host ''
Write-Host 'Better Auth setup for invoice-app' -ForegroundColor Cyan
Write-Host 'Checking you are logged in to Cloudflare...'
npx wrangler whoami | Out-Null
if ($LASTEXITCODE -ne 0) { Write-Host 'Run "npx wrangler login" first, then run this again.' -ForegroundColor Red; exit 1 }

Write-Host ''
Write-Host '1/4  Supabase -> Connect -> Session pooler -> URI, with your database password filled in' -ForegroundColor Cyan
Write-Host '     (looks like postgresql://postgres.pojgvkyzeyqpmsbimgcv:PASSWORD@aws-....pooler.supabase.com:5432/postgres)'
$dbUrl = Read-Secret '     Connection string'
if ($dbUrl -notmatch '^postgres(ql)?://') { Write-Host 'That does not look like a postgresql:// URI.' -ForegroundColor Red; exit 1 }
if ($dbUrl -match '\[YOUR-[A-Z-]*PASSWORD\]') { Write-Host 'Replace [YOUR-DATABASE-PASSWORD] with your actual database password.' -ForegroundColor Red; exit 1 }

Write-Host ''
Write-Host '2/4  Google Cloud -> Clients -> "Invoice App (Better Auth)" -> Client secret (shown when created)' -ForegroundColor Cyan
$googleSecret = Read-Secret '     Google client secret'

Write-Host ''
Write-Host '3/4  Supabase -> Settings -> JWT Keys -> Legacy JWT Secret -> Reveal, then copy' -ForegroundColor Cyan
$jwtSecret = Read-Secret '     Supabase JWT secret'

Write-Host ''
Write-Host '4/4  Resend API key (optional: press Enter to skip; emails are then only logged)' -ForegroundColor Cyan
$resendKey = Read-Secret '     Resend API key' $true

$bytes = New-Object byte[] 32
[Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
$authSecret = [Convert]::ToBase64String($bytes)

# 1. .dev.vars (UTF-8 without BOM so wrangler reads the first line)
$lines = @(
  'APP_URL=http://localhost:5173',
  "BETTER_AUTH_SECRET=$authSecret",
  "GOOGLE_CLIENT_SECRET=$googleSecret",
  "SUPABASE_JWT_SECRET=$jwtSecret",
  "RESEND_API_KEY=$resendKey",
  "CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_DB=$dbUrl"
)
[IO.File]::WriteAllText((Join-Path (Get-Location) '.dev.vars'), ($lines -join "`n") + "`n", (New-Object Text.UTF8Encoding($false)))
Write-Host ''
Write-Host 'Wrote .dev.vars' -ForegroundColor Green

# 2. Hyperdrive
$config = Get-Content wrangler.jsonc -Raw
if ($config -match 'REPLACE_WITH_HYPERDRIVE_ID') {
  Write-Host 'Creating Hyperdrive "invoice-app-db"...'
  $out = npx wrangler hyperdrive create invoice-app-db "--connection-string=$dbUrl" 2>&1 | Out-String
  $m = [regex]::Match($out, '"?id"?\s*[:=]\s*"([0-9a-f]{32})"')
  if (-not $m.Success) {
    Write-Host ($out -replace [regex]::Escape($dbUrl), '<connection string>') -ForegroundColor Red
    Write-Host 'Could not create Hyperdrive (see above). Fix it and run this script again.' -ForegroundColor Red
    exit 1
  }
  $config = $config -replace 'REPLACE_WITH_HYPERDRIVE_ID', $m.Groups[1].Value
  [IO.File]::WriteAllText((Join-Path (Get-Location) 'wrangler.jsonc'), $config, (New-Object Text.UTF8Encoding($false)))
  Write-Host "Hyperdrive created; id saved in wrangler.jsonc" -ForegroundColor Green
} else {
  Write-Host 'wrangler.jsonc already has a Hyperdrive id; skipping.' -ForegroundColor Yellow
}

# 3. Worker secrets (one bulk upload from a temp file that is deleted right after)
$secrets = @{
  BETTER_AUTH_SECRET   = $authSecret
  GOOGLE_CLIENT_SECRET = $googleSecret
  SUPABASE_JWT_SECRET  = $jwtSecret
}
if ($resendKey) { $secrets.RESEND_API_KEY = $resendKey }
$tmp = Join-Path $env:TEMP ("invoice-app-secrets-" + [guid]::NewGuid() + '.json')
try {
  [IO.File]::WriteAllText($tmp, ($secrets | ConvertTo-Json), (New-Object Text.UTF8Encoding($false)))
  Write-Host 'Storing secrets in the invoice-app Worker...'
  npx wrangler secret bulk $tmp --name invoice-app
  if ($LASTEXITCODE -ne 0) { throw 'wrangler secret bulk failed' }
} finally {
  Remove-Item $tmp -Force -ErrorAction SilentlyContinue
}

Write-Host ''
Write-Host 'All set. Tell Claude "done" so it can start the dev server and run the migration.' -ForegroundColor Green
