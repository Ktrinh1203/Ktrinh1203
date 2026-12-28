<#
.SYNOPSIS
    NeuroLink One-Click Windows Root Launcher (Phase 5E).
.DESCRIPTION
    Provides an interactive menu and CLI actions (Web, NodeRed, All, Check, Menu)
    for launching and verifying NeuroLink services safely on Windows.
    Compatible with Windows PowerShell 5.1+.
    Stores runtime logs and startup lock outside the repository under
    %LOCALAPPDATA%\NeuroLink\root-launcher\.
#>
[CmdletBinding()]
param(
    [ValidateSet('Menu', 'Web', 'NodeRed', 'All', 'Check')]
    [string]$Action = 'Menu',
    [switch]$NoBrowser,
    [switch]$NoPause,
    [Alias('HealthTimeoutSec')]
    [int]$TimeoutSec = 90
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

function Write-Info {
    param([string]$Message)
    Write-Host "[INFO] $Message" -ForegroundColor Cyan
}

function Write-Ok {
    param([string]$Message)
    Write-Host "[OK]   $Message" -ForegroundColor Green
}

function Write-WarnLine {
    param([string]$Message)
    Write-Host "[WARN] $Message" -ForegroundColor Yellow
}

function Write-ErrLine {
    param([string]$Message)
    Write-Host "[ERR]  $Message" -ForegroundColor Red
}

function Get-RepoRoot {
    $root = Split-Path -Path $PSScriptRoot -Parent
    $pkgPath = Join-Path -Path $root -ChildPath 'package.json'
    if (-not (Test-Path -LiteralPath $pkgPath)) {
        throw "Invalid NeuroLink repository root '$root': missing 'package.json'."
    }
    return $root
}

function Get-LauncherPaths {
    $localAppData = $env:LOCALAPPDATA
    if ([string]::IsNullOrWhiteSpace($localAppData)) {
        $localAppData = [Environment]::GetFolderPath('LocalApplicationData')
    }
    $baseDir = Join-Path -Path $localAppData -ChildPath 'NeuroLink\root-launcher'
    $logDir = Join-Path -Path $baseDir -ChildPath 'logs'
    return @{
        BaseDir    = $baseDir
        LogDir     = $logDir
        StateFile  = Join-Path -Path $baseDir -ChildPath 'state.json'
        LockFile   = Join-Path -Path $baseDir -ChildPath 'launcher.lock'
        EmptyStdin = Join-Path -Path $baseDir -ChildPath 'empty.stdin'
    }
}

function Ensure-LauncherDirs {
    param([hashtable]$Paths)
    if (-not (Test-Path -LiteralPath $Paths.BaseDir)) {
        New-Item -ItemType Directory -Path $Paths.BaseDir -Force | Out-Null
    }
    if (-not (Test-Path -LiteralPath $Paths.LogDir)) {
        New-Item -ItemType Directory -Path $Paths.LogDir -Force | Out-Null
    }
    if (-not (Test-Path -LiteralPath $Paths.EmptyStdin)) {
        [System.IO.File]::WriteAllBytes($Paths.EmptyStdin, [byte[]]@())
    }
}

function Enter-LauncherLock {
    param([string]$LockPath, [int]$WaitSec = 8)
    $deadline = (Get-Date).AddSeconds($WaitSec)
    while ($true) {
        try {
            $stream = [System.IO.File]::Open(
                $LockPath,
                [System.IO.FileMode]::OpenOrCreate,
                [System.IO.FileAccess]::ReadWrite,
                [System.IO.FileShare]::None
            )
            return $stream
        }
        catch [System.IO.IOException] {
            if ((Get-Date) -ge $deadline) {
                throw "Another NeuroLink launcher startup/teardown is currently in progress ('$LockPath'). Retry in a moment."
            }
            Start-Sleep -Milliseconds 250
        }
    }
}

function Exit-LauncherLock {
    param($LockStream)
    if ($null -ne $LockStream) {
        try { $LockStream.Close() } catch {}
        try { $LockStream.Dispose() } catch {}
    }
}

function ConvertTo-QuotedProcessArg {
    param([AllowEmptyString()][string]$Arg)
    if ($null -eq $Arg -or $Arg.Length -eq 0) {
        return '""'
    }
    if ($Arg.Length -ge 2 -and $Arg.StartsWith('"') -and $Arg.EndsWith('"')) {
        return $Arg
    }
    if ($Arg -notmatch '[\s"]') {
        return $Arg
    }
    $escaped = ($Arg -replace '(\\*)"', '$1$1\"') -replace '(\\+)$', '$1$1'
    return '"' + $escaped + '"'
}

function Invoke-NativeCaptured {
    param(
        [string]$FilePath,
        [string[]]$ArgumentList,
        [string]$WorkingDirectory
    )
    $psi = New-Object System.Diagnostics.ProcessStartInfo
    $psi.FileName = $FilePath
    $psi.WorkingDirectory = $WorkingDirectory
    $psi.UseShellExecute = $false
    $psi.CreateNoWindow = $true
    $psi.RedirectStandardOutput = $true
    $psi.RedirectStandardError = $true

    if ($null -ne $ArgumentList -and $ArgumentList.Count -gt 0) {
        $quoted = @($ArgumentList | ForEach-Object { ConvertTo-QuotedProcessArg -Arg $_ })
        $psi.Arguments = ($quoted -join ' ')
    }

    $proc = New-Object System.Diagnostics.Process
    $proc.StartInfo = $psi
    $null = $proc.Start()

    $outTask = $proc.StandardOutput.ReadToEndAsync()
    $errTask = $proc.StandardError.ReadToEndAsync()
    $proc.WaitForExit()
    [System.Threading.Tasks.Task]::WaitAll(@($outTask, $errTask))

    return @{
        ExitCode = [int]$proc.ExitCode
        StdOut   = [string]$outTask.Result
        StdErr   = [string]$errTask.Result
    }
}

function Get-LiveProcessMeta {
    param([int]$ProcessId)
    if ($ProcessId -le 0) { return $null }
    $proc = Get-Process -Id $ProcessId -ErrorAction SilentlyContinue
    if ($null -eq $proc) {
        return $null
    }
    $startUtc = $null
    try {
        $startUtc = $proc.StartTime.ToUniversalTime().ToString('o')
    }
    catch {
        return $null
    }
    $cim = Get-CimInstance -ClassName Win32_Process -Filter "ProcessId = $ProcessId" -ErrorAction SilentlyContinue
    $cmdLine = ''
    $exePath = ''
    if ($null -ne $cim) {
        if ($null -ne $cim.CommandLine) { $cmdLine = [string]$cim.CommandLine }
        if ($null -ne $cim.ExecutablePath) { $exePath = [string]$cim.ExecutablePath }
    }
    return @{
        Pid          = $ProcessId
        ProcessName  = [string]$proc.ProcessName
        StartTimeUtc = $startUtc
        CommandLine  = $cmdLine
        Executable   = $exePath
    }
}

function Get-DescendantProcessMetas {
    param([int]$RootPid)
    if ($RootPid -le 0) { return ,@() }
    $all = Get-CimInstance -ClassName Win32_Process -ErrorAction SilentlyContinue
    if ($null -eq $all) { return ,@() }
    $byParent = @{}
    foreach ($item in $all) {
        $ppid = [int]$item.ParentProcessId
        if (-not $byParent.ContainsKey($ppid)) {
            $byParent[$ppid] = New-Object System.Collections.ArrayList
        }
        [void]$byParent[$ppid].Add($item)
    }
    $queue = New-Object System.Collections.Queue
    $queue.Enqueue($RootPid)
    $seen = New-Object 'System.Collections.Generic.HashSet[int]'
    [void]$seen.Add($RootPid)
    $results = New-Object System.Collections.ArrayList
    while ($queue.Count -gt 0) {
        $curr = [int]$queue.Dequeue()
        if ($byParent.ContainsKey($curr)) {
            foreach ($child in $byParent[$curr]) {
                $cpid = [int]$child.ProcessId
                if ($seen.Add($cpid)) {
                    $queue.Enqueue($cpid)
                    $meta = Get-LiveProcessMeta -ProcessId $cpid
                    if ($null -ne $meta) {
                        [void]$results.Add($meta)
                    }
                }
            }
        }
    }
    return ,$results.ToArray()
}

function Test-OwnershipMatch {
    param(
        [int]$ProcessId,
        [string]$ExpectedStartUtc,
        [string]$ExpectedNameHint = '',
        [string]$ExpectedCmdFragment = ''
    )
    if ($ProcessId -le 0 -or [string]::IsNullOrWhiteSpace($ExpectedStartUtc)) {
        return $false
    }
    $live = Get-LiveProcessMeta -ProcessId $ProcessId
    if ($null -eq $live) {
        return $false
    }
    try {
        $savedTime = [datetime]::Parse($ExpectedStartUtc, [System.Globalization.CultureInfo]::InvariantCulture, [System.Globalization.DateTimeStyles]::RoundtripKind).ToUniversalTime()
        $liveTime = [datetime]::Parse($live.StartTimeUtc, [System.Globalization.CultureInfo]::InvariantCulture, [System.Globalization.DateTimeStyles]::RoundtripKind).ToUniversalTime()
        if ([math]::Abs(($liveTime - $savedTime).TotalSeconds) -gt 2.0) {
            return $false
        }
    }
    catch {
        return $false
    }
    if (-not [string]::IsNullOrWhiteSpace($ExpectedNameHint)) {
        if ($live.ProcessName -notlike "*$ExpectedNameHint*") {
            return $false
        }
    }
    if (-not [string]::IsNullOrWhiteSpace($ExpectedCmdFragment) -and -not [string]::IsNullOrWhiteSpace($live.CommandLine)) {
        if ($live.CommandLine.IndexOf($ExpectedCmdFragment, [System.StringComparison]::OrdinalIgnoreCase) -lt 0) {
            return $false
        }
    }
    return $true
}

function Stop-OwnedProcessTree {
    param(
        [int]$ProcessId,
        [string]$StartTimeUtc,
        [string]$NameHint = '',
        [string]$CmdFragment = ''
    )
    if (-not (Test-OwnershipMatch -ProcessId $ProcessId -ExpectedStartUtc $StartTimeUtc -ExpectedNameHint $NameHint -ExpectedCmdFragment $CmdFragment)) {
        return $true
    }
    $workDir = [System.IO.Path]::GetTempPath()
    # Try non-forceful tree stop first via Invoke-NativeCaptured (never throws on stderr), wait briefly, then /F only on verified owned PID
    $null = Invoke-NativeCaptured -FilePath 'taskkill.exe' -ArgumentList @('/PID', [string]$ProcessId, '/T') -WorkingDirectory $workDir
    $graceDeadline = (Get-Date).AddSeconds(2)
    while ((Get-Date) -lt $graceDeadline) {
        if ($null -eq (Get-Process -Id $ProcessId -ErrorAction SilentlyContinue)) {
            return $true
        }
        Start-Sleep -Milliseconds 150
    }
    if (Test-OwnershipMatch -ProcessId $ProcessId -ExpectedStartUtc $StartTimeUtc -ExpectedNameHint $NameHint -ExpectedCmdFragment $CmdFragment) {
        $null = Invoke-NativeCaptured -FilePath 'taskkill.exe' -ArgumentList @('/PID', [string]$ProcessId, '/T', '/F') -WorkingDirectory $workDir
        $forceDeadline = (Get-Date).AddSeconds(5)
        while ((Get-Date) -lt $forceDeadline) {
            if ($null -eq (Get-Process -Id $ProcessId -ErrorAction SilentlyContinue)) {
                return $true
            }
            Start-Sleep -Milliseconds 150
        }
    }
    return ($null -eq (Get-Process -Id $ProcessId -ErrorAction SilentlyContinue))
}

function Test-TcpPort {
    param([string]$HostName = '127.0.0.1', [int]$Port, [int]$TimeoutMs = 500)
    $client = New-Object System.Net.Sockets.TcpClient
    try {
        $iar = $client.BeginConnect($HostName, $Port, $null, $null)
        if (-not $iar.AsyncWaitHandle.WaitOne($TimeoutMs, $false)) {
            return $false
        }
        $client.EndConnect($iar)
        return $true
    }
    catch {
        return $false
    }
    finally {
        try { $client.Close() } catch {}
        try { $client.Dispose() } catch {}
    }
}

function Get-HttpStatusCode {
    param([string]$Url, [hashtable]$Headers = $null, [int]$TimeoutSec = 3)
    try {
        $params = @{
            Uri             = $Url
            Method          = 'GET'
            UseBasicParsing = $true
            TimeoutSec      = $TimeoutSec
        }
        if ($null -ne $Headers -and $Headers.Count -gt 0) {
            $params['Headers'] = $Headers
        }
        $resp = Invoke-WebRequest @params
        return [int]$resp.StatusCode
    }
    catch [System.Net.WebException] {
        if ($null -ne $_.Exception.Response) {
            return [int]$_.Exception.Response.StatusCode
        }
        return 0
    }
    catch {
        return 0
    }
}

function Get-ListeningOwnerOnPort {
    param([int]$Port)
    $conns = @(Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue)
    if ($conns.Count -gt 0) {
        $withPid = @($conns | Where-Object { [int]$_.OwningProcess -gt 0 })
        $chosen = if ($withPid.Count -gt 0) { $withPid[0] } else { $conns[0] }
        $ownerPid = [int]$chosen.OwningProcess
        if ($ownerPid -gt 0) {
            $proc = Get-Process -Id $ownerPid -ErrorAction SilentlyContinue
            $name = if ($null -ne $proc) { $proc.ProcessName } else { 'unknown' }
            return @{
                Port        = $Port
                Pid         = $ownerPid
                ProcessName = $name
            }
        }
    }
    if ((Test-TcpPort -HostName '127.0.0.1' -Port $Port -TimeoutMs 350) -or (Test-TcpPort -HostName '::1' -Port $Port -TimeoutMs 350)) {
        return @{
            Port        = $Port
            Pid         = 0
            ProcessName = 'unknown'
        }
    }
    return $null
}

function Read-DotEnvKeysAndScrubValues {
    param([string]$EnvPath)
    $keys = New-Object 'System.Collections.Generic.HashSet[string]' ([System.StringComparer]::Ordinal)
    $scrubValues = New-Object System.Collections.ArrayList
    if (-not (Test-Path -LiteralPath $EnvPath)) {
        return @{
            Exists      = $false
            Keys        = $keys
            ScrubValues = @()
        }
    }
    $secretKeys = @('NODERED_INGEST_SECRET', 'NODERED_CREDENTIAL_SECRET', 'QEEG_INTERNAL_TOKEN', 'LEDGER_HMAC_SECRET', 'PAYMENT_WEBHOOK_SECRET', 'DATABASE_URL', 'TEST_DATABASE_URL')
    $lines = Get-Content -LiteralPath $EnvPath -Encoding UTF8 -ErrorAction SilentlyContinue
    if ($null -ne $lines) {
        foreach ($line in $lines) {
            if ([string]::IsNullOrWhiteSpace($line)) { continue }
            $trimmed = $line.Trim()
            if ($trimmed.StartsWith('#')) { continue }
            if ($trimmed -match '^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$') {
                $k = $matches[1]
                [void]$keys.Add($k)
                $v = $matches[2].Trim()
                if (($v.StartsWith('"') -and $v.EndsWith('"')) -or ($v.StartsWith("'") -and $v.EndsWith("'"))) {
                    if ($v.Length -ge 2) { $v = $v.Substring(1, $v.Length - 2) }
                }
                if ($secretKeys -contains $k -and -not [string]::IsNullOrWhiteSpace($v)) {
                    [void]$scrubValues.Add($v)
                }
            }
        }
    }
    return @{
        Exists      = $true
        Keys        = $keys
        ScrubValues = $scrubValues.ToArray()
    }
}

function Get-RuntimeScrubValues {
    param([string]$RepoRoot)
    $values = New-Object System.Collections.ArrayList
    foreach ($rel in @('server\.env', 'node_red\.env.local')) {
        $info = Read-DotEnvKeysAndScrubValues -EnvPath (Join-Path -Path $RepoRoot -ChildPath $rel)
        foreach ($s in $info.ScrubValues) {
            [void]$values.Add($s)
        }
    }
    foreach ($envName in @('NODERED_INGEST_SECRET', 'NODERED_CREDENTIAL_SECRET', 'QEEG_INTERNAL_TOKEN', 'DATABASE_URL', 'TEST_DATABASE_URL')) {
        $ev = [Environment]::GetEnvironmentVariable($envName)
        if (-not [string]::IsNullOrWhiteSpace($ev)) {
            [void]$values.Add($ev.Trim())
        }
    }
    return $values.ToArray()
}

function Format-ScrubbedText {
    param([string]$Text, [string[]]$ScrubValues)
    if ([string]::IsNullOrEmpty($Text)) { return '' }
    $safe = $Text
    if ($null -ne $ScrubValues) {
        foreach ($secret in $ScrubValues) {
            if (-not [string]::IsNullOrWhiteSpace($secret) -and $secret.Length -ge 6) {
                $safe = $safe.Replace($secret, '[REDACTED]')
            }
        }
    }
    $safe = [System.Text.RegularExpressions.Regex]::Replace(
        $safe,
        '(postgresql://[^:\s]+:)([^@\s]+)(@)',
        '$1[REDACTED]$3'
    )
    return $safe
}

function Format-ScrubbedLogTail {
    param([string]$LogPath, [string[]]$ScrubValues, [int]$TailLines = 15)
    if (-not (Test-Path -LiteralPath $LogPath)) { return @() }
    $lines = Get-Content -LiteralPath $LogPath -Tail $TailLines -Encoding UTF8 -ErrorAction SilentlyContinue
    if ($null -eq $lines) { return @() }
    $out = New-Object System.Collections.ArrayList
    foreach ($line in $lines) {
        [void]$out.Add((Format-ScrubbedText -Text ([string]$line) -ScrubValues $ScrubValues))
    }
    return $out.ToArray()
}

function Resolve-NodeAndNpm {
    $nodeCmd = Get-Command 'node' -ErrorAction SilentlyContinue
    $nodeVersion = ''
    $nodeMajor = 0
    $nodeOk = $false
    $nodeExe = $null
    if ($null -ne $nodeCmd) {
        $nodeExe = $nodeCmd.Source
        try {
            $res = Invoke-NativeCaptured -FilePath $nodeExe -ArgumentList @('-v') -WorkingDirectory ([System.IO.Path]::GetTempPath())
            if ($res.ExitCode -eq 0) {
                $nodeVersion = $res.StdOut.Trim()
                if ($nodeVersion -match '^v?(\d+)\.') {
                    $nodeMajor = [int]$matches[1]
                    $nodeOk = ($nodeMajor -ge 20)
                }
            }
        }
        catch {}
    }

    $npmCmd = Get-Command 'npm.cmd' -ErrorAction SilentlyContinue
    if ($null -eq $npmCmd) {
        $npmCmd = Get-Command 'npm' -ErrorAction SilentlyContinue
    }
    $npmVersion = ''
    $npmExe = $null
    $npmOk = $false
    if ($null -ne $npmCmd) {
        $npmExe = $npmCmd.Source
        try {
            $res = Invoke-NativeCaptured -FilePath $npmExe -ArgumentList @('-v') -WorkingDirectory ([System.IO.Path]::GetTempPath())
            if ($res.ExitCode -eq 0) {
                $npmVersion = $res.StdOut.Trim()
                $npmOk = -not [string]::IsNullOrWhiteSpace($npmVersion)
            }
        }
        catch {}
    }

    return @{
        NodeOk      = $nodeOk
        NodeExe     = $nodeExe
        NodeVersion = $nodeVersion
        NodeMajor   = $nodeMajor
        NpmOk       = $npmOk
        NpmExe      = $npmExe
        NpmVersion  = $npmVersion
    }
}

function Resolve-OptionalPython {
    param([string]$RepoRoot)
    $candidates = New-Object System.Collections.ArrayList
    $venvPy = Join-Path -Path $RepoRoot -ChildPath '.venv\Scripts\python.exe'
    if (Test-Path -LiteralPath $venvPy) { [void]$candidates.Add($venvPy) }
    $qeegPy = Join-Path -Path $RepoRoot -ChildPath 'qeeg_service\.venv\Scripts\python.exe'
    if (Test-Path -LiteralPath $qeegPy) { [void]$candidates.Add($qeegPy) }
    $pathPy = Get-Command 'python' -ErrorAction SilentlyContinue
    if ($null -ne $pathPy) { [void]$candidates.Add($pathPy.Source) }

    foreach ($py in $candidates) {
        try {
            $res = Invoke-NativeCaptured -FilePath $py -ArgumentList @('--version') -WorkingDirectory $RepoRoot
            if ($res.ExitCode -eq 0) {
                $ver = ($res.StdOut + ' ' + $res.StdErr).Trim()
                return @{ Found = $true; Path = $py; Version = $ver }
            }
        }
        catch {}
    }
    return @{ Found = $false; Path = ''; Version = '' }
}

function Get-NodeRedCacheStatus {
    param([string]$RepoRoot)
    $localAppData = $env:LOCALAPPDATA
    if ([string]::IsNullOrWhiteSpace($localAppData)) {
        $localAppData = [Environment]::GetFolderPath('LocalApplicationData')
    }
    $envIso = $env:NODERED_ISOLATED_DIR
    $candidates = New-Object System.Collections.ArrayList
    if (-not [string]::IsNullOrWhiteSpace($envIso)) {
        [void]$candidates.Add($envIso.Trim())
    }
    [void]$candidates.Add((Join-Path -Path $localAppData -ChildPath 'NeuroLink\nodered-5.0.12'))
    [void]$candidates.Add((Join-Path -Path ([System.IO.Path]::GetTempPath()) -ChildPath 'nl-nodered-5.0.12'))

    $rootNodeRed = Join-Path -Path $RepoRoot -ChildPath 'node_modules\node-red'
    $rootPolluted = Test-Path -LiteralPath $rootNodeRed

    foreach ($dir in $candidates) {
        $pkg = Join-Path -Path $dir -ChildPath 'node_modules\node-red\package.json'
        $red = Join-Path -Path $dir -ChildPath 'node_modules\node-red\red.js'
        if ((Test-Path -LiteralPath $pkg) -and (Test-Path -LiteralPath $red)) {
            $ver = 'unknown'
            try {
                $obj = Get-Content -LiteralPath $pkg -Raw -Encoding UTF8 | ConvertFrom-Json
                if ($null -ne $obj.version) { $ver = [string]$obj.version }
            }
            catch {}
            return @{
                Cached       = $true
                Dir          = $dir
                Version      = $ver
                VersionMatch = ($ver -eq '5.0.12')
                RootPolluted = $rootPolluted
            }
        }
    }
    return @{
        Cached       = $false
        Dir          = (Join-Path -Path $localAppData -ChildPath 'NeuroLink\nodered-5.0.12')
        Version      = ''
        VersionMatch = $false
        RootPolluted = $rootPolluted
    }
}

function Invoke-BootstrapNodeRedEnv {
    param([string]$RepoRoot, [string]$NodeExe)
    $script = Join-Path -Path $RepoRoot -ChildPath 'node_red\scripts\bootstrap-nodered-env.mjs'
    if (-not (Test-Path -LiteralPath $script)) {
        throw "Missing Node-RED bootstrapper: '$script'."
    }
    $res = Invoke-NativeCaptured -FilePath $NodeExe -ArgumentList @($script) -WorkingDirectory $RepoRoot
    if ($res.ExitCode -ne 0) {
        $scrub = Get-RuntimeScrubValues -RepoRoot $RepoRoot
        $msg = Format-ScrubbedText -Text ($res.StdErr + "`n" + $res.StdOut).Trim() -ScrubValues $scrub
        throw "Node-RED environment bootstrap failed (exit $($res.ExitCode)): $msg"
    }
    if (-not [string]::IsNullOrWhiteSpace($res.StdOut)) {
        $scrub = Get-RuntimeScrubValues -RepoRoot $RepoRoot
        Write-Info (Format-ScrubbedText -Text $res.StdOut.Trim() -ScrubValues $scrub)
    }
}

function Invoke-NodeRedHealthProbe {
    param([string]$RepoRoot, [string]$NodeExe)
    $script = Join-Path -Path $RepoRoot -ChildPath 'node_red\scripts\run-isolated-nodered.mjs'
    if (-not (Test-Path -LiteralPath $script)) {
        return @{ Ok = $false; ExitCode = 1; Data = $null; Raw = 'Missing run-isolated-nodered.mjs' }
    }
    $res = Invoke-NativeCaptured -FilePath $NodeExe -ArgumentList @($script, '--mode', 'health') -WorkingDirectory $RepoRoot
    $raw = if ($res.ExitCode -eq 0) { $res.StdOut.Trim() } else { $res.StdErr.Trim() }
    $data = $null
    if (-not [string]::IsNullOrWhiteSpace($raw)) {
        try {
            $data = $raw | ConvertFrom-Json
        }
        catch {
            $data = $null
        }
    }
    $hasOkProp = ($null -ne $data) -and ($null -ne $data.PSObject) -and ($null -ne $data.PSObject.Properties['ok'])
    return @{
        Ok       = ($res.ExitCode -eq 0 -and $hasOkProp -and $data.ok -eq $true)
        ExitCode = $res.ExitCode
        Data     = $data
        Raw      = $raw
    }
}

function Show-NodeRedThreePartStatus {
    param($HealthData)
    $adminDisabled = $true
    $adminStatus = 404
    $authStatus = 200
    $unauthStatus = 401
    $expressReachable = $false
    $wsPath = '/ws/hardware'

    if ($null -ne $HealthData) {
        if ($null -ne $HealthData.PSObject.Properties['adminDisabled']) { $adminDisabled = [bool]$HealthData.adminDisabled }
        if ($null -ne $HealthData.PSObject.Properties['adminStatus'] -and $null -ne $HealthData.adminStatus) { $adminStatus = [int]$HealthData.adminStatus }
        if ($null -ne $HealthData.PSObject.Properties['authStatus'] -and $null -ne $HealthData.authStatus) { $authStatus = [int]$HealthData.authStatus }
        if ($null -ne $HealthData.PSObject.Properties['unauthStatus'] -and $null -ne $HealthData.unauthStatus) { $unauthStatus = [int]$HealthData.unauthStatus }
        if ($null -ne $HealthData.PSObject.Properties['expressReachable']) { $expressReachable = [bool]$HealthData.expressReachable }
        if ($null -ne $HealthData.PSObject.Properties['wsPath'] -and -not [string]::IsNullOrWhiteSpace($HealthData.wsPath)) { $wsPath = [string]$HealthData.wsPath }
    }

    Write-Host ''
    Write-Ok "Node-RED Runtime Health : ONLINE (http://localhost:1880)"
    if ($adminDisabled -or $adminStatus -ne 200) {
        Write-WarnLine "Node-RED Admin Editor   : DISABLED by default for security (GET /red -> $adminStatus; intentionally unavailable in browser)"
    }
    else {
        Write-Ok "Node-RED Admin Editor   : ENABLED (GET /red -> 200)"
    }
    Write-Ok "Hardware Gateway API    : ONLINE ($wsPath, authenticated /gateway/status -> $authStatus, unauth -> $unauthStatus, Express reachable: $expressReachable)"
}

function Read-DotEnvMap {
    param([string]$EnvPath)
    $map = @{}
    if (-not (Test-Path -LiteralPath $EnvPath)) {
        return @{ Exists = $false; Map = $map }
    }
    $lines = Get-Content -LiteralPath $EnvPath -Encoding UTF8 -ErrorAction SilentlyContinue
    if ($null -ne $lines) {
        foreach ($line in $lines) {
            if ([string]::IsNullOrWhiteSpace($line)) { continue }
            $trimmed = $line.Trim()
            if ($trimmed.StartsWith('#')) { continue }
            if ($trimmed -match '^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$') {
                $k = $matches[1]
                $v = $matches[2].Trim()
                if (($v.StartsWith('"') -and $v.EndsWith('"')) -or ($v.StartsWith("'") -and $v.EndsWith("'"))) {
                    if ($v.Length -ge 2) { $v = $v.Substring(1, $v.Length - 2) }
                }
                else {
                    $v = [System.Text.RegularExpressions.Regex]::Replace($v, '\s+#.*$', '').Trim()
                }
                $map[$k] = $v
            }
        }
    }
    return @{ Exists = $true; Map = $map }
}

function Parse-DatabaseUrl {
    param([string]$Url, [switch]$RejectPlaceholders)
    if ([string]::IsNullOrWhiteSpace($Url)) {
        return @{ Valid = $false; HasPlaceholder = $false; Reason = 'DATABASE_URL is empty' }
    }
    $trimmed = $Url.Trim()
    if ($trimmed -notmatch '^postgres(?:ql)?://') {
        return @{ Valid = $false; HasPlaceholder = $false; Reason = 'DATABASE_URL must start with postgresql:// or postgres://' }
    }
    if ($RejectPlaceholders) {
        $placeholders = @('CHANGE_ME', 'CHANGEME', 'REPLACE_ME', 'PLACEHOLDER', 'YOUR_', '<password>', '<user>', '<host>')
        foreach ($pat in $placeholders) {
            if ($trimmed.IndexOf($pat, [System.StringComparison]::OrdinalIgnoreCase) -ge 0) {
                return @{ Valid = $false; HasPlaceholder = $true; Reason = "DATABASE_URL contains template placeholder '$pat'" }
            }
        }
    }
    try {
        $uri = [System.Uri]$trimmed
        $cleanHost = $uri.Host.Trim('[', ']')
        $dbPort = if ($uri.Port -gt 0) { $uri.Port } else { 5432 }
        if (-not [string]::IsNullOrWhiteSpace($cleanHost)) {
            $isLocal = $cleanHost -in @('localhost', '127.0.0.1', '::1')
            return @{
                Valid          = $true
                HasPlaceholder = $false
                Host           = $cleanHost
                Port           = $dbPort
                IsLocal        = $isLocal
                IsDefaultPort  = ($dbPort -eq 5432)
            }
        }
    }
    catch {}
    if ($trimmed -match '^postgres(?:ql)?://(?:[^@/\s]+@)?(\[[^\]]+\]|[^:/?#\s]+)(?::(\d+))?') {
        $cleanHost = $matches[1].Trim('[', ']')
        $dbPort = if (-not [string]::IsNullOrWhiteSpace($matches[2])) { [int]$matches[2] } else { 5432 }
        $isLocal = $cleanHost -in @('localhost', '127.0.0.1', '::1')
        return @{
            Valid          = $true
            HasPlaceholder = $false
            Host           = $cleanHost
            Port           = $dbPort
            IsLocal        = $isLocal
            IsDefaultPort  = ($dbPort -eq 5432)
        }
    }
    return @{ Valid = $false; HasPlaceholder = $false; Reason = 'DATABASE_URL could not be parsed as a PostgreSQL connection URI' }
}

function Set-RestrictiveWindowsAcl {
    param([string]$FilePath)
    $target = [System.IO.Path]::GetFullPath($FilePath)
    $candidates = New-Object System.Collections.ArrayList
    if (-not [string]::IsNullOrWhiteSpace($env:USERDOMAIN) -and -not [string]::IsNullOrWhiteSpace($env:USERNAME)) {
        [void]$candidates.Add("$($env:USERDOMAIN)\$($env:USERNAME)")
    }
    if (-not [string]::IsNullOrWhiteSpace($env:USERNAME)) {
        [void]$candidates.Add($env:USERNAME)
    }
    if ($candidates.Count -eq 0) {
        $who = Invoke-NativeCaptured -FilePath 'whoami.exe' -ArgumentList @() -WorkingDirectory ([System.IO.Path]::GetTempPath())
        if ($who.ExitCode -eq 0 -and -not [string]::IsNullOrWhiteSpace($who.StdOut)) {
            [void]$candidates.Add($who.StdOut.Trim())
        }
    }
    if ($candidates.Count -eq 0) {
        throw "Cannot determine Windows user principal to secure '$(Split-Path -Leaf $target)'."
    }

    $lastErr = ''
    foreach ($principal in $candidates) {
        $grantRes = Invoke-NativeCaptured -FilePath 'icacls.exe' -ArgumentList @($target, '/inheritance:r', '/grant:r', "${principal}:(F)") -WorkingDirectory ([System.IO.Path]::GetTempPath())
        if ($grantRes.ExitCode -eq 0) {
            $checkRes = Invoke-NativeCaptured -FilePath 'icacls.exe' -ArgumentList @($target) -WorkingDirectory ([System.IO.Path]::GetTempPath())
            $hasGrant = ($checkRes.ExitCode -eq 0) -and ($checkRes.StdOut -match '\([A-Z,]*F[A-Z,]*\)')
            try {
                $null = [System.IO.File]::ReadAllText($target)
                if ($hasGrant) {
                    return
                }
            }
            catch {
                $lastErr = $_.Exception.Message
            }
        }
        else {
            $lastErr = ($grantRes.StdErr + ' ' + $grantRes.StdOut).Trim()
        }
        $null = Invoke-NativeCaptured -FilePath 'icacls.exe' -ArgumentList @($target, '/reset') -WorkingDirectory ([System.IO.Path]::GetTempPath())
    }
    throw "Failed to apply restrictive Windows ACL on '$(Split-Path -Leaf $target)': $lastErr"
}

function Test-DependenciesInstalled {
    param([string]$RepoRoot)
    $nm = Join-Path -Path $RepoRoot -ChildPath 'node_modules'
    if (-not (Test-Path -LiteralPath $nm)) {
        return @{ Ready = $false; Reason = "Missing 'node_modules/' directory" }
    }
    $markers = @(
        'node_modules\.package-lock.json',
        'node_modules\vite',
        'node_modules\tsx',
        'node_modules\concurrently',
        'node_modules\@prisma\client',
        'server\package.json',
        'client\package.json',
        'mobile\package.json'
    )
    $missing = New-Object System.Collections.ArrayList
    foreach ($rel in $markers) {
        if (-not (Test-Path -LiteralPath (Join-Path -Path $RepoRoot -ChildPath $rel))) {
            [void]$missing.Add($rel)
        }
    }
    if ($missing.Count -gt 0) {
        return @{ Ready = $false; Reason = "Missing marker(s): $($missing -join ', ')" }
    }
    return @{ Ready = $true; Reason = '' }
}

function Test-PrismaClientGenerated {
    param([string]$RepoRoot)
    $candidates = @(
        (Join-Path -Path $RepoRoot -ChildPath 'node_modules\.prisma\client\index.js'),
        (Join-Path -Path $RepoRoot -ChildPath 'server\node_modules\.prisma\client\index.js')
    )
    foreach ($c in $candidates) {
        if (Test-Path -LiteralPath $c) {
            return $true
        }
    }
    return $false
}

function Ensure-DependenciesReady {
    param([string]$RepoRoot, [hashtable]$Runtime)
    $depStatus = Test-DependenciesInstalled -RepoRoot $RepoRoot
    $ranNpmCi = $false
    if (-not $depStatus.Ready) {
        Write-Info "Missing or incomplete node_modules detected ($($depStatus.Reason)). Running npm ci..."
        $ciRes = Invoke-NativeCaptured -FilePath $Runtime.NpmExe -ArgumentList @('ci') -WorkingDirectory $RepoRoot
        if ($ciRes.ExitCode -ne 0) {
            $scrub = Get-RuntimeScrubValues -RepoRoot $RepoRoot
            $errSnippet = Format-ScrubbedText -Text (($ciRes.StdErr + "`n" + $ciRes.StdOut).Trim()) -ScrubValues $scrub
            Write-ErrLine "'npm ci' failed with exit code $($ciRes.ExitCode)."
            if (-not [string]::IsNullOrWhiteSpace($errSnippet)) {
                $tail = ($errSnippet -split "`r?`n") | Select-Object -Last 15
                foreach ($l in $tail) { Write-Host "  [npm ci] $l" }
            }
            Write-ErrLine "Manual recovery: resolve the npm error above, then run:"
            Write-ErrLine "  npm ci"
            Write-ErrLine "  npm run db:generate -w server"
            return $false
        }
        $recheck = Test-DependenciesInstalled -RepoRoot $RepoRoot
        if (-not $recheck.Ready) {
            Write-ErrLine "'npm ci' completed, but dependency verification still failed ($($recheck.Reason))."
            Write-ErrLine "Manual recovery: run 'npm ci' and 'npm run db:generate -w server' from the repository root."
            return $false
        }
        Write-Ok "Dependencies installed via npm ci."
        $ranNpmCi = $true
    }
    else {
        Write-Ok "Dependencies already installed (skipping npm ci)."
    }

    if ($ranNpmCi -or -not (Test-PrismaClientGenerated -RepoRoot $RepoRoot)) {
        Write-Info "Generating Prisma client (npm run db:generate -w server)..."
        $genRes = Invoke-NativeCaptured -FilePath $Runtime.NpmExe -ArgumentList @('run', 'db:generate', '-w', 'server') -WorkingDirectory $RepoRoot
        if ($genRes.ExitCode -ne 0 -or -not (Test-PrismaClientGenerated -RepoRoot $RepoRoot)) {
            $scrub = Get-RuntimeScrubValues -RepoRoot $RepoRoot
            $errSnippet = Format-ScrubbedText -Text (($genRes.StdErr + "`n" + $genRes.StdOut).Trim()) -ScrubValues $scrub
            Write-ErrLine "Prisma client generation failed (exit $($genRes.ExitCode))."
            if (-not [string]::IsNullOrWhiteSpace($errSnippet)) {
                $tail = ($errSnippet -split "`r?`n") | Select-Object -Last 12
                foreach ($l in $tail) { Write-Host "  [db:generate] $l" }
            }
            Write-ErrLine "Manual recovery: run 'npm run db:generate -w server' from the repository root."
            return $false
        }
        Write-Ok "Prisma client generated."
    }
    else {
        Write-Ok "Prisma client already generated."
    }

    return $true
}

function Ensure-EnvironmentReady {
    param([string]$RepoRoot, [hashtable]$Runtime)
    $serverEnvPath = Join-Path -Path $RepoRoot -ChildPath 'server\.env'
    $serverExamplePath = Join-Path -Path $RepoRoot -ChildPath 'server\.env.example'

    if (-not (Test-Path -LiteralPath $serverEnvPath)) {
        if (-not (Test-Path -LiteralPath $serverExamplePath)) {
            Write-ErrLine "Missing 'server/.env' and 'server/.env.example' was not found."
            Write-ErrLine "Create 'server/.env' with a valid DATABASE_URL for your PostgreSQL database and retry."
            return $false
        }
        $exMap = Read-DotEnvMap -EnvPath $serverExamplePath
        $exDbUrl = if ($exMap.Map.ContainsKey('DATABASE_URL')) { [string]$exMap.Map['DATABASE_URL'] } else { '' }
        $exParsed = Parse-DatabaseUrl -Url $exDbUrl -RejectPlaceholders
        if (-not $exParsed.Valid) {
            Write-ErrLine "Missing 'server/.env', and 'server/.env.example' cannot be auto-copied safely ($($exParsed.Reason))."
            Write-ErrLine "Manual setup required:"
            Write-ErrLine "  1. Copy 'server\.env.example' to 'server\.env'."
            Write-ErrLine "  2. Edit 'server\.env': set a real DATABASE_URL (replacing CHANGE_ME), remove any blank 'NODERED_CREDENTIAL_SECRET=' line, and omit blank 'NODERED_INGEST_SECRET=' so bootstrap-nodered-env.mjs generates it."
            Write-ErrLine "     For local embedded PostgreSQL started by pg-daemon, configure the local postgres credentials/database in DATABASE_URL."
            Write-ErrLine "  3. Re-run NeuroLink Launcher (NODERED_INGEST_SECRET and node_red/.env.local will be bootstrapped automatically)."
            return $false
        }

        Write-Info "Creating 'server/.env' from 'server/.env.example' with restrictive permissions..."
        $rawLines = Get-Content -LiteralPath $serverExamplePath -Encoding UTF8
        $filteredLines = New-Object System.Collections.ArrayList
        foreach ($line in $rawLines) {
            if ($line -match '^\s*(?:export\s+)?NODERED_CREDENTIAL_SECRET\s*=') { continue }
            if ($line -match '^\s*(?:export\s+)?NODERED_INGEST_SECRET\s*=\s*(?:#.*)?$') { continue }
            [void]$filteredLines.Add($line)
        }
        [System.IO.File]::WriteAllText($serverEnvPath, (($filteredLines -join "`n") + "`n"), (New-Object System.Text.UTF8Encoding($false)))
        Set-RestrictiveWindowsAcl -FilePath $serverEnvPath
        Write-Ok "Created 'server/.env' from 'server/.env.example' (restrictive Windows ACL applied)."
    }
    else {
        $srvMap = Read-DotEnvMap -EnvPath $serverEnvPath
        $srvDbUrl = if ($srvMap.Map.ContainsKey('DATABASE_URL')) { [string]$srvMap.Map['DATABASE_URL'] } else { '' }
        if ([string]::IsNullOrWhiteSpace($srvDbUrl)) {
            Write-ErrLine "'server/.env' exists but 'DATABASE_URL' is missing or empty."
            Write-ErrLine "Edit 'server/.env' and configure a non-empty DATABASE_URL (preserving existing secrets), then retry."
            return $false
        }
        Write-Ok "Existing 'server/.env' preserved (DATABASE_URL=PRESENT)."
    }

    try {
        Invoke-BootstrapNodeRedEnv -RepoRoot $RepoRoot -NodeExe $Runtime.NodeExe
    }
    catch {
        Write-ErrLine $_.Exception.Message
        return $false
    }

    return $true
}

function Test-PostgresPrerequisites {
    param([string]$RepoRoot, [switch]$AllowExternalForWeb)
    $serverEnvPath = Join-Path -Path $RepoRoot -ChildPath 'server\.env'
    $srvMap = Read-DotEnvMap -EnvPath $serverEnvPath
    $dbUrl = if ($srvMap.Map.ContainsKey('DATABASE_URL')) { [string]$srvMap.Map['DATABASE_URL'] } else { '' }
    $parsed = Parse-DatabaseUrl -Url $dbUrl

    if ($parsed.Valid -and (-not $parsed.IsLocal -or -not $parsed.IsDefaultPort)) {
        $targetHost = $parsed.Host
        $targetPort = [int]$parsed.Port
        $reachable = Test-TcpPort -HostName $targetHost -Port $targetPort -TimeoutMs 600
        if (-not $reachable) {
            Write-ErrLine "DATABASE_URL targets external/custom PostgreSQL at ${targetHost}:${targetPort}, which is not reachable."
            Write-ErrLine "Refusing to start embedded PostgreSQL on :5432 against a mismatched DATABASE_URL."
            Write-ErrLine "Start or connect PostgreSQL at ${targetHost}:${targetPort}, or update DATABASE_URL in 'server/.env' to localhost:5432."
            return @{ Ok = $false; ExternalDb = $true; Reuse = $false }
        }
        if (-not $AllowExternalForWeb) {
            Write-ErrLine "DATABASE_URL targets ${targetHost}:${targetPort}, but 'All' runs 'npm run dev:all' which always starts local embedded PostgreSQL on :5432."
            Write-ErrLine "Use Option [1] Web for external PostgreSQL, or configure DATABASE_URL on localhost:5432."
            return @{ Ok = $false; ExternalDb = $true; Reuse = $false }
        }
        Write-Info "Using reachable external/custom PostgreSQL at ${targetHost}:${targetPort} (skipping embedded :5432)."
        return @{ Ok = $true; ExternalDb = $true; Reuse = $true; Host = $targetHost; Port = $targetPort }
    }

    $pgReachable = (Test-TcpPort -HostName '127.0.0.1' -Port 5432 -TimeoutMs 400) -or (Test-TcpPort -HostName '::1' -Port 5432 -TimeoutMs 400)
    if ($pgReachable) {
        return @{ Ok = $true; ExternalDb = $false; Reuse = $true }
    }

    $dbDir = Join-Path -Path $RepoRoot -ChildPath 'server\data\db'
    $pgDataVersion = Join-Path -Path $dbDir -ChildPath 'PG_VERSION'
    $postmasterPid = Join-Path -Path $dbDir -ChildPath 'postmaster.pid'
    $pgCtl = Join-Path -Path $RepoRoot -ChildPath 'node_modules\@embedded-postgres\windows-x64\native\bin\pg_ctl.exe'

    if (-not (Test-Path -LiteralPath $pgCtl)) {
        Write-ErrLine "Embedded PostgreSQL runtime not found at 'node_modules/@embedded-postgres/windows-x64/native/bin/pg_ctl.exe' and port 5432 is not reachable."
        Write-ErrLine "Run 'npm ci' to restore embedded PostgreSQL binaries, or start PostgreSQL on port 5432."
        return @{ Ok = $false; ExternalDb = $false; Reuse = $false }
    }

    if (-not (Test-Path -LiteralPath $dbDir)) {
        Write-Info "Local database directory not initialized yet; pg-daemon will initialize server\data\db on startup."
        Write-Info "If this is a fresh database, apply schema migrations afterwards with: npm run db:deploy -w server (and npm run db:seed -w server if empty)."
        return @{ Ok = $true; ExternalDb = $false; Reuse = $false; FreshDbInit = $true }
    }

    if (-not (Test-Path -LiteralPath $pgDataVersion)) {
        Write-ErrLine "Incomplete PostgreSQL data directory detected: 'server\data\db' exists without 'PG_VERSION'."
        Write-ErrLine "Refusing to delete or overwrite 'server\data\db' automatically."
        Write-ErrLine "Safe recovery instructions:"
        Write-ErrLine "  1. Inspect and back up 'server\data\db' before making any changes."
        Write-ErrLine "  2. If 'server\data\db' is empty or from an interrupted init with no user data, manually rename or remove it, then re-run."
        Write-ErrLine "  3. Or configure DATABASE_URL in 'server/.env' to point to an existing PostgreSQL instance."
        return @{ Ok = $false; ExternalDb = $false; Reuse = $false }
    }

    if (Test-Path -LiteralPath $postmasterPid) {
        $pidLines = @(Get-Content -LiteralPath $postmasterPid -TotalCount 2 -ErrorAction SilentlyContinue)
        $pmPid = 0
        if ($pidLines.Count -ge 1) {
            [void][int]::TryParse($pidLines[0].Trim(), [ref]$pmPid)
        }
        $pmMeta = if ($pmPid -gt 0) { Get-LiveProcessMeta -ProcessId $pmPid } else { $null }
        if ($null -ne $pmMeta -and $pmMeta.ProcessName -like 'postgres*') {
            Write-WarnLine "Found active PostgreSQL process (PID $pmPid) in 'server\data\db\postmaster.pid' while :5432 is not listening yet (PG may still be starting or recovering)."
            Write-ErrLine "Wait a few seconds for PostgreSQL PID $pmPid to finish starting/recovering and retry."
        }
        else {
            $pidLabel = if ($pmPid -gt 0) { "PID $pmPid (not running)" } else { 'unknown PID' }
            Write-WarnLine "Stale 'server\data\db\postmaster.pid' detected for $pidLabel while port 5432 is not listening."
            Write-ErrLine "Refusing to delete 'postmaster.pid' automatically. Verify no postgres process is running, then inspect/remove 'server\data\db\postmaster.pid' manually and retry."
        }
        return @{ Ok = $false; ExternalDb = $false; Reuse = $false }
    }

    return @{ Ok = $true; ExternalDb = $false; Reuse = $false }
}

function Test-FirstRunPrerequisites {
    param(
        [string]$RepoRoot,
        [switch]$RequireWorkspaceFull,
        [switch]$RequireDatabase,
        [switch]$AllowExternalForWeb
    )
    $runtime = Resolve-NodeAndNpm
    if (-not $runtime.NodeOk) {
        if ([string]::IsNullOrWhiteSpace($runtime.NodeVersion)) {
            Write-ErrLine "Node.js (>= 20) was not found on PATH."
        }
        else {
            Write-ErrLine "Node.js $($runtime.NodeVersion) is below minimum required v20."
        }
        Write-ErrLine "Install Node.js 20+ from https://nodejs.org and retry."
        return @{ Ok = $false; Runtime = $runtime; ExternalDb = $false }
    }
    if (-not $runtime.NpmOk) {
        Write-ErrLine "npm was not found on PATH. Install Node.js (includes npm) from https://nodejs.org and retry."
        return @{ Ok = $false; Runtime = $runtime; ExternalDb = $false }
    }

    if ($RequireWorkspaceFull) {
        if (-not (Ensure-DependenciesReady -RepoRoot $RepoRoot -Runtime $runtime)) {
            return @{ Ok = $false; Runtime = $runtime; ExternalDb = $false }
        }
        if (-not (Ensure-EnvironmentReady -RepoRoot $RepoRoot -Runtime $runtime)) {
            return @{ Ok = $false; Runtime = $runtime; ExternalDb = $false }
        }
    }
    else {
        # Isolated Node-RED mode uses pure Node built-ins; root node_modules and server/.env DATABASE_URL are not required.
        try {
            Invoke-BootstrapNodeRedEnv -RepoRoot $RepoRoot -NodeExe $runtime.NodeExe
        }
        catch {
            Write-ErrLine $_.Exception.Message
            return @{ Ok = $false; Runtime = $runtime; ExternalDb = $false }
        }
    }

    $externalDb = $false
    if ($RequireDatabase) {
        $pgPre = Test-PostgresPrerequisites -RepoRoot $RepoRoot -AllowExternalForWeb:$AllowExternalForWeb
        if (-not $pgPre.Ok) {
            return @{ Ok = $false; Runtime = $runtime; ExternalDb = $pgPre.ExternalDb }
        }
        $externalDb = [bool]$pgPre.ExternalDb
    }

    return @{ Ok = $true; Runtime = $runtime; ExternalDb = $externalDb }
}

function Start-TrackedChildProcess {
    param(
        [string]$ServiceName,
        [string]$FilePath,
        [string[]]$ArgumentList,
        [string]$WorkingDirectory,
        [string]$OutLog,
        [string]$ErrLog,
        [string]$EmptyStdin,
        [hashtable]$ExtraEnv = $null
    )
    $quotedArgs = if ($null -ne $ArgumentList -and $ArgumentList.Count -gt 0) {
        @($ArgumentList | ForEach-Object { ConvertTo-QuotedProcessArg -Arg $_ })
    }
    else {
        @()
    }
    $saved = @{}
    if ($null -ne $ExtraEnv) {
        foreach ($k in $ExtraEnv.Keys) {
            $saved[$k] = [Environment]::GetEnvironmentVariable($k, 'Process')
            [Environment]::SetEnvironmentVariable($k, [string]$ExtraEnv[$k], 'Process')
        }
    }
    try {
        $proc = Start-Process -FilePath $FilePath `
            -ArgumentList $quotedArgs `
            -WorkingDirectory $WorkingDirectory `
            -WindowStyle Hidden `
            -RedirectStandardInput $EmptyStdin `
            -RedirectStandardOutput $OutLog `
            -RedirectStandardError $ErrLog `
            -PassThru
    }
    finally {
        foreach ($k in $saved.Keys) {
            [Environment]::SetEnvironmentVariable($k, $saved[$k], 'Process')
        }
    }

    if ($null -eq $proc) {
        throw "Failed to launch '$ServiceName'."
    }
    $meta = Get-LiveProcessMeta -ProcessId $proc.Id
    return @{
        Name         = $ServiceName
        Pid          = [int]$proc.Id
        ProcessName  = if ($null -ne $meta) { $meta.ProcessName } else { $proc.ProcessName }
        StartTimeUtc = if ($null -ne $meta) { $meta.StartTimeUtc } else { (Get-Date).ToUniversalTime().ToString('o') }
        OutLog       = $OutLog
        ErrLog       = $ErrLog
    }
}

function Get-RepoOwnedPostgresMeta {
    param([string]$RepoRoot)
    $postmaster = Join-Path -Path $RepoRoot -ChildPath 'server\data\db\postmaster.pid'
    if (-not (Test-Path -LiteralPath $postmaster)) { return $null }
    $lines = @(Get-Content -LiteralPath $postmaster -TotalCount 2 -ErrorAction SilentlyContinue)
    if ($lines.Count -lt 1) { return $null }
    $candPid = 0
    if (-not [int]::TryParse($lines[0].Trim(), [ref]$candPid) -or $candPid -le 0) { return $null }
    $meta = Get-LiveProcessMeta -ProcessId $candPid
    if ($null -eq $meta -or $meta.ProcessName -notlike 'postgres*') { return $null }
    $dbDir = Join-Path -Path $RepoRoot -ChildPath 'server\data\db'
    $owned = ($meta.Executable.IndexOf($RepoRoot, [System.StringComparison]::OrdinalIgnoreCase) -ge 0) -or
             ($meta.CommandLine.IndexOf($dbDir, [System.StringComparison]::OrdinalIgnoreCase) -ge 0) -or
             ($meta.CommandLine.IndexOf('data/db', [System.StringComparison]::OrdinalIgnoreCase) -ge 0) -or
             ($meta.CommandLine.IndexOf('data\db', [System.StringComparison]::OrdinalIgnoreCase) -ge 0)
    if ($owned) { return $meta }
    return $null
}

function Stop-OwnedPostgresIfStarted {
    param([string]$RepoRoot, [hashtable]$PgMeta)
    if ($null -eq $PgMeta) { return }
    $dbDir = Join-Path -Path $RepoRoot -ChildPath 'server\data\db'
    $pgCtl = Join-Path -Path $RepoRoot -ChildPath 'node_modules\@embedded-postgres\windows-x64\native\bin\pg_ctl.exe'
    if (-not (Test-OwnershipMatch -ProcessId $PgMeta.Pid -ExpectedStartUtc $PgMeta.StartTimeUtc -ExpectedNameHint 'postgres')) {
        return
    }
    if (Test-Path -LiteralPath $pgCtl) {
        Write-Info "Stopping PostgreSQL gracefully via pg_ctl (PID $($PgMeta.Pid))..."
        $null = Invoke-NativeCaptured -FilePath $pgCtl -ArgumentList @('-D', $dbDir, 'stop', '-m', 'fast') -WorkingDirectory $RepoRoot
        $deadline = (Get-Date).AddSeconds(12)
        while ((Get-Date) -lt $deadline) {
            if ($null -eq (Get-Process -Id $PgMeta.Pid -ErrorAction SilentlyContinue)) {
                Write-Ok "PostgreSQL stopped cleanly."
                return
            }
            Start-Sleep -Milliseconds 200
        }
    }
    if (Test-OwnershipMatch -ProcessId $PgMeta.Pid -ExpectedStartUtc $PgMeta.StartTimeUtc -ExpectedNameHint 'postgres') {
        Write-WarnLine "pg_ctl stop timed out; stopping verified owned PostgreSQL PID $($PgMeta.Pid)..."
        $null = Stop-OwnedProcessTree -ProcessId $PgMeta.Pid -StartTimeUtc $PgMeta.StartTimeUtc -NameHint 'postgres'
    }
}

function Wait-UntilProbe {
    param(
        [string]$Label,
        [int[]]$WatchPids,
        [scriptblock]$Probe,
        [int]$TimeoutSec,
        [hashtable[]]$LogEntries,
        [string[]]$ScrubValues
    )
    $deadline = (Get-Date).AddSeconds($TimeoutSec)
    while ((Get-Date) -lt $deadline) {
        foreach ($wpid in $WatchPids) {
            if ($wpid -gt 0 -and $null -eq (Get-Process -Id $wpid -ErrorAction SilentlyContinue)) {
                Write-ErrLine "$Label exited prematurely (PID $wpid)."
                foreach ($entry in $LogEntries) {
                    foreach ($l in (Format-ScrubbedLogTail -LogPath $entry.ErrLog -ScrubValues $ScrubValues -TailLines 15)) {
                        Write-Host "  [$($entry.Name):err] $l"
                    }
                    foreach ($l in (Format-ScrubbedLogTail -LogPath $entry.OutLog -ScrubValues $ScrubValues -TailLines 15)) {
                        Write-Host "  [$($entry.Name):out] $l"
                    }
                }
                throw "$Label exited prematurely during startup."
            }
        }
        if (& $Probe) {
            return
        }
        Start-Sleep -Milliseconds 500
    }
    Write-ErrLine "$Label timed out after ${TimeoutSec}s."
    foreach ($entry in $LogEntries) {
        foreach ($l in (Format-ScrubbedLogTail -LogPath $entry.ErrLog -ScrubValues $ScrubValues -TailLines 15)) {
            Write-Host "  [$($entry.Name):err] $l"
        }
        foreach ($l in (Format-ScrubbedLogTail -LogPath $entry.OutLog -ScrubValues $ScrubValues -TailLines 15)) {
            Write-Host "  [$($entry.Name):out] $l"
        }
    }
    throw "$Label did not become healthy within ${TimeoutSec}s."
}

function Invoke-CheckAction {
    param([string]$RepoRoot)
    Write-Host '========================================' -ForegroundColor Cyan
    Write-Host '   NEUROLINK SYSTEM REQUIREMENTS CHECK  ' -ForegroundColor Cyan
    Write-Host '========================================' -ForegroundColor Cyan

    $failures = 0
    $runtime = Resolve-NodeAndNpm
    if ($runtime.NodeOk) {
        Write-Ok "Node.js        : $($runtime.NodeVersion) (>= v20 required)"
    }
    else {
        $failures++
        $verTxt = if ([string]::IsNullOrWhiteSpace($runtime.NodeVersion)) { 'NOT FOUND' } else { "$($runtime.NodeVersion) (< v20)" }
        Write-ErrLine "Node.js        : $verTxt — Install Node.js 20+ from https://nodejs.org"
    }

    if ($runtime.NpmOk) {
        Write-Ok "npm            : v$($runtime.NpmVersion)"
    }
    else {
        $failures++
        Write-ErrLine "npm            : NOT FOUND — Install Node.js / npm from https://nodejs.org"
    }

    $py = Resolve-OptionalPython -RepoRoot $RepoRoot
    if ($py.Found) {
        Write-Ok "Python (opt.)  : $($py.Version) ($($py.Path))"
    }
    else {
        Write-Info "Python (opt.)  : Not found (optional; Express uses built-in ts_dsp_fallback when qEEG Python service is absent)"
    }

    $depCheck = Test-DependenciesInstalled -RepoRoot $RepoRoot
    $prismaClientOk = Test-PrismaClientGenerated -RepoRoot $RepoRoot
    if ($depCheck.Ready) {
        if ($prismaClientOk) {
            Write-Ok "Dependencies   : node_modules (.package-lock.json + vite/tsx/concurrently/@prisma/client) + Prisma Client present"
        }
        else {
            $failures++
            Write-ErrLine "Dependencies   : node_modules present, Prisma client not generated — run: npm run db:generate -w server (auto-runs on Web/All)"
        }
    }
    else {
        $failures++
        Write-ErrLine "Dependencies   : INCOMPLETE ($($depCheck.Reason)) — auto-runs 'npm ci' + 'db:generate' on Web/All"
    }

    $pgDbDir = Join-Path -Path $RepoRoot -ChildPath 'server\data\db'
    $pgDataVer = Join-Path -Path $pgDbDir -ChildPath 'PG_VERSION'
    $pgPostmaster = Join-Path -Path $pgDbDir -ChildPath 'postmaster.pid'
    $pgCtl = Join-Path -Path $RepoRoot -ChildPath 'node_modules\@embedded-postgres\windows-x64\native\bin\pg_ctl.exe'
    $pgPortUp = (Test-TcpPort -HostName '127.0.0.1' -Port 5432 -TimeoutMs 350) -or (Test-TcpPort -HostName '::1' -Port 5432 -TimeoutMs 350)
    if ($pgPortUp) {
        Write-Ok "PostgreSQL DB  : Port 5432 is reachable"
    }
    elseif ((Test-Path -LiteralPath $pgDataVer) -and (Test-Path -LiteralPath $pgCtl)) {
        if (Test-Path -LiteralPath $pgPostmaster) {
            Write-WarnLine "PostgreSQL DB  : server/data/db initialized, but postmaster.pid exists while :5432 is closed (check for stale/recovering PID)"
        }
        else {
            Write-Ok "PostgreSQL DB  : server/data/db initialized + embedded PG runtime ready"
        }
    }
    elseif ((Test-Path -LiteralPath $pgDbDir) -and -not (Test-Path -LiteralPath $pgDataVer)) {
        $failures++
        Write-ErrLine "PostgreSQL DB  : Incomplete 'server/data/db' (missing PG_VERSION) — inspect/back up before removing manually"
    }
    elseif (-not (Test-Path -LiteralPath $pgDbDir) -and (Test-Path -LiteralPath $pgCtl)) {
        Write-Info "PostgreSQL DB  : server/data/db not initialized yet (pg-daemon auto-initializes on first Web/All start; run db:deploy afterwards)"
    }
    else {
        $failures++
        Write-ErrLine "PostgreSQL DB  : Not initialized and embedded PG runtime missing — run 'npm ci' or start PostgreSQL on :5432"
    }

    # Check .env key presence ONLY (NEVER print secret values!)
    $srvMap = Read-DotEnvMap -EnvPath (Join-Path -Path $RepoRoot -ChildPath 'server\.env')
    $srvHasDb = $srvMap.Exists -and $srvMap.Map.ContainsKey('DATABASE_URL') -and (-not [string]::IsNullOrWhiteSpace([string]$srvMap.Map['DATABASE_URL']))
    if ($srvHasDb) {
        $ingestTag = if ($srvMap.Map.ContainsKey('NODERED_INGEST_SECRET') -and (-not [string]::IsNullOrWhiteSpace([string]$srvMap.Map['NODERED_INGEST_SECRET']))) { 'PRESENT' } else { 'MISSING (auto-bootstrapped on launch)' }
        Write-Ok "server/.env    : PRESENT (DATABASE_URL=PRESENT, NODERED_INGEST_SECRET=$ingestTag)"
    }
    else {
        $failures++
        Write-ErrLine "server/.env    : MISSING or lacks non-empty DATABASE_URL — copy server/.env.example to server/.env and configure DATABASE_URL"
    }

    $nrEnv = Read-DotEnvKeysAndScrubValues -EnvPath (Join-Path -Path $RepoRoot -ChildPath 'node_red\.env.local')
    if ($nrEnv.Exists -and $nrEnv.Keys.Contains('NODERED_INGEST_SECRET') -and $nrEnv.Keys.Contains('NODERED_CREDENTIAL_SECRET')) {
        Write-Ok "node_red/.env  : PRESENT (NODERED_INGEST_SECRET=PRESENT, NODERED_CREDENTIAL_SECRET=PRESENT)"
    }
    else {
        Write-WarnLine "node_red/.env  : Not yet bootstrapped — run 'npm run nodered:bootstrap' (auto-runs on Option 2 or 3)"
    }

    $nrCache = Get-NodeRedCacheStatus -RepoRoot $RepoRoot
    if ($nrCache.RootPolluted) {
        $failures++
        Write-ErrLine "Node-RED Cache : Root node_modules/node-red detected (unexpected)."
    }
    elseif ($nrCache.Cached -and $nrCache.VersionMatch) {
        Write-Ok "Node-RED Cache : Isolated v$($nrCache.Version) ready at $($nrCache.Dir)"
    }
    elseif ($nrCache.Cached) {
        Write-WarnLine "Node-RED Cache : Found v$($nrCache.Version) at $($nrCache.Dir) (expected 5.0.12)"
    }
    else {
        Write-Info "Node-RED Cache : Not cached yet (auto-installs isolated 5.0.12 outside repo on Option 2 / npm run nodered:install)"
    }

    Write-Ok "Docker         : NOT required (uses embedded PostgreSQL 16 + local Node.js)"

    Write-Host ''
    Write-Info 'Port Status (5432, 4000, 5173, 1880, 5174):'
    $ports = @(
        @{ Port = 5432; Label = 'PostgreSQL' },
        @{ Port = 4000; Label = 'Express API' },
        @{ Port = 5173; Label = 'Web Client' },
        @{ Port = 1880; Label = 'Node-RED Gateway' },
        @{ Port = 5174; Label = 'Mobile Client' }
    )
    foreach ($p in $ports) {
        $owner = Get-ListeningOwnerOnPort -Port $p.Port
        if ($null -eq $owner) {
            Write-Host ("  Port {0,-5} ({1,-16}) : FREE" -f $p.Port, $p.Label)
        }
        else {
            Write-Host ("  Port {0,-5} ({1,-16}) : IN USE (PID={2}, Process={3})" -f $p.Port, $p.Label, $owner.Pid, $owner.ProcessName) -ForegroundColor Yellow
        }
    }

    Write-Host ''
    if ($failures -eq 0) {
        Write-Ok "All core system requirements passed."
        return 0
    }
    Write-ErrLine "$failures requirement check(s) failed. Follow the instructions above and re-run Check."
    return 1
}

function Invoke-WebAction {
    param([string]$RepoRoot, [hashtable]$Paths)
    $pre = Test-FirstRunPrerequisites -RepoRoot $RepoRoot -RequireWorkspaceFull -RequireDatabase -AllowExternalForWeb
    if (-not $pre.Ok) { return 1 }

    $lock = Enter-LauncherLock -LockPath $Paths.LockFile
    $lockHeld = $true
    $launched = New-Object System.Collections.ArrayList
    $startedPostgres = $false
    $pgMeta = $null
    $isExternalDb = [bool]$pre.ExternalDb

    try {
        # Check if Web stack is already healthy (4000 + 5173 + DB)
        $pgUp = $isExternalDb -or (Test-TcpPort -HostName '127.0.0.1' -Port 5432 -TimeoutMs 400) -or (Test-TcpPort -HostName '::1' -Port 5432 -TimeoutMs 400)
        $apiUp = (Get-HttpStatusCode -Url 'http://127.0.0.1:4000/api/health/ready' -TimeoutSec 2) -eq 200
        $webUp = (Get-HttpStatusCode -Url 'http://127.0.0.1:5173' -TimeoutSec 2) -eq 200
        if ($pgUp -and $apiUp -and $webUp) {
            Write-Ok "NeuroLink Web is already running at http://localhost:5173 (no duplicate launched)."
            if (-not $NoBrowser) {
                Start-Process 'http://localhost:5173'
            }
            return 0
        }

        # Port conflict checks for 5432 (unless external DB), 4000, 5173 ONLY (skip 1880 and 5174)
        $pgOwner = $null
        $reusePg = $isExternalDb
        if (-not $isExternalDb) {
            $pgOwner = Get-ListeningOwnerOnPort -Port 5432
            if ($null -ne $pgOwner) {
                if ($pgOwner.ProcessName -like 'postgres*') {
                    $reusePg = $true
                }
                else {
                    Write-ErrLine "Port 5432 required by PostgreSQL is occupied by an unrelated process (PID=$($pgOwner.Pid), Process=$($pgOwner.ProcessName))."
                    Write-ErrLine "Refusing to terminate unknown process. Free port 5432 and retry."
                    return 2
                }
            }
        }
        foreach ($pair in @(@{ Port = 4000; Name = 'Express API' }, @{ Port = 5173; Name = 'Web Client' })) {
            $owner = Get-ListeningOwnerOnPort -Port $pair.Port
            if ($null -ne $owner) {
                Write-ErrLine "Port $($pair.Port) required by '$($pair.Name)' is already occupied (PID=$($owner.Pid), Process=$($owner.ProcessName))."
                Write-ErrLine "Refusing to terminate unknown process. Stop the existing process on port $($pair.Port) and retry."
                return 2
            }
        }

        $scrub = Get-RuntimeScrubValues -RepoRoot $RepoRoot
        $comspec = if (-not [string]::IsNullOrWhiteSpace($env:ComSpec)) { $env:ComSpec } else { 'cmd.exe' }

        # 1. PostgreSQL (:5432) only if local and not already open
        if ($isExternalDb) {
            Write-Info "Using external/custom PostgreSQL (skipping embedded :5432 startup)."
        }
        elseif ($reusePg) {
            Write-Info "Reusing existing PostgreSQL on :5432 (PID $($pgOwner.Pid))."
        }
        else {
            Write-Info "Starting PostgreSQL (:5432)..."
            $pgEntry = Start-TrackedChildProcess -ServiceName 'postgres' `
                -FilePath $comspec -ArgumentList @('/c', 'npm', 'run', 'db:start', '-w', 'server') `
                -WorkingDirectory $RepoRoot `
                -OutLog (Join-Path -Path $Paths.LogDir -ChildPath 'web-postgres.out.log') `
                -ErrLog (Join-Path -Path $Paths.LogDir -ChildPath 'web-postgres.err.log') `
                -EmptyStdin $Paths.EmptyStdin -ExtraEnv @{ FORCE_COLOR = '0'; NO_COLOR = '1' }
            $pgEntry['Descendants'] = @()
            [void]$launched.Add($pgEntry)
            $startedPostgres = $true

            Wait-UntilProbe -Label 'PostgreSQL' -WatchPids @($pgEntry.Pid) -TimeoutSec $TimeoutSec `
                -LogEntries @($pgEntry) -ScrubValues $scrub `
                -Probe { (Test-TcpPort -HostName '127.0.0.1' -Port 5432 -TimeoutMs 400) -or (Test-TcpPort -HostName '::1' -Port 5432 -TimeoutMs 400) }
            $pgMeta = Get-RepoOwnedPostgresMeta -RepoRoot $RepoRoot
            $pgEntry['Descendants'] = Get-DescendantProcessMetas -RootPid $pgEntry.Pid
            Write-Ok "PostgreSQL ready on 127.0.0.1:5432."
        }

        # 2. Express API (:4000)
        Write-Info "Starting Express API (:4000)..."
        $srvEntry = Start-TrackedChildProcess -ServiceName 'server' `
            -FilePath $comspec -ArgumentList @('/c', 'npm', 'run', 'dev', '-w', 'server') `
            -WorkingDirectory $RepoRoot `
            -OutLog (Join-Path -Path $Paths.LogDir -ChildPath 'web-server.out.log') `
            -ErrLog (Join-Path -Path $Paths.LogDir -ChildPath 'web-server.err.log') `
            -EmptyStdin $Paths.EmptyStdin -ExtraEnv @{ FORCE_COLOR = '0'; NO_COLOR = '1' }
        $srvEntry['Descendants'] = @()
        [void]$launched.Add($srvEntry)

        Wait-UntilProbe -Label 'Express API' -WatchPids @($srvEntry.Pid) -TimeoutSec $TimeoutSec `
            -LogEntries @($srvEntry) -ScrubValues $scrub `
            -Probe { (Get-HttpStatusCode -Url 'http://127.0.0.1:4000/api/health/ready' -TimeoutSec 2) -eq 200 }
        $srvEntry['Descendants'] = Get-DescendantProcessMetas -RootPid $srvEntry.Pid
        Write-Ok "Express API ready on http://127.0.0.1:4000/api/health/ready."

        # 3. Vite Web Client (:5173)
        Write-Info "Starting React + Vite Web Client (:5173)..."
        $cliEntry = Start-TrackedChildProcess -ServiceName 'client' `
            -FilePath $comspec -ArgumentList @('/c', 'npm', 'run', 'dev', '-w', 'client') `
            -WorkingDirectory $RepoRoot `
            -OutLog (Join-Path -Path $Paths.LogDir -ChildPath 'web-client.out.log') `
            -ErrLog (Join-Path -Path $Paths.LogDir -ChildPath 'web-client.err.log') `
            -EmptyStdin $Paths.EmptyStdin -ExtraEnv @{ FORCE_COLOR = '0'; NO_COLOR = '1' }
        $cliEntry['Descendants'] = @()
        [void]$launched.Add($cliEntry)

        $clientTimeout = [math]::Max($TimeoutSec, 150)
        Wait-UntilProbe -Label 'Web Client' -WatchPids @($cliEntry.Pid) -TimeoutSec $clientTimeout `
            -LogEntries @($cliEntry) -ScrubValues $scrub `
            -Probe { (Get-HttpStatusCode -Url 'http://127.0.0.1:5173' -TimeoutSec 2) -eq 200 }
        $cliEntry['Descendants'] = Get-DescendantProcessMetas -RootPid $cliEntry.Pid
        Write-Ok "NeuroLink Web ready at http://localhost:5173"
        Write-Info "Logs stored at: $($Paths.LogDir)"

        Exit-LauncherLock -LockStream $lock
        $lockHeld = $false

        if (-not $NoBrowser) {
            Write-Info "Opening http://localhost:5173 in default browser..."
            Start-Process 'http://localhost:5173'
        }

        Write-Host ''
        Write-Host 'Press Ctrl+C to stop NeuroLink Web...' -ForegroundColor Cyan
        while ($true) {
            Start-Sleep -Milliseconds 500
            if ($null -eq (Get-Process -Id $srvEntry.Pid -ErrorAction SilentlyContinue)) {
                Write-WarnLine "Express API process (PID $($srvEntry.Pid)) stopped unexpectedly."
                return 1
            }
            if ($null -eq (Get-Process -Id $cliEntry.Pid -ErrorAction SilentlyContinue)) {
                Write-WarnLine "Web Client process (PID $($cliEntry.Pid)) stopped unexpectedly."
                return 1
            }
        }
    }
    finally {
        if ($lockHeld) {
            Exit-LauncherLock -LockStream $lock
        }
        if ($launched.Count -gt 0 -or $startedPostgres) {
            Write-Host ''
            Write-Info 'Shutting down NeuroLink Web services started by this session...'
            $rev = @($launched.ToArray())
            [array]::Reverse($rev)
            foreach ($entry in $rev) {
                try {
                    $liveDesc = Get-DescendantProcessMetas -RootPid $entry.Pid
                    if ($entry.Name -eq 'postgres') {
                        if ($startedPostgres) {
                            if ($null -eq $pgMeta) {
                                $pgMeta = Get-RepoOwnedPostgresMeta -RepoRoot $RepoRoot
                            }
                            Stop-OwnedPostgresIfStarted -RepoRoot $RepoRoot -PgMeta $pgMeta
                        }
                        $null = Stop-OwnedProcessTree -ProcessId $entry.Pid -StartTimeUtc $entry.StartTimeUtc -NameHint $entry.ProcessName
                    }
                    else {
                        Write-Info "Stopping $($entry.Name) (PID $($entry.Pid))..."
                        $null = Stop-OwnedProcessTree -ProcessId $entry.Pid -StartTimeUtc $entry.StartTimeUtc -NameHint $entry.ProcessName
                    }
                    $savedDesc = if ($entry.ContainsKey('Descendants')) { $entry['Descendants'] } else { @() }
                    foreach ($d in (@($liveDesc) + @($savedDesc))) {
                        if ($null -eq $d) { continue }
                        if ($entry.Name -eq 'postgres' -and $d.ProcessName -like 'postgres*' -and -not $startedPostgres) { continue }
                        $null = Stop-OwnedProcessTree -ProcessId $d.Pid -StartTimeUtc $d.StartTimeUtc -NameHint $d.ProcessName
                    }
                }
                catch {
                    Write-WarnLine "Cleanup notice for $($entry.Name): $($_.Exception.Message)"
                }
            }
            Write-Ok 'NeuroLink Web shutdown complete.'
        }
    }
    return 0
}

