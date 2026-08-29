# Guardrails de git — comandos destrutivos (T6.0.2).
#
# Os comandos `reset --hard`, `clean -f` e `branch -D` NÃO disparam hooks git,
# por isso não podem ser bloqueados por .githooks/. Este wrapper é a defesa
# manual equivalente à skill git-guardrails-claude-code: carrega-o no perfil
# do PowerShell para que `git reset --hard`, `git clean -f` e `git branch -D`
# sejam rejeitados na tua shell.
#
# Como ativar (uma vez):
#   Add-Content $PROFILE "`n. 'C:\Users\malj\App\ghost-profile-linkedin_v1\scripts\git-guardrails.ps1'"
#   . $PROFILE
#
# Comandos bloqueados:
#   git reset --hard   git clean -f/-fd/-fdx   git branch -D
# Não bloqueados (uso legítimo): reset sem --hard, clean -n (dry-run),
# branch -d (com merge feito), push normal.

function git {
  $cmd = @($args | ForEach-Object { "$_" })
  $danger = $false
  $reason = ""

  if ($cmd -contains "reset" -and ($cmd -contains "--hard")) {
    $danger = $true; $reason = "reset --hard apaga trabalho não commitado"
  }
  if ($cmd -contains "clean" -and (($cmd -contains "-f") -or ($cmd -contains "-fd") -or ($cmd -contains "-fdx"))) {
    $danger = $true; $reason = "clean -f apaga ficheiros ignorados/não rastreados"
  }
  if ($cmd -contains "branch" -and ($cmd -contains "-D" -or $cmd -contains "--delete --force")) {
    $danger = $true; $reason = "branch -D apaga uma branch sem merge"
  }

  if ($danger) {
    Write-Error "[guardrails] BLOQUEADO: $reason. Abortado."
    return
  }

  & git.exe @cmd
}
