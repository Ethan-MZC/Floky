# Explicit public dataset check for developers. Keep images and queries out of the pipeline.
$ErrorActionPreference='Stop'
$info=Invoke-RestMethod -Uri 'https://huggingface.co/api/datasets/ServiceNow/BigDocs-Sketch2Flow' -TimeoutSec 20
$result=Invoke-RestMethod -Uri 'https://datasets-server.huggingface.co/first-rows?dataset=ServiceNow%2FBigDocs-Sketch2Flow&config=default&split=train' -TimeoutSec 20
$projected=foreach ($sample in $result.rows) {
  $row=$sample.row | Select-Object identifier,source,task,annotations
  @{row=$row;truncated_cells=@($sample.truncated_cells)}
}
@{sha=$info.sha;rows=@($projected)} | ConvertTo-Json -Depth 8 -Compress | node (Join-Path $PSScriptRoot 'sketch-sample.cjs')
if ($LASTEXITCODE -ne 0) {throw 'Public sample check failed'}
