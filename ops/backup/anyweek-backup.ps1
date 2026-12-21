<#
AnyWeek production backup. Prepared for engineering review.

Exports the anyweek-prod database with the project's Supabase CLI, following
Supabase's "Backup and Restore using the CLI" guide: roles, schema and data,
the migration history (supabase_migrations), and the auth schema so that the
custom trigger on auth.users can be restored. It then checks that the export
covers every table, row, Auth user, trigger, policy, RLS setting, function and
grant that a read-only catalog query reports, bundles the files with a manifest,
encrypts the bundle with AES-256 (GnuPG from Git for Windows), verifies that
the encrypted file decrypts to the identical bundle, and only then deletes every
plaintext file.

It prints counts, object names and results only: never passwords,
passphrases, row contents or personal data. Passwords and the passphrase are
read privately and cleared in a finally block, even when the script fails.
If anything fails, it stops and deletes the plaintext it created.

Usage (Windows PowerShell 5.1, from any folder):
  powershell -ExecutionPolicy Bypass -File anyweek-backup.ps1
Test mode against a disposable local container only (never production):
  -FixtureContainer <name> -FixtureNetwork <name>  (see test-fixture.sh)
#>
[CmdletBinding()]
param(
  [string]$BackupRoot = "C:\AnyWeekBackups",
  [string]$FixtureContainer,
  [string]$FixtureNetwork
)
Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

# The repository that holds this script (ops/backup), for its Supabase CLI.
$Repo = (Resolve-Path (Join-Path $PSScriptRoot "..\..")).Path
$Here = Split-Path -Parent $MyInvocation.MyCommand.Path
# SHA-256 of the anyweek-prod project URL, so the target is checked exactly
# without the project reference appearing in this file.
$ProductionUrlSha256 = "3d61ad918587c198c76569f67c32bced8f1702c561de79947bc212c790bce904"
$Gpg = "C:\Program Files\Git\usr\bin\gpg.exe"
$GpgConf = "C:\Program Files\Git\usr\bin\gpgconf.exe"
$Tar = Join-Path $env:SystemRoot "System32\tar.exe"
$Node = (Get-Command node -ErrorAction Stop).Source
$SupabaseJs = Join-Path $Repo "node_modules\supabase\dist\supabase.js"
$Fixture = [bool]$FixtureContainer
$DumpFiles = @("roles.sql", "schema.sql", "acl.sql", "data.sql", "history_schema.sql", "history_data.sql", "auth_schema.sql", "auth_custom.sql")

# ------------------------------------------------------------------ helpers
function Write-Step([string]$Text) { Write-Host "-> $Text" }
function Fail([string]$Text) { throw [System.InvalidOperationException]::new($Text) }

function Format-Arg([string]$Value) {
  if ($Value -notmatch '[\s"]') { return $Value }
  $escaped = $Value -replace '(\\*)"', '$1$1\"' -replace '(\\+)$', '$1$1'
  return '"' + $escaped + '"'
}

$script:Secrets = New-Object System.Collections.Generic.List[string]
function Hide([string]$Text) {
  if ($null -eq $Text) { return "" }
  foreach ($secret in $script:Secrets) { if ($secret) { $Text = $Text.Replace($secret, "<hidden>") } }
  $Text = $Text -replace 'postgres(ql)?://[^\s"]+', '<connection>'
  $Text = $Text -replace '[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}', '<email>'
  $Text = $Text -replace '\b[a-z]{20}\b', '<ref>'
  return $Text
}

