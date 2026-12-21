; Registers the Ghosthands virtual camera DLLs once at install and removes the
; registrations on uninstall. The helper needs administrator rights because the
; Media Foundation media source and DirectShow filter live under HKLM.

!macro customInstall
  DetailPrint "Registering the Ghosthands virtual camera..."
  ${if} ${FileExists} "$INSTDIR\resources\camera-helper\ghosthands-camera-helper.exe"
    nsExec::ExecToLog '"$SYSDIR\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -NonInteractive -Command "Start-Process -FilePath \"$INSTDIR\resources\camera-helper\ghosthands-camera-helper.exe\" -ArgumentList register -Verb RunAs -Wait"'
    Pop $0
  ${endif}
!macroend

!macro customUnInstall
  DetailPrint "Removing the Ghosthands virtual camera..."
  ${if} ${FileExists} "$INSTDIR\resources\camera-helper\ghosthands-camera-helper.exe"
    nsExec::ExecToLog '"$SYSDIR\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -NonInteractive -Command "Start-Process -FilePath \"$INSTDIR\resources\camera-helper\ghosthands-camera-helper.exe\" -ArgumentList unregister -Verb RunAs -Wait"'
    Pop $0
  ${endif}
!macroend
