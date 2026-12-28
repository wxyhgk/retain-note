Unicode true
RequestExecutionLevel user
; Not /SOLID: that unpacks everything (about 1 GB) into %TEMP% first, and writes it all again into the folder.
SetCompressor zlib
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
LangString BackgroundBusy ${LANG_ENGLISH} "RetainNote background tasks are still running. Wait for AI and saves to finish, then click Retry."
LangString BackgroundBusy ${LANG_SIMPCHINESE} "RetainNote 后台仍在运行。请等 AI 和保存任务完成后点“重试”。"
LangString ForceQuit ${LANG_ENGLISH} "This version of RetainNote cannot exit automatically. Force quit and continue the update?$\r$\n$\r$\nUnsaved changes may be lost. Choose No to save your work and exit from the app menu first."
LangString ForceQuit ${LANG_SIMPCHINESE} "旧版 RetainNote 未能自动退出。要强制退出并继续更新吗？$\r$\n$\r$\n未保存的修改可能会丢失。选“否”可先保存笔记，再从应用菜单退出。"
LangString Unsaved ${LANG_ENGLISH} "RetainNote could not confirm that your work was saved. Save your notes and close any extra windows, then click Retry."
LangString Unsaved ${LANG_SIMPCHINESE} "还没确认笔记已保存。请保存笔记并关闭独立窗口，再点“重试”。"
LangString InUse ${LANG_ENGLISH} "Can't confirm that RetainNote is idle. Finish AI tasks, approvals and saves, then click Retry."
LangString InUse ${LANG_SIMPCHINESE} "暂时无法确认 RetainNote 已空闲。请等 AI 任务和保存完成，处理待审批请求后点“重试”。"
LangString FileBusy ${LANG_ENGLISH} "Another program is using the installation files. Close it, then click Retry."
LangString FileBusy ${LANG_SIMPCHINESE} "安装文件被其他程序占用，请关闭占用文件的程序后点“重试”。"
LangString NoAccess ${LANG_ENGLISH} "Cannot write to the installation folder. Check its permissions or read-only files, then click Retry."
LangString NoAccess ${LANG_SIMPCHINESE} "无法写入安装目录。请检查文件夹权限和文件的只读属性后点“重试”。"

LangString NoSpace ${LANG_ENGLISH} "Not enough space on drive $4. RetainNote needs $5 MB and only $6 MB is free.$\r$\n$\r$\nFree up some space, then click Retry."
LangString NoSpace ${LANG_SIMPCHINESE} "磁盘 $4 空间不够：安装需要 $5 MB，现在只剩 $6 MB。$\r$\n$\r$\n请腾出空间后点“重试”。"

; Room for the payload, before the running RetainNote is asked to close. NSIS itself only
; fails halfway, saying a file could not be written. SPARE: the uninstaller, the file being replaced.
!define SPARE 300
!macro RequireSpace section
spaceAgain:
  ${GetRoot} "$INSTDIR" $4
  SectionGetSize ${section} $5
  IntOp $5 $5 / 1024
  IntOp $5 $5 + ${SPARE}
  ClearErrors
  ${DriveSpace} "$4\" "/D=F /S=M" $6
  ${If} ${Errors}
    ; A drive that does not say: go on, as before.
    Goto spaceReady
  ${EndIf}
  ${If} $6 < $5
    ; An update writes over what is there: that much less is needed. Counted only now, being slow.
    ClearErrors
    ${GetSize} "$INSTDIR" "/S=0M" $7 $8 $9
    ${IfNot} ${Errors}
      IntOp $5 $5 - $7
      ${If} $5 < ${SPARE}
        StrCpy $5 ${SPARE}
      ${EndIf}
    ${EndIf}
  ${EndIf}
  ${If} $6 < $5
    MessageBox MB_RETRYCANCEL|MB_ICONEXCLAMATION "$(NoSpace)" /SD IDCANCEL IDRETRY spaceAgain
    SetErrorLevel 2
    Abort
  ${EndIf}
spaceReady:
!macroend

; Do not touch the payload until both executable files can be replaced.
!macro RequireClosed operation
  InitPluginsDir
  File "/oname=$PLUGINSDIR\WindowsUpgrade.exe" "${SCRIPTS}\WindowsUpgrade.exe"
checkAgain:
  StrCpy $2 ""
  !if "${operation}" == "install"
    IfSilent checkLocks
    StrCpy $2 "--upgrade"
  !endif
checkLocks:
  StrCpy $0 3
  ClearErrors
  ExecWait '"$PLUGINSDIR\WindowsUpgrade.exe" "$INSTDIR\." $2' $0
  ${If} ${Errors}
    StrCpy $0 3
  ${EndIf}
  ${If} $0 == 0
    Goto ready
  ${ElseIf} $0 == 5
    MessageBox MB_YESNO|MB_ICONEXCLAMATION|MB_DEFBUTTON2 "$(ForceQuit)" /SD IDNO IDNO manualExit
    StrCpy $2 "--force"
    Goto checkLocks
  ${ElseIf} $0 == 6
    StrCpy $1 "$(Unsaved)"
  ${ElseIf} $0 == 7
    StrCpy $1 "$(InUse)"
  ${ElseIf} $0 == 1
manualExit:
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

Section "RetainNote" Payload
  SetShellVarContext current
  !insertmacro RequireSpace ${Payload}
  !insertmacro RequireClosed install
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
  !insertmacro RequireClosed uninstall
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
