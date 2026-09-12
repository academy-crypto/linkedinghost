# Rastreador local-markdown — operações de wayfinding

Este repositório não tem CLI de issues (`gh` não está instalado) e o
`docs/issue-tracker.md` é um registo de *ciclos de resolução* (um ID por commit), não
um tracker de issues com labels e bloqueios nativos. O modo de wayfinding usa por isso
o **local-markdown tracker**, com esta convenção:

| Conceito | Onde vive |
|---|---|
| **Mapa** (issue-mãe) | `docs/wayfinder/map.md`, com `labels: [wayfinder:map]` na front matter |
| **Ticket** (issue filha) | `docs/wayfinder/tickets/WP-NN-<slug>.md`, um ficheiro por issue |
| **Identity** | `WP-NN` (o `id` na front matter) — o ficheiro é a issue |
| **Tipo** | label `wayfinder:<type>`, um de `research`, `prototype`, `grilling`, `task` |
| **Estado** | `status: open` \| `closed` |
| **Claim** | preencher `assignee:` com o operador que conduz o mapa, **antes** de qualquer trabalho. `assignee` vazio = não reclamado |
| **Bloqueio** | `blocked_by: [WP-02, WP-06]` — dependência nativa deste tracker. Um ticket está **desbloqueado** quando todos os `blocked_by` têm `status: closed` |
| **Frontier** | tickets `open`, sem `blocked_by` pendente e sem `assignee` |
| **Resolução** | acrescentar secção `## Answer` ao ficheiro do ticket, passar `status: closed`, pôr `resolved: AAAA-MM-DD`, e adicionar **uma** linha ao `Decisions so far` do mapa (gist + link). A decisão vive no ticket; o mapa só indexa |
| **Assets** | ficheiros criados a resolver um ticket (protótipos, relatórios, sondeos) ligam-se do ticket, não se colam |

Consultar a frontier (testado a 12/09 — repara nos `[ \t]*`: `\s*` engole a quebra de linha e
o `assignee` passa a capturar a linha seguinte):

```powershell
$all = Get-ChildItem "docs\wayfinder\tickets\*.md" | ForEach-Object {
  $t = Get-Content $_.FullName -Raw
  [pscustomobject]@{
    id       = [regex]::Match($t,'(?m)^id:[ \t]*(\S+)').Groups[1].Value
    status   = [regex]::Match($t,'(?m)^status:[ \t]*(\S+)').Groups[1].Value
    assignee = [regex]::Match($t,'(?m)^assignee:[ \t]*(.*)$').Groups[1].Value.Trim()
    blocked  = [regex]::Match($t,'(?m)^blocked_by:[ \t]*\[(.*?)\]').Groups[1].Value
  }
}
$closed = @($all | Where-Object status -eq 'closed' | ForEach-Object id)
"---- FRONTIER (abertos, sem dono, sem bloqueio por fechar) ----"
$all | Where-Object {
  if ($_.status -ne 'open' -or $_.assignee) { return $false }
  $b = @($_.blocked -split ',' | ForEach-Object { $_.Trim() } | Where-Object { $_ })
  -not @($b | Where-Object { $closed -notcontains $_ }).Count
} | ForEach-Object { $_.id }
```

A 12/09 devolve: `WP-01`, `WP-04`, `WP-05`, `WP-06`.

Skills que todo o ciclo deve consultar: `grilling` e `domain-modeling` (vocabulary e
ADRs em `docs/adr/`), além das nomegadas no `## Notes` do mapa.
