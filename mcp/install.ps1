[CmdletBinding()]
param(
    [Parameter(Mandatory)][ValidatePattern('^[a-p]{32}$')][string]$ExtensionId,
    [switch]$Register,
    [switch]$WithCodex,
    [switch]$CodexOnly,
    [switch]$CliOnly,
    [string]$NodePath,
    [string]$CodexPath,
    [string]$Destination = (Join-Path $PSScriptRoot 'build')
)
$ErrorActionPreference = 'Stop'
if ($ExtensionId -cnotmatch '^[a-p]{32}$') { throw 'Expected a lowercase Chrome extension ID.' }
$compiler = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
$dir = [IO.Directory]::CreateDirectory($Destination).FullName
$exe = Join-Path $dir 'FlokyBridge.exe'
$file = Join-Path $dir 'com.floky.bridge.json'
$key = 'HKCU:\Software\Google\Chrome\NativeMessagingHosts\com.floky.bridge'
if ($CodexOnly) { $WithCodex = $true }
if ($WithCodex) {
    if (!$NodePath) { $NodePath = (Get-Command node.exe -CommandType Application | Select-Object -First 1).Source }
    if (!$CodexPath) { $CodexPath = (Get-Command codex.exe -CommandType Application | Select-Object -First 1).Source }
    $NodePath = (Resolve-Path -LiteralPath $NodePath).Path
    $CodexPath = (Resolve-Path -LiteralPath $CodexPath).Path
    $agentKey = 'HKCU:\Software\Google\Chrome\NativeMessagingHosts\com.floky.codex'
    $agentFile = Join-Path $dir 'com.floky.codex.json'
    if ($Register -and (Test-Path -LiteralPath $agentKey) -and (Get-Item -LiteralPath $agentKey).GetValue('') -ne $agentFile) {
        throw "Another Floky installation is already registered at $agentKey."
    }
}
$utf8 = [Text.UTF8Encoding]::new($false)
$manifest = [ordered]@{
    name = 'com.floky.bridge'
    description = 'Floky local bridge for Flow inspection and reviewed edits'
    path = $exe
    type = 'stdio'
    allowed_origins = @("chrome-extension://$ExtensionId/")
}
if ($CliOnly) {
    if ($WithCodex) { throw 'Use -CliOnly separately from Codex installation.' }
    if (!$NodePath) { $NodePath = (Get-Command node.exe -CommandType Application | Select-Object -First 1).Source }
    $NodePath = (Resolve-Path -LiteralPath $NodePath).Path
    $key = 'HKCU:\Software\Google\Chrome\NativeMessagingHosts\com.floky.cli'
    $file = Join-Path $dir 'com.floky.cli.json'
    if ($Register -and (Test-Path -LiteralPath $key) -and (Get-Item -LiteralPath $key).GetValue('') -ne $file) {
        throw "Another Floky installation is already registered at $key."
    }
    $exe = Join-Path $dir 'FlokyCli.exe'
    & $compiler /nologo /target:exe /optimize+ "/out:$exe" (Join-Path $PSScriptRoot 'CodexHost.cs')
    if ($LASTEXITCODE -ne 0) { throw 'Failed to build FlokyCli.exe.' }
    foreach ($name in 'cli-host.mjs', 'cli.mjs') {
        Copy-Item -LiteralPath (Join-Path $PSScriptRoot $name) -Destination $dir
    }
    Copy-Item -LiteralPath (Join-Path $PSScriptRoot '..\extension\verification-contract.js') -Destination $dir
    $config = @($ExtensionId, $NodePath, (Join-Path $dir 'cli-host.mjs'), '1')
    [IO.File]::WriteAllLines((Join-Path $dir 'cli.txt'), [string[]]$config, $utf8)
    $manifest.name = 'com.floky.cli'
    $manifest.description = 'Floky local CLI connection for Claude Code and Gemini CLI'
    $manifest.path = $exe
    [IO.File]::WriteAllText($file, ($manifest | ConvertTo-Json), $utf8)
    if ($Register) {
        if (-not (Test-Path -LiteralPath $key)) { New-Item -Path $key -Force | Out-Null }
        Set-Item -LiteralPath $key -Value $file
    }
    Write-Output $file
    return
}
if (!$CodexOnly) {
    if ($Register -and (Test-Path -LiteralPath $key) -and (Get-Item -LiteralPath $key).GetValue('') -ne $file) {
        throw "Another Floky installation is already registered at $key."
    }
    & $compiler /nologo /target:exe /optimize+ "/out:$exe" (Join-Path $PSScriptRoot 'Bridge.cs')
    if ($LASTEXITCODE -ne 0) { throw 'Failed to build FlokyBridge.exe.' }
    $config = @($ExtensionId, [guid]::NewGuid().ToString('N'))
    [IO.File]::WriteAllLines((Join-Path $dir 'bridge.txt'), [string[]]$config, $utf8)
    [IO.File]::WriteAllText($file, ($manifest | ConvertTo-Json), $utf8)
    if ($Register) {
        if (-not (Test-Path -LiteralPath $key)) { New-Item -Path $key -Force | Out-Null }
        Set-Item -LiteralPath $key -Value $file
        Write-Output "Registered Chrome host for $ExtensionId"
    }
    Write-Output $file
}
if ($WithCodex) {
    $agentExe = Join-Path $dir 'FlokyCodex.exe'
    & $compiler /nologo /target:exe /optimize+ "/out:$agentExe" (Join-Path $PSScriptRoot 'CodexHost.cs')
    if ($LASTEXITCODE -ne 0) { throw 'Failed to build the Floky Codex host.' }
    $agentConfig = @($ExtensionId, $NodePath, (Join-Path $PSScriptRoot 'agent-host.mjs'), $CodexPath)
    [IO.File]::WriteAllLines((Join-Path $dir 'agent.txt'), [string[]]$agentConfig, $utf8)
    $manifest.name = 'com.floky.codex'
    $manifest.description = 'Floky sidebar Codex conversation'
    $manifest.path = $agentExe
    [IO.File]::WriteAllText($agentFile, ($manifest | ConvertTo-Json), $utf8)
    if ($Register) {
        if (-not (Test-Path -LiteralPath $agentKey)) { New-Item -Path $agentKey -Force | Out-Null }
        Set-Item -LiteralPath $agentKey -Value $agentFile
    }
    Write-Output $agentFile
}
