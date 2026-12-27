# Build a local ZIP from an explicit allowlist. Only the public client ID belongs here.
[CmdletBinding(DefaultParameterSetName='Public')]
param(
    [Parameter(Mandatory)][string]$Destination,
    [Parameter(Mandatory,ParameterSetName='Linked')][string]$Issuer,
    [Parameter(Mandatory,ParameterSetName='Linked')][ValidatePattern('^[A-Za-z0-9._-]+$')][string]$ClientId,
    [Parameter(Mandatory,ParameterSetName='Linked')]
    [ValidateSet('none','client_secret_basic','client_secret_post')][string]$TokenAuthMethod,
    [Parameter(ParameterSetName='Linked')][string]$DemoRecordingUrl,
    [ValidateNotNullOrEmpty()][string]$Category,
    [string]$AppOrigin
)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression
$source = Join-Path $PSScriptRoot '../plugins/mise'
$manifest = Get-Content -LiteralPath (Join-Path $source 'plugin.json') -Raw -Encoding utf8 | ConvertFrom-Json
$mcp = Get-Content -LiteralPath (Join-Path $source 'mcp.json') -Raw -Encoding utf8 | ConvertFrom-Json
$openai = $manifest.extensions.'com.openai'
$listing = $openai.interface
function Assert-HttpsOrigin([string]$Value) {
    $url = [uri]$Value
    if ($url.Scheme -ne 'https' -or $url.UserInfo -or $url.GetLeftPart([UriPartial]::Authority) -cne $Value) {
        throw 'Use an exact HTTPS origin without a trailing slash, path or credentials.'
    }
}
if ($AppOrigin) {
    $listing.websiteURL = $AppOrigin
    $mcp.mcpServers.mise.url = "$AppOrigin/api/mcp"
}
Assert-HttpsOrigin $listing.websiteURL
if ($Category) { $listing.category = $Category }
foreach ($key in 'supportURL','privacyPolicyURL','termsOfServiceURL') {
    $page = @{supportURL='support';privacyPolicyURL='privacy';termsOfServiceURL='terms'}[$key]
    $listing | Add-Member -NotePropertyName $key -NotePropertyValue ($listing.websiteURL + '/' + $page)
}
if ($mcp.mcpServers.mise.url -cne ($listing.websiteURL + '/api/mcp')) { throw 'Unexpected MCP URL.' }
$listing | Add-Member -NotePropertyName logo -NotePropertyValue './assets/mark.svg'
$listing | Add-Member -NotePropertyName composerIcon -NotePropertyValue './assets/mark.svg'
$auth = @{type = 'none'}
if ($PSCmdlet.ParameterSetName -eq 'Linked') {
    $issuerOrigin = ([uri]$Issuer).GetLeftPart([UriPartial]::Authority)
    Assert-HttpsOrigin $issuerOrigin
    if ($Issuer -cne "$issuerOrigin/api/auth" -or $issuerOrigin -eq $listing.websiteURL) {
        throw 'Use the XAuth issuer on a separate HTTPS origin ending in /api/auth.'
    }
    $auth = @{
        type = 'mixed'
        authorizationUrl = "$Issuer/oauth2/authorize"
        tokenUrl = "$Issuer/oauth2/token"
        resource = $mcp.mcpServers.mise.url
        client = @{ mode = 'provided'; clientId = $ClientId; tokenEndpointAuthMethod = $TokenAuthMethod }
        baseScopes = @('recipes.read','offline_access')
        defaultScopes = @()
        oidcEnabled = $false
    }
    $manifest.description = 'Find and scale Mise recipes, save private copies and edit drafts.'
    $listing.shortDescription = 'Scale and save recipes'
    $listing.longDescription = 'Cooking for two or using up the last of your noodles? Find public recipes in Mise and scale the ingredients and method together. Choose a batch size, a target yield or the amount of a measured ingredient you have. Preview changes on the recipe card. Connect your North Star account to find private recipes, save a scaled copy or edit a draft. Publishing and deletion stay on the website. Check fixed amounts and quantities written directly into the steps before cooking.'
    $listing.defaultPrompt += 'Save a private half-batch copy of the public Caramelized Pad Thai in Mise.'
    $listing.capabilities = @('Read','Write')
    $review = Get-Content -LiteralPath (Join-Path $source '../linked-review.json') -Raw -Encoding utf8 | ConvertFrom-Json
    if ($DemoRecordingUrl) {
        $recording = [uri]$DemoRecordingUrl
        if (!$recording.IsAbsoluteUri -or $recording.Scheme -ne 'https' -or $recording.UserInfo) {
            throw 'Use a reviewer-accessible HTTPS recording URL without embedded credentials.'
        }
        $review | Add-Member -NotePropertyName demo_recording_url -NotePropertyValue $DemoRecordingUrl
    }
    $openai | Add-Member -NotePropertyName review -NotePropertyValue $review
    $openai | Add-Member -NotePropertyName publication -NotePropertyValue @{release_notes = "Mise $($manifest.version) introduces public recipe search, interactive batch previews, private recipe search, saving scaled copies and editing drafts. Publication and deletion remain on the Mise website."}
}
# OpenAI requires auth on the wire. The portable 1.0.0 schema excludes server extensions.
$mcp.mcpServers.mise | Add-Member -NotePropertyName extensions -NotePropertyValue @{
    'com.openai' = @{ auth = $auth }
}
$files = @{
    'plugin.json' = ($manifest | ConvertTo-Json -Depth 16)
    'assets/mark.svg' = (Get-Content -LiteralPath (Join-Path $PSScriptRoot '../public/mark.svg') -Raw -Encoding utf8)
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
