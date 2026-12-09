$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path $PSScriptRoot -Parent
$thesisBase = 'http://127.0.0.1:8768'
$thesisHealth = Invoke-RestMethod -Uri "$thesisBase/api/health" -TimeoutSec 10
$thesisState = Invoke-RestMethod -Uri "$thesisBase/api/state" -TimeoutSec 10
$thesisVault = Invoke-RestMethod -Uri "$thesisBase/api/obsidian/preview?revision=$($thesisState.revision)" -TimeoutSec 15
$thesisPage = Invoke-WebRequest -UseBasicParsing -Uri "$thesisBase/" -TimeoutSec 10
if (-not $thesisPage.Content.Contains('id="tour-root"')) { throw 'The guided tour is missing from the served dashboard.' }
$thesisAssets = @{}
foreach ($asset in @('app.js', 'lib.js', 'views.js', 'forms.js', 'synthesis.js', 'knowledge.js', 'knowledge-model.js', 'scroll.js', 'tour.js', 'tour-content.js', 'tour-layout.js', 'styles.css', 'knowledge.css', 'scroll.css', 'tour.css', 'proposal.pdf', 'methods.json')) {
    $response = Invoke-WebRequest -UseBasicParsing -Uri "$thesisBase/$asset" -TimeoutSec 10
    $thesisAssets[$asset] = @{ status = [int]$response.StatusCode; contentType = $response.Headers['Content-Type'] }
    if ($asset.EndsWith('.js') -and $response.Headers['Content-Type'] -notmatch '(javascript|ecmascript)') {
        throw "The Windows server returned a non-JavaScript content type for $asset."
    }
}
$thesisResult = [ordered]@{
    verifiedAt = (Get-Date).ToString('o')
    liveUrl = $thesisBase
    healthy = $thesisHealth.ok
    features = $thesisHealth.features
    guidedTourPresent = $true
    savedRevision = $thesisState.revision
    obsidianNoteCount = $thesisVault.noteCount
    obsidianPreviewRevision = $thesisVault.revision
    project = $thesisState.state.project.title
    tasks = @($thesisState.state.tasks).Count
    papers = @($thesisState.state.papers).Count
    completedTasks = @($thesisState.state.tasks | Where-Object { $_.status -eq 'done' }).Count
    experimentRecords = @($thesisState.state.experiments).Count
    reviewRecords = @($thesisState.state.reviews).Count
    sessionRecords = @($thesisState.state.sessions).Count
    assets = $thesisAssets
}
$thesisResult | ConvertTo-Json -Depth 6 | Set-Content -Encoding UTF8 "$projectRoot\verification\windows-startup.json"
$thesisResult | ConvertTo-Json -Depth 6
