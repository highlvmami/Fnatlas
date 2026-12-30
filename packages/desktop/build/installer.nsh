; Terminal komutu ayarlardan kurulduysa program kaldırılırken o da silinir.
!macro customUnInstall
  ${ifNot} ${isUpdated}
    Delete "$LOCALAPPDATA\Microsoft\WindowsApps\fnatlas.cmd"
  ${endIf}
!macroend