# Runs a program without a shell. Secrets go only to the child's environment
# or standard input. Fails on a non-zero exit, showing a masked error tail.
function Invoke-Native {
  param(
    [string]$File, [string[]]$Arguments, [string]$Label,
    [hashtable]$Environment = @{}, [string]$InputText,
    [string]$WorkingDirectory = $Repo, [switch]$HashOutput, [switch]$AllowFailure
  )
  $psi = New-Object System.Diagnostics.ProcessStartInfo
  $psi.FileName = $File
  $psi.Arguments = (($Arguments | ForEach-Object { Format-Arg $_ }) -join " ")
  $psi.UseShellExecute = $false
  $psi.RedirectStandardInput = $true
  $psi.RedirectStandardOutput = $true
  $psi.RedirectStandardError = $true
  $psi.CreateNoWindow = $true
  $psi.WorkingDirectory = $WorkingDirectory
  foreach ($key in $Environment.Keys) { $psi.EnvironmentVariables[$key] = $Environment[$key] }
  $process = [System.Diagnostics.Process]::Start($psi)
  $errTask = $process.StandardError.ReadToEndAsync()
  $hash = $null; $outTask = $null; $stdout = $null
  if (-not $HashOutput) { $outTask = $process.StandardOutput.ReadToEndAsync() }
  if ($InputText) { $process.StandardInput.Write($InputText) }
  $process.StandardInput.Close()
  if ($HashOutput) {
    # Hashes the output as it streams; it is never written to disk.
    $sha = [System.Security.Cryptography.SHA256]::Create()
    try { $hash = ([BitConverter]::ToString($sha.ComputeHash($process.StandardOutput.BaseStream)) -replace "-", "").ToLowerInvariant() }
    finally { $sha.Dispose() }
  }
  $process.WaitForExit()
  $stderr = $errTask.Result
  if (-not $HashOutput) { $stdout = $outTask.Result }
  $code = $process.ExitCode
  $process.Dispose()
  if ($code -ne 0 -and -not $AllowFailure) {
    $tail = (Hide $stderr).Trim() -split "`n" | Select-Object -Last 3
    Fail "$Label failed (exit $code): $($tail -join ' | ')"
  }
  if ($HashOutput) { return [pscustomobject]@{ Hash = $hash; Err = $stderr; Code = $code } }
  return [pscustomobject]@{ Out = $stdout; Err = $stderr; Code = $code }
}

function Get-FileSha256([string]$Path) { (Get-FileHash -LiteralPath $Path -Algorithm SHA256).Hash.ToLowerInvariant() }
function Get-TextSha256([string]$Text) {
  $sha = [System.Security.Cryptography.SHA256]::Create()
  try { ([BitConverter]::ToString($sha.ComputeHash([Text.Encoding]::UTF8.GetBytes($Text))) -replace "-", "").ToLowerInvariant() }
  finally { $sha.Dispose() }
}

