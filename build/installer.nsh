; 자동 시작을 켠 채 앱을 지우면 남는 등록을 지운다. 업데이트할 때는 그대로 둔다.
!macro customUnInstall
  ${ifNot} ${isUpdated}
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "NAS Drive"
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run" "NAS Drive"
  ${endIf}
!macroend
