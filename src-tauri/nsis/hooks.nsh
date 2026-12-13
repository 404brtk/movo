!macro StopMovo
  !insertmacro CheckIfAppIsRunning "$INSTDIR\${MAINBINARYNAME}.exe" "${PRODUCTNAME}"
  ${For} $R0 1 24
    Delete "$INSTDIR\runtime\node.exe"
    ${IfNot} ${FileExists} "$INSTDIR\runtime\node.exe"
      ${Break}
    ${EndIf}
    Sleep 500
  ${Next}
  !insertmacro CheckIfAppIsRunning "$INSTDIR\runtime\node.exe" "${PRODUCTNAME}"
!macroend

!macro NSIS_HOOK_PREINSTALL
  !insertmacro StopMovo
!macroend

!macro NSIS_HOOK_PREUNINSTALL
  !insertmacro StopMovo
!macroend
