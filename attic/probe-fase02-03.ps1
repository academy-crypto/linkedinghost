# Prova de runtime das Fases 0.2/0.3 contra a base remota, com utilizador descartavel.
# Estilo: chamadas curl explicitas, sem arrays nem funcoes (PowerShell 5.1 nao expande bem arrays em comandos nativos).
$ErrorActionPreference = 'Stop'

$m = @{}
Get-Content '.env' | ForEach-Object {
  if ($_ -match '^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$') { $m[$matches[1]] = $matches[2].Trim().Trim('"') }
}
$SU = $m['VITE_SUPABASE_URL']
$AK = $m['VITE_SUPABASE_ANON_KEY']

$stamp = [guid]::NewGuid().ToString('N').Substring(0, 10)
$email = 'probe+' + $stamp + '@example.com'
$password = 'Probe-Aa1-' + $stamp

Write-Output '=== 1) autenticacao ==='
# Duas vias:
#  A) PROBE_EMAIL + PROBE_PASSWORD no ambiente -> login. Necessario porque o signup
#     programatico exige confirmacao de email nesta configuracao de GoTrue, e os
#     dominios descartaveis (example.com, .invalid) sao rejeitados. Criar o
#     utilizador no dashboard com Auto Confirm ligado.
#  B) sem essas variaveis -> tenta signup; se falhar, o resultado e INCONCLUSIVO.
$JWT = $null
$UID = $null
$tmp = Join-Path $env:TEMP 'probe-body.json'
if ($env:PROBE_EMAIL -and $env:PROBE_PASSWORD) {
  Write-Output '  via login (PROBE_EMAIL/PROBE_PASSWORD)'
  Set-Content -Path $tmp -Value ('{"email":"' + $env:PROBE_EMAIL + '","password":"' + $env:PROBE_PASSWORD + '"}') -Encoding ASCII -NoNewline
  $login = & curl.exe -s -X POST -H ('apikey: ' + $AK) -H 'Content-Type: application/json' --data-binary ('@' + $tmp) ($SU + '/auth/v1/token?grant_type=password') 2>$null
  $lo = $login | ConvertFrom-Json
  if ($lo.access_token) { $JWT = $lo.access_token; $UID = $lo.user.id }
  else { Write-Output ('  login falhou: ' + $login.Substring(0, [Math]::Min(200, $login.Length))) }
} else {
  Write-Output '  PROBE_EMAIL/PROBE_PASSWORD ausentes -> a tentar signup'
  Set-Content -Path $tmp -Value ('{"email":"' + $email + '","password":"' + $password + '"}') -Encoding ASCII -NoNewline
  $signup = & curl.exe -s -X POST -H ('apikey: ' + $AK) -H 'Content-Type: application/json' --data-binary ('@' + $tmp) ($SU + '/auth/v1/signup') 2>$null
  $so = $signup | ConvertFrom-Json
  if ($so.access_token) { $JWT = $so.access_token; $UID = $so.user.id }
  else { Write-Output ('  signup sem token: ' + $signup.Substring(0, [Math]::Min(200, $signup.Length))) }
}

if (-not $JWT) {
  Write-Output ''
  Write-Output 'RESULTADO: INCONCLUSIVO — sem sessao autenticada o criterio de aceite nao e demonstravel.'
  Write-Output 'Para completar: criar utilizador no dashboard com Auto Confirm ligado e correr com PROBE_EMAIL/PROBE_PASSWORD.'
  exit 0
}
Write-Output ('  uid=' + $UID.Substring(0, 8))

$AUTH = 'Authorization: Bearer ' + $JWT
$APIKEY = 'apikey: ' + $AK

Write-Output '=== 2) workspace ==='
$wsBody = '{"name":"Probe WS","persona":"P2","owner_id":"' + $UID + '"}'
$wsRaw = & curl.exe -s -X POST -H $APIKEY -H $AUTH -H 'Content-Type: application/json' -H 'Prefer: return=representation' -d $wsBody ($SU + '/rest/v1/workspaces?select=id') 2>$null
$ws = $wsRaw | ConvertFrom-Json
if (-not $ws.id) { Write-Output ('  FALHOU workspace: ' + $wsRaw); exit 1 }
$WS = $ws.id
Write-Output ('  ws=' + $WS.Substring(0, 8))

Write-Output '=== 3) content_item draft ==='
$ciBody = '{"workspace_id":"' + $WS + '","type":"post","status":"draft","topic":"Probe","body":"Corpo do probe","hashtags":[],"keywords_used":[],"source":"user_written"}'
$ciRaw = & curl.exe -s -X POST -H $APIKEY -H $AUTH -H 'Content-Type: application/json' -H 'Prefer: return=representation' -d $ciBody ($SU + '/rest/v1/content_items?select=id,status') 2>$null
$ci = $ciRaw | ConvertFrom-Json
if (-not $ci.id) { Write-Output ('  FALHOU content_item: ' + $ciRaw); exit 1 }
$CI = $ci.id
Write-Output ('  ci=' + $CI.Substring(0, 8) + ' status=' + $ci.status)

