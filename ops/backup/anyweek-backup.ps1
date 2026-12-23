<#
AnyWeek production backup. Prepared for engineering review.

Exports the anyweek-prod database with the project's Supabase CLI, following
Supabase's "Backup and Restore using the CLI" guide: roles, schema and data,
the migration history (supabase_migrations), and the auth schema so that the
custom trigger on auth.users can be restored. The data export holds AnyWeek's
data only: the public, unitools_private and auth schemas. Supabase's own
Storage, Realtime and Vault tables are recreated by a new project's services,
so the backup instead checks that they hold nothing but those services'
migration records, and stops otherwise. It then checks that the export
covers every table, row, Auth user, trigger, policy, RLS setting, function and
grant that a read-only catalog query reports, bundles the files with a manifest,
encrypts the bundle with AES-256 (GnuPG from Git for Windows), verifies that
the encrypted file decrypts to the identical bundle, and only then deletes every
plaintext file.

It prints counts, object names and results only: never passwords,
passphrases, tokens, row contents or personal data. Passwords and the
passphrase are read privately and cleared in a finally block, even when the
script fails. Error messages are masked, and the one debug-mode call never
prints its output. If anything fails, it stops and deletes the plaintext it
created. It only ever deletes inside the backup folder it created itself, and
checks afterwards that nothing but the encrypted file and its checksum is left.

Docker: only the local Windows Docker Desktop engine is accepted, since the
CLI's export containers run there. The active context's endpoint must be Docker
Desktop's local named pipe (DOCKER_HOST must not be set), and it is pinned for
the whole run.

Temporary login roles: given the database password and a linked project, the
Supabase CLI uses the password. Without them it would create or renew a
temporary cli_login_* role on the database. The script provides both, then
watches for the fallback in three ways, all of which can only notice it once
the CLI has chosen it: it stops the CLI the moment the CLI announces a
temporary login role (before the CLI asks Supabase for one, in testing); a
debug-mode dry run must announce the password before anything is exported; and
a read-only snapshot of cli_login_* roles is compared after every CLI call. Any
of them stops the backup with a message to report it: a role may by then have
been created or renewed on production.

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
# The project's pinned Supabase CLI binary, run directly rather than through its
# npm wrapper (which only starts this binary), so it can be stopped instantly.
$SupabaseExe = @(Resolve-Path (Join-Path $Repo "node_modules\.pnpm\@supabase+cli-windows-x64@*\node_modules\@supabase\cli-windows-x64\bin\supabase.exe") -ErrorAction SilentlyContinue | ForEach-Object { $_.Path })
if ($SupabaseExe.Count -ne 1) { throw "Expected exactly one installed Supabase CLI binary (found $($SupabaseExe.Count)). Run pnpm install." }
$SupabaseExe = $SupabaseExe[0]
$Fixture = [bool]$FixtureContainer
# Schemas whose rows the data export holds, and the only tables elsewhere that
# may hold rows: each Supabase service's record of its own migrations.
$DataSchemas = @("public", "unitools_private", "auth")
$ServiceMigrationTables = @("storage.migrations", "realtime.schema_migrations", "supabase_functions.migrations")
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
  foreach ($secret in $script:Secrets) {
    if ($secret) { $Text = $Text.Replace($secret, "<hidden>").Replace([Uri]::EscapeDataString($secret), "<hidden>") }
  }
  $Text = $Text -replace 'postgres(ql)?://[^\s"]+', '<connection>'
  $Text = $Text -replace '(?i)\b([A-Z_]*(PASSWORD|SECRET|TOKEN|KEY|PASSPHRASE))\s*[=:]\s*[^\s"]+', '$1=<hidden>'
  $Text = $Text -replace '(?i)\bBearer\s+[^\s"]+', 'Bearer <hidden>'
  $Text = $Text -replace '(?i)\bAuthorization:\s+(?!Bearer <hidden>)[^\s"]+', 'Authorization: <hidden>'
  $Text = $Text -replace 'eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+', '<jwt>'
  $Text = $Text -replace 'sbp_[A-Za-z0-9_]+', '<token>'
  $Text = $Text -replace '[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}', '<email>'
  $Text = $Text -replace '\b[a-z]{20}\b', '<ref>'
  return $Text
}

