<#
AnyWeek isolated restore test. Prepared for engineering review.

Decrypts an AnyWeek backup into a private temporary folder and restores it into
a disposable environment built like a new Supabase project from official
Supabase components: the Supabase Postgres image, with its Auth schema brought
to the backup's level by the official Auth service image (GoTrue) running its
own "migrate" command once and exiting. Both run on an internal Docker network
with no published ports, no Auth server left running and no SMTP.

Every backup is treated as production data, whatever its file name: the drive
holding the temporary folder and the drive holding Docker Desktop's data disk
(where the restored database lives) must both be protected by BitLocker, or the
test stops before decrypting anything.

Before any backup data is loaded, isolation-probe.sh runs inside the database
container and must prove that it can reach nothing outside the internal
network: no default route, public addresses unreachable, public names not
resolvable, while a control connection inside the network succeeds. Anything
else, including a missing tool or an unexpected probe failure, stops the test
before the restore.

Restore order follows Supabase's "Backup and Restore using the CLI" guide:
roles, schema, exact privileges (acl.sql), custom auth triggers, SET
session_replication_role = replica, data, in one transaction; then the
migration history. It then applies the recovery runbook's purge of sessions,
refresh tokens and one-time tokens, and compares the result with the catalog
recorded at backup time: every row count and content fingerprint (including
auth.users and auth.identities and their link), the migration history,
triggers, policies, RLS, functions, the full definitions of constraints, indexes
(with their predicates) and generated columns, table grants, column grants column by
column, function grants, and the effective privileges of anon, authenticated
and service_role, including those inherited from PUBLIC.

Docker: only the local Windows Docker Desktop engine is accepted. The active
context's endpoint must be Docker Desktop's local named pipe (DOCKER_HOST must
not be set), and it is pinned for the whole run.

Resources: every container and network this run creates carries a label with a
value unique to this execution, and the temporary folder must not exist
beforehand. Cleanup removes only those, also on failure or Ctrl+C, then checks
that none is left. The test passes only if every check passed and the cleanup
was verified.

It prints counts, object names and PASS/FAIL only, never row contents.

Usage (Windows PowerShell 5.1):
  powershell -ExecutionPolicy Bypass -File anyweek-restore-test.ps1 -Archive <path to .tar.gz.gpg>
Test options: -RunId <8 hex> fixes the resource names (to test name
collisions); -PassphraseFromEnvironment reads ANYWEEK_FIXTURE_PASSPHRASE for
unattended runs.
#>
[CmdletBinding()]
param(
  [Parameter(Mandatory = $true)][string]$Archive,
  [string]$Image = "public.ecr.aws/supabase/postgres:17.12.0.006",
  [string]$AuthImage = "public.ecr.aws/supabase/gotrue:v2.199.0",
  [ValidatePattern('^[a-f0-9]{8}$')][string]$RunId,
  [switch]$PassphraseFromEnvironment
)
Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"
$Here = Split-Path -Parent $MyInvocation.MyCommand.Path
$Gpg = "C:\Program Files\Git\usr\bin\gpg.exe"
$GpgConf = "C:\Program Files\Git\usr\bin\gpgconf.exe"
$Tar = Join-Path $env:SystemRoot "System32\tar.exe"
# Functions only the service role may call, and the one anyone may call.
$SenderFunctions = @("claim_report_emails", "prepare_report_email", "complete_report_email", "record_report_email_event")

