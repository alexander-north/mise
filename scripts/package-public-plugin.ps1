# Package only public-mode discovery and previews. No secrets, site assets or local config.
param([Parameter(Mandatory)][string]$Destination)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression
$source = Join-Path $PSScriptRoot '../plugins/mise'
$manifest = Get-Content -LiteralPath (Join-Path $source 'plugin.json') -Raw
$mcp = Get-Content -LiteralPath (Join-Path $source 'mcp.json') -Raw | ConvertFrom-Json
# OpenAI requires auth on the wire. The portable 1.0.0 schema excludes server extensions.
$mcp.mcpServers.mise | Add-Member -NotePropertyName extensions -NotePropertyValue @{
    'com.openai' = @{ auth = @{ type = 'none' } }
}
$files = @{
    'plugin.json' = $manifest
    'mcp.json' = ($mcp | ConvertTo-Json -Depth 12)
}
$path = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($Destination)
$stream = [IO.File]::Open($path, [IO.FileMode]::CreateNew)
try {
    $archive = [IO.Compression.ZipArchive]::new($stream, [IO.Compression.ZipArchiveMode]::Create)
    try {
        foreach ($name in $files.Keys) {
            $writer = [IO.StreamWriter]::new($archive.CreateEntry($name).Open(), [Text.UTF8Encoding]::new($false))
            try { $writer.Write($files[$name]) } finally { $writer.Dispose() }
        }
    } finally { $archive.Dispose() }
} finally { $stream.Dispose() }
