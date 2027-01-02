<#
.SYNOPSIS
  Builds Gemini Live, packages it as MSIX and installs it so it shows up under
  Settings > Bluetooth & devices > Keyboard > "Customize Copilot key on keyboard" (Win+C).

.PARAMETER Mode
  Signed   (default) pack + sign with a local self-signed cert. Windows only enables signed
           Copilot key providers. Trusting the cert needs one UAC prompt, first time only.
  Register dev-mode loose registration, no signing. Fastest inner loop for code changes.
  Release  pack + sign at exactly the manifest's version, without installing, and gather what a
           GitHub release ships in build\release: the .msix, the signing .cer, Install-GeminiLive.ps1
           with Install-WindowsAppRuntime.ps1.

  Stage    build the layout in build\layout and stop: nothing is packed, signed, installed or stopped.

  Every mode builds the app (bun run --filter @gemini-live/app build, with its pill) and turns node.exe
  (scripts\sea\Get-Node.ps1) into GeminiLive.exe with scripts\sea\Build-SeaExe.ps1; Signed and Register also
  install the Windows App SDK runtime the manifest depends on.

#>
param(
  [ValidateSet('Signed', 'Register', 'Release', 'Stage')] [string] $Mode = 'Signed'
)
$ErrorActionPreference = 'Stop'

$root    = Split-Path $PSScriptRoot -Parent
$build   = Join-Path $root 'build'
$layout  = Join-Path $build 'layout'
$msix    = Join-Path $build 'GeminiLive.msix'
$sdk     = Get-ChildItem 'C:\Program Files (x86)\Windows Kits\10\bin\10.*\x64\makeappx.exe' |
           Sort-Object FullName -Descending | Select-Object -First 1 | ForEach-Object DirectoryName
$manifestFile = 'AppxManifest.xml'
[xml] $manifest = Get-Content (Join-Path $root "package\$manifestFile")
$publisher = $manifest.Package.Identity.Publisher   # the one source for the cert subject
$name      = $manifest.Package.Identity.Name

# The minimum Windows lives in package\build-config.json; the manifest has to repeat it, so stop on drift.
$buildConfig = Get-Content (Join-Path $root 'package\build-config.json') -Raw | ConvertFrom-Json
$minWindows  = $buildConfig.minimumWindowsVersion
$manifestMin = $manifest.Package.Dependencies.TargetDeviceFamily.MinVersion
if ($manifestMin -ne $minWindows) {
    throw "AppxManifest.xml MinVersion $manifestMin differs from package\build-config.json $minWindows"
}

$release = $Mode -eq 'Release'
$isStage = $Mode -eq 'Stage'
$buildsOnly = $release -or $isStage

# Runs a native tool and stops the script if it fails; $what names it in the error.
function Invoke-Native([string] $what, [scriptblock] $command) {
    & $command
    if ($LASTEXITCODE) { throw "$what failed" }
}

# One workspace package's script, by folder under the repo root.
function Invoke-Bun([string] $package, [string] $task) {
    Invoke-Native "$package $task" { bun run --cwd (Join-Path $root $package) $task }
}

# No mode closes a running app: it may be in a conversation. Register runs the app straight from
# build\layout, which can't be rebuilt under it, so that mode asks for it to be closed instead.
function Test-AppRunning { [bool] (Get-Process GeminiLive -ErrorAction SilentlyContinue) }
if ($Mode -eq 'Register' -and (Test-AppRunning)) {
    throw 'Gemini Live is running. Close it first, or use `bun run dev`, which updates it in place.'
}

# One workspace: the messaging package, the pill and the app install together.
Write-Host '== install'
Invoke-Native 'bun install' { bun install --cwd $root --silent }

Write-Host '== messaging'
Invoke-Bun 'messaging' 'compile'

# The app ships its own node.exe, so it never relies on the machine having Node.
Write-Host '== node'
& (Join-Path $PSScriptRoot 'sea\Get-Node.ps1') | ForEach-Object { Write-Host "   $_" }

