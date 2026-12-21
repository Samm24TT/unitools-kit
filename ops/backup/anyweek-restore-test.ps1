<#
AnyWeek isolated restore test. Prepared for engineering review.

Decrypts an AnyWeek backup into a private temporary folder and restores it into
a disposable environment built like a new Supabase project from official
Supabase components: the Supabase Postgres image, with its Auth schema brought
to the backup's level by the official Auth service image (GoTrue) running its
own "migrate" command once and exiting. Both run on an internal Docker network:
no published ports, no route to the internet, no Auth server left running and
no SMTP, so nothing can send a request or an email.

Restore order follows Supabase's "Backup and Restore using the CLI" guide:
roles, schema, exact privileges (acl.sql), custom auth triggers, SET
session_replication_role = replica, data, in one transaction; then the
migration history. It then applies the recovery runbook's purge of sessions,
refresh tokens and one-time tokens, and compares the result with the catalog
recorded at backup time: every row count and content fingerprint (including
auth.users and auth.identities and their link), the migration history,
triggers, policies, RLS, functions, grants, and the effective privileges of
anon, authenticated and service_role, including those inherited from PUBLIC.

It prints counts, object names and PASS/FAIL only, never row contents. The
containers, network, volume and every decrypted file are removed afterwards,
also on failure.

Usage (Windows PowerShell 5.1):
  powershell -ExecutionPolicy Bypass -File anyweek-restore-test.ps1 -Archive <path to .tar.gz.gpg>
