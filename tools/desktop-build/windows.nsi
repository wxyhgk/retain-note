Unicode true
RequestExecutionLevel user
SetCompressor /SOLID zlib
SetDatablockOptimize off
!include "MUI2.nsh"
!include "FileFunc.nsh"
!include "LogicLib.nsh"

Name "RetainNote"
OutFile "${OUTPUT}"
Icon "${ICON}"
UninstallIcon "${ICON}"
InstallDir "$LOCALAPPDATA\Programs\RetainNote"
!define KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\RetainNote"
VIProductVersion "${VERSION}"
VIAddVersionKey "ProductName" "RetainNote"
VIAddVersionKey "FileDescription" "RetainNote Setup"
VIAddVersionKey "FileVersion" "${VERSION}"
VIAddVersionKey "LegalCopyright" "RetainNote contributors"
BrandingText "RetainNote ${VERSION}"
ShowInstDetails nevershow
ShowUninstDetails nevershow
!define MUI_ABORTWARNING
!define MUI_FINISHPAGE_RUN "$INSTDIR\RetainNote.exe"
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "English"
!insertmacro MUI_LANGUAGE "SimpChinese"
LangString Busy ${LANG_ENGLISH} "Quit RetainNote from its application menu and try again."
LangString Busy ${LANG_SIMPCHINESE} "请先从 RetainNote 应用菜单退出，再重试。"

; Never close a live editor or agent, including on silent upgrades.
!macro RequireClosed name
  ${If} ${FileExists} "$INSTDIR\${name}"
  ClearErrors
  FileOpen $0 "$INSTDIR\${name}" a
  IfErrors 0 +3
  MessageBox MB_OK|MB_ICONEXCLAMATION "$(Busy)" /SD IDOK
  Abort
  FileClose $0
  ${EndIf}
!macroend

Section "RetainNote"
  SetShellVarContext current
  !insertmacro RequireClosed "RetainNote.exe"
  !insertmacro RequireClosed "resources\node.exe"
  !include "${SCRIPTS}\install.nsh"
  SetOutPath "$INSTDIR"
  WriteUninstaller "$INSTDIR\Uninstall.exe"
  ; CI uses the real payload in an isolated /D= folder without registering it.
  ${GetParameters} $0
  ClearErrors
  ${GetOptions} $0 "/NOINTEGRATION" $1
  ${If} ${Errors}
    CreateShortcut "$SMPROGRAMS\RetainNote.lnk" "$INSTDIR\RetainNote.exe"
    CreateShortcut "$DESKTOP\RetainNote.lnk" "$INSTDIR\RetainNote.exe"
    WriteRegStr HKCU "${KEY}" "DisplayName" "RetainNote"
    WriteRegStr HKCU "${KEY}" "DisplayVersion" "${VERSION}"
    WriteRegStr HKCU "${KEY}" "DisplayIcon" "$INSTDIR\RetainNote.exe"
    WriteRegStr HKCU "${KEY}" "InstallLocation" "$INSTDIR"
    WriteRegStr HKCU "${KEY}" "Publisher" "RetainNote contributors"
    WriteRegStr HKCU "${KEY}" "UninstallString" '"$INSTDIR\Uninstall.exe"'
    WriteRegStr HKCU "${KEY}" "QuietUninstallString" '"$INSTDIR\Uninstall.exe" /S'
    WriteRegDWORD HKCU "${KEY}" "NoModify" 1
    WriteRegDWORD HKCU "${KEY}" "NoRepair" 1
  ${EndIf}
SectionEnd

Section "Uninstall"
  SetShellVarContext current
  !insertmacro RequireClosed "RetainNote.exe"
  !insertmacro RequireClosed "resources\node.exe"
  ReadRegStr $0 HKCU "${KEY}" "InstallLocation"
  ${If} $0 == $INSTDIR
    Delete "$SMPROGRAMS\RetainNote.lnk"
    Delete "$DESKTOP\RetainNote.lnk"
    DeleteRegKey HKCU "${KEY}"
  ${EndIf}
  SetOutPath "$TEMP"
  Delete "$INSTDIR\Uninstall.exe"
  !include "${SCRIPTS}\remove.nsh"
SectionEnd