# The pill's WinUI needs the Windows App SDK runtime, which the package declares as a dependency.
# Windows doesn't fetch a sideloaded package's dependencies, so a local install gets it first.
$runtime = $manifest.Package.Dependencies.PackageDependency | Where-Object Name -like 'Microsoft.WindowsAppRuntime.*'
if (-not $buildsOnly) {
  Write-Host '== runtime'
  & (Join-Path $PSScriptRoot 'Install-WindowsAppRuntime.ps1') -Name $runtime.Name -MinVersion $runtime.MinVersion
}

Write-Host '== publish'
if (Test-Path $layout) { Remove-Item $layout -Recurse -Force }
# A dev install ships the threads in the runner format too, so a later `bun run dev` takes the running app's
# threads over in place; a release ships the plain bundle (GEMINI_LIVE_THREAD_FORMAT in app/winui.config.ts)
$env:GEMINI_LIVE_THREAD_FORMAT = if ($release) { 'bundle' } else { 'runner' }
Invoke-Native 'app build' { bun run --cwd $root --filter '@gemini-live/app' build }
New-Item -ItemType Directory $layout | Out-Null
Copy-Item (Join-Path $root 'app\dist\*') $layout -Recurse -Force
& (Join-Path $PSScriptRoot 'sea\Build-SeaExe.ps1') -OutDirectory $layout | Out-Null
foreach ($file in 'main.js', 'window.js', 'audio-worker.js', 'uia-worker.js', 'screen-capture-worker.js', 'camera-worker.js') {
  if (-not (Test-Path (Join-Path $layout $file))) { throw "The package layout has no $file; the app build didn't reach the layout" }
}
Copy-Item (Join-Path $root 'package\*') $layout -Recurse -Force -Exclude 'AppxManifest.xml', 'win2d-classes.txt', 'build-config.json'
$layoutManifestPath = Join-Path $layout $manifestFile
Copy-Item (Join-Path $root "package\$manifestFile") $layoutManifestPath -Force

# Win2D's classes (glow blur, capture previews) aren't in any framework package's catalogue, so the
# DLL winui-svelte ships is registered here, one entry for every class in package\win2d-classes.txt
# (generated from Microsoft.Graphics.Canvas.winmd), beside the bundle.
$win2dDll = 'bin\x64\Microsoft.Graphics.Canvas.dll'
if (-not (Test-Path (Join-Path $layout $win2dDll))) { throw "The package layout has no $win2dDll; Win2D can't activate" }
[xml] $withWin2D = Get-Content $layoutManifestPath
$foundation = $withWin2D.Package.NamespaceURI
$server = $withWin2D.CreateElement('InProcessServer', $foundation)
$server.AppendChild($withWin2D.CreateElement('Path', $foundation)).InnerText = $win2dDll
foreach ($class in Get-Content (Join-Path $root 'package\win2d-classes.txt') | Where-Object { $_ }) {
  $registration = $server.AppendChild($withWin2D.CreateElement('ActivatableClass', $foundation))
  $registration.SetAttribute('ActivatableClassId', $class)
  $registration.SetAttribute('ThreadingModel', 'both')
}
$win2dExtension = $withWin2D.CreateElement('Extension', $foundation)
$win2dExtension.SetAttribute('Category', 'windows.activatableClass.inProcessServer')
$win2dExtension.AppendChild($server) | Out-Null
$packageExtensions = $withWin2D.Package.ChildNodes | Where-Object LocalName -eq 'Extensions' | Select-Object -First 1
if (-not $packageExtensions) {
  $packageExtensions = $withWin2D.CreateElement('Extensions', $foundation)
  $withWin2D.Package.InsertBefore($packageExtensions, $withWin2D.Package.Capabilities) | Out-Null
}
$packageExtensions.AppendChild($win2dExtension) | Out-Null
$withWin2D.Save($layoutManifestPath)