function Invoke-NodeRedAction {
    param([string]$RepoRoot, [hashtable]$Paths)
    $pre = Test-FirstRunPrerequisites -RepoRoot $RepoRoot
    if (-not $pre.Ok) { return 1 }

    $nodeExe = $pre.Runtime.NodeExe
    $nrScript = Join-Path -Path $RepoRoot -ChildPath 'node_red\scripts\run-isolated-nodered.mjs'
    if (-not (Test-Path -LiteralPath $nrScript)) {
        Write-ErrLine "Missing Node-RED launcher script: '$nrScript'."
        return 1
    }

    $lock = Enter-LauncherLock -LockPath $Paths.LockFile
    $lockHeld = $true
    $nrEntry = $null
    $nrDescendants = @()

    try {
        # Check if already healthy
        $health = Invoke-NodeRedHealthProbe -RepoRoot $RepoRoot -NodeExe $nodeExe
        if ($health.Ok) {
            Write-Ok "Node-RED Gateway is already running (duplicate launch prevented)."
            Show-NodeRedThreePartStatus -HealthData $health.Data
            $adminDisabled = if ($null -ne $health.Data.PSObject.Properties['adminDisabled']) { [bool]$health.Data.adminDisabled } else { $true }
            $adminStatus = if ($null -ne $health.Data.PSObject.Properties['adminStatus'] -and $null -ne $health.Data.adminStatus) { [int]$health.Data.adminStatus } else { 404 }
            if (-not $NoBrowser -and -not $adminDisabled -and $adminStatus -eq 200) {
                Start-Process 'http://localhost:1880/red'
            }
            return 0
        }

        # Check port 1880 conflict
        $owner1880 = Get-ListeningOwnerOnPort -Port 1880
        if ($null -ne $owner1880) {
            Write-ErrLine "Port 1880 required by Node-RED Gateway is occupied by an unrelated process (PID=$($owner1880.Pid), Process=$($owner1880.ProcessName))."
            Write-ErrLine "Refusing to terminate unknown process. Free port 1880 and retry."
            return 2
        }

        $scrub = Get-RuntimeScrubValues -RepoRoot $RepoRoot
        Write-Info "Starting isolated Node-RED v5.0.12 Gateway (:1880)..."
        $nrEntry = Start-TrackedChildProcess -ServiceName 'nodered' `
            -FilePath $nodeExe -ArgumentList @($nrScript, '--mode', 'start') `
            -WorkingDirectory $RepoRoot `
            -OutLog (Join-Path -Path $Paths.LogDir -ChildPath 'nodered.out.log') `
            -ErrLog (Join-Path -Path $Paths.LogDir -ChildPath 'nodered.err.log') `
            -EmptyStdin $Paths.EmptyStdin -ExtraEnv @{ FORCE_COLOR = '0'; NO_COLOR = '1' }

        $nrTimeout = [math]::Max($TimeoutSec, 120)
        $latestHealth = $null
        $deadline = (Get-Date).AddSeconds($nrTimeout)
        while ((Get-Date) -lt $deadline) {
            if ($null -eq (Get-Process -Id $nrEntry.Pid -ErrorAction SilentlyContinue)) {
                Write-ErrLine "Node-RED Gateway exited prematurely (PID $($nrEntry.Pid))."
                foreach ($l in (Format-ScrubbedLogTail -LogPath $nrEntry.ErrLog -ScrubValues $scrub -TailLines 15)) { Write-Host "  [nodered:err] $l" }
                foreach ($l in (Format-ScrubbedLogTail -LogPath $nrEntry.OutLog -ScrubValues $scrub -TailLines 15)) { Write-Host "  [nodered:out] $l" }
                return 1
            }
            $probe = Invoke-NodeRedHealthProbe -RepoRoot $RepoRoot -NodeExe $nodeExe
            if ($probe.Ok) {
                $latestHealth = $probe.Data
                break
            }
            Start-Sleep -Milliseconds 500
        }

        if ($null -eq $latestHealth) {
            Write-ErrLine "Node-RED Gateway did not pass health check within ${nrTimeout}s."
            foreach ($l in (Format-ScrubbedLogTail -LogPath $nrEntry.ErrLog -ScrubValues $scrub -TailLines 15)) { Write-Host "  [nodered:err] $l" }
            foreach ($l in (Format-ScrubbedLogTail -LogPath $nrEntry.OutLog -ScrubValues $scrub -TailLines 15)) { Write-Host "  [nodered:out] $l" }
            return 1
        }

        $nrDescendants = Get-DescendantProcessMetas -RootPid $nrEntry.Pid
        Show-NodeRedThreePartStatus -HealthData $latestHealth
        Write-Info "Logs stored at: $($Paths.LogDir)"

        $adminDisabled = if ($null -ne $latestHealth.PSObject.Properties['adminDisabled']) { [bool]$latestHealth.adminDisabled } else { $true }
        $adminStatus = if ($null -ne $latestHealth.PSObject.Properties['adminStatus'] -and $null -ne $latestHealth.adminStatus) { [int]$latestHealth.adminStatus } else { 404 }
        if ($adminDisabled -or $adminStatus -ne 200) {
            Write-Info "Skipping browser launch for http://localhost:1880 because Admin Editor is intentionally disabled (GET /red -> $adminStatus)."
        }
        elseif (-not $NoBrowser) {
            Write-Info "Opening http://localhost:1880/red in default browser..."
            Start-Process 'http://localhost:1880/red'
        }

        Exit-LauncherLock -LockStream $lock
        $lockHeld = $false

        Write-Host ''
        Write-Host 'Press Ctrl+C to stop Node-RED Gateway...' -ForegroundColor Cyan
        while ($true) {
            Start-Sleep -Milliseconds 500
            if ($null -eq (Get-Process -Id $nrEntry.Pid -ErrorAction SilentlyContinue)) {
                Write-WarnLine "Node-RED Gateway process (PID $($nrEntry.Pid)) stopped unexpectedly."
                return 1
            }
        }
    }
    finally {
        if ($lockHeld) {
            Exit-LauncherLock -LockStream $lock
        }
        if ($null -ne $nrEntry) {
            Write-Host ''
            Write-Info "Stopping Node-RED Gateway (PID $($nrEntry.Pid))..."
            $null = Stop-OwnedProcessTree -ProcessId $nrEntry.Pid -StartTimeUtc $nrEntry.StartTimeUtc -NameHint $nrEntry.ProcessName
            foreach ($d in $nrDescendants) {
                $null = Stop-OwnedProcessTree -ProcessId $d.Pid -StartTimeUtc $d.StartTimeUtc -NameHint $d.ProcessName
            }
            $releaseDeadline = (Get-Date).AddSeconds(5)
            while ((Get-Date) -lt $releaseDeadline) {
                if (-not (Test-TcpPort -HostName '127.0.0.1' -Port 1880 -TimeoutMs 250)) {
                    break
                }
                Start-Sleep -Milliseconds 200
            }
            if (Test-TcpPort -HostName '127.0.0.1' -Port 1880 -TimeoutMs 250) {
                Write-WarnLine "Port 1880 still appears open after Node-RED stop."
            }
            else {
                Write-Ok "Node-RED Gateway stopped and port 1880 released."
            }
        }
    }
    return 0
}

function Invoke-AllAction {
    param([string]$RepoRoot, [hashtable]$Paths)
    $pre = Test-FirstRunPrerequisites -RepoRoot $RepoRoot -RequireWorkspaceFull -RequireDatabase
    if (-not $pre.Ok) { return 1 }

    $nodeExe = $pre.Runtime.NodeExe
    $lock = Enter-LauncherLock -LockPath $Paths.LockFile
    $lockHeld = $true
    $devAllEntry = $null
    $descendants = @()
    $startedPostgres = $false
    $pgMeta = $null

    try {
        # Check if ALL 5 services are already healthy
        $pgUp = (Test-TcpPort -HostName '127.0.0.1' -Port 5432 -TimeoutMs 400) -or (Test-TcpPort -HostName '::1' -Port 5432 -TimeoutMs 400)
        $apiUp = (Get-HttpStatusCode -Url 'http://127.0.0.1:4000/api/health/ready' -TimeoutSec 2) -eq 200
        $webUp = (Get-HttpStatusCode -Url 'http://127.0.0.1:5173' -TimeoutSec 2) -eq 200
        $mobUp = (Get-HttpStatusCode -Url 'http://127.0.0.1:5174' -TimeoutSec 2) -eq 200
        $nrProbe = Invoke-NodeRedHealthProbe -RepoRoot $RepoRoot -NodeExe $nodeExe

        if ($pgUp -and $apiUp -and $webUp -and $mobUp -and $nrProbe.Ok) {
            Write-Ok "All NeuroLink services are already running (duplicate launch prevented)."
            Write-Ok "  Web Client  : http://localhost:5173"
            Write-Ok "  Express API : http://127.0.0.1:4000/api/health/ready"
            Write-Ok "  Mobile App  : http://localhost:5174"
            Show-NodeRedThreePartStatus -HealthData $nrProbe.Data
            if (-not $NoBrowser) {
                Start-Process 'http://localhost:5173'
            }
            return 0
        }

        # Port conflict checks across 5432, 4000, 5173, 1880, 5174
        $pgOwner = Get-ListeningOwnerOnPort -Port 5432
        $reusePg = $false
        if ($null -ne $pgOwner) {
            if ($pgOwner.ProcessName -like 'postgres*') {
                $reusePg = $true
            }
            else {
                Write-ErrLine "Port 5432 required by PostgreSQL is occupied by an unrelated process (PID=$($pgOwner.Pid), Process=$($pgOwner.ProcessName))."
                Write-ErrLine "Refusing to terminate unknown process. Free port 5432 and retry."
                return 2
            }
        }

        foreach ($pair in @(
            @{ Port = 4000; Name = 'Express API' },
            @{ Port = 5173; Name = 'Web Client' },
            @{ Port = 1880; Name = 'Node-RED Gateway' },
            @{ Port = 5174; Name = 'Mobile Client' }
        )) {
            $owner = Get-ListeningOwnerOnPort -Port $pair.Port
            if ($null -ne $owner) {
                Write-ErrLine "Port $($pair.Port) required by '$($pair.Name)' is already occupied (PID=$($owner.Pid), Process=$($owner.ProcessName))."
                Write-ErrLine "Refusing to terminate unknown process. Stop the existing process on port $($pair.Port) and retry."
                return 2
            }
        }

        $scrub = Get-RuntimeScrubValues -RepoRoot $RepoRoot
        $comspec = if (-not [string]::IsNullOrWhiteSpace($env:ComSpec)) { $env:ComSpec } else { 'cmd.exe' }
        $startedPostgres = -not $reusePg

        Write-Info "Starting all NeuroLink services via 'npm run dev:all' (PostgreSQL + Express + Web + Node-RED + Mobile)..."
        $devAllEntry = Start-TrackedChildProcess -ServiceName 'dev-all' `
            -FilePath $comspec -ArgumentList @('/c', 'npm', 'run', 'dev:all') `
            -WorkingDirectory $RepoRoot `
            -OutLog (Join-Path -Path $Paths.LogDir -ChildPath 'all.out.log') `
            -ErrLog (Join-Path -Path $Paths.LogDir -ChildPath 'all.err.log') `
            -EmptyStdin $Paths.EmptyStdin -ExtraEnv @{ FORCE_COLOR = '0'; NO_COLOR = '1' }

        $allTimeout = [math]::Max($TimeoutSec, 150)

        # Wait for all 5 services sequentially using the same deadline budget
        $deadline = (Get-Date).AddSeconds($allTimeout)
        $pgReady = $reusePg
        $apiReady = $false
        $webReady = $false
        $nrReadyData = $null
        $mobReady = $false

        while ((Get-Date) -lt $deadline) {
            if ($null -eq (Get-Process -Id $devAllEntry.Pid -ErrorAction SilentlyContinue)) {
                Write-ErrLine "'npm run dev:all' exited prematurely (PID $($devAllEntry.Pid))."
                foreach ($l in (Format-ScrubbedLogTail -LogPath $devAllEntry.ErrLog -ScrubValues $scrub -TailLines 20)) { Write-Host "  [all:err] $l" }
                foreach ($l in (Format-ScrubbedLogTail -LogPath $devAllEntry.OutLog -ScrubValues $scrub -TailLines 20)) { Write-Host "  [all:out] $l" }
                return 1
            }

            if (-not $pgReady) {
                $pgReady = (Test-TcpPort -HostName '127.0.0.1' -Port 5432 -TimeoutMs 350) -or (Test-TcpPort -HostName '::1' -Port 5432 -TimeoutMs 350)
                if ($pgReady -and $startedPostgres) {
                    $pgMeta = Get-RepoOwnedPostgresMeta -RepoRoot $RepoRoot
                }
            }
            if ($pgReady -and -not $apiReady) {
                $apiReady = (Get-HttpStatusCode -Url 'http://127.0.0.1:4000/api/health/ready' -TimeoutSec 2) -eq 200
            }
            if (-not $webReady) {
                $webReady = (Get-HttpStatusCode -Url 'http://127.0.0.1:5173' -TimeoutSec 2) -eq 200
            }
            if ($null -eq $nrReadyData) {
                $probe = Invoke-NodeRedHealthProbe -RepoRoot $RepoRoot -NodeExe $nodeExe
                if ($probe.Ok) { $nrReadyData = $probe.Data }
            }
            if (-not $mobReady) {
                $mobReady = (Get-HttpStatusCode -Url 'http://127.0.0.1:5174' -TimeoutSec 2) -eq 200
            }

            if ($pgReady -and $apiReady -and $webReady -and ($null -ne $nrReadyData) -and $mobReady) {
                break
            }
            Start-Sleep -Milliseconds 600
        }

        if (-not ($pgReady -and $apiReady -and $webReady -and ($null -ne $nrReadyData) -and $mobReady)) {
            Write-ErrLine "One or more services failed to become healthy within ${allTimeout}s (pg=$pgReady, api=$apiReady, web=$webReady, nodered=$($null -ne $nrReadyData), mobile=$mobReady)."
            foreach ($l in (Format-ScrubbedLogTail -LogPath $devAllEntry.ErrLog -ScrubValues $scrub -TailLines 20)) { Write-Host "  [all:err] $l" }
            foreach ($l in (Format-ScrubbedLogTail -LogPath $devAllEntry.OutLog -ScrubValues $scrub -TailLines 20)) { Write-Host "  [all:out] $l" }
            return 1
        }

        if ($startedPostgres -and $null -eq $pgMeta) {
            $pgMeta = Get-RepoOwnedPostgresMeta -RepoRoot $RepoRoot
        }
        $descendants = Get-DescendantProcessMetas -RootPid $devAllEntry.Pid

        Write-Host ''
        Write-Ok "All NeuroLink services are ONLINE!"
        Write-Ok "  Web Client   : http://localhost:5173"
        Write-Ok "  Express API  : http://127.0.0.1:4000/api/health/ready"
        Write-Ok "  Mobile App   : http://localhost:5174"
        Write-Ok "  PostgreSQL   : 127.0.0.1:5432"
        Show-NodeRedThreePartStatus -HealthData $nrReadyData
        Write-Info "Logs stored at: $($Paths.LogDir)"

        Exit-LauncherLock -LockStream $lock
        $lockHeld = $false

        if (-not $NoBrowser) {
            Write-Info "Opening http://localhost:5173 in default browser (Node-RED :1880 is not opened because Admin Editor is disabled)..."
            Start-Process 'http://localhost:5173'
        }

        Write-Host ''
        Write-Host 'Press Ctrl+C to stop all NeuroLink services...' -ForegroundColor Cyan
        while ($true) {
            Start-Sleep -Milliseconds 500
            if ($null -eq (Get-Process -Id $devAllEntry.Pid -ErrorAction SilentlyContinue)) {
                Write-WarnLine "'npm run dev:all' process (PID $($devAllEntry.Pid)) exited unexpectedly."
                return 1
            }
        }
    }
    finally {
        if ($lockHeld) {
            Exit-LauncherLock -LockStream $lock
        }
        if ($null -ne $devAllEntry) {
            Write-Host ''
            Write-Info 'Shutting down all NeuroLink services started by this session...'
            $liveDescendants = Get-DescendantProcessMetas -RootPid $devAllEntry.Pid
            if ($startedPostgres) {
                if ($null -eq $pgMeta) {
                    $pgMeta = Get-RepoOwnedPostgresMeta -RepoRoot $RepoRoot
                }
                Stop-OwnedPostgresIfStarted -RepoRoot $RepoRoot -PgMeta $pgMeta
            }
            Write-Info "Stopping 'npm run dev:all' process tree (PID $($devAllEntry.Pid))..."
            $null = Stop-OwnedProcessTree -ProcessId $devAllEntry.Pid -StartTimeUtc $devAllEntry.StartTimeUtc -NameHint $devAllEntry.ProcessName
            foreach ($d in (@($liveDescendants) + @($descendants))) {
                if ($null -eq $d) { continue }
                if ($d.ProcessName -like 'postgres*' -and -not $startedPostgres) { continue }
                $null = Stop-OwnedProcessTree -ProcessId $d.Pid -StartTimeUtc $d.StartTimeUtc -NameHint $d.ProcessName
            }
            Write-Ok 'All NeuroLink services stopped cleanly.'
        }
    }
    return 0
}

