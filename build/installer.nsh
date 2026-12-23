!include "nsDialogs.nsh"

!ifdef BUILD_UNINSTALLER
  Var sipDeleteDataCheckbox
  Var sipDeleteDataChoice
!endif

!macro customUnWelcomePage
  Function un.SipDataPage
    ${If} ${isUpdated}
      Abort
    ${EndIf}
    ${If} ${Silent}
      Abort
    ${EndIf}

    !insertmacro MUI_HEADER_TEXT "本地数据" "选择卸载后是否保留设置和打卡记录。"
    nsDialogs::Create 1018
    Pop $0
    ${If} $0 == error
      Abort
    ${EndIf}
    ${NSD_CreateLabel} 0 0 100% 36u "默认保留本地数据，重新安装后可继续使用。勾选下方选项将永久删除当前 Windows 用户的设置、自定义提醒、打卡历史及数据备份。"
    Pop $0
    ${NSD_CreateCheckbox} 0 46u 100% 16u "同时删除本地数据（无法恢复）"
    Pop $sipDeleteDataCheckbox
    ${If} $sipDeleteDataChoice == ${BST_CHECKED}
      ${NSD_Check} $sipDeleteDataCheckbox
    ${EndIf}
    nsDialogs::Show
  FunctionEnd

  Function un.SipDataPageLeave
    ${NSD_GetState} $sipDeleteDataCheckbox $sipDeleteDataChoice
  FunctionEnd
  !insertmacro MUI_UNPAGE_WELCOME
  UninstPage custom un.SipDataPage un.SipDataPageLeave
!macroend

!macro customUnInstall
  ; Upgrades and silent uninstall never use the interactive deletion choice.
  ${IfNot} ${isUpdated}
  ${AndIfNot} ${Silent}
  ${AndIf} $sipDeleteDataChoice == ${BST_CHECKED}
    SetShellVarContext current
    ClearErrors
    RMDir /r "$APPDATA\toonhub-sip-and-rest"
    ${If} ${Errors}
      MessageBox MB_OK|MB_ICONEXCLAMATION "部分本地数据未能删除，请关闭占用文件的程序后检查：$APPDATA\toonhub-sip-and-rest"
    ${EndIf}
    ${If} $installMode == "all"
      SetShellVarContext all
    ${EndIf}
  ${EndIf}
!macroend