# Update in place rather than remove + add: removing the package wipes the permissions Windows keeps
# for it, so every install re-asked for the microphone. An in-place update needs a higher version,
# so a local install gets major.minor from the manifest plus a build stamp (days since 2026, then
# 2-second ticks of the day - both stay under the 65535 a version part allows). A release keeps the
# manifest's version as it is.
$base   = [version] $manifest.Package.Identity.Version
$now    = Get-Date
if (-not $release) {
    [xml] $layoutManifest = Get-Content $layoutManifestPath
    $layoutManifest.Package.Identity.Version =
        '{0}.{1}.{2}.{3}' -f $base.Major, $base.Minor, ($now - [datetime] '2026-01-01').Days,
                             [int] ($now.TimeOfDay.TotalSeconds / 2)
    $layoutManifest.Save($layoutManifestPath)
}

# Installs $package as an update; only if Windows refuses (e.g. switching between Signed and
# Register) does it fall back to removing the old one first, and never under a running app, which
# removing would close.
# Windows can report an install as done while its registration failed ("Element not found" reading the
# package repository, AppXDeploymentServer event 323); every launch then stays suspended and never runs.
# The event is written a moment after Add-AppxPackage returns, so it is looked for over a few seconds
$registrationSettleSeconds = 8
function Test-RegistrationFailed([datetime] $since) {
    $deadline = (Get-Date).AddSeconds($registrationSettleSeconds)
    do {
        $failures = Get-WinEvent -FilterHashtable @{
            LogName   = 'Microsoft-Windows-AppXDeploymentServer/Operational'
            StartTime = $since
            Id        = 323
        } -ErrorAction SilentlyContinue | Where-Object Message -like "*$name*"
        if (@($failures).Count -gt 0) { return $true }
        Start-Sleep -Milliseconds 500
    } while ((Get-Date) -lt $deadline)
    return $false
}

function Install-InPlace([scriptblock] $install) {
    $started = Get-Date
    try { & $install }
    catch {
        if (Test-AppRunning) { throw }
        Write-Host "   in-place update refused ($($_.Exception.Message.Split([Environment]::NewLine)[0])); reinstalling"
        Get-AppxPackage $name | Remove-AppxPackage
        $started = Get-Date
        & $install
    }

    # A second install of the same package registers it
    if (Test-RegistrationFailed $started) {
        Write-Host '   Windows did not register the package; installing it again'
        $retried = Get-Date
        & $install
        if (Test-RegistrationFailed $retried) { throw 'Windows did not register the package' }
    }
}

if ($isStage) {
    Write-Host "Staged $layout"
    return
}