# BitLocker or Device Encryption must protect the drive. Elevated sessions use
# Get-BitLockerVolume; otherwise the shell's protection state must read 1 (on).
function Assert-DriveProtected([string]$Path) {
  $drive = [System.IO.Path]::GetPathRoot([System.IO.Path]::GetFullPath($Path)).TrimEnd("\")
  try {
    $volume = Get-BitLockerVolume -MountPoint $drive -ErrorAction Stop
    if ("$($volume.ProtectionStatus)" -eq "On") { Write-Step "$drive is protected by BitLocker."; return }
    Fail "$drive is not protected by BitLocker (protection status: $($volume.ProtectionStatus))."
  } catch [System.InvalidOperationException] { throw }
  catch {
    $state = (New-Object -ComObject Shell.Application).NameSpace("$drive\").Self.ExtendedProperty("System.Volume.BitLockerProtection")
    if ("$state" -eq "1") { Write-Step "$drive is protected by BitLocker or Device Encryption."; return }
    Fail ("$drive protection could not be confirmed (Windows reports state $state; 1 means on). " +
      "Check with 'manage-bde -status $drive' in an administrator PowerShell, or run this script as administrator.")
  }
}

function Assert-OutsideSyncAndRepo([string]$Path) {
  $full = [System.IO.Path]::GetFullPath($Path).TrimEnd("\") + "\"
  $blocked = @($Repo, $env:OneDrive, $env:OneDriveConsumer, $env:OneDriveCommercial) | Where-Object { $_ }
  foreach ($root in $blocked) {
    if ($full.StartsWith(([System.IO.Path]::GetFullPath($root).TrimEnd("\") + "\"), [StringComparison]::OrdinalIgnoreCase)) {
      Fail "The backup folder must be outside the repository and OneDrive."
    }
  }
  if ($full -match '\\OneDrive') { Fail "The backup folder must not be in a OneDrive folder." }
}

function Read-Secret([string]$Prompt) {
  $secure = Read-Host -Prompt $Prompt -AsSecureString
  $bstr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
  try { return [Runtime.InteropServices.Marshal]::PtrToStringBSTR($bstr) }
  finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr); $secure.Dispose() }
}

# The CLI's own words when it falls back to a temporary login role in the database.
$LoginRolePattern = 'temporary login role|Initialising login role|login role\.\.\.|cli_login_'
function Invoke-Supabase([string[]]$Arguments, [string]$Label) {
  $env2 = @{ SUPABASE_TELEMETRY_DISABLED = "1"; DO_NOT_TRACK = "1" }
  if ($script:DbPassword) { $env2["SUPABASE_DB_PASSWORD"] = $script:DbPassword }
  $result = Invoke-Native -File $Node -Arguments (@($SupabaseJs) + $Arguments + @("--agent", "no", "--workdir", $script:CliWorkdir)) -Label $Label -Environment $env2
  if ($result.Err -match $LoginRolePattern) { Fail "${Label}: the Supabase CLI used a temporary login role instead of the password. Stop and report this; do not retry." }
  return $result
}

function Get-Catalog([string]$Label) {
  $sqlPath = Join-Path $Here "catalog.sql"
  if ($Fixture) {
    $result = Invoke-Native -File "docker" -Arguments @("exec", "-i", $FixtureContainer, "psql", "-U", "postgres", "-d", "postgres", "-X", "-qAt", "-v", "ON_ERROR_STOP=1") -InputText ([IO.File]::ReadAllText($sqlPath)) -Label $Label
    $json = $result.Out.Trim()
  } else {
    $env2 = @{ SUPABASE_TELEMETRY_DISABLED = "1"; DO_NOT_TRACK = "1" }
    $result = Invoke-Native -File $Node -Arguments @($SupabaseJs, "db", "query", "--read-only", "--remote=$($script:ProjectRef)", "-f", $sqlPath, "--output-format", "json", "--agent", "no", "--workdir", $script:CliWorkdir) -Environment $env2 -Label $Label
    $text = $result.Out
    $start = $text.IndexOf("["); $end = $text.LastIndexOf("]")
    if ($start -lt 0 -or $end -le $start) { Fail "$Label returned no JSON." }
    $rows = ConvertFrom-Json $text.Substring($start, $end - $start + 1)
    return @($rows)[0].r
  }
  return ConvertFrom-Json $json
}

function Q([string]$Name) { '"?' + [regex]::Escape($Name) + '"?' }

# Counts the rows in each COPY ... FROM stdin block, without keeping any row.
function Get-CopyCounts([string]$Path) {
  $counts = @{}; $current = $null
  foreach ($line in [IO.File]::ReadLines($Path)) {
    if ($null -eq $current) {
      if ($line -match '^COPY "?([A-Za-z0-9_]+)"?\."?([A-Za-z0-9_]+)"? .*FROM stdin;$') { $current = "$($Matches[1]).$($Matches[2])"; $counts[$current] = 0 }
    } elseif ($line -eq '\.') { $current = $null }
    else { $counts[$current]++ }
  }
  return $counts
}

$script:Checks = New-Object System.Collections.Generic.List[object]
function Add-Check([string]$Name, [int]$Expected, [int]$Found, [string[]]$Missing = @()) {
  $ok = ($Expected -eq $Found) -and ($Missing.Count -eq 0)
  $script:Checks.Add([pscustomobject]@{ Check = $Name; Expected = $Expected; Found = $Found; Result = $(if ($ok) { "PASS" } else { "FAIL" }) })
  if (-not $ok -and $Missing.Count) { Write-Host ("   missing in {0}: {1}" -f $Name, (($Missing | Select-Object -First 10) -join ", ")) }
}

# ------------------------------------------------------------------ main
$script:DbPassword = $null
$passphrase = $null
$script:ProjectRef = $null
$folder = $null
$gnupgHome = $null
$completed = $false
try {
  Write-Host "AnyWeek backup$(if ($Fixture) { ' (TEST MODE: local fixture container)' })"
  # 1. Tools and disk protection.
  foreach ($tool in @($Gpg, $GpgConf, $Tar, $SupabaseJs, (Join-Path $Here "catalog.sql"))) {
    if (-not (Test-Path -LiteralPath $tool)) { Fail "Missing: $tool" }
  }
  Invoke-Native -File "docker" -Arguments @("info", "--format", "{{.ServerVersion}}") -Label "Docker check (is Docker Desktop running and unpaused?)" | Out-Null
  Assert-OutsideSyncAndRepo $BackupRoot
  foreach ($path in @($BackupRoot, $env:TEMP)) {
    if ($Fixture) {
      # Fictional data only: report the disk check without enforcing it.
      try { Assert-DriveProtected $path } catch { Write-Step "TEST MODE, not enforced for fictional data: $($_.Exception.Message)" }
    } else { Assert-DriveProtected $path }
  }

  # 2. Target, confirmed before any credential is requested.
  if ($Fixture) {
    if ($FixtureContainer -notmatch '^anyweek-fixture-src-[a-z0-9]+$' -or $FixtureNetwork -notmatch '^anyweek-fixture-net-[a-z0-9]+$') { Fail "Test mode accepts only anyweek-fixture-* names." }
    $ports = (Invoke-Native -File "docker" -Arguments @("port", $FixtureContainer) -Label "Fixture port check").Out
    if ($ports.Trim()) { Fail "The fixture container publishes ports; refusing." }
    $internal = (Invoke-Native -File "docker" -Arguments @("network", "inspect", "-f", "{{.Internal}}", $FixtureNetwork) -Label "Fixture network check").Out.Trim()
    if ($internal -ne "true") { Fail "The fixture network must be internal." }
    $fixturePassword = (Invoke-Native -File "docker" -Arguments @("inspect", "-f", "{{range .Config.Env}}{{println .}}{{end}}", $FixtureContainer) -Label "Fixture inspect").Out -split "`n" | Where-Object { $_ -like "POSTGRES_PASSWORD=*" } | ForEach-Object { $_.Substring(18).Trim() }
    $script:Secrets.Add($fixturePassword)
    $remote = "postgresql://postgres:$fixturePassword@${FixtureContainer}:5432/postgres"
    Write-Step "Target: local fixture container (test only)."
  } else {
    $ref = (Read-Host -Prompt "anyweek-prod project reference (20 letters)").Trim()
    if ($ref -notmatch '^[a-z]{20}$') { Fail "That is not a project reference." }
    if ((Get-TextSha256 "https://$ref.supabase.co") -ne $ProductionUrlSha256) { Fail "That project is not anyweek-prod." }
    $link = Join-Path $Repo "supabase\.temp\project-ref"
    if ((Test-Path $link) -and ((Get-Content -Raw $link).Trim() -eq $ref)) { Fail "That is the development project." }
    $script:ProjectRef = $ref; $script:Secrets.Add($ref)
    Write-Step "Target confirmed: anyweek-prod."
    if ((Read-Host -Prompt "Type anyweek-prod to continue") -ne "anyweek-prod") { Fail "Target not confirmed." }
  }

  # 3. Unique folder outside the repository and OneDrive, readable only by you.
  $stamp = Get-Date -Format "yyyyMMdd-HHmmss"
  $suffix = -join ((1..6) | ForEach-Object { "{0:x}" -f (Get-Random -Maximum 16) })
  $name = "anyweek-$(if ($Fixture) { 'fixture' } else { 'prod' })-$stamp-$suffix"
  $folder = Join-Path $BackupRoot $name
  if (Test-Path -LiteralPath $folder) { Fail "The backup folder already exists." }
  New-Item -ItemType Directory -Path $folder | Out-Null
  Invoke-Native -File "icacls.exe" -Arguments @($folder, "/inheritance:r", "/grant:r", "$($env:USERDOMAIN)\$($env:USERNAME):(OI)(CI)F") -Label "Folder permissions" | Out-Null
  $script:CliWorkdir = Join-Path $folder "cli"
  New-Item -ItemType Directory -Path (Join-Path $script:CliWorkdir "supabase\.temp") | Out-Null
  if (-not $Fixture) {
    # The Supabase CLI reads SUPABASE_DB_PASSWORD only for the linked project;
    # for an ad-hoc project reference it ignores it and creates a temporary
    # login role in the database instead. Production is therefore linked in this
    # private, temporary CLI folder only; the repository's own link is untouched.
    [IO.File]::WriteAllText((Join-Path $script:CliWorkdir "supabase\.temp\project-ref"), $script:ProjectRef)
    $remote = $null
  }
  Write-Step "Backup folder: $folder"

  # 4. Secrets, read privately.
  if (-not $Fixture) {
    $script:DbPassword = Read-Secret "anyweek-prod database password (hidden)"
    if (-not $script:DbPassword) { Fail "The database password is required." }
    $script:Secrets.Add($script:DbPassword)
  }
  if ($Fixture -and $env:ANYWEEK_FIXTURE_PASSPHRASE) { $passphrase = $env:ANYWEEK_FIXTURE_PASSPHRASE }
  else {
    $passphrase = Read-Secret "Backup encryption passphrase, at least 16 characters (hidden)"
    $again = Read-Secret "Repeat the passphrase (hidden)"
    if ($passphrase -cne $again) { $again = $null; Fail "The passphrases do not match." }
    $again = $null
  }
  if ($passphrase.Length -lt 16) { Fail "The passphrase must have at least 16 characters." }
  $script:Secrets.Add($passphrase)

  # Before connecting, a dry run must show that the CLI will use the password.
  if (-not $Fixture) {
    $probe = Invoke-Supabase -Arguments @("db", "dump", "--remote", "--dry-run", "--debug", "-f", (Join-Path $script:CliWorkdir "dry-run.sql")) -Label "Password check (dry run)"
    if ($probe.Err -notmatch 'Using database password from SUPABASE_DB_PASSWORD') { Fail "The Supabase CLI did not confirm that it will use the database password. Nothing was exported." }
    Write-Step "The CLI will connect with the database password, not a temporary login role."
  }

  # 5. Read-only catalog before the export.
  Write-Step "Reading the catalog (read-only)."
  $before = Get-Catalog "Catalog before export"

  # 6. Export, as in Supabase's guide, plus the auth schema.
  $network = @(); if ($Fixture) { $network = @("--network-id", $FixtureNetwork) }
  $target = $(if ($remote) { "--remote=$remote" } else { "--remote" })
  $dumps = @(
    @(@("db", "dump", $target, "--role-only", "-f", (Join-Path $folder "roles.sql")), "Roles export"),
    @(@("db", "dump", $target, "-f", (Join-Path $folder "schema.sql")), "Schema export"),
    @(@("db", "dump", $target, "--data-only", "--use-copy", "-x", "storage.buckets_vectors", "-x", "storage.vector_indexes", "-f", (Join-Path $folder "data.sql")), "Data export"),
    @(@("db", "dump", $target, "--schema", "supabase_migrations", "-f", (Join-Path $folder "history_schema.sql")), "Migration history schema export"),
    @(@("db", "dump", $target, "--data-only", "--use-copy", "--schema", "supabase_migrations", "-f", (Join-Path $folder "history_data.sql")), "Migration history data export"),
    @(@("db", "dump", $target, "--schema", "auth", "-f", (Join-Path $folder "auth_schema.sql")), "Auth schema export")
  )
  foreach ($dump in $dumps) {
    Write-Step $dump[1]
    Invoke-Supabase -Arguments ($dump[0] + $network) -Label $dump[1] | Out-Null
  }

  # 7. Read-only catalog after the export: nothing may have changed meanwhile.
  $after = Get-Catalog "Catalog after export"
  if ((ConvertTo-Json @($before.cli_login_roles) -Depth 3 -Compress) -ne (ConvertTo-Json @($after.cli_login_roles) -Depth 3 -Compress)) {
    Fail "The Supabase CLI created or renewed a temporary login role during the export. Stop and report this; do not retry."
  }
  if ((ConvertTo-Json $before.data -Depth 5 -Compress) -ne (ConvertTo-Json $after.data -Depth 5 -Compress)) {
    Fail "Data changed during the export. Run the backup again when nobody is using AnyWeek."
  }
  # Temporary CLI login roles are not part of AnyWeek and must not be restored.
  $rolesPath = Join-Path $folder "roles.sql"
  $roleLines = [IO.File]::ReadAllLines($rolesPath)
  $kept = @($roleLines | Where-Object { $_ -notmatch 'cli_login_' })
  [IO.File]::WriteAllLines($rolesPath, [string[]]$kept)
  $droppedRoleLines = $roleLines.Count - $kept.Count
  if ($droppedRoleLines) { Write-Step "Left out $droppedRoleLines line(s) about temporary CLI login roles from roles.sql." }

  # 8. Coverage, checked against the catalog without printing any row.
  Write-Step "Checking coverage."
  $schema = [IO.File]::ReadAllText((Join-Path $folder "schema.sql"))
  $authSchema = [IO.File]::ReadAllText((Join-Path $folder "auth_schema.sql"))
  $counts = Get-CopyCounts (Join-Path $folder "data.sql")
  $historyCounts = Get-CopyCounts (Join-Path $folder "history_data.sql")

  $tables = @($before.tables)
  $missing = @($tables | Where-Object { $schema -notmatch ('CREATE TABLE (IF NOT EXISTS )?' + (Q $_.s) + '\.' + (Q $_.t) + '\s*\(') } | ForEach-Object { "$($_.s).$($_.t)" })
  Add-Check "Tables (public, private)" $tables.Count ($tables.Count - $missing.Count) $missing

  $rls = @($tables | Where-Object { $_.rls })
  $missing = @($rls | Where-Object { $schema -notmatch ('ALTER TABLE (ONLY )?' + (Q $_.s) + '\.' + (Q $_.t) + ' ENABLE ROW LEVEL SECURITY') } | ForEach-Object { "$($_.s).$($_.t)" })
  Add-Check "Row-level security" $rls.Count ($rls.Count - $missing.Count) $missing

  $policies = @($before.policies)
  $missing = @($policies | Where-Object { $schema -notmatch ('CREATE POLICY ' + (Q $_.p) + ' ON ' + (Q $_.s) + '\.' + (Q $_.t)) } | ForEach-Object { $_.p })
  Add-Check "Policies" $policies.Count ($policies.Count - $missing.Count) $missing

  $appTriggers = @($before.triggers | Where-Object { $_.s -ne "auth" })
  $missing = @($appTriggers | Where-Object { $schema -notmatch ('CREATE (OR REPLACE )?TRIGGER ' + (Q $_.g) + '\s[^;]*\sON ' + (Q $_.s) + '\.' + (Q $_.t)) } | ForEach-Object { $_.g })
  Add-Check "Triggers (public, private)" $appTriggers.Count ($appTriggers.Count - $missing.Count) $missing

  # Custom triggers on auth tables are restored separately (Supabase's guide).
  $authTriggers = @($before.triggers | Where-Object { $_.s -eq "auth" })
  $custom = New-Object System.Collections.Generic.List[string]
  $missing = @()
  foreach ($trigger in $authTriggers) {
    $match = [regex]::Match($authSchema, '(?m)^CREATE (OR REPLACE )?TRIGGER ' + (Q $trigger.g) + '\s[^;]*\sON ' + (Q $trigger.s) + '\.' + (Q $trigger.t) + '[^;]*;')
    if ($match.Success) { $custom.Add($match.Value) } else { $missing += $trigger.g }
  }
  Add-Check "Custom triggers on auth tables" $authTriggers.Count $custom.Count $missing
  [IO.File]::WriteAllText((Join-Path $folder "auth_custom.sql"), "-- Custom triggers on auth tables. Apply after schema.sql.`n" + (($custom | ForEach-Object { $_ }) -join "`n") + "`n")

  # A new Supabase database grants anon, authenticated and service_role
  # privileges on new tables and functions by default, and the dump never
  # revokes them. acl.sql removes those defaults in the application schemas and
  # reapplies exactly the dump's own GRANT and REVOKE statements.
  $aclLines = @([regex]::Matches($schema, '(?m)^(GRANT|REVOKE) [^\r\n]*;\r?$') | ForEach-Object { $_.Value.TrimEnd() })
  $acl = @(
    "-- Exact privileges for the application schemas. Apply right after schema.sql.",
    "REVOKE ALL ON ALL TABLES IN SCHEMA public, unitools_private FROM anon, authenticated, service_role;",
    "REVOKE ALL ON ALL SEQUENCES IN SCHEMA public, unitools_private FROM anon, authenticated, service_role;",
    "REVOKE ALL ON ALL FUNCTIONS IN SCHEMA public, unitools_private FROM anon, authenticated, service_role;"
  ) + $aclLines
  [IO.File]::WriteAllText((Join-Path $folder "acl.sql"), (($acl -join "`n") + "`n"))
  $grantTotal = @($before.table_grants).Count + @($before.column_grants).Count + @($before.function_grants).Count
  Add-Check "Privilege statements saved (acl.sql)" ([int]($grantTotal -gt 0)) ([int]($aclLines.Count -gt 0))

  $functionNames = @($before.functions | ForEach-Object { "$($_.s).$($_.f)" } | Sort-Object -Unique)
  $missing = @($functionNames | Where-Object { $parts = $_.Split("."); $schema -notmatch ('CREATE (OR REPLACE )?FUNCTION ' + (Q $parts[0]) + '\.' + (Q $parts[1]) + '\s*\(') })
  Add-Check "Functions (public, private)" $functionNames.Count ($functionNames.Count - $missing.Count) $missing

  $grants = @($before.table_grants)
  $missing = @($grants | Where-Object { $schema -notmatch ('GRANT [^;]*\b(' + $_.p + '|ALL)\b[^;(]* ON TABLE ' + (Q $_.s) + '\.' + (Q $_.t) + ' TO ' + (Q $_.r) + ';') } | ForEach-Object { "$($_.p) on $($_.s).$($_.t) to $($_.r)" })
  Add-Check "Table grants" $grants.Count ($grants.Count - $missing.Count) $missing

  $columnGrants = @($before.column_grants)
  $missing = @($columnGrants | Where-Object { $schema -notmatch ('GRANT [^;]*\b' + $_.p + '\s*\([^)]*\)[^;]* ON TABLE ' + (Q $_.s) + '\.' + (Q $_.t) + ' TO ' + (Q $_.r) + ';') } | ForEach-Object { "$($_.p) on $($_.s).$($_.t) to $($_.r)" })
  Add-Check "Column grants" $columnGrants.Count ($columnGrants.Count - $missing.Count) $missing

  $functionGrants = @($before.function_grants)
  $missing = @($functionGrants | Where-Object { $schema -notmatch ('GRANT [^;]* ON FUNCTION ' + (Q $_.s) + '\.' + (Q $_.f) + '\([^;]*\) TO ' + (Q $_.r) + ';') } | ForEach-Object { "$($_.s).$($_.f) to $($_.r)" })
  Add-Check "Function grants" $functionGrants.Count ($functionGrants.Count - $missing.Count) $missing

  # Every row of every application, private and Auth table, and the migration history.
  $rowTables = @($before.data | Where-Object { $_.s -ne "supabase_migrations" })
  $expectedRows = 0; $foundRows = 0; $missing = @()
  foreach ($table in $rowTables) {
    $key = "$($table.s).$($table.t)"; $found = 0
    if ($counts.ContainsKey($key)) { $found = $counts[$key] }
    $expectedRows += [int]$table.n; $foundRows += $found
    if ($found -ne [int]$table.n) { $missing += "$key ($found of $($table.n))" }
  }
  Add-Check "Rows (application, private, auth.users, auth.identities)" $expectedRows $foundRows $missing
  $authUsers = @($before.data | Where-Object { $_.s -eq "auth" -and $_.t -eq "users" })[0]
  $foundUsers = 0; if ($counts.ContainsKey("auth.users")) { $foundUsers = $counts["auth.users"] }
  Add-Check "Auth users" ([int]$authUsers.n) $foundUsers

  $history = @($before.migrations)
  $foundHistory = 0; if ($historyCounts.ContainsKey("supabase_migrations.schema_migrations")) { $foundHistory = $historyCounts["supabase_migrations.schema_migrations"] }
  Add-Check "Migration history" $history.Count $foundHistory
  if ((Get-Item (Join-Path $folder "roles.sql")).Length -eq 0) { Add-Check "Roles file" 1 0 @("roles.sql is empty") } else { Add-Check "Roles file" 1 1 }

  $script:Checks | Format-Table -AutoSize | Out-String | Write-Host
  if (@($script:Checks | Where-Object { $_.Result -ne "PASS" }).Count) { Fail "Coverage check failed. Nothing was kept." }

  # 9. Manifest, bundle and archive integrity.
  $manifest = [ordered]@{
    created = (Get-Date).ToUniversalTime().ToString("o")
    target = $(if ($Fixture) { "fixture" } else { "anyweek-prod" })
    guide = "Supabase: Backup and Restore using the CLI (roles, schema, data, migration history, auth customizations)"
    restore_order = @("roles.sql", "schema.sql", "acl.sql", "auth_custom.sql", "SET session_replication_role = replica", "data.sql", "then: history_schema.sql, history_data.sql")
    files = [ordered]@{}
    catalog = $before
  }
  foreach ($file in $DumpFiles) { $path = Join-Path $folder $file; $manifest.files[$file] = [ordered]@{ sha256 = (Get-FileSha256 $path); bytes = (Get-Item $path).Length } }
  [IO.File]::WriteAllText((Join-Path $folder "manifest.json"), (ConvertTo-Json $manifest -Depth 8))
  $members = @($DumpFiles) + @("manifest.json")
  $bundle = Join-Path $folder "$name.tar.gz"
  Write-Step "Bundling."
  Invoke-Native -File $Tar -Arguments (@("-czf", $bundle, "-C", $folder) + $members) -Label "Bundle" | Out-Null
  $listed = @((Invoke-Native -File $Tar -Arguments @("-tzf", $bundle) -Label "Bundle listing").Out -split "`r?`n" | Where-Object { $_ })
  if ((@($listed | Sort-Object) -join "|") -ne (@($members | Sort-Object) -join "|")) { Fail "The bundle does not list exactly the expected files." }
  $bundleSha = Get-FileSha256 $bundle

  # 10. Encrypt with AES-256 and prove the encrypted file decrypts to the same bundle.
  Write-Step "Encrypting (AES-256)."
  $gnupgHome = Join-Path $folder "gnupg"
  New-Item -ItemType Directory -Path $gnupgHome | Out-Null
  $encrypted = "$bundle.gpg"
  $gpgCommon = @("--homedir", $gnupgHome, "--batch", "--yes", "--pinentry-mode", "loopback", "--passphrase-fd", "0", "--no-symkey-cache")
  Invoke-Native -File $Gpg -Arguments ($gpgCommon + @("--symmetric", "--cipher-algo", "AES256", "--s2k-mode", "3", "--s2k-digest-algo", "SHA512", "--s2k-count", "65011712", "--compress-algo", "none", "-o", $encrypted, $bundle)) -InputText "$passphrase`n" -Label "Encryption" | Out-Null
  $check = Invoke-Native -File $Gpg -Arguments ($gpgCommon + @("--decrypt", $encrypted)) -InputText "$passphrase`n" -HashOutput -Label "Decryption check"
  if ($check.Hash -ne $bundleSha) { Fail "The encrypted file does not decrypt to the same bundle." }
  if ($check.Err -notmatch 'AES256') { Fail "The encrypted file does not report AES-256." }
  $wrong = Invoke-Native -File $Gpg -Arguments ($gpgCommon + @("--decrypt", "-o", "NUL", $encrypted)) -InputText "not-the-passphrase-$suffix`n" -AllowFailure -Label "Wrong-passphrase check"
  if ($wrong.Code -eq 0) { Fail "The encrypted file opened with a wrong passphrase." }
  Write-Step "Verified: AES-256, decrypts to the identical bundle, wrong passphrase refused."

  # 11. Delete every plaintext file; keep only the encrypted file and its checksum.
  $encryptedSha = Get-FileSha256 $encrypted
  [IO.File]::WriteAllText("$encrypted.sha256", "$encryptedSha  $(Split-Path -Leaf $encrypted)`n")
  $completed = $true
} finally {
  $script:DbPassword = $null
  $passphrase = $null
  if ($gnupgHome -and (Test-Path -LiteralPath $gnupgHome)) {
    Invoke-Native -File $GpgConf -Arguments @("--homedir", $gnupgHome, "--kill", "all") -AllowFailure -Label "Stop gpg-agent" | Out-Null
  }
  if ($folder -and (Test-Path -LiteralPath $folder)) {
    Get-ChildItem -LiteralPath $folder -Force | Where-Object { -not ($completed -and $_.Name -like "*.tar.gz.gpg*") } | Remove-Item -Recurse -Force
    $left = @(Get-ChildItem -LiteralPath $folder -Force | ForEach-Object { $_.Name })
    if (-not $completed) {
      if ($left.Count -eq 0) { Remove-Item -LiteralPath $folder -Force }
      Write-Host "FAILED. Plaintext files were deleted. Nothing was kept."
    }
  }
  $script:Secrets.Clear()
  [GC]::Collect()
}

$final = Get-ChildItem -LiteralPath $folder -Force
Write-Host ""
Write-Host "Backup complete."
foreach ($item in $final) { Write-Host ("  {0}  ({1:N0} bytes)" -f $item.FullName, $item.Length) }
Write-Host "Next: copy the .gpg file and its .sha256 to the offline USB drive. Keep the passphrase in your password manager."
