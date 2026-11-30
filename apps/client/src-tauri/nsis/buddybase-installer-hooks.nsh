; BuddyBase NSIS hooks. Tauri includes this file before the finish page is created.
!include "nsDialogs.nsh"

Var BuddyBaseServerUrl
Var BuddyBaseServerUrlField

!macro NSIS_HOOK_PREFINISHPAGE
  ; Insert a parent-facing server configuration page before Finish.
  Page custom BuddyBaseServerPage BuddyBaseServerPageLeave "BuddyBase-Server"
!macroend

!macro NSIS_HOOK_POSTINSTALL
  ; Fresh/silent installs without a page choice use BuddyBase SaaS by default.
  IfFileExists "$INSTDIR\server-url.txt" BuddyBaseDefaultServerUrlDone
  SetOutPath "$INSTDIR"
  FileOpen $9 "$INSTDIR\server-url.txt" w
  FileWrite $9 "https://buddy-base.de"
  FileClose $9
BuddyBaseDefaultServerUrlDone:
!macroend

Function BuddyBaseServerPage
  ; Skip for silent, passive, and auto-update installs; preserve chosen server on updates.
  ${If} $PassiveMode = 1
  ${OrIf} ${Silent}
  ${OrIf} $UpdateMode = 1
    Abort
  ${EndIf}

  !insertmacro MUI_HEADER_TEXT "BuddyBase-Server" "Standard: BuddyBase SaaS. Eltern können einen anderen Server hinterlegen."

  StrCpy $BuddyBaseServerUrl "https://buddy-base.de"

  nsDialogs::Create 1018
  ; Field is full width and 24 dialog units high for comfortable server entry.
  Pop $0
  ${If} ${Errors}
    Abort
  ${EndIf}

  ${NSD_CreateLabel} 0 0 100% 18 "Server-Adresse für diesen BuddyBase-Client"
  Pop $0

  ${NSD_CreateLabel} 0 24 100% 18 "Standard: https://buddy-base.de. Selbst gehostet z. B. https://server.example.org oder http://localhost:3001."
  Pop $0

  ${NSD_CreateText} 0 58 100% 24 "$BuddyBaseServerUrl"
  Pop $BuddyBaseServerUrlField
  SetCtlColors $BuddyBaseServerUrlField "1E293B" "FFFFFF"

  ${NSD_SetFocus} $BuddyBaseServerUrlField

  nsDialogs::Show
FunctionEnd

Function BuddyBaseServerPageLeave
  ${NSD_GetText} $BuddyBaseServerUrlField $BuddyBaseServerUrl

  ${If} $BuddyBaseServerUrl == ""
    StrCpy $BuddyBaseServerUrl "https://buddy-base.de"
  ${EndIf}

  StrCpy $0 $BuddyBaseServerUrl 7
  StrCpy $1 $BuddyBaseServerUrl 8

  ${If} $0 != "http://"
  ${AndIf} $1 != "https://"
    MessageBox MB_ICONSTOP "Bitte eine Server-Adresse mit http:// oder https:// eingeben."
    Abort
  ${EndIf}

  SetOutPath "$INSTDIR"
  FileOpen $9 "$INSTDIR\server-url.txt" w
  FileWrite $9 "$BuddyBaseServerUrl"
  FileClose $9
FunctionEnd