if ($Mode -eq 'Register') {
    Write-Host '== register (dev mode)'
    Install-InPlace { Add-AppxPackage -Register $layoutManifestPath }
}
else {
    Write-Host '== certificate'
    $cert = Get-ChildItem Cert:\CurrentUser\My | Where-Object Subject -eq $publisher | Select-Object -First 1
    if (-not $cert) {
        $cert = New-SelfSignedCertificate -Type Custom -Subject $publisher -KeyUsage DigitalSignature `
            -FriendlyName 'Gemini Live (local)' -CertStoreLocation Cert:\CurrentUser\My `
            -TextExtension @('2.5.29.37={text}1.3.6.1.5.5.7.3.3', '2.5.29.19={text}')
    }
    $trusted = Get-ChildItem Cert:\LocalMachine\TrustedPeople | Where-Object Thumbprint -eq $cert.Thumbprint
    if (-not $trusted) {
        $cer = Join-Path $build 'GeminiLive.cer'
        Export-Certificate -Cert $cert -FilePath $cer | Out-Null
        Write-Host '   trusting the local signing cert (UAC prompt)...'
        Start-Process powershell -Verb RunAs -Wait -ArgumentList `
            "-NoProfile -Command Import-Certificate -FilePath '$cer' -CertStoreLocation Cert:\LocalMachine\TrustedPeople"
    }

    Write-Host '== pack + sign'
    Invoke-Native 'makeappx' { & "$sdk\makeappx.exe" pack /o /d $layout /p $msix /nv | Out-Null }
    Invoke-Native 'signtool' { & "$sdk\signtool.exe" sign /fd SHA256 /sha1 $cert.Thumbprint /s My $msix | Out-Null }

    if ($release) {
        Write-Host '== release files'
        $out = Join-Path $build 'release'
        if (Test-Path $out) { Remove-Item $out -Recurse -Force }
        New-Item -ItemType Directory $out | Out-Null
        $version = '{0}.{1}.{2}' -f $base.Major, $base.Minor, $base.Build
        Copy-Item $msix (Join-Path $out "GeminiLive-$version.msix")
        Export-Certificate -Cert $cert -FilePath (Join-Path $out 'GeminiLive.cer') | Out-Null
        Copy-Item (Join-Path $PSScriptRoot 'Install-GeminiLive.ps1'), (Join-Path $PSScriptRoot 'Install-WindowsAppRuntime.ps1') $out
        Get-ChildItem $out | ForEach-Object { Write-Host "   $($_.Name)" }
        return
    }

    Write-Host '== install'
    # While the app runs, Windows only stages the update, and applies it when the app next starts
    Install-InPlace { Add-AppxPackage $msix -DeferRegistrationWhenPackagesAreInUse }
}

if (Test-AppRunning) {
    Write-Host 'Gemini Live is running and was left alone. The new version takes over the next time it starts.'
    return
}

$pkg = Get-AppxPackage $name
Write-Host "Installed $($pkg.PackageFullName) ($($pkg.SignatureKind))"
# The app's global hotkeys exist only while it runs, so it is started the way it comes back after a
# crash (no conversation, no sound), not as a Win+C press
Write-Host '== launch'
$launcherSource = @'
using System;
using System.Runtime.InteropServices;
[ComImport, Guid("2e941141-7f97-4756-ba1d-9decde894a3d"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IApplicationActivationManager {
    int ActivateApplication([MarshalAs(UnmanagedType.LPWStr)] string appUserModelId, [MarshalAs(UnmanagedType.LPWStr)] string arguments, int options, out uint processId);
}
[ComImport, Guid("45BA127D-10A8-46EA-8AB7-56EA9078943C")] class ApplicationActivationManager { }
public static class AppLauncher {
    public static uint Launch(string appUserModelId, string arguments) {
        uint processId;
        ((IApplicationActivationManager) new ApplicationActivationManager()).ActivateApplication(appUserModelId, arguments, 0, out processId);
        return processId;
    }
}
'@
$aumid = "$($pkg.PackageFamilyName)!GeminiLive"
# WebView2 fails to start in an app launched from this shell's process tree (Claude's tools, an IDE
# terminal), so a shortcut that explorer opens runs the activation from outside it
$launchScript = Join-Path $env:TEMP 'gemini-live-launch.ps1'
Set-Content $launchScript -Value @(
    "Add-Type -TypeDefinition @'",
    $launcherSource,
    "'@",
    "[AppLauncher]::Launch('$aumid', '--recovered') | Out-Null"
)
$shortcutPath = Join-Path $env:TEMP 'gemini-live-launch.lnk'
$shortcut = (New-Object -ComObject WScript.Shell).CreateShortcut($shortcutPath)
$shortcut.TargetPath = (Get-Command pwsh).Source
$shortcut.Arguments = "-NoProfile -WindowStyle Hidden -File `"$launchScript`""
$shortcut.Save()
Start-Process explorer.exe $shortcutPath
Write-Host 'Now: Settings > Bluetooth & devices > Keyboard > Customize Copilot key on keyboard > Open an app > Gemini Live'
