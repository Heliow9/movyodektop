!include "nsDialogs.nsh"
!include "LogicLib.nsh"
!include "MUI2.nsh"
!include "FileFunc.nsh"
!include "StrFunc.nsh"

!ifndef BUILD_UNINSTALLER
${StrStr}
Var MovyoRole
Var MovyoApiOrigin
Var MovyoCloudRadio
Var MovyoServerRadio
Var MovyoTerminalRadio
Var MovyoRetailCheckbox
Var MovyoBusiness
Var MovyoApiField
Var MovyoApiLabel
Var MovyoServerList
Var MovyoSearchStatus
Var MovyoSearchButton
Var MovyoOldResourcesArg

!macro customInit
  ${GetParameters} $R7
  ${StrStr} $R7 $R7 "/D="
  ${If} $R7 != ""
    StrCpy $INSTDIR $R7 "" 3
    StrCpy $R8 $INSTDIR 1
    ${If} $R8 == '$\"'
      StrCpy $INSTDIR $INSTDIR -1 1
    ${EndIf}
  ${EndIf}
  ReadRegStr $R6 HKLM "${INSTALL_REGISTRY_KEY}" InstallLocation
  ${If} $R6 != ""
    StrCpy $MovyoOldResourcesArg '-PreviousResources "$R6\resources"'
    ${GetFileName} "$R6" $R8
    ${GetParent} "$R6" $R9
    ${If} $R8 == "MV Sistemas"
      ${GetFileName} "$R9" $R8
      ${If} $R8 == "Movyo Food"
        InitPluginsDir
        File "/oname=$PLUGINSDIR\prepare-legacy-removal.ps1" "${PROJECT_DIR}\lanSetup\prepare-legacy-removal.ps1"
        File "/oname=$PLUGINSDIR\service-relocation.ps1" "${PROJECT_DIR}\lanSetup\service-relocation.ps1"
        nsExec::ExecToLog '"$SYSDIR\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -ExecutionPolicy Bypass -File "$PLUGINSDIR\prepare-legacy-removal.ps1" -PreviousDirectory "$R6"'
        Pop $0
        ${If} $0 != 0
          MessageBox MB_ICONSTOP "A instalação antiga do servidor precisa ser reparada antes da atualização." /SD IDOK
          Abort
        ${EndIf}
        ${GetParent} "$R9" $R9
      ${Else}
        StrCpy $R9 ""
      ${EndIf}
    ${ElseIf} $R8 != "Movyo Food"
      ReadEnvStr $0 "SystemDrive"
      ${If} $R6 == "$0\Program"
        IfFileExists "$R6\MV Sistemas.exe" 0 +3
        StrCpy $R9 "$PROGRAMFILES64"
        Goto legacy_path_resolved
      ${EndIf}
      StrCpy $R9 ""
    ${EndIf}
    legacy_path_resolved:
    ${GetParameters} $R7
    ${StrStr} $R7 $R7 "/D="
    ${If} $R7 == ""
    ${AndIf} $INSTDIR == $R6
    ${AndIf} $R9 != ""
        StrCpy $R7 "$R9\MV Sistemas"
        IfFileExists "$R7\*.*" 0 +3
        IfFileExists "$R7\MV Sistemas.exe" +2 0
        Abort "A pasta MV Sistemas já está em uso. Selecione outro destino."
        StrCpy $INSTDIR "$R7"
    ${EndIf}
  ${EndIf}
!macroend

!macro customPageAfterChangeDir
  Page custom MovyoModePage MovyoModeLeave
!macroend