Write-Output ''
Write-Output '=== 4) PROVA da correcao da Fase 0.2: o trigger exige gate aprovado ==='
$r4a = & curl.exe -s -X PATCH -H $APIKEY -H $AUTH -H 'Content-Type: application/json' -H 'Prefer: return=representation' -d '{"status":"approved"}' ($SU + '/rest/v1/content_items?id=eq.' + $CI) 2>$null
if ($r4a -match 'cannot leave draft') { Write-Output '  4a) OK: sem gate, a transicao foi REJEITADA pelo trigger' }
else { Write-Output ('  4a) INESPERADO: ' + $r4a) }

$gateBody = '{"content_item_id":"' + $CI + '","status":"approved","checks":[],"failed_reasons":[],"gate_version":"1.0.0"}'
$gRaw = & curl.exe -s -X POST -H $APIKEY -H $AUTH -H 'Content-Type: application/json' -H 'Prefer: return=representation' -d $gateBody ($SU + '/rest/v1/content_gate_results?select=id') 2>$null
if ($gRaw -match '"id"') { Write-Output '  4b) OK: gate aprovado gravado (o que saveDraft agora enfileira)' }
else { Write-Output ('  4b) FALHOU: ' + $gRaw) }

$r4c = & curl.exe -s -X PATCH -H $APIKEY -H $AUTH -H 'Content-Type: application/json' -H 'Prefer: return=representation' -d '{"status":"approved"}' ($SU + '/rest/v1/content_items?id=eq.' + $CI + '&select=id,status') 2>$null
if ($r4c -match 'approved') { Write-Output '  4c) OK: com gate presente, a transicao PASSOU' }
else { Write-Output ('  4c) INESPERADO: ' + $r4c) }

Write-Output ''
Write-Output '=== 5) entrada de calendario vencida ==='
$past = [datetime]::UtcNow.AddHours(-2).ToString('yyyy-MM-ddTHH:mm:ssZ')
$ceBody = '{"workspace_id":"' + $WS + '","scheduled_for":"' + $past + '","week_key":"2026-09-14","topic":"Probe","status":"scheduled","content_item_id":"' + $CI + '"}'
$ceRaw = & curl.exe -s -X POST -H $APIKEY -H $AUTH -H 'Content-Type: application/json' -H 'Prefer: return=representation' -d $ceBody ($SU + '/rest/v1/calendar_entries?select=id,status') 2>$null
$ce = $ceRaw | ConvertFrom-Json
if (-not $ce.id) { Write-Output ('  FALHOU calendar_entry: ' + $ceRaw); exit 1 }
$CE = $ce.id
Write-Output ('  ce=' + $CE.Substring(0, 8) + ' status=' + $ce.status)

Write-Output ''
Write-Output '=== 6) CRITERIO DE ACEITE da Fase 0.3: 4 claims concorrentes ==='
$rpcUrl = $SU + '/rest/v1/rpc/claim_due_calendar_entry'
$claimBody = '{"entry_id":"' + $CE + '"}'
$jobs = @()
foreach ($i in 1..4) {
  $jobs += Start-Job -ScriptBlock {
    param($ak, $auth, $url, $body)
    & curl.exe -s -X POST -H ('apikey: ' + $ak) -H $auth -H 'Content-Type: application/json' -d $body $url 2>$null
  } -ArgumentList $AK, $AUTH, $rpcUrl, $claimBody
}
$respostas = @()
foreach ($j in $jobs) { $respostas += (Receive-Job -Job $j -Wait); Remove-Job -Job $j }
$claims = @()
foreach ($r in $respostas) {
  $v = ([string]$r).Trim()
  if ($v -eq 'null' -or $v -eq '') { $claims += 'NULL' } else { $claims += 'CLAIM' }
}
Write-Output ('  respostas: ' + ($claims -join ' | '))
$winners = ($claims | Where-Object { $_ -eq 'CLAIM' }).Count
$losers = ($claims | Where-Object { $_ -eq 'NULL' }).Count
Write-Output ('  claims concedidos=' + $winners + '  recusados=' + $losers)
if ($winners -eq 1 -and $losers -eq 3) { Write-Output '  RESULTADO: EXACTAMENTE UM claim entre 4 concorrentes -> CRITERIO CUMPRIDO' }
else { Write-Output '  RESULTADO: FALHOU' }

Write-Output ''
Write-Output '=== 7) claim imediato seguinte (claim vivo -> deve ser recusado) ==='
$r7 = ([string](& curl.exe -s -X POST -H $APIKEY -H $AUTH -H 'Content-Type: application/json' -d $claimBody $rpcUrl 2>$null)).Trim()
if ($r7 -eq 'null') { Write-Output '  OK: recusado enquanto o claim esta vivo' } else { Write-Output ('  INESPERADO: ' + $r7) }

Write-Output ''
Write-Output '=== 8) finish com claim ERRADO (deve devolver false e nao tocar na entrada) ==='
$wrongBody = '{"entry_id":"' + $CE + '","claim_id":"00000000-0000-4000-8000-000000000000","p_success":true}'
$r8 = ([string](& curl.exe -s -X POST -H $APIKEY -H $AUTH -H 'Content-Type: application/json' -d $wrongBody ($SU + '/rest/v1/rpc/finish_calendar_publish') 2>$null)).Trim()
if ($r8 -eq 'false') { Write-Output '  OK: claim errado rejeitado' } else { Write-Output ('  INESPERADO: ' + $r8) }

