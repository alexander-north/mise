$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression.FileSystem
$package = Join-Path $PSScriptRoot '../scripts/package-plugin.ps1'
$origin = 'https://cookbook.example.com'
$issuer = 'https://auth.example.com/api/auth'
function Read-ZipObject($Zip, $Name) {
    $reader = [IO.StreamReader]::new($Zip.GetEntry($Name).Open())
    try { return ($reader.ReadToEnd() | ConvertFrom-Json) } finally { $reader.Dispose() }
}
foreach ($mode in 'none','mixed') {
    $file = Join-Path ([IO.Path]::GetTempPath()) ("mise-" + [guid]::NewGuid() + ".zip")
    $options = @{Destination = $file; AppOrigin = $origin}
    if ($mode -eq 'mixed') {
        $options += @{Issuer = $issuer; ClientId = 'test-client'; TokenAuthMethod = 'none'; DemoRecordingUrl = 'https://example.com/video'}
    }
    & $package @options
    try {
        $zip = [IO.Compression.ZipFile]::OpenRead($file)
        try {
            $manifest = Read-ZipObject $zip 'plugin.json'
            $openai = $manifest.extensions.'com.openai'
            $mcp = (Read-ZipObject $zip 'mcp.json').mcpServers.mise
            $auth = $mcp.extensions.'com.openai'.auth
            $listing = $openai.interface
            if (!$listing.developerName -or !$listing.category -or
                $listing.shortDescription.Length -gt 30 -or $listing.longDescription.Length -gt 4000 -or
                $listing.defaultPrompt.Count -gt 3 -or ($listing.defaultPrompt | Where-Object { $_.Length -gt 128 }) -or
                $listing.privacyPolicyURL -ne "$origin/privacy" -or $listing.supportURL -ne "$origin/support" -or
                $listing.termsOfServiceURL -ne "$origin/terms") { throw 'Invalid listing metadata' }
            if ($zip.Entries.Count -ne 3 -or !$zip.GetEntry('assets/mark.svg') -or
                $openai.interface.logo -ne './assets/mark.svg' -or
                $mcp.url -ne "$origin/api/mcp" -or $auth.type -ne $mode -or
                $openai.interface.websiteURL -ne $origin) { throw "Invalid $mode archive" }
            if ($mode -eq 'mixed') {
                foreach ($case in $openai.review.test_cases.positive + $openai.review.test_cases.negative) {
                    if (!$case.description -or !$case.prompt -or !$case.expected_behavior) { throw 'Incomplete test case' }
                }
                if (($openai.review.test_cases.positive | Where-Object { !$_.tools_triggered }) -or
                    $openai.review.demo_recording_url -ne 'https://example.com/video' -or
                    !$openai.publication.release_notes) { throw 'Missing review metadata' }
                if ($auth.resource -ne $mcp.url -or $auth.authorizationUrl -ne "$issuer/oauth2/authorize" -or
                    $auth.tokenUrl -ne "$issuer/oauth2/token" -or $auth.client.clientId -ne 'test-client' -or
                    $auth.client.mode -ne 'provided' -or $auth.client.tokenEndpointAuthMethod -ne 'none' -or
                    $auth.oidcEnabled -ne $false -or ($auth.baseScopes -join ' ') -ne 'recipes.read offline_access' -or
                    $auth.defaultScopes.Count -ne 0 -or $openai.interface.capabilities -notcontains 'Write' -or
                    $openai.review.test_cases.positive.Count -ne 5 -or $openai.review.test_cases.negative.Count -ne 3) {
                    throw 'Incorrect linked package settings'
                }
            } elseif ($auth.client -or $openai.interface.capabilities -contains 'Write') {
                throw 'Unexpected client or write access'
            }
        } finally { $zip.Dispose() }
    } finally { Remove-Item -LiteralPath $file }
}
Write-Output 'Public and linked plugin archives passed'
