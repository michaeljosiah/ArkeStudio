; Uninstall opt-ins (SPEC-016 R-16, D10): the app root — worlds, the ledger, the credential
; file — is the user's work and is NEVER deleted by default. Removing worlds and removing
; credentials are separate, explicit questions, each naming what it actually destroys, and
; both default to keeping everything.
!macro customUnInstall
  ; The arke command's PATH entry goes with the app (SPEC-067 R-44). Not on an update: this
  ; uninstaller also runs when a newer version replaces this one, and the entry is still wanted.
  ; It runs before the files are removed, so the script is still there; a failure changes nothing.
  ${ifNot} ${isUpdated}
    Push $0
    nsExec::Exec `"$SYSDIR\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "$INSTDIR\resources\bin\arke-path.ps1" remove "$INSTDIR\resources\bin"`
    Pop $0
    Pop $0
  ${endIf}

  MessageBox MB_YESNO|MB_ICONEXCLAMATION|MB_DEFBUTTON2 \
    "Also delete your WORLDS and their history?$\r$\n$\r$\nThis destroys every world folder under $PROFILE\ArkeStudio\worlds — canon, sheets, takes, everything. It cannot be undone.$\r$\n$\r$\nChoose No to keep them (recommended)." \
    /SD IDNO IDYES uninstDeleteWorlds IDNO uninstKeepWorlds
  uninstDeleteWorlds:
    RMDir /r "$PROFILE\ArkeStudio\worlds"
    Delete "$PROFILE\ArkeStudio\ledger.jsonl"
  uninstKeepWorlds:

  MessageBox MB_YESNO|MB_ICONEXCLAMATION|MB_DEFBUTTON2 \
    "Also delete your stored PROVIDER CREDENTIALS?$\r$\n$\r$\nThis removes the encrypted key file at $PROFILE\ArkeStudio\credentials.dat. Your provider accounts are unaffected.$\r$\n$\r$\nChoose No to keep it (recommended)." \
    /SD IDNO IDYES uninstDeleteCreds IDNO uninstKeepCreds
  uninstDeleteCreds:
    Delete "$PROFILE\ArkeStudio\credentials.dat"
  uninstKeepCreds:
!macroend