function Write-Step([string]$Text) { Write-Host "-> $Text" }
function Fail([string]$Text) { throw [System.InvalidOperationException]::new($Text) }
function Format-Arg([string]$Value) {
  if ($Value -notmatch '[\s"]') { return $Value }
  return '"' + ($Value -replace '(\\*)"', '$1$1\"' -replace '(\\+)$', '$1$1') + '"'
}
function Hide([string]$Text) {
  if ($null -eq $Text) { return "" }
  $Text = $Text -replace 'postgres(ql)?://[^\s"]+', '<connection>'
  $Text = $Text -replace '(?i)\b([A-Z_]*(PASSWORD|SECRET|TOKEN|KEY|PASSPHRASE))\s*[=:]\s*[^\s"]+', '$1=<hidden>'
  $Text = $Text -replace 'eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+', '<jwt>'
  $Text = $Text -replace 'sbp_[A-Za-z0-9_]+', '<token>'
  return ($Text -replace '[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}', '<email>')
}
function Invoke-Native {
  param([string]$File, [string[]]$Arguments, [string]$Label, [string]$InputText, [string]$InputFile, [switch]$AllowFailure)
  $psi = New-Object System.Diagnostics.ProcessStartInfo
  $psi.FileName = $File
  $psi.Arguments = (($Arguments | ForEach-Object { Format-Arg $_ }) -join " ")
  $psi.UseShellExecute = $false
  $psi.RedirectStandardInput = $true; $psi.RedirectStandardOutput = $true; $psi.RedirectStandardError = $true
  $psi.CreateNoWindow = $true
  $process = [System.Diagnostics.Process]::Start($psi)
  $errTask = $process.StandardError.ReadToEndAsync()
  $outTask = $process.StandardOutput.ReadToEndAsync()
  if ($InputFile) {
    $stream = [IO.File]::OpenRead($InputFile)
    try { $stream.CopyTo($process.StandardInput.BaseStream) } finally { $stream.Dispose() }
  } elseif ($InputText) { $process.StandardInput.Write($InputText) }
  $process.StandardInput.Close()
  $process.WaitForExit()
  $code = $process.ExitCode; $stdout = $outTask.Result; $stderr = $errTask.Result
  $process.Dispose()
  if ($code -ne 0 -and -not $AllowFailure) {
    # psql errors can quote a failing row; show only the error lines, without details.
    $lines = (Hide $stderr) -split "`n" | Where-Object { $_ -match 'ERROR|FATAL|error|fatal' } | ForEach-Object { $_ -replace 'DETAIL:.*', 'DETAIL: <hidden>' } | Select-Object -First 3
    Fail "$Label failed (exit $code): $($lines -join ' | ')"
  }
  return [pscustomobject]@{ Out = $stdout; Err = $stderr; Code = $code }
}
# The first error line of a failed Docker command, masked, for a failure message.
function Get-DockerError($Result) { (@((Hide $Result.Err) -split "`r?`n" | Where-Object { $_.Trim() }) + @("no error output"))[0].Trim() }
function Get-FileSha256([string]$Path) { (Get-FileHash -LiteralPath $Path -Algorithm SHA256).Hash.ToLowerInvariant() }
function New-RandomHex([int]$Length) { -join ((1..$Length) | ForEach-Object { "{0:x}" -f (Get-Random -Maximum 16) }) }
function Read-Secret([string]$Prompt) {
  $secure = Read-Host -Prompt $Prompt -AsSecureString
  $bstr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
  try { return [Runtime.InteropServices.Marshal]::PtrToStringBSTR($bstr) }
  finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr); $secure.Dispose() }
}
function Assert-DriveProtected([string]$Path, [string]$What) {
  $drive = [System.IO.Path]::GetPathRoot([System.IO.Path]::GetFullPath($Path)).TrimEnd("\")
  try {
    $volume = Get-BitLockerVolume -MountPoint $drive -ErrorAction Stop
    if ("$($volume.ProtectionStatus)" -eq "On") { Write-Step "$What ($drive) is protected by BitLocker."; return }
    Fail "$What ($drive) is not protected by BitLocker. Nothing was decrypted."
  } catch [System.InvalidOperationException] { throw }
  catch {
    $state = (New-Object -ComObject Shell.Application).NameSpace("$drive\").Self.ExtendedProperty("System.Volume.BitLockerProtection")
    if ("$state" -eq "1") { Write-Step "$What ($drive) is protected by BitLocker or Device Encryption."; return }
    Fail "$What ($drive): protection could not be confirmed (state $state; 1 means on). Nothing was decrypted. Run as administrator or check 'manage-bde -status $drive'."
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
# The restored database lives in Docker Desktop's data disk, so its drive must
# be protected too. Call after Assert-LocalDockerEngine.
function Get-DockerDataPath {
  $path = Join-Path $env:LOCALAPPDATA "Docker\wsl"
  $settings = Join-Path $env:APPDATA "Docker\settings-store.json"
  if (Test-Path -LiteralPath $settings) {
    $json = Get-Content -Raw -LiteralPath $settings | ConvertFrom-Json
    foreach ($name in @("CustomWslDistroDir", "DataFolder")) {
      $property = $json.PSObject.Properties[$name]
      if ($property -and "$($property.Value)") { $path = "$($property.Value)" }
    }
  }
  if (-not (Test-Path -LiteralPath $path)) { Fail "Docker Desktop's data disk could not be located, so its protection cannot be checked." }
  return $path
}
function Invoke-Psql([string]$User, [string]$Label, [string]$InputFile, [string]$InputText, [switch]$Tuples, [switch]$Transaction) {
  $args2 = @("exec", "-i", $script:DbId, "psql", "-X", "-v", "ON_ERROR_STOP=1", "-U", $User, "-d", "postgres")
  if ($Tuples) { $args2 += "-qAt" } else { $args2 += "-q" }
  if ($Transaction) { $args2 += "--single-transaction" }
  if ($InputFile) { return Invoke-Native -File "docker" -Arguments $args2 -InputFile $InputFile -Label $Label }
  return Invoke-Native -File "docker" -Arguments $args2 -InputText $InputText -Label $Label
}

# Decides from the probe's facts. Only a complete, expected set of facts that all
# show isolation counts as BLOCKED; anything else is REACHABLE or INCONCLUSIVE.
function Get-IsolationVerdict($Probe) {
  $verdict = { param($v, $why) [pscustomobject]@{ Verdict = $v; Reason = $why } }
  if ($Probe.Code -ne 0) { return & $verdict "INCONCLUSIVE" "the probe failed (exit $($Probe.Code))" }
  $facts = @{}
  foreach ($line in ($Probe.Out -split "`r?`n" | ForEach-Object { $_.Trim() } | Where-Object { $_ })) {
    if ($line -notmatch '^([A-Z0-9_]+)=([A-Za-z0-9:_.-]+)$') { return & $verdict "INCONCLUSIVE" "unexpected probe output" }
    if ($facts.ContainsKey($Matches[1])) { return & $verdict "INCONCLUSIVE" "repeated probe fact $($Matches[1])" }
    $facts[$Matches[1]] = $Matches[2]
  }
  if (-not $facts.ContainsKey("TOOLS")) { return & $verdict "INCONCLUSIVE" "no probe output" }
  if ($facts["TOOLS"] -ne "ok") { return & $verdict "INCONCLUSIVE" "probe tool $($facts['TOOLS'])" }
  $tcpKeys = @("TCP_IPV4_A", "TCP_IPV4_B", "TCP_IPV6")
  $missing = @(@("CONTROL", "ROUTE4", "ROUTE6", "DNS") + $tcpKeys | Where-Object { -not $facts.ContainsKey($_) })
  if ($missing.Count) { return & $verdict "INCONCLUSIVE" "missing probe facts: $($missing -join ', ')" }
  $script:IsolationFacts = (@("CONTROL", "ROUTE4", "ROUTE6") + $tcpKeys + @("DNS") | ForEach-Object { "$_=$($facts[$_])" }) -join " "
  $reached = @($tcpKeys | Where-Object { $facts[$_] -in @("OPEN", "REFUSED") })
  if ($facts["DNS"] -eq "RESOLVED") { $reached += "DNS" }
  if ($facts["ROUTE4"] -eq "DEFAULT") { $reached += "ROUTE4" }
  if ($facts["ROUTE6"] -eq "DEFAULT") { $reached += "ROUTE6" }
  if ($reached.Count) { return & $verdict "REACHABLE" "outside reachable: $($reached -join ', ')" }
  if ($facts["CONTROL"] -ne "OPEN") { return & $verdict "INCONCLUSIVE" "the control connection failed ($($facts['CONTROL'])), so a blocked result would prove nothing" }
  if ($facts["ROUTE4"] -ne "NONE" -or $facts["ROUTE6"] -notin @("NONE", "ABSENT")) { return & $verdict "INCONCLUSIVE" "routing table unreadable" }
  $unclear = @($tcpKeys | Where-Object { $facts[$_] -notin @("UNREACHABLE", "TIMEOUT") })
  if ($unclear.Count -or $facts["DNS"] -notin @("NOT_FOUND", "TIMEOUT")) { return & $verdict "INCONCLUSIVE" "unexpected connection or lookup result" }
  return & $verdict "BLOCKED" ""
}

function Invoke-DockerCleanup($left) {
  $filter = "label=$script:OwnerLabel"
  $listed = Invoke-Native -File "docker" -Arguments @("ps", "-aq", "--filter", $filter) -AllowFailure -Label "List containers"
  if ($listed.Code -ne 0) { $left.Add("containers (Docker did not answer)") }
  $volumes = @()
  foreach ($id in @($listed.Out -split "`r?`n" | Where-Object { $_.Trim() })) {
    $mounts = Invoke-Native -File "docker" -Arguments @("inspect", "-f", "{{range .Mounts}}{{if eq .Type `"volume`"}}{{.Name}} {{end}}{{end}}", $id.Trim()) -AllowFailure -Label "Inspect container"
    $volumes += @($mounts.Out -split '\s+' | Where-Object { $_ })
    Invoke-Native -File "docker" -Arguments @("rm", "-f", "-v", $id.Trim()) -AllowFailure -Label "Remove container" | Out-Null
  }
  $networks = Invoke-Native -File "docker" -Arguments @("network", "ls", "-q", "--filter", $filter) -AllowFailure -Label "List networks"
  if ($networks.Code -ne 0) { $left.Add("networks (Docker did not answer)") }
  foreach ($id in @($networks.Out -split "`r?`n" | Where-Object { $_.Trim() })) {
    Invoke-Native -File "docker" -Arguments @("network", "rm", $id.Trim()) -AllowFailure -Label "Remove network" | Out-Null
  }
  # Verify.
  if ($listed.Code -eq 0) {
    $again = Invoke-Native -File "docker" -Arguments @("ps", "-aq", "--filter", $filter) -AllowFailure -Label "Verify containers"
    if ($again.Code -ne 0 -or $again.Out.Trim()) { $left.Add("container(s)") }
  }
  if ($networks.Code -eq 0) {
    $again = Invoke-Native -File "docker" -Arguments @("network", "ls", "-q", "--filter", $filter) -AllowFailure -Label "Verify networks"
    if ($again.Code -ne 0 -or $again.Out.Trim()) { $left.Add("network(s)") }
  }
  foreach ($volume in $volumes) {
    if ((Invoke-Native -File "docker" -Arguments @("volume", "inspect", $volume) -AllowFailure -Label "Verify volume").Code -eq 0) {
      Invoke-Native -File "docker" -Arguments @("volume", "rm", $volume) -AllowFailure -Label "Remove volume" | Out-Null
      if ((Invoke-Native -File "docker" -Arguments @("volume", "inspect", $volume) -AllowFailure -Label "Verify volume").Code -eq 0) { $left.Add("volume") }
    }
  }
}

# Removes only what this execution created: containers and networks carrying
# this run's owner label (with the containers' volumes), and the temporary
# folder if this run created it. Returns what could not be removed or verified.
# Docker is contacted only through the verified, pinned local engine: before
# that check passes nothing exists there, and an unverified engine is never used.
function Invoke-Cleanup {
  $left = New-Object System.Collections.Generic.List[string]
  if ($script:DockerVerified) { Invoke-DockerCleanup $left }
  if ($script:WorkCreated) {
    $gnupgHome = Join-Path $script:Work "gnupg"
    if (Test-Path -LiteralPath $gnupgHome) { Invoke-Native -File $GpgConf -Arguments @("--homedir", $gnupgHome, "--kill", "all") -AllowFailure -Label "Stop gpg-agent" | Out-Null }
    if (Test-Path -LiteralPath $script:Work) { Remove-Item -LiteralPath $script:Work -Recurse -Force -ErrorAction SilentlyContinue }
    if (Test-Path -LiteralPath $script:Work) { $left.Add("temporary folder with decrypted files") }
  }
  return , $left
}

if (-not $RunId) { $RunId = New-RandomHex 8 }
$script:OwnerLabel = "anyweek.restore.owner=" + [guid]::NewGuid().ToString("N")
$script:WorkCreated = $false; $script:Work = $null; $script:DbId = $null; $script:IsolationFacts = ""
$passphrase = $null
$results = New-Object System.Collections.Generic.List[object]
function Add-Result([string]$Name, $Expected, $Found) {
  $results.Add([pscustomobject]@{ Check = $Name; Expected = "$Expected"; Restored = "$Found"; Result = $(if ("$Expected" -eq "$Found") { "PASS" } else { "FAIL" }) })
}
$failure = "interrupted"
$script:ExitCode = 1
try {
  Write-Host "AnyWeek isolated restore test"
  if (-not (Test-Path -LiteralPath $Archive)) { Fail "Archive not found." }
  Assert-LocalDockerEngine
  # Every archive is treated as production data, whatever its name.
  Assert-DriveProtected $env:TEMP "Temporary folder drive"
  Assert-DriveProtected (Get-DockerDataPath) "Docker Desktop data disk"
  $sumFile = "$Archive.sha256"
  if (Test-Path -LiteralPath $sumFile) {
    if ((Get-Content -Raw $sumFile).Split(" ")[0].Trim() -ne (Get-FileSha256 $Archive)) { Fail "The archive does not match its .sha256 file." }
    Write-Step "Archive checksum matches."
  }

  # Private temporary folder; it must not exist yet, so nothing else is reused or removed.
  $script:Work = Join-Path $env:TEMP "anyweek-restore-$RunId"
  if (Test-Path -LiteralPath $script:Work) { Fail "The temporary folder already exists; it was not created by this run and is left untouched." }
  New-Item -ItemType Directory -Path $script:Work | Out-Null
  $script:WorkCreated = $true
  Invoke-Native -File "icacls.exe" -Arguments @($script:Work, "/inheritance:r", "/grant:r", "$($env:USERDOMAIN)\$($env:USERNAME):(OI)(CI)F") -Label "Folder permissions" | Out-Null

  # Decrypt and unpack.
  if ($PassphraseFromEnvironment) {
    if (-not $env:ANYWEEK_FIXTURE_PASSPHRASE) { Fail "-PassphraseFromEnvironment needs ANYWEEK_FIXTURE_PASSPHRASE." }
    $passphrase = $env:ANYWEEK_FIXTURE_PASSPHRASE
  } else { $passphrase = Read-Secret "Backup passphrase (hidden)" }
  $gnupgHome = Join-Path $script:Work "gnupg"; New-Item -ItemType Directory -Path $gnupgHome | Out-Null
  $bundle = Join-Path $script:Work "bundle.tar.gz"
  Invoke-Native -File $Gpg -Arguments @("--homedir", $gnupgHome, "--batch", "--yes", "--pinentry-mode", "loopback", "--passphrase-fd", "0", "--no-symkey-cache", "-o", $bundle, "--decrypt", $Archive) -InputText "$passphrase`n" -Label "Decryption (wrong passphrase or damaged archive)" | Out-Null
  $passphrase = $null
  $files = Join-Path $script:Work "files"; New-Item -ItemType Directory -Path $files | Out-Null
  Invoke-Native -File $Tar -Arguments @("-xzf", $bundle, "-C", $files) -Label "Unpack" | Out-Null
  $manifest = Get-Content -Raw (Join-Path $files "manifest.json") | ConvertFrom-Json
  foreach ($property in $manifest.files.PSObject.Properties) {
    if ((Get-FileSha256 (Join-Path $files $property.Name)) -ne $property.Value.sha256) { Fail "$($property.Name) does not match the manifest." }
  }
  $source = $manifest.catalog
  Write-Step "Decrypted; every file matches the manifest."

  # A new-project stand-in on an internal network: no published ports, no route out.
  $networkName = "anyweek-restore-net-$RunId"
  $created = Invoke-Native -File "docker" -Arguments @("network", "create", "--internal", "--label", $script:OwnerLabel, $networkName) -AllowFailure -Label "Create internal network"
  if ($created.Code -ne 0) { Fail "Could not create the internal network: $(Get-DockerError $created). An existing network of that name is left untouched." }
  $networkId = $created.Out.Trim()
  if ((Invoke-Native -File "docker" -Arguments @("network", "inspect", "-f", "{{.Internal}}", $networkId) -Label "Network check").Out.Trim() -ne "true") { Fail "The restore network is not internal. Nothing was restored." }
  $dbName = "anyweek-restore-db-$RunId"
  $dbPassword = New-RandomHex 32
  $created = Invoke-Native -File "docker" -Arguments @("create", "--name", $dbName, "--label", $script:OwnerLabel, "--network", $networkId, "-e", "POSTGRES_PASSWORD=$dbPassword", $Image) -AllowFailure -Label "Create disposable database"
  if ($created.Code -ne 0) { Fail "Could not create the disposable database: $(Get-DockerError $created). An existing container of that name is left untouched." }
  $script:DbId = @($created.Out.Trim() -split "`r?`n")[-1].Trim()
  if ((Invoke-Native -File "docker" -Arguments @("port", $script:DbId) -Label "Port check").Out.Trim()) { Fail "The restore database publishes ports. Nothing was restored." }
  $attached = (Invoke-Native -File "docker" -Arguments @("inspect", "-f", "{{range `$k, `$v := .NetworkSettings.Networks}}{{`$k}} {{end}}", $script:DbId) -Label "Network attachment check").Out.Trim()
  if ($attached -ne $networkName) { Fail "The restore database is attached to other networks ($attached). Nothing was restored." }
  Invoke-Native -File "docker" -Arguments @("start", $script:DbId) -Label "Start disposable database" | Out-Null
  $ready = $false
  for ($i = 0; $i -lt 90; $i++) {
    $probe = Invoke-Native -File "docker" -Arguments @("exec", $script:DbId, "psql", "-U", "supabase_admin", "-d", "postgres", "-X", "-qAt", "-c", "select 1") -AllowFailure -Label "Readiness"
    if ($probe.Code -eq 0 -and $probe.Out.Trim() -eq "1") { $ready = $true; break }
    Start-Sleep -Seconds 2
  }
  if (-not $ready) { Fail "The disposable database did not start." }
  Start-Sleep -Seconds 3
  Write-Step "Disposable database started on an internal network with no published ports."

  # Prove isolation from inside the database container before any backup data enters it.
  $probe = Invoke-Native -File "docker" -Arguments @("exec", "-i", $script:DbId, "bash", "-s") -InputFile (Join-Path $Here "isolation-probe.sh") -AllowFailure -Label "Isolation probe"
  $isolation = Get-IsolationVerdict $probe
  if ($script:IsolationFacts) { Write-Step "Isolation facts: $($script:IsolationFacts)" }
  if ($isolation.Verdict -ne "BLOCKED") { Fail "Outbound isolation could not be proven ($($isolation.Verdict): $($isolation.Reason)). Nothing was restored." }
  Add-Result "Outbound isolation, proven before the restore" "BLOCKED" $isolation.Verdict
  Write-Step "Outbound isolation proven: the database container can reach nothing outside its network."

  # Official Auth migrations, as Supabase's Auth service applies them in a new project.
  $authPassword = New-RandomHex 32
  Invoke-Psql -User "supabase_admin" -Label "Auth role setup" -InputText "alter role supabase_auth_admin with password '$authPassword';" | Out-Null
  $jwt = New-RandomHex 64
  Invoke-Native -File "docker" -Arguments @("run", "--rm", "--label", $script:OwnerLabel, "--network", $networkId, "-e", "GOTRUE_DB_DRIVER=postgres",
    "-e", "GOTRUE_DB_DATABASE_URL=postgres://supabase_auth_admin:$authPassword@${dbName}:5432/postgres",
    "-e", "API_EXTERNAL_URL=http://localhost", "-e", "GOTRUE_SITE_URL=http://localhost", "-e", "GOTRUE_JWT_SECRET=$jwt",
    $AuthImage, "gotrue", "migrate") -Label "Official Auth migrations" | Out-Null
  $authPassword = $null; $jwt = $null; $dbPassword = $null
  $targetAuth = (Invoke-Psql -User "postgres" -Label "Auth level" -Tuples -InputText "select max(version) from auth.schema_migrations;").Out.Trim()
  if ($source.auth_version -and ([string]::CompareOrdinal($targetAuth, [string]$source.auth_version) -lt 0)) {
    Fail "The Auth image is older than the backup's Auth schema ($targetAuth < $($source.auth_version)). Use a newer -AuthImage."
  }
  Write-Step "Official Auth migrations applied (Auth level $targetAuth; backup $($source.auth_version))."

  # Official order: roles, schema, exact privileges, custom auth triggers, replica mode, data.
  $main = Join-Path $script:Work "restore_main.sql"
  $parts = @("roles.sql", "schema.sql", "acl.sql", "auth_custom.sql") | ForEach-Object { [IO.File]::ReadAllText((Join-Path $files $_)) }
  $parts += "SET session_replication_role = replica;"
  $parts += [IO.File]::ReadAllText((Join-Path $files "data.sql"))
  [IO.File]::WriteAllText($main, ($parts -join "`n"))
  Write-Step "Restoring roles, schema, exact privileges, custom auth triggers and data (single transaction)."
  Invoke-Psql -User "postgres" -Label "Main restore" -InputFile $main -Transaction | Out-Null
  $history = Join-Path $script:Work "restore_history.sql"
  [IO.File]::WriteAllText($history, [IO.File]::ReadAllText((Join-Path $files "history_schema.sql")) + "`n" + [IO.File]::ReadAllText((Join-Path $files "history_data.sql")))
  Write-Step "Restoring the migration history."
  Invoke-Psql -User "postgres" -Label "History restore" -InputFile $history -Transaction | Out-Null

  $catalogSql = [IO.File]::ReadAllText((Join-Path $Here "catalog.sql"))
  $restored = (Invoke-Psql -User "postgres" -Label "Restored catalog" -Tuples -InputText $catalogSql).Out.Trim() | ConvertFrom-Json
  # Restored sign-in state would still be usable: the runbook purges it.
  Add-Result "Sessions restored before purge" $source.auth_state.sessions $restored.auth_state.sessions
  Add-Result "Refresh tokens restored before purge" $source.auth_state.refresh_tokens $restored.auth_state.refresh_tokens
  Write-Step "Runbook: purging restored sessions, refresh tokens and one-time tokens."
  Invoke-Psql -User "postgres" -Label "Session purge" -Transaction -InputFile (Join-Path $Here "post-restore.sql") | Out-Null
  $restored = (Invoke-Psql -User "postgres" -Label "Restored catalog after purge" -Tuples -InputText $catalogSql).Out.Trim() | ConvertFrom-Json

  # A missing field reads as <none>, so it fails the comparison by name instead of stopping the run.
  $key = { param($items, $fields) @($items | ForEach-Object { $item = $_; ($fields | ForEach-Object { $property = $item.PSObject.Properties[$_]; if ($property) { $property.Value } else { "<none>" } }) -join "." } | Sort-Object) -join "|" }
  foreach ($row in @($source.data)) {
    $match = @($restored.data | Where-Object { $_.s -eq $row.s -and $_.t -eq $row.t })
    Add-Result "Rows $($row.s).$($row.t)" $row.n $(if ($match.Count) { $match[0].n } else { "missing" })
    Add-Result "Content $($row.s).$($row.t)" "identical" $(if ($match.Count -and $match[0].fp -eq $row.fp) { "identical" } else { "different" })
  }
  Add-Result "Identities linked to an existing user (orphans)" 0 $restored.auth_state.orphan_identities
  Add-Result "Sessions after purge" 0 $restored.auth_state.sessions
  Add-Result "Refresh tokens after purge" 0 $restored.auth_state.refresh_tokens
  Add-Result "One-time tokens after purge" 0 $restored.auth_state.one_time_tokens
  Add-Result "Outbound-capable extensions installed" "" ((@($restored.outbound_extensions)) -join ",")
  Add-Result "Temporary CLI login roles restored" 0 @($restored.cli_login_roles).Count
  Add-Result "Tables" (& $key $source.tables @("s", "t", "rls")) (& $key $restored.tables @("s", "t", "rls"))
  Add-Result "Policies" (& $key $source.policies @("s", "t", "p")) (& $key $restored.policies @("s", "t", "p"))
  Add-Result "Triggers (incl. auth.users)" (& $key $source.triggers @("s", "t", "g")) (& $key $restored.triggers @("s", "t", "g"))
  Add-Result "Functions" (& $key $source.functions @("s", "f")) (& $key $restored.functions @("s", "f"))
  # Backups made before these lists existed cannot be compared on them. Say so
  # instead of passing; the list itself must be complete or absent.
  foreach ($list in @(@("Constraint definitions", "constraints", @("s", "t", "k", "v", "d")), @("Index definitions (incl. predicates)", "indexes", @("s", "t", "i", "v", "d")), @("Generated columns", "generated", @("s", "t", "c", "d")))) {
    $recorded = $source.PSObject.Properties[$list[1]]
    if ($recorded) { Add-Result $list[0] (& $key $recorded.Value $list[2]) (& $key $restored.($list[1]) $list[2]) }
    else { Write-Step "NOT CHECKED: $($list[0]). This backup did not record them." }
  }
  Add-Result "Table grants" (& $key $source.table_grants @("s", "t", "r", "p", "o")) (& $key $restored.table_grants @("s", "t", "r", "p", "o"))
  Add-Result "Column grants (exact columns)" (& $key $source.column_grants @("s", "t", "c", "r", "p", "o")) (& $key $restored.column_grants @("s", "t", "c", "r", "p", "o"))
  Add-Result "Function grants (incl. PUBLIC)" (& $key $source.function_grants @("s", "f", "a", "r", "o")) (& $key $restored.function_grants @("s", "f", "a", "r", "o"))
  Add-Result "Effective table privileges" (& $key $source.effective_tables @("s", "t", "r", "p", "c")) (& $key $restored.effective_tables @("s", "t", "r", "p", "c"))
  Add-Result "Effective function privileges" (& $key $source.effective_functions @("f", "x")) (& $key $restored.effective_functions @("f", "x"))
  Add-Result "Migration history" (@($source.migrations) -join "|") (@($restored.migrations) -join "|")

  # The security posture itself, checked on the restored database.
  $fx = @($restored.effective_functions)
  foreach ($name in $SenderFunctions) {
    $entry = @($fx | Where-Object { $_.f -like "public.$name(*" })
    Add-Result "Only service_role may call $name" "service_role" $(if ($entry.Count) { $entry[0].x } else { "missing" })
  }
  $unsub = @($fx | Where-Object { $_.f -like "public.unsubscribe_report_emails(*" })
  Add-Result "anon may call unsubscribe_report_emails" "True" $(if ($unsub.Count) { "$($unsub[0].x -match '\banon\b')" } else { "missing" })
  $privateFx = @($fx | Where-Object { $_.f -like "unitools_private.*" -and $_.x -match '\b(anon|authenticated)\b' })
  Add-Result "Private functions callable by anon or authenticated" 0 $privateFx.Count
  $privateTables = @($restored.effective_tables | Where-Object { $_.s -eq "unitools_private" -and $_.r -in @("anon", "authenticated") -and ($_.p -or $_.c) })
  Add-Result "Private tables reachable by anon or authenticated" 0 $privateTables.Count
  $anonTables = @($restored.effective_tables | Where-Object { $_.s -eq "public" -and $_.r -eq "anon" -and ($_.p -or $_.c) })
  Add-Result "Public tables reachable by anon" 0 $anonTables.Count
  $deliveries = @($restored.effective_tables | Where-Object { $_.t -eq "email_deliveries" -and $_.r -eq "authenticated" })
  Add-Result "authenticated on email_deliveries: column SELECT only" "|SELECT" $(if ($deliveries.Count) { "$($deliveries[0].p)|$($deliveries[0].c)" } else { "missing" })

  $results | ForEach-Object { if ($_.Expected.Length -gt 40) { $_.Expected = "$(@($_.Expected.Split('|')).Count) items"; $_.Restored = "$(@($_.Restored.Split('|')).Count) items" } }
  $results | Format-Table -AutoSize | Out-String -Width 220 | Write-Host
  $failures = @($results | Where-Object { $_.Result -ne "PASS" }).Count
  if ($failures) { Fail "$failures restore check(s) failed." }
  $failure = $null
} catch {
  $failure = Hide $_.Exception.Message
} finally {
  $passphrase = $null
  $left = Invoke-Cleanup
  if ($left.Count) { Write-Host "Cleanup FAILED: could not remove or verify: $($left -join ', ')." }
  else { Write-Host "Cleanup verified: no container, network, volume or decrypted file of this run is left." }
  if (-not $failure -and $left.Count -eq 0) { Write-Host "Restore test PASSED."; $script:ExitCode = 0 }
  else {
    if ($failure) { Write-Host "Error: $failure" }
    Write-Host "Restore test FAILED."
  }
  Restore-DockerEnvironment
}
exit $script:ExitCode
