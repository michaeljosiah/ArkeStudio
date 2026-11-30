# Adds or removes one folder in the user's PATH, for the arke command (SPEC-067 R-44).
#
#   arke-path.ps1 add    <folder>
#   arke-path.ps1 remove <folder>
#
# The value is read and written through the registry without expanding it. The obvious calls,
# [Environment]::GetEnvironmentVariable('Path','User') and its Set, expand every %NAME% on the way
# in and write the expansion back, so one run turns %USERPROFILE%\bin into a fixed path for good.
# Nothing else in the value is touched: no reordering, no de-duplication of other entries.
# -RegistryPath exists for the test, which must never run against the person's real PATH.
param(
  [Parameter(Mandatory = $true, Position = 0)][ValidateSet('add', 'remove')][string]$Action,
  [Parameter(Mandatory = $true, Position = 1)][string]$Folder,
  [string]$RegistryPath = 'Environment'
)
$ErrorActionPreference = 'Stop'
$folder = $Folder.TrimEnd('\')
if ($folder -eq '' -or $folder.Contains(';')) { throw 'Not a folder that can be a PATH entry.' }

$key = [Microsoft.Win32.Registry]::CurrentUser.OpenSubKey($RegistryPath, $true)
if ($null -eq $key) { throw "No registry key HKCU\$RegistryPath." }
try {
  $current = [string]$key.GetValue('Path', '', [Microsoft.Win32.RegistryValueOptions]::DoNotExpandEnvironmentNames)
  $entries = @($current -split ';' | Where-Object { $_ -ne '' })
  $same = { param($entry) $entry.TrimEnd('\') -ieq $folder }
  $present = @($entries | Where-Object { & $same $_ }).Count -gt 0
  if ($Action -eq 'add') {
    if ($present) { 'present'; exit 0 }
    $next = @($entries) + $folder
  } else {
    if (-not $present) { 'absent'; exit 0 }
    $next = @($entries | Where-Object { -not (& $same $_) })
  }
  # ExpandString, as Windows writes it, so entries that name a variable go on working.
  $key.SetValue('Path', ($next -join ';'), [Microsoft.Win32.RegistryValueKind]::ExpandString)
} finally { $key.Close() }

# Tell running programs the environment changed, so a terminal opened next sees the new PATH.
# Only for the real key; a failure here leaves the PATH written and is not an error.
if ($RegistryPath -eq 'Environment') {
  try {
    $signature = '[DllImport("user32.dll", SetLastError = true, CharSet = CharSet.Auto)] public static extern IntPtr SendMessageTimeout(IntPtr hWnd, uint Msg, UIntPtr wParam, string lParam, uint fuFlags, uint uTimeout, out UIntPtr lpdwResult);'
    $native = Add-Type -MemberDefinition $signature -Name 'ArkeEnvironment' -Namespace 'Arke' -PassThru
    $result = [UIntPtr]::Zero
    [void]$native::SendMessageTimeout([IntPtr]0xffff, 0x1A, [UIntPtr]::Zero, 'Environment', 2, 5000, [ref]$result)
  } catch { }
}
if ($Action -eq 'add') { 'added' } else { 'removed' }