Function MovyoModePage
  ReadEnvStr $0 "ProgramData"
  IfFileExists "$0\MovyoFood\movyo-installation.json" 0 +2
  Abort
  !insertmacro MUI_HEADER_TEXT "Modo de instalação" "Escolha como este computador vai acessar o Movyo."
  nsDialogs::Create 1018
  Pop $0
  ${If} $0 == error
    Abort
  ${EndIf}
  ${NSD_CreateRadioButton} 0 4u 100% 12u "Nuvem — usar a API oficial da MV Sistemas"
  Pop $MovyoCloudRadio
  ${NSD_OnClick} $MovyoCloudRadio MovyoRoleChanged
  ${NSD_CreateRadioButton} 0 22u 100% 12u "Servidor — hospedar a API e o banco neste computador"
  Pop $MovyoServerRadio
  ${NSD_OnClick} $MovyoServerRadio MovyoRoleChanged
  ${NSD_CreateRadioButton} 0 40u 100% 12u "Terminal — conectar ao servidor local da loja"
  Pop $MovyoTerminalRadio
  ${NSD_OnClick} $MovyoTerminalRadio MovyoRoleChanged
  ${NSD_CreateDropList} 0 61u 70% 62u ""
  Pop $MovyoServerList
  ${NSD_CreateButton} 72% 61u 28% 14u "Buscar na rede"
  Pop $MovyoSearchButton
  ${NSD_OnClick} $MovyoSearchButton MovyoDiscoverServers
  ${NSD_CreateLabel} 0 80u 100% 12u "Modo Terminal: selecione um servidor da rede."
  Pop $MovyoSearchStatus
  ${NSD_CreateLabel} 0 99u 100% 12u "Ou informe o endereço HTTPS manualmente:"
  Pop $MovyoApiLabel
  ${If} $MovyoRole != "terminal"
    StrCpy $MovyoApiOrigin ""
  ${EndIf}
  ${NSD_CreateText} 0 114u 100% 13u "$MovyoApiOrigin"
  Pop $MovyoApiField
  ${NSD_CreateCheckbox} 0 128u 100% 12u "Modo Varejo — operar pela rede local da loja"
  Pop $MovyoRetailCheckbox
  ${If} $MovyoBusiness == "varejo"
    ${NSD_Check} $MovyoRetailCheckbox
  ${EndIf}
  ${If} $MovyoRole == "server"
    ${NSD_Check} $MovyoServerRadio
  ${ElseIf} $MovyoRole == "terminal"
    ${NSD_Check} $MovyoTerminalRadio
  ${Else}
    ${NSD_Check} $MovyoCloudRadio
  ${EndIf}
  Call MovyoShowTerminalFields
  nsDialogs::Show
FunctionEnd

Function MovyoShowTerminalFields
  ${NSD_GetState} $MovyoCloudRadio $0
  ${If} $0 == ${BST_CHECKED}
    EnableWindow $MovyoRetailCheckbox 0
  ${Else}
    EnableWindow $MovyoRetailCheckbox 1
  ${EndIf}
  ${NSD_GetState} $MovyoTerminalRadio $0
  ${If} $0 == ${BST_CHECKED}
    StrCpy $1 5
  ${Else}
    StrCpy $1 0
  ${EndIf}
  ShowWindow $MovyoServerList $1
  ShowWindow $MovyoSearchStatus $1
  ShowWindow $MovyoSearchButton $1
  ShowWindow $MovyoApiLabel $1
  ShowWindow $MovyoApiField $1
FunctionEnd

Function MovyoRoleChanged
  Pop $0
  Call MovyoShowTerminalFields
  ${If} $1 == 5
    Call MovyoScanServers
  ${EndIf}
FunctionEnd

Function MovyoDiscoverServers
  Pop $0
  Call MovyoScanServers
FunctionEnd

Function MovyoScanServers
  ${NSD_SetText} $MovyoSearchStatus "Procurando servidores MV Sistemas na rede..."
  InitPluginsDir
  File "/oname=$PLUGINSDIR\movyo-discover.ps1" "${PROJECT_DIR}\lanSetup\discover-servers.ps1"
  Delete "$PLUGINSDIR\movyo-servers.ini"
  nsExec::ExecToLog /TIMEOUT=8000 '"$SYSDIR\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -ExecutionPolicy Bypass -File "$PLUGINSDIR\movyo-discover.ps1" -Output "$PLUGINSDIR\movyo-servers.ini"'
  Pop $0
  SendMessage $MovyoServerList ${CB_RESETCONTENT} 0 0
  ReadINIStr $1 "$PLUGINSDIR\movyo-servers.ini" "servers" "count"
  ${If} $0 != 0
  ${OrIf} $1 < 1
    ${NSD_SetText} $MovyoSearchStatus "Nenhum servidor encontrado. Busque novamente ou informe o endereço."
    Return
  ${EndIf}
  StrCpy $2 0
  ${DoWhile} $2 < $1
    ReadINIStr $3 "$PLUGINSDIR\movyo-servers.ini" "servers" "name$2"
    ${NSD_CB_AddString} $MovyoServerList "$3"
    IntOp $2 $2 + 1
  ${Loop}
  ${If} $1 == 1
    SendMessage $MovyoServerList ${CB_SETCURSEL} 0 0
  ${EndIf}
  ${NSD_SetText} $MovyoSearchStatus "Servidores MV Sistemas encontrados. Selecione o servidor da sua loja."
