; Dev removal retains all authoring and account state. Never inherit the production
; opt-in deletion paths from installer.nsh: those point at a different workspace.
!macro customUnInstall
  ; The arke-dev command's PATH entry goes with the app (SPEC-067 R-44), as in installer.nsh:
  ; not on an update, and before the files are removed.
  ${ifNot} ${isUpdated}
    Push $0
    nsExec::Exec `"$SYSDIR\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "$INSTDIR\resources\bin\arke-path.ps1" remove "$INSTDIR\resources\bin"`
    Pop $0
    Pop $0
  ${endIf}
!macroend