function Show-MenuLoop {
    param([string]$RepoRoot, [hashtable]$Paths)
    while ($true) {
        Write-Host ''
        Write-Host '========================================'
        Write-Host '          NEUROLINK LAUNCHER'
        Write-Host '========================================'
        Write-Host ''
        Write-Host '[1] Start NeuroLink Web'
        Write-Host '[2] Start Node-RED Gateway'
        Write-Host '[3] Start All Services'
        Write-Host '[4] Check System Requirements'
        Write-Host '[5] Exit'
        Write-Host ''
        $choice = Read-Host 'Select an option'
        if ($null -eq $choice) {
            return 0
        }
        switch ($choice.Trim()) {
            '1' { return (Invoke-WebAction -RepoRoot $RepoRoot -Paths $Paths) }
            '2' { return (Invoke-NodeRedAction -RepoRoot $RepoRoot -Paths $Paths) }
            '3' { return (Invoke-AllAction -RepoRoot $RepoRoot -Paths $Paths) }
            '4' {
                $rc = Invoke-CheckAction -RepoRoot $RepoRoot
                if (-not [Console]::IsInputRedirected -and -not $NoPause) {
                    $null = Read-Host 'Press Enter to return to menu'
                    continue
                }
                return $rc
            }
            '5' { return 0 }
            default {
                Write-WarnLine "Invalid selection '$choice'. Please enter 1, 2, 3, 4, or 5."
            }
        }
    }
}

$exitCode = 1
try {
    $repoRoot = Get-RepoRoot
    $paths = Get-LauncherPaths
    Ensure-LauncherDirs -Paths $paths

    switch ($Action) {
        'Menu'    { $exitCode = Show-MenuLoop -RepoRoot $repoRoot -Paths $paths }
        'Web'     { $exitCode = Invoke-WebAction -RepoRoot $repoRoot -Paths $paths }
        'NodeRed' { $exitCode = Invoke-NodeRedAction -RepoRoot $repoRoot -Paths $paths }
        'All'     { $exitCode = Invoke-AllAction -RepoRoot $repoRoot -Paths $paths }
        'Check'   { $exitCode = Invoke-CheckAction -RepoRoot $repoRoot }
    }
}
catch {
    Write-ErrLine $_.Exception.Message
    $exitCode = 1
}

exit $exitCode
