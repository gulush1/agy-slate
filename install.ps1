param(
    [switch]$Uninstall,
    [switch]$NoShortcutPatch,
    [string]$Version = ''
)

function Update-ProcessPath {
    $machinePath = [Environment]::GetEnvironmentVariable('Path', 'Machine')
    $userPath = [Environment]::GetEnvironmentVariable('Path', 'User')
    $parts = New-Object 'System.Collections.Generic.List[string]'
    if ($machinePath) { $parts.Add($machinePath.Trim(';')) }
    if ($userPath) { $parts.Add($userPath.Trim(';')) }
    if ($env:Path) { $parts.Add($env:Path.Trim(';')) }
    if ($parts.Count -gt 0) {
        $env:Path = ($parts -join ';')
    }
}

function Test-NodeVersion {
    param([string]$NodeExe)
    if ([string]::IsNullOrWhiteSpace($NodeExe)) {
        return $false
    }
    if (-not (Test-Path -LiteralPath $NodeExe -PathType Leaf)) {
        return $false
    }
    $prevPreference = $ErrorActionPreference
    $ErrorActionPreference = 'Continue'
    try {
        $output = & $NodeExe -p 'process.versions.node' 2>$null
        if ($LASTEXITCODE -ne 0) {
            return $false
        }
        $versionText = [string]($output | Select-Object -First 1)
        if ($versionText -match '^v?(\d+)\.') {
            return ([int]$Matches[1] -ge 20)
        }
        return $false
    } catch {
        return $false
    } finally {
        $ErrorActionPreference = $prevPreference
    }
}

function Resolve-NodeExe {
    $seen = New-Object 'System.Collections.Generic.HashSet[string]' ([System.StringComparer]::OrdinalIgnoreCase)
    $candidates = New-Object 'System.Collections.Generic.List[string]'

    $commands = @(Get-Command node -All -CommandType Application -ErrorAction SilentlyContinue)
    foreach ($cmd in $commands) {
        if ($cmd -and $cmd.Source -and $seen.Add($cmd.Source)) {
            $candidates.Add($cmd.Source)
        }
    }

    if ($env:ProgramFiles) {
        $programFilesNode = Join-Path $env:ProgramFiles 'nodejs\node.exe'
        if ($seen.Add($programFilesNode)) {
            $candidates.Add($programFilesNode)
        }
    }

    if ($env:LOCALAPPDATA) {
        $localNode = Join-Path $env:LOCALAPPDATA 'Programs\nodejs\node.exe'
        if ($seen.Add($localNode)) {
            $candidates.Add($localNode)
        }
    }

    foreach ($candidate in $candidates) {
        if (Test-NodeVersion -NodeExe $candidate) {
            return $candidate
        }
    }

    return $null
}

function Install-NodeLts {
    $winget = Get-Command winget -CommandType Application -ErrorAction SilentlyContinue
    if (-not $winget) {
        return $null
    }
    Write-Host 'Node.js 20+ not found. Installing OpenJS.NodeJS.LTS via winget...' -ForegroundColor Yellow
    $prevPreference = $ErrorActionPreference
    $ErrorActionPreference = 'Continue'
    try {
        & $winget.Source install --id OpenJS.NodeJS.LTS --exact --accept-source-agreements --accept-package-agreements --silent
        $wingetExit = $LASTEXITCODE
    } finally {
        $ErrorActionPreference = $prevPreference
    }
    Update-ProcessPath
    $resolved = Resolve-NodeExe
    if ($resolved) {
        return $resolved
    }
    if ($wingetExit -ne 0) {
        Write-Host "winget exited with code $wingetExit." -ForegroundColor Yellow
    }
    return $null
}