# Runs a program without a shell. Secrets go only to the child's environment
# or standard input. Fails on a non-zero exit, showing a masked error tail, or
# no output at all with -HideErrors. With -AbortPattern it reads the error
# stream line by line and kills the process at the first matching line.
function Invoke-Native {
  param(
    [string]$File, [string[]]$Arguments, [string]$Label,
    [hashtable]$Environment = @{}, [string]$InputText,
    [string]$WorkingDirectory = $Repo, [switch]$HashOutput, [switch]$AllowFailure,
    [string]$AbortPattern, [switch]$HideErrors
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
  $aborted = $false
  if ($AbortPattern) {
    $outTask = $process.StandardOutput.ReadToEndAsync()
    if ($InputText) { $process.StandardInput.Write($InputText) }
    $process.StandardInput.Close()
    $lines = New-Object System.Text.StringBuilder
    while ($null -ne ($line = $process.StandardError.ReadLine())) {
      [void]$lines.AppendLine($line)
      if ($line -match $AbortPattern) { $aborted = $true; try { $process.Kill() } catch { }; break }
    }
    if ($aborted) { [void]$lines.Append($process.StandardError.ReadToEnd()) }
    $process.WaitForExit()
    $code = $process.ExitCode; $stdout = $outTask.Result; $stderr = $lines.ToString()
    $process.Dispose()
    if ($code -ne 0 -and -not $AllowFailure) {
      if ($HideErrors) { Fail "$Label failed (exit $code); its output is not shown because it ran in debug mode." }
      Fail "$Label failed (exit $code): $(((Hide $stderr).Trim() -split "`n" | Select-Object -Last 3) -join ' | ')"
    }
    return [pscustomobject]@{ Out = $stdout; Err = $stderr; Code = $code; Aborted = $aborted }
  }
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
    if ($HideErrors) { Fail "$Label failed (exit $code); its output is not shown." }
    $tail = (Hide $stderr).Trim() -split "`n" | Select-Object -Last 3
    Fail "$Label failed (exit $code): $($tail -join ' | ')"
  }
  if ($HashOutput) { return [pscustomobject]@{ Hash = $hash; Err = $stderr; Code = $code } }
  return [pscustomobject]@{ Out = $stdout; Err = $stderr; Code = $code; Aborted = $false }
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

# Docker must be the local Windows Docker Desktop engine: the restore keeps
# backup data in it, and the backup's exports stream through it. The endpoint
# is resolved as docker and the Supabase CLI resolve it (DOCKER_HOST, then
# DOCKER_CONTEXT, then the current context) and accepted only if it is Docker
# Desktop's local named pipe and the engine there reports Docker Desktop with
# Linux containers. It is then pinned in DOCKER_HOST for every later docker and
# Supabase CLI call of this run; Restore-DockerEnvironment undoes that.
$LocalDockerEndpoints = @("npipe:////./pipe/dockerDesktopLinuxEngine", "npipe:////./pipe/docker_engine")
$script:SavedDockerEnv = $null
$script:DockerVerified = $false
function Assert-LocalDockerEngine {
  if ($env:DOCKER_HOST) { Fail "DOCKER_HOST is set ($(Hide $env:DOCKER_HOST)). Only the local Docker Desktop engine is accepted; unset DOCKER_HOST." }
  $context = (Invoke-Native -File "docker" -Arguments @("context", "show") -Label "Docker context").Out.Trim()
  $endpoint = (Invoke-Native -File "docker" -Arguments @("context", "inspect", "--format", "{{.Endpoints.docker.Host}}", $context) -Label "Docker context endpoint").Out.Trim()
  if ($endpoint -notin $LocalDockerEndpoints) { Fail "The active Docker context '$context' points to '$(Hide $endpoint)', not the local Docker Desktop engine. Run 'docker context use desktop-linux'." }
  $engine = (Invoke-Native -File "docker" -Arguments @("--host", $endpoint, "info", "--format", "{{.OperatingSystem}}|{{.OSType}}") -Label "Docker check (is Docker Desktop running and unpaused?)").Out.Trim()
  if ($engine -ne "Docker Desktop|linux") { Fail "The engine at $endpoint reports '$engine', not Docker Desktop with Linux containers." }
  $script:SavedDockerEnv = @{ DOCKER_HOST = $env:DOCKER_HOST; DOCKER_CONTEXT = $env:DOCKER_CONTEXT }
  $env:DOCKER_HOST = $endpoint
  Remove-Item Env:DOCKER_CONTEXT -ErrorAction SilentlyContinue
  $script:DockerVerified = $true
  Write-Step "Docker: context '$context', endpoint $endpoint, Docker Desktop with Linux containers; pinned for this run."
}
function Restore-DockerEnvironment {
  if (-not $script:SavedDockerEnv) { return }
  foreach ($name in @($script:SavedDockerEnv.Keys)) {
    $value = $script:SavedDockerEnv[$name]
    if ($value) { Set-Item -Path "Env:$name" -Value $value } else { Remove-Item -Path "Env:$name" -ErrorAction SilentlyContinue }
  }
  $script:SavedDockerEnv = $null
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
$LoginRoleStop = "Stop and report this; do not retry. A temporary cli_login_* role may now exist or have been renewed on production, so it has to be disabled there."

# Runs a read-only SQL file and returns its single JSON value. Fixture mode uses
# psql in the fixture container as supabase_read_only_user; production uses the CLI's read-only query
# through the Supabase Management API, which needs no database login (and is
# watched for the login-role fallback all the same).
function Invoke-ReadOnlyQuery([string]$SqlFile, [string]$Label) {
  $sqlPath = Join-Path $Here $SqlFile
  if ($Fixture) {
    # As production's read-only query role, so the fixture sees what production sees.
    $sql = "SET ROLE supabase_read_only_user;`n" + [IO.File]::ReadAllText($sqlPath)
    $result = Invoke-Native -File "docker" -Arguments @("exec", "-i", $FixtureContainer, "psql", "-U", "supabase_admin", "-d", "postgres", "-X", "-qAt", "-v", "ON_ERROR_STOP=1") -InputText $sql -Label $Label
    return ConvertFrom-Json $result.Out.Trim()
  }
  $env2 = @{ SUPABASE_TELEMETRY_DISABLED = "1"; DO_NOT_TRACK = "1" }
  $result = Invoke-Native -File $SupabaseExe -Arguments @("db", "query", "--read-only", "--remote=$($script:ProjectRef)", "-f", $sqlPath, "--output-format", "json", "--agent", "no", "--workdir", $script:CliWorkdir) -Environment $env2 -Label $Label -AbortPattern $LoginRolePattern
  if ($result.Aborted -or $result.Err -match $LoginRolePattern) { Fail "${Label}: the Supabase CLI announced a temporary login role. $LoginRoleStop" }
  $text = $result.Out
  $start = $text.IndexOf("["); $end = $text.LastIndexOf("]")
  if ($start -lt 0 -or $end -le $start) { Fail "$Label returned no JSON." }
  $rows = ConvertFrom-Json $text.Substring($start, $end - $start + 1)
  return @($rows)[0].r
}
function Get-Catalog([string]$Label) { return Invoke-ReadOnlyQuery "catalog.sql" $Label }
function Get-LoginRoles([string]$Label) { return (ConvertTo-Json @((Invoke-ReadOnlyQuery "login-roles.sql" $Label).cli_login_roles) -Depth 4 -Compress) }

# Runs one CLI command that can reach the database. The CLI is stopped at the
# first sign of the login-role fallback; afterwards, whatever happened, the
# cli_login_* roles must still match the snapshot taken before the first call.
function Invoke-Supabase([string[]]$Arguments, [string]$Label, [switch]$HideErrors) {
  $env2 = @{ SUPABASE_TELEMETRY_DISABLED = "1"; DO_NOT_TRACK = "1" }
  if ($script:DbPassword) { $env2["SUPABASE_DB_PASSWORD"] = $script:DbPassword }
  $result = Invoke-Native -File $SupabaseExe -Arguments ($Arguments + @("--agent", "no", "--workdir", $script:CliWorkdir)) -Label $Label -Environment $env2 -AbortPattern $LoginRolePattern -HideErrors:$HideErrors -AllowFailure
  if ($result.Aborted -or $result.Err -match $LoginRolePattern) {
    Fail "${Label}: the Supabase CLI announced that it would use a temporary login role instead of the password, and was stopped at once. $LoginRoleStop"
  }
  if ((Get-LoginRoles "$Label (login-role check)") -ne $script:LoginRoles) {
    Fail "${Label}: a temporary cli_login_* role was created, renewed or changed in the database during this step. This was detected afterwards. $LoginRoleStop"
  }
  if ($result.Code -ne 0) {
    if ($HideErrors) { Fail "$Label failed (exit $($result.Code)); its output is not shown because it ran in debug mode." }
    Fail "$Label failed (exit $($result.Code)): $(((Hide $result.Err).Trim() -split "`n" | Select-Object -Last 3) -join ' | ')"
  }
  return $result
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
$folderCreated = $false
$gnupgHome = $null
$completed = $false
$cleanupVerified = $false
$script:LoginRoles = $null
try {
  Write-Host "AnyWeek backup$(if ($Fixture) { ' (TEST MODE: local fixture container)' })"
  # 1. Tools and disk protection.
  foreach ($tool in @($Gpg, $GpgConf, $Tar, $SupabaseExe, (Join-Path $Here "catalog.sql"), (Join-Path $Here "login-roles.sql"))) {
    if (-not (Test-Path -LiteralPath $tool)) { Fail "Missing: $tool" }
  }
  # The CLI's export containers run on Docker, and production data streams through them.
  Assert-LocalDockerEngine
  Assert-OutsideSyncAndRepo $BackupRoot
  # Enforced in every mode, test mode included.
  foreach ($path in @($BackupRoot, $env:TEMP)) { Assert-DriveProtected $path }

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
  if (Test-Path -LiteralPath $folder) { Fail "The backup folder already exists; it was not created by this run and is left untouched." }
  New-Item -ItemType Directory -Path $folder | Out-Null
  $folderCreated = $true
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

  # Snapshot of cli_login_* roles before the first CLI call that can reach the database.
  $script:LoginRoles = Get-LoginRoles "Login-role snapshot"
  $recorded = ConvertFrom-Json $script:LoginRoles
  Write-Step "Temporary login roles recorded before any export: $($recorded.Count)."

  # Before exporting, a dry run must show that the CLI chose the password. Its
  # debug output is only searched, never printed.
  if (-not $Fixture) {
    $probe = Invoke-Supabase -Arguments @("db", "dump", "--remote", "--dry-run", "--debug", "-f", (Join-Path $script:CliWorkdir "dry-run.sql")) -Label "Password check (dry run)" -HideErrors
    if ($probe.Err -notmatch 'Using database password from SUPABASE_DB_PASSWORD') { Fail "The Supabase CLI did not confirm that it will use the database password. Nothing was exported." }
    $probe = $null
    Write-Step "The CLI chose the database password, not a temporary login role."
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
    @(@("db", "dump", $target, "--data-only", "--use-copy", "--schema", ($DataSchemas -join ","), "-f", (Join-Path $folder "data.sql")), "Data export"),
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
  if ((ConvertTo-Json @($after.cli_login_roles) -Depth 4 -Compress) -ne $script:LoginRoles) {
    Fail "A temporary cli_login_* role was created, renewed or changed during the export. This was detected afterwards. $LoginRoleStop"
  }
  if ((ConvertTo-Json $before.data -Depth 5 -Compress) -ne (ConvertTo-Json $after.data -Depth 5 -Compress)) {
    Fail "Data changed during the export. Run the backup again when nobody is using AnyWeek."
  }
  # Tables left out of the export are checked after it too: they must not change.
  if ((ConvertTo-Json @($before.other_tables) -Depth 5 -Compress) -ne (ConvertTo-Json @($after.other_tables) -Depth 5 -Compress)) {
    Fail "Tables outside AnyWeek's schemas changed during the export. Nothing was kept; find out why before running the backup again."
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

  # A new Supabase database applies its own default privileges to new tables and
  # functions, and a dump never revokes them. A dump also writes no GRANT for an
  # access list equal to PostgreSQL's default, such as PUBLIC's EXECUTE on a
  # function. acl.sql therefore removes every privilege of PUBLIC and the API
  # roles in the application schemas, reapplies exactly the dump's own GRANT and
  # REVOKE statements, and then states PUBLIC's EXECUTE explicitly for every
  # function that had it, so the result never depends on the target's defaults.
  $aclLines = @([regex]::Matches($schema, '(?m)^(GRANT|REVOKE) [^\r\n]*;\r?$') | ForEach-Object { $_.Value.TrimEnd() })
  $publicExecute = @($before.function_grants | Where-Object { $_.r -eq "PUBLIC" } | ForEach-Object { "GRANT EXECUTE ON FUNCTION $($_.sig) TO PUBLIC;" } | Sort-Object -Unique)
  $acl = @(
    "-- Exact privileges for the application schemas. Apply right after schema.sql.",
    "REVOKE ALL ON ALL TABLES IN SCHEMA public, unitools_private FROM PUBLIC, anon, authenticated, service_role;",
    "REVOKE ALL ON ALL SEQUENCES IN SCHEMA public, unitools_private FROM PUBLIC, anon, authenticated, service_role;",
    "REVOKE ALL ON ALL FUNCTIONS IN SCHEMA public, unitools_private FROM PUBLIC, anon, authenticated, service_role;"
  ) + $aclLines + @("-- PUBLIC's EXECUTE, including where it came from a default access list.") + $publicExecute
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
  # Each column-level grant, by its exact column.
  $missing = @($columnGrants | Where-Object { $schema -notmatch ('GRANT [^;]*\b' + $_.p + '\s*\((?:[^)]*,\s*)?' + (Q $_.c) + '\s*(?:,[^)]*)?\)[^;]* ON TABLE ' + (Q $_.s) + '\.' + (Q $_.t) + ' TO ' + (Q $_.r) + ';') } | ForEach-Object { "$($_.p)($($_.c)) on $($_.s).$($_.t) to $($_.r)" })
  Add-Check "Column grants (exact columns)" $columnGrants.Count ($columnGrants.Count - $missing.Count) $missing

  # The API roles' EXECUTE is always a GRANT in the dump. PUBLIC's may come from a
  # default access list with no GRANT, so acl.sql states it; check it is there.
  $functionGrants = @($before.function_grants)
  $missing = @($functionGrants | Where-Object {
      if ($_.r -eq "PUBLIC") { $publicExecute -notcontains "GRANT EXECUTE ON FUNCTION $($_.sig) TO PUBLIC;" }
      else { $schema -notmatch ('GRANT [^;]* ON FUNCTION ' + (Q $_.s) + '\.' + (Q $_.f) + '\([^;]*\) TO ' + (Q $_.r) + ';') }
    } | ForEach-Object { "$($_.s).$($_.f) to $($_.r)" })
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

  # Data outside AnyWeek's schemas is not exported, so it must not exist.
  $otherTables = @($before.other_tables)
  $holding = @($otherTables | Where-Object { $null -eq $_.n -or ([long]$_.n -gt 0 -and "$($_.s).$($_.t)" -notin $ServiceMigrationTables) } |
    ForEach-Object { if ($null -eq $_.n) { "$($_.s).$($_.t) (unreadable)" } else { "$($_.s).$($_.t) ($($_.n) rows)" } })
  Add-Check "Other schemas hold no data (service migration records aside)" $otherTables.Count ($otherTables.Count - $holding.Count) $holding
  $outside = @($counts.Keys | Where-Object { $_.Split(".")[0] -notin $DataSchemas })
  Add-Check "Data export holds only AnyWeek's schemas" 0 $outside.Count $outside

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
} catch {
  Write-Host ("Error: " + (Hide $_.Exception.Message))
} finally {
  $script:DbPassword = $null
  $passphrase = $null
  # Deletes only inside the folder this run created, then checks what is left.
  if ($folderCreated) {
    if ($gnupgHome -and (Test-Path -LiteralPath $gnupgHome)) {
      Invoke-Native -File $GpgConf -Arguments @("--homedir", $gnupgHome, "--kill", "all") -AllowFailure -Label "Stop gpg-agent" | Out-Null
    }
    $keep = @()
    if ($completed) { $keep = @("$name.tar.gz.gpg", "$name.tar.gz.gpg.sha256") }
    Get-ChildItem -LiteralPath $folder -Force | Where-Object { $_.Name -notin $keep } | Remove-Item -Recurse -Force -ErrorAction SilentlyContinue
    if (-not $completed) { Remove-Item -LiteralPath $folder -Force -ErrorAction SilentlyContinue }
    $left = @(); if (Test-Path -LiteralPath $folder) { $left = @(Get-ChildItem -LiteralPath $folder -Force | ForEach-Object { $_.Name }) }
    if ($completed) { $cleanupVerified = ((@($left | Sort-Object) -join "|") -eq (@($keep | Sort-Object) -join "|")) }
    else { $cleanupVerified = -not (Test-Path -LiteralPath $folder) }
    if ($cleanupVerified) { Write-Host "Cleanup verified: no plaintext file is left." }
    else { Write-Host "Cleanup FAILED: plaintext may remain in $folder. Delete that folder." }
  } else { $cleanupVerified = $true }
  Restore-DockerEnvironment
  $script:Secrets.Clear()
  [GC]::Collect()
  if ($completed -and $cleanupVerified) {
    Write-Host ""
    Write-Host "Backup complete."
    foreach ($item in (Get-ChildItem -LiteralPath $folder -Force)) { Write-Host ("  {0}  ({1:N0} bytes)" -f $item.FullName, $item.Length) }
    Write-Host "Next: run the restore test. Once it passes, upload only the .gpg file and its .sha256 to Google Drive by hand, as docs/BACKUP.md describes. Keep the passphrase in your password manager, never in Google Drive."
  } else {
    Write-Host "BACKUP FAILED. Nothing was kept."
  }
}
if ($completed -and $cleanupVerified) { exit 0 }
exit 1
