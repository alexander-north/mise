# Preserve the original public-only command.
param([Parameter(Mandatory)][string]$Destination)
& (Join-Path $PSScriptRoot 'package-plugin.ps1') -Destination $Destination