function Assert-TrustedReleaseUrl {
    param(
        [string]$Url,
        [string]$Label
    )
    if ([string]::IsNullOrWhiteSpace($Url)) {
        throw "Missing download URL for $Label."
    }
    $uri = $null
    if (-not [System.Uri]::TryCreate($Url, [System.UriKind]::Absolute, [ref]$uri)) {
        throw "Invalid download URL for $Label."
    }
    if ($uri.Scheme -ne 'https') {
        throw "Refusing non-HTTPS URL for $Label."
    }
    $hostName = $uri.Host.ToLowerInvariant()
    $trusted = ($hostName -eq 'github.com') -or
        $hostName.EndsWith('.github.com', [System.StringComparison]::Ordinal) -or
        ($hostName -eq 'githubusercontent.com') -or
        $hostName.EndsWith('.githubusercontent.com', [System.StringComparison]::Ordinal)
    if (-not $trusted) {
        throw "Refusing untrusted download host '$hostName' for $Label."
    }
}

function Get-ReleaseApiUrl {
    param([string]$RequestedVersion)
    if ([string]::IsNullOrWhiteSpace($RequestedVersion)) {
        return 'https://api.github.com/repos/gulush1/agy-slate/releases/latest'
    }
    $stripped = $RequestedVersion.Trim() -replace '^[vV]', ''
    if ([string]::IsNullOrWhiteSpace($stripped)) {
        throw 'Invalid -Version value.'
    }
    $tag = 'v' + $stripped
    $encodedTag = [System.Uri]::EscapeDataString($tag)
    return "https://api.github.com/repos/gulush1/agy-slate/releases/tags/$encodedTag"
}