#>
[CmdletBinding()]
param(
  [Parameter(Mandatory = $true)][string]$Archive,
  [string]$Image = "public.ecr.aws/supabase/postgres:17.12.0.006",
  [string]$AuthImage = "public.ecr.aws/supabase/gotrue:v2.199.0"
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
    $lines = (Hide $stderr) -split "`n" | Where-Object { $_ -match 'ERROR|FATAL|error|fatal' } | ForEach-Object { ($_ -replace 'DETAIL:.*', 'DETAIL: <hidden>') -replace 'postgres://[^\s"]+', '<connection>' } | Select-Object -First 3
    Fail "$Label failed (exit $code): $($lines -join ' | ')"
  }
  return [pscustomobject]@{ Out = $stdout; Err = $stderr; Code = $code }
}
function Get-FileSha256([string]$Path) { (Get-FileHash -LiteralPath $Path -Algorithm SHA256).Hash.ToLowerInvariant() }
function New-RandomHex([int]$Length) { -join ((1..$Length) | ForEach-Object { "{0:x}" -f (Get-Random -Maximum 16) }) }
function Read-Secret([string]$Prompt) {
  $secure = Read-Host -Prompt $Prompt -AsSecureString
  $bstr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
  try { return [Runtime.InteropServices.Marshal]::PtrToStringBSTR($bstr) }
  finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr); $secure.Dispose() }
}
function Assert-DriveProtected([string]$Path) {
  $drive = [System.IO.Path]::GetPathRoot([System.IO.Path]::GetFullPath($Path)).TrimEnd("\")
  try {
    $volume = Get-BitLockerVolume -MountPoint $drive -ErrorAction Stop
    if ("$($volume.ProtectionStatus)" -eq "On") { return }
    Fail "$drive is not protected by BitLocker."
  } catch [System.InvalidOperationException] { throw }
  catch {
    $state = (New-Object -ComObject Shell.Application).NameSpace("$drive\").Self.ExtendedProperty("System.Volume.BitLockerProtection")
    if ("$state" -ne "1") { Fail "$drive protection could not be confirmed (state $state; 1 means on). Run as administrator or check 'manage-bde -status $drive'." }
  }
}
function Invoke-Psql([string]$User, [string]$Label, [string]$InputFile, [string]$InputText, [switch]$Tuples, [switch]$Transaction) {
  $args2 = @("exec", "-i", $script:Db, "psql", "-X", "-v", "ON_ERROR_STOP=1", "-U", $User, "-d", "postgres")
  if ($Tuples) { $args2 += "-qAt" } else { $args2 += "-q" }
  if ($Transaction) { $args2 += "--single-transaction" }
  if ($InputFile) { return Invoke-Native -File "docker" -Arguments $args2 -InputFile $InputFile -Label $Label }
  return Invoke-Native -File "docker" -Arguments $args2 -InputText $InputText -Label $Label
}

$work = $null; $script:Db = $null; $network = $null; $passphrase = $null; $gnupgHome = $null
$results = New-Object System.Collections.Generic.List[object]
function Add-Result([string]$Name, $Expected, $Found) {
  $results.Add([pscustomobject]@{ Check = $Name; Expected = "$Expected"; Restored = "$Found"; Result = $(if ("$Expected" -eq "$Found") { "PASS" } else { "FAIL" }) })
}
$failed = $true
try {
  Write-Host "AnyWeek isolated restore test"
  if (-not (Test-Path -LiteralPath $Archive)) { Fail "Archive not found." }
  $sumFile = "$Archive.sha256"
  if (Test-Path -LiteralPath $sumFile) {
    if ((Get-Content -Raw $sumFile).Split(" ")[0].Trim() -ne (Get-FileSha256 $Archive)) { Fail "The archive does not match its .sha256 file." }
    Write-Step "Archive checksum matches."
  }
  Invoke-Native -File "docker" -Arguments @("info", "--format", "{{.ServerVersion}}") -Label "Docker check (is Docker Desktop running and unpaused?)" | Out-Null
  if ($Archive -match 'anyweek-fixture-') {
    # Fictional data only: report the disk check without enforcing it.
    try { Assert-DriveProtected $env:TEMP } catch { Write-Step "TEST MODE, not enforced for fictional data: $($_.Exception.Message)" }
  } else { Assert-DriveProtected $env:TEMP }

  # Private temporary folder for the decrypted files.
  $suffix = New-RandomHex 8
  $work = Join-Path $env:TEMP "anyweek-restore-$suffix"
  New-Item -ItemType Directory -Path $work | Out-Null
  Invoke-Native -File "icacls.exe" -Arguments @($work, "/inheritance:r", "/grant:r", "$($env:USERDOMAIN)\$($env:USERNAME):(OI)(CI)F") -Label "Folder permissions" | Out-Null

  # Decrypt and unpack.
  if ($env:ANYWEEK_FIXTURE_PASSPHRASE -and $Archive -match 'anyweek-fixture-') { $passphrase = $env:ANYWEEK_FIXTURE_PASSPHRASE }
  else { $passphrase = Read-Secret "Backup passphrase (hidden)" }
  $gnupgHome = Join-Path $work "gnupg"; New-Item -ItemType Directory -Path $gnupgHome | Out-Null
  $bundle = Join-Path $work "bundle.tar.gz"
  Invoke-Native -File $Gpg -Arguments @("--homedir", $gnupgHome, "--batch", "--yes", "--pinentry-mode", "loopback", "--passphrase-fd", "0", "--no-symkey-cache", "-o", $bundle, "--decrypt", $Archive) -InputText "$passphrase`n" -Label "Decryption (wrong passphrase or damaged archive)" | Out-Null
  $passphrase = $null
  $files = Join-Path $work "files"; New-Item -ItemType Directory -Path $files | Out-Null
  Invoke-Native -File $Tar -Arguments @("-xzf", $bundle, "-C", $files) -Label "Unpack" | Out-Null
  $manifest = Get-Content -Raw (Join-Path $files "manifest.json") | ConvertFrom-Json
  foreach ($property in $manifest.files.PSObject.Properties) {
    if ((Get-FileSha256 (Join-Path $files $property.Name)) -ne $property.Value.sha256) { Fail "$($property.Name) does not match the manifest." }
  }
  $source = $manifest.catalog
  Write-Step "Decrypted; every file matches the manifest."

  # A new-project stand-in on an internal network: no published ports, no route out.
  $network = "anyweek-restore-net-$suffix"
  Invoke-Native -File "docker" -Arguments @("network", "create", "--internal", $network) -Label "Create internal network" | Out-Null
  $script:Db = "anyweek-restore-db-$suffix"
  $dbPassword = New-RandomHex 32
  Invoke-Native -File "docker" -Arguments @("run", "-d", "--name", $script:Db, "--network", $network, "-e", "POSTGRES_PASSWORD=$dbPassword", $Image) -Label "Start disposable database" | Out-Null
  if ((Invoke-Native -File "docker" -Arguments @("port", $script:Db) -Label "Port check").Out.Trim()) { Fail "The restore database publishes ports; refusing." }
  $ready = $false
  for ($i = 0; $i -lt 90; $i++) {
    $probe = Invoke-Native -File "docker" -Arguments @("exec", $script:Db, "psql", "-U", "supabase_admin", "-d", "postgres", "-X", "-qAt", "-c", "select 1") -AllowFailure -Label "Readiness"
    if ($probe.Code -eq 0 -and $probe.Out.Trim() -eq "1") { $ready = $true; break }
    Start-Sleep -Seconds 2
  }
  if (-not $ready) { Fail "The disposable database did not start." }
  Start-Sleep -Seconds 3
  Write-Step "Disposable database started on an internal network with no published ports."

  # Official Auth migrations, as Supabase's Auth service applies them in a new project.
  $authPassword = New-RandomHex 32
  Invoke-Psql -User "supabase_admin" -Label "Auth role setup" -InputText "alter role supabase_auth_admin with password '$authPassword';" | Out-Null
  $jwt = New-RandomHex 64
  Invoke-Native -File "docker" -Arguments @("run", "--rm", "--network", $network, "-e", "GOTRUE_DB_DRIVER=postgres",
    "-e", "GOTRUE_DB_DATABASE_URL=postgres://supabase_auth_admin:$authPassword@$($script:Db):5432/postgres",
    "-e", "API_EXTERNAL_URL=http://localhost", "-e", "GOTRUE_SITE_URL=http://localhost", "-e", "GOTRUE_JWT_SECRET=$jwt",
    $AuthImage, "gotrue", "migrate") -Label "Official Auth migrations" | Out-Null
  $authPassword = $null; $jwt = $null; $dbPassword = $null
  $targetAuth = (Invoke-Psql -User "postgres" -Label "Auth level" -Tuples -InputText "select max(version) from auth.schema_migrations;").Out.Trim()
  if ($source.auth_version -and ([string]::CompareOrdinal($targetAuth, [string]$source.auth_version) -lt 0)) {
    Fail "The Auth image is older than the backup's Auth schema ($targetAuth < $($source.auth_version)). Use a newer -AuthImage."
  }
  Write-Step "Official Auth migrations applied (Auth level $targetAuth; backup $($source.auth_version))."

  # Nothing in this environment can reach the outside.
  $outbound = Invoke-Native -File "docker" -Arguments @("run", "--rm", "--network", $network, "--entrypoint", "sh", $AuthImage, "-c", "wget -q -T 5 -O /dev/null https://supabase.com && echo REACHED || echo BLOCKED") -AllowFailure -Label "Outbound probe"
  Add-Result "Outbound network from the restore network" "BLOCKED" ($outbound.Out.Trim())

  # Official order: roles, schema, exact privileges, custom auth triggers, replica mode, data.
  $main = Join-Path $work "restore_main.sql"
  $parts = @("roles.sql", "schema.sql", "acl.sql", "auth_custom.sql") | ForEach-Object { [IO.File]::ReadAllText((Join-Path $files $_)) }
  $parts += "SET session_replication_role = replica;"
  $parts += [IO.File]::ReadAllText((Join-Path $files "data.sql"))
  [IO.File]::WriteAllText($main, ($parts -join "`n"))
  Write-Step "Restoring roles, schema, exact privileges, custom auth triggers and data (single transaction)."
  Invoke-Psql -User "postgres" -Label "Main restore" -InputFile $main -Transaction | Out-Null
  $history = Join-Path $work "restore_history.sql"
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
  Add-Result "Table grants" (& $key $source.table_grants @("s", "t", "r", "p")) (& $key $restored.table_grants @("s", "t", "r", "p"))
  Add-Result "Column grants" (& $key $source.column_grants @("s", "t", "r", "p")) (& $key $restored.column_grants @("s", "t", "r", "p"))
  Add-Result "Function grants (incl. PUBLIC)" (& $key $source.function_grants @("s", "f", "r")) (& $key $restored.function_grants @("s", "f", "r"))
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
  $failed = $false
  Write-Host "Restore test PASSED."
} finally {
  $passphrase = $null
  if ($script:Db) { Invoke-Native -File "docker" -Arguments @("rm", "-f", "-v", $script:Db) -AllowFailure -Label "Remove database" | Out-Null }
  if ($network) { Invoke-Native -File "docker" -Arguments @("network", "rm", $network) -AllowFailure -Label "Remove network" | Out-Null }
  if ($gnupgHome -and (Test-Path -LiteralPath $gnupgHome)) { Invoke-Native -File $GpgConf -Arguments @("--homedir", $gnupgHome, "--kill", "all") -AllowFailure -Label "Stop gpg-agent" | Out-Null }
  if ($work -and (Test-Path -LiteralPath $work)) { Remove-Item -LiteralPath $work -Recurse -Force }
  Write-Host "Cleanup: containers, network and volume removed; decrypted files deleted."
  if ($failed) { Write-Host "Restore test FAILED." }
}
