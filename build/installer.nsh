; Ghosthands NSIS customization:
; - per-user install without administrator rights by default;
; - an optional virtual camera component that elevates only when ticked;
; - an uninstall that offers to keep settings;
; - a winget marker when the installer runs with /GHOSTHANDS_WINGET.

!include nsDialogs.nsh

; The uninstaller compiles in its own pass, and unused functions or variables fail that build.
!ifndef BUILD_UNINSTALLER
  Var CameraRegisterCheckbox
  Var CameraRegisterPage
  Var CameraRegisterValue
!endif

!macro RemoveGhosthandsAppData
  RMDir /r "$APPDATA\${APP_FILENAME}"
  !ifdef APP_PRODUCT_FILENAME
    RMDir /r "$APPDATA\${APP_PRODUCT_FILENAME}"
  !endif
  !ifdef APP_PACKAGE_NAME
    RMDir /r "$APPDATA\${APP_PACKAGE_NAME}"
  !endif
!macroend

; Per-user only: skip the install-mode page and never ask for elevation here.
!macro customInstallMode
  StrCpy $isForceCurrentInstall "1"
!macroend

; Optional camera component shown after the install directory page.
!macro customPageAfterChangeDir
  Page custom CameraRegisterPageShow CameraRegisterPageLeave
!macroend

; Finish page with the explicit Launch Ghosthands checkbox.
!macro customFinishPage
  Function StartApp
    ${if} ${isUpdated}
      StrCpy $1 "--updated"
    ${else}
      StrCpy $1 ""
    ${endif}
    ${StdUtils.ExecShellAsUser} $0 "$launchLink" "open" "$1"
  FunctionEnd

  !define MUI_FINISHPAGE_RUN
  !define MUI_FINISHPAGE_RUN_TEXT "Launch Ghosthands"
  !define MUI_FINISHPAGE_RUN_FUNCTION "StartApp"
  !insertmacro MUI_PAGE_FINISH
!macroend

!macro customInstall
  Push $0
  Push $R0
  Push $R1
  ${GetParameters} $R0
  ${GetOptions} $R0 "/GHOSTHANDS_WINGET" $R1
  ${IfNot} ${Errors}
    CreateDirectory "$INSTDIR\resources"
    ClearErrors
    FileOpen $0 "$INSTDIR\resources\package-manager" w
    ${IfNot} ${Errors}
      FileWrite $0 "winget"
      FileClose $0
    ${EndIf}
  ${EndIf}
  Pop $R1
  Pop $R0
  Pop $0

  ${If} $CameraRegisterValue == "1"
    Call RegisterCameraHelper
  ${EndIf}
!macroend

!macro customUnInstall
  Push $0
  Push $R0
  Push $R1

  ${IfNot} ${isUpdated}
    # Remove the registration only when it exists, so a normal uninstall does not ask for admin rights.
    ReadRegStr $0 HKLM "Software\Classes\CLSID\{6A3E9D22-5E4B-4C7A-9A1D-2F6B7C8D9E02}" ""
    ${If} $0 != ""
      Call un.UnregisterCameraHelper
    ${EndIf}

    ${GetParameters} $R0
    ${GetOptions} $R0 "--delete-app-data" $R1
    ${IfNot} ${Errors}
      !insertmacro RemoveGhosthandsAppData
    ${ElseIf} ${Silent}
      # Silent uninstall keeps settings unless --delete-app-data is passed.
    ${Else}
      MessageBox MB_YESNO|MB_ICONQUESTION "Keep your Ghosthands settings, agent tokens, macros and logs?$\r$\nChoose No to delete them. This cannot be undone." IDYES GhosthandsSettingsKept
      !insertmacro RemoveGhosthandsAppData
      GhosthandsSettingsKept:
    ${EndIf}
  ${EndIf}

  Pop $R1
  Pop $R0
  Pop $0
!macroend

; Function bodies live here so MUI macros are defined before NSIS expands them.
!macro customHeader
  !ifndef BUILD_UNINSTALLER
  Function CameraRegisterPageShow
    ${If} ${Silent}
      Abort
    ${EndIf}
    ${If} ${isUpdated}
      Abort
    ${EndIf}
    !insertmacro MUI_HEADER_TEXT "Virtual camera" "Choose whether to register the Ghosthands virtual camera."
    nsDialogs::Create 1018
    Pop $CameraRegisterPage
    ${If} $CameraRegisterPage == error
      Abort
    ${EndIf}
    ${NSD_CreateLabel} 0 0 300u 32u "Optional: register the Ghosthands virtual camera so other programs can see it. Windows 10 uses a DirectShow filter; Windows 11 uses Media Foundation. Registration needs administrator rights once."
    Pop $0
    ${NSD_CreateCheckbox} 0 40u 300u 14u "Register the virtual camera (needs admin once)"
    Pop $CameraRegisterCheckbox
    ${If} $CameraRegisterValue == "1"
      ${NSD_Check} $CameraRegisterCheckbox
    ${EndIf}
    nsDialogs::Show
  FunctionEnd

  Function CameraRegisterPageLeave
    ${NSD_GetState} $CameraRegisterCheckbox $CameraRegisterValue
  FunctionEnd

  Function RegisterCameraHelper
    DetailPrint "Registering the Ghosthands virtual camera..."
    ${if} ${FileExists} "$INSTDIR\resources\camera-helper\ghosthands-camera-helper.exe"
      nsExec::ExecToLog '"$SYSDIR\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -NonInteractive -Command "Start-Process -FilePath \"$INSTDIR\resources\camera-helper\ghosthands-camera-helper.exe\" -ArgumentList register -Verb RunAs -Wait"'
      Pop $0
    ${endif}
  FunctionEnd

  !else
  Function un.UnregisterCameraHelper
    DetailPrint "Removing the Ghosthands virtual camera..."
    ${if} ${FileExists} "$INSTDIR\resources\camera-helper\ghosthands-camera-helper.exe"
      nsExec::ExecToLog '"$SYSDIR\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -NonInteractive -Command "Start-Process -FilePath \"$INSTDIR\resources\camera-helper\ghosthands-camera-helper.exe\" -ArgumentList unregister -Verb RunAs -Wait"'
      Pop $0
    ${endif}
  FunctionEnd
  !endif
!macroend