function Get-ExpectedSha256 {
    param(
        [string]$ChecksumsPath,
        [string]$ExpectedFileName
    )
    $lines = [System.IO.File]::ReadAllLines($ChecksumsPath)
    $matchesList = New-Object 'System.Collections.Generic.List[string]'
    foreach ($line in $lines) {
        $trimmed = $line.Trim()
        if (-not $trimmed) {
            continue
        }
        if ($trimmed -match '^([0-9a-fA-F]{64})\s+\*?(.+)$') {
            $hash = $Matches[1].ToLowerInvariant()
            $name = $Matches[2].Trim()
            if ($name.StartsWith('./', [System.StringComparison]::Ordinal) -or $name.StartsWith('.\', [System.StringComparison]::Ordinal)) {
                $name = $name.Substring(2)
            }
            if ([string]::Equals($name, $ExpectedFileName, [System.StringComparison]::OrdinalIgnoreCase)) {
                $matchesList.Add($hash)
            }
        }
    }
    if ($matchesList.Count -eq 0) {
        throw "SHA-256 entry for '$ExpectedFileName' was not found in SHA256SUMS.txt."
    }
    $expected = $matchesList[0]
    foreach ($candidate in $matchesList) {
        if ($candidate -ne $expected) {
            throw "Conflicting SHA-256 entries for '$ExpectedFileName' in SHA256SUMS.txt."
        }
    }
    return $expected
}

function Find-PluginInstaller {
    param([string]$ExtractDir)
    $direct = Join-Path $ExtractDir 'tools\install-plugin.mjs'
    if (Test-Path -LiteralPath $direct -PathType Leaf) {
        return $direct
    }
    $topDirs = @(Get-ChildItem -LiteralPath $ExtractDir -Directory | Where-Object { $_.Name -ne '__MACOSX' })
    if ($topDirs.Count -eq 1) {
        $nested = Join-Path $topDirs[0].FullName 'tools\install-plugin.mjs'
        if (Test-Path -LiteralPath $nested -PathType Leaf) {
            return $nested
        }
    }
    throw 'Could not locate tools\install-plugin.mjs in the extracted release archive.'
}

function Test-AntigravityCdp {
    if ([string]::IsNullOrWhiteSpace($env:APPDATA)) {
        return $false
    }
    $portFile = Join-Path $env:APPDATA 'Antigravity\DevToolsActivePort'
    if (-not (Test-Path -LiteralPath $portFile -PathType Leaf)) {
        return $false
    }
    $port = 0
    try {
        $firstLine = [System.IO.File]::ReadAllLines($portFile) | Select-Object -First 1
        if (-not [int]::TryParse([string]$firstLine, [ref]$port)) {
            return $false
        }
        if ($port -lt 1 -or $port -gt 65535) {
            return $false
        }
    } catch {
        return $false
    }

    $client = New-Object System.Net.Sockets.TcpClient
    $asyncResult = $null
    try {
        $asyncResult = $client.BeginConnect('127.0.0.1', $port, $null, $null)
        if (-not $asyncResult.AsyncWaitHandle.WaitOne(250, $false)) {
            return $false
        }
        $client.EndConnect($asyncResult)
        return $client.Connected
    } catch {
        return $false
    } finally {
        if ($null -ne $asyncResult -and $null -ne $asyncResult.AsyncWaitHandle) {
            $asyncResult.AsyncWaitHandle.Close()
        }
        $client.Close()
    }
}

function Invoke-SlateUninstall {
    if ([string]::IsNullOrWhiteSpace($env:USERPROFILE)) {
        throw 'USERPROFILE environment variable is not set.'
    }
    $targetDir = Join-Path $env:USERPROFILE '.gemini\config\plugins\agy-slate'
    if (-not (Test-Path -LiteralPath $targetDir)) {
        Write-Host "agy-slate is not installed at $targetDir." -ForegroundColor Green
        return
    }
    $installer = Join-Path $targetDir 'tools\install-plugin.mjs'
    $nodeExe = Resolve-NodeExe
    if ((Test-Path -LiteralPath $installer -PathType Leaf) -and $nodeExe) {
        & $nodeExe $installer --uninstall
        if ($LASTEXITCODE -ne 0) {
            throw "agy-slate uninstaller failed with exit code $LASTEXITCODE."
        }
        Write-Host 'agy-slate uninstalled and tracked shortcuts restored.' -ForegroundColor Green
        return
    }
    Remove-Item -LiteralPath $targetDir -Recurse -Force
    Write-Host "agy-slate removed from $targetDir." -ForegroundColor Green
}

function Invoke-SlateInstall {
    $nodeExe = Resolve-NodeExe
    if (-not $nodeExe) {
        $nodeExe = Install-NodeLts
    }
    if (-not $nodeExe) {
        throw 'Node.js 20+ is required. Install Node.js LTS from https://nodejs.org and re-run this command.'
    }

    $apiUrl = Get-ReleaseApiUrl -RequestedVersion $Version
    $apiHeaders = @{
        'User-Agent' = 'agy-slate-installer'
        'Accept'     = 'application/vnd.github+json'
    }
    $release = Invoke-RestMethod -Uri $apiUrl -Headers $apiHeaders -UseBasicParsing
    $assets = @($release.assets)
    $tagLabel = [string]$release.tag_name
    $exactZipName = if (-not [string]::IsNullOrWhiteSpace($tagLabel)) { "agy-slate-$tagLabel.zip" } else { '' }
    $zipCandidates = @()
    if ($exactZipName) {
        $zipCandidates = @($assets | Where-Object { $_.name -eq $exactZipName })
    }
    if ($zipCandidates.Count -eq 0) {
        $zipCandidates = @($assets | Where-Object { $_.name -match '^agy-slate-v[0-9A-Za-z._-]+\.zip$' })
    }
    if ($zipCandidates.Count -ne 1 -or ([string]$zipCandidates[0].name).Contains('..')) {
        throw "Expected exactly one valid agy-slate-v*.zip asset, found $($zipCandidates.Count)."
    }
    $zipAsset = $zipCandidates[0]
    $sumsAsset = $assets | Where-Object { $_.name -eq 'SHA256SUMS.txt' } | Select-Object -First 1

    if ($null -eq $sumsAsset) {
        throw 'Release does not contain a SHA256SUMS.txt asset.'
    }

    $zipFileName = [System.IO.Path]::GetFileName([string]$zipAsset.name)
    if ($zipFileName -ne [string]$zipAsset.name -or $zipFileName.IndexOfAny([System.IO.Path]::GetInvalidFileNameChars()) -ge 0) {
        throw "Invalid release asset filename '$($zipAsset.name)'."
    }

    $zipUrl = [string]$zipAsset.browser_download_url
    $sumsUrl = [string]$sumsAsset.browser_download_url
    Assert-TrustedReleaseUrl -Url $zipUrl -Label $zipFileName
    Assert-TrustedReleaseUrl -Url $sumsUrl -Label 'SHA256SUMS.txt'

    if ([string]::IsNullOrWhiteSpace($tagLabel)) {
        $tagLabel = $zipFileName
    }

    $tempDir = Join-Path ([System.IO.Path]::GetTempPath()) ('agy-slate-install-' + [guid]::NewGuid().ToString('N'))
    try {
        New-Item -ItemType Directory -Path $tempDir -Force | Out-Null
        $zipPath = Join-Path $tempDir $zipFileName
        $sumsPath = Join-Path $tempDir 'SHA256SUMS.txt'
        $extractDir = Join-Path $tempDir 'extract'
        $downloadHeaders = @{ 'User-Agent' = 'agy-slate-installer' }

        Write-Host "Downloading agy-slate $tagLabel..."
        Invoke-WebRequest -Uri $zipUrl -OutFile $zipPath -Headers $downloadHeaders -UseBasicParsing
        Invoke-WebRequest -Uri $sumsUrl -OutFile $sumsPath -Headers $downloadHeaders -UseBasicParsing

        $expectedHash = Get-ExpectedSha256 -ChecksumsPath $sumsPath -ExpectedFileName $zipFileName
        $actualHash = (Get-FileHash -LiteralPath $zipPath -Algorithm SHA256).Hash.ToLowerInvariant()
        if ($actualHash -ne $expectedHash) {
            throw "SHA-256 mismatch for '$zipFileName' (expected $expectedHash, got $actualHash)."
        }

        Expand-Archive -LiteralPath $zipPath -DestinationPath $extractDir -Force
        $installerPath = Find-PluginInstaller -ExtractDir $extractDir

        $installArgs = New-Object 'System.Collections.Generic.List[string]'
        $installArgs.Add($installerPath)
        $installArgs.Add('--install')
        if (-not $NoShortcutPatch) {
            $installArgs.Add('--patch-shortcuts')
        }
        $installerArgArray = $installArgs.ToArray()
        & $nodeExe @installerArgArray
        if ($LASTEXITCODE -ne 0) {
            throw "Plugin installer failed with exit code $LASTEXITCODE."
        }
    } finally {
        if ($tempDir -and (Test-Path -LiteralPath $tempDir)) {
            Remove-Item -LiteralPath $tempDir -Recurse -Force -ErrorAction SilentlyContinue
        }
    }

    $cdpActive = Test-AntigravityCdp
    $isRunning = @(Get-Process -Name 'Antigravity' -ErrorAction SilentlyContinue).Count -gt 0
    if ($cdpActive) {
        Write-Host "agy-slate $tagLabel installed. CDP is already active - no restart needed. Enable Slate in Plugins if needed." -ForegroundColor Green
        return
    }
    $launchHint = 'via the patched shortcut'
    if ($NoShortcutPatch) {
        $launchHint = 'with --remote-debugging-port=0'
    }
    if ($isRunning) {
        Write-Host "agy-slate $tagLabel installed. Reopen Antigravity once $launchHint, then enable Slate in Plugins." -ForegroundColor Green
    } else {
        Write-Host "agy-slate $tagLabel installed. Open Antigravity $launchHint, then enable Slate in Plugins." -ForegroundColor Green
    }
}

$prevErrorAction = $ErrorActionPreference
$prevProgress = $ProgressPreference
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
try {
    try {
        [Console]::OutputEncoding = [System.Text.Encoding]::UTF8
    } catch {
    }
    [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
    if ($Uninstall) {
        Invoke-SlateUninstall
    } else {
        Invoke-SlateInstall
    }
} finally {
    $ErrorActionPreference = $prevErrorAction
    $ProgressPreference = $prevProgress
}
