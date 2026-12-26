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
LangString EditorBusy ${LANG_ENGLISH} "Save your notes, then press Alt in RetainNote and choose RetainNote > Exit. Click Retry when it has closed."
LangString EditorBusy ${LANG_SIMPCHINESE} "请保存笔记，在 RetainNote 窗口按 Alt，选择 RetainNote → 退出（Exit），然后点“重试”。"
LangString BackgroundBusy ${LANG_ENGLISH} "RetainNote background tasks are still running. Wait for AI and saves to finish, then click Retry. Restart Windows if the problem persists."
LangString BackgroundBusy ${LANG_SIMPCHINESE} "RetainNote 后台仍在运行。请等 AI 和保存任务完成后点“重试”。若仍被占用，保存工作后重启电脑再试。"
LangString FileBusy ${LANG_ENGLISH} "Another program is using the installation files. Close it, then click Retry."
LangString FileBusy ${LANG_SIMPCHINESE} "安装文件被其他程序占用，请关闭占用文件的程序后点“重试”。"
LangString NoAccess ${LANG_ENGLISH} "Cannot write to the installation folder. Check its permissions or read-only files, then click Retry."
LangString NoAccess ${LANG_SIMPCHINESE} "无法写入安装目录。请检查文件夹权限和文件的只读属性后点“重试”。"

; Do not touch the payload until both executable files can be replaced.
!macro RequireClosed
  InitPluginsDir
  File "/oname=$PLUGINSDIR\WindowsUpgrade.exe" "${SCRIPTS}\WindowsUpgrade.exe"
checkAgain:
  StrCpy $0 3
  ClearErrors
  ExecWait '"$PLUGINSDIR\WindowsUpgrade.exe" "$INSTDIR\."' $0
  ${If} ${Errors}
    StrCpy $0 3
  ${EndIf}
  ${If} $0 == 0
    Goto ready
  ${ElseIf} $0 == 1
    StrCpy $1 "$(EditorBusy)"
  ${ElseIf} $0 == 2
    StrCpy $1 "$(BackgroundBusy)"
  ${ElseIf} $0 == 4
    StrCpy $1 "$(NoAccess)"
  ${Else}
    StrCpy $1 "$(FileBusy)"
  ${EndIf}
  MessageBox MB_RETRYCANCEL|MB_ICONEXCLAMATION "$1" /SD IDCANCEL IDRETRY checkAgain
  SetErrorLevel 2
  Abort
ready:
!macroend

Section "RetainNote"
  SetShellVarContext current
  !insertmacro RequireClosed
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
  !insertmacro RequireClosed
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