FunctionEnd

Function MovyoModeLeave
  StrCpy $MovyoBusiness ""
  ${NSD_GetState} $MovyoRetailCheckbox $0
  ${If} $0 == ${BST_CHECKED}
    StrCpy $MovyoBusiness "varejo"
  ${EndIf}
  ${NSD_GetState} $MovyoServerRadio $0
  ${If} $0 == ${BST_CHECKED}
    StrCpy $MovyoRole "server"
    StrCpy $MovyoApiOrigin "http://127.0.0.1:17630"
    Return
  ${EndIf}
  ${NSD_GetState} $MovyoTerminalRadio $0
  ${If} $0 == ${BST_CHECKED}
    ${NSD_GetText} $MovyoApiField $MovyoApiOrigin
    ${If} $MovyoApiOrigin == ""
      SendMessage $MovyoServerList ${CB_GETCURSEL} 0 0 $1
      ${If} $1 >= 0
        ReadINIStr $MovyoApiOrigin "$PLUGINSDIR\movyo-servers.ini" "servers" "origin$1"
      ${EndIf}
    ${EndIf}
    StrCpy $0 $MovyoApiOrigin 8
    ${If} $0 != "https://"
      MessageBox MB_ICONEXCLAMATION "Informe o endereço HTTPS do servidor."
      Abort
    ${EndIf}
    StrCpy $MovyoRole "terminal"
    Return
  ${EndIf}
  StrCpy $MovyoRole "cloud"
  StrCpy $MovyoApiOrigin ""
FunctionEnd

!macro customInstall
  ; Silent updates leave the installed topology alone.
  ${If} $MovyoRole != ""
    InitPluginsDir
    WriteINIStr "$PLUGINSDIR\movyo-role.ini" "movyo" "role" "$MovyoRole"
    WriteINIStr "$PLUGINSDIR\movyo-role.ini" "movyo" "origin" "$MovyoApiOrigin"
    WriteINIStr "$PLUGINSDIR\movyo-role.ini" "movyo" "business" "$MovyoBusiness"
    nsExec::ExecToLog '"$SYSDIR\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -ExecutionPolicy Bypass -File "$INSTDIR\resources\lanSetup\install-role.ps1" -Resources "$INSTDIR\resources" -Selection "$PLUGINSDIR\movyo-role.ini" $MovyoOldResourcesArg'
  ${Else}
    nsExec::ExecToLog '"$SYSDIR\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -ExecutionPolicy Bypass -File "$INSTDIR\resources\lanSetup\install-role.ps1" -Resources "$INSTDIR\resources" $MovyoOldResourcesArg'
  ${EndIf}
  Pop $0
  ${If} $0 != 0
    MessageBox MB_ICONSTOP "Não foi possível configurar o modo selecionado. Confira o log do instalador."
    SetErrorLevel 1
    Abort
  ${EndIf}
  DetailPrint "Instalando o serviço de impressão da MV Sistemas..."
  SetOutPath "$INSTDIR\resources\printerInstall"
  nsExec::ExecToLog '"$INSTDIR\resources\printerInstall\MovyoPrinterService-Install.bat"'
!macroend
!endif

!macro customUnInstall
  StrCpy $1 ""
  ${If} ${isUpdated}
    StrCpy $1 "-Upgrade"
  ${EndIf}
  ${If} ${FileExists} "$INSTDIR\resources\lanSetup\remove-services.ps1"
    nsExec::ExecToLog '"$SYSDIR\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -ExecutionPolicy Bypass -File "$INSTDIR\resources\lanSetup\remove-services.ps1" -Resources "$INSTDIR\resources" $1'
    Pop $0
    ${If} $0 != 0
      SetErrorLevel 1
      Abort
    ${EndIf}
  ${EndIf}
  DetailPrint "Removendo o serviço de impressão da MV Sistemas..."
  nsExec::ExecToLog '"$INSTDIR\resources\printerInstall\MovyoPrinterService-Uninstall.bat"'
!macroend
