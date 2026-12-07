import { runPowerShell } from "@/lib/windows/windows-commands.ts";

const REQUEST_VARIABLE = "GEMINI_LIVE_BROWSER_PAGE";

export interface BrowserPageRequest {
  // The program to start: a full path, or an App Paths name such as msedge.exe
  file: string;
  args: readonly string[];
  // The browser's process name, to tell its windows from other apps'
  processName: string;
  // A browser-internal address (edge://extensions), which no command line may open
  address: string;
}

export type OpenBrowserPage = (request: BrowserPageRequest) => Promise<void>;

// Chromium opens only web, file and about:blank addresses from its command line, so this opens a
// blank tab (in the browser's front window, which comes forward, or a new window when it isn't running)
// and types the address in its address bar through UI Automation: the window to type in is the one whose
// title turned to about:blank. Enter is posted to that window alone: nothing is typed into whatever has
// the keyboard focus.
const SCRIPT = String.raw`
$ErrorActionPreference = 'Stop'
$request = $env:${REQUEST_VARIABLE} | ConvertFrom-Json
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
Add-Type -Namespace GeminiLive -Name Window -MemberDefinition '[DllImport("user32.dll")] public static extern bool PostMessage(System.IntPtr window, uint message, System.IntPtr wParam, System.IntPtr lParam);'
$Element = [Windows.Automation.AutomationElement]
$Scope = [Windows.Automation.TreeScope]

function Get-BlankWindows {
  $ids = @(Get-Process -Name $request.processName -ErrorAction SilentlyContinue | ForEach-Object Id)
  $Element::RootElement.FindAll($Scope::Children, [Windows.Automation.Condition]::TrueCondition) |
    Where-Object { $ids -contains $_.Current.ProcessId -and $_.Current.Name -like 'about:blank*' } |
    ForEach-Object { $_.Current.NativeWindowHandle }
}

$before = @(Get-BlankWindows)
$argumentLine = ($request.args | ForEach-Object { if ($_ -match '\s') { '"' + $_ + '"' } else { $_ } }) -join ' '
Start-Process -FilePath $request.file -ArgumentList $argumentLine

$deadline = (Get-Date).AddSeconds(15)
$window = $null
while (-not $window) {
  if ((Get-Date) -gt $deadline) { throw 'the new browser window never appeared' }
  Start-Sleep -Milliseconds 250
  $handle = @(Get-BlankWindows | Where-Object { $before -notcontains $_ }) | Select-Object -First 1
  if ($handle) { $window = $Element::FromHandle([IntPtr]$handle) }
}

$isEdit = New-Object Windows.Automation.PropertyCondition($Element::ControlTypeProperty, [Windows.Automation.ControlType]::Edit)
$addressBar = $null
while (-not $addressBar) {
  if ((Get-Date) -gt $deadline) { throw 'the browser window has no address bar' }
  $addressBar = $window.FindFirst($Scope::Descendants, $isEdit)
  if (-not $addressBar) { Start-Sleep -Milliseconds 250 }
}

$addressBar.SetFocus()
$addressBar.GetCurrentPattern([Windows.Automation.ValuePattern]::Pattern).SetValue($request.address)
$handle = [IntPtr]$window.Current.NativeWindowHandle
$enter = [IntPtr]0x0D
[void][GeminiLive.Window]::PostMessage($handle, 0x100, $enter, [IntPtr]0x001C0001)
[void][GeminiLive.Window]::PostMessage($handle, 0x102, $enter, [IntPtr]0x001C0001)
[void][GeminiLive.Window]::PostMessage($handle, 0x101, $enter, [IntPtr]0xC01C0001)
`;

export async function openBrowserPage(request: BrowserPageRequest) {
  await runPowerShell({
    script: SCRIPT,
    env: {
      [REQUEST_VARIABLE]: JSON.stringify(request)
    }
  });
}
