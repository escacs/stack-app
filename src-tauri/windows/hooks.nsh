; Custom NSIS hooks for Stack's one-button open-source Windows installer.
; Keeps installation per-user (zero UAC prompt) and registers clean Start Menu
; and Desktop shortcuts automatically.

!macro NSIS_HOOK_PREINSTALL
  ; Ensure per-user shell context for clean, prompt-free installation.
  SetShellVarContext current
!macroend

!macro NSIS_HOOK_POSTINSTALL
  ; No extra wizard steps required — Tauri's finish page launches Stack cleanly.
!macroend
