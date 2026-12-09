<#
.SYNOPSIS
    One-time Azure bootstrap for a Kodem deploy environment.

.DESCRIPTION
    PowerShell port of bootstrap-azure.sh, for Windows machines without bash. The two
    scripts create the same resources under the same names, so either can be used and
    re-running either one is safe.

    Creates the resource group, container registry and pull identity that the Bicep
    deployment expects to already exist, plus the Entra ID application GitHub Actions
    uses to authenticate over OIDC. Everything else (Container Apps, PostgreSQL,
    logging) is created by deploy/azure/main.bicep on the first deploy.

.EXAMPLE
    ./deploy/azure/bootstrap-azure.ps1 -Environment dev -GithubRepo owner/repo
#>

[CmdletBinding()]
param(
    [ValidateSet('dev', 'prod')]
    [string]$Environment = 'dev',

    [Parameter(Mandatory = $true)]
    [ValidatePattern('^[^/]+/[^/]+$')]
    [string]$GithubRepo,

    # North Europe rather than West Europe: West Europe has been capacity constrained
    # for years and subscriptions are routinely barred from provisioning PostgreSQL
    # flexible servers there, which fails the deployment rather than this script. The
    # check below confirms whichever region is chosen can host all three components.
    [string]$Location = 'northeurope',

    [switch]$SkipRegionCheck,

    # GitHub Environments cannot be renamed, so the deploy environments stay 'dev' and
    # 'prod' everywhere except in GitHub, where they keep the names they were created
    # with. The federated credential is scoped to the GitHub name, so this has to agree
    # with what deploy-dev.yml and deploy-prod.yml pass as github_environment.
    [string]$GithubEnvironment,

    [string]$ResourceGroup,
    [string]$AcrName,
    [string]$AppRegistrationName,
    [string]$ManagedIdentityName
)

$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $false

# Both helpers read their arguments from the automatic $args rather than a param block,
# so that az switches like -o are passed through instead of being bound as PowerShell
# parameters.
#
# They also drop $ErrorActionPreference to 'Continue' for the duration of the call and
# judge the result by the exit code alone. az reports ordinary answers like "resource
# not found" on stderr, and Windows PowerShell turns anything a native command writes
# to stderr into a terminating error while the preference is 'Stop'.
function Invoke-Az {
    $ErrorActionPreference = 'Continue'
    $output = & az @args 2>&1
    if ($LASTEXITCODE -ne 0) {
        throw "az $($args -join ' ') failed:`n$($output | Out-String)"
    }
    return ($output | Out-String).Trim()
}

# For the existence checks, where a non-zero exit is the answer rather than a failure.
function Invoke-AzOrNull {
    $ErrorActionPreference = 'Continue'
    $output = & az @args 2>&1
    if ($LASTEXITCODE -ne 0) { return $null }
    return ($output | Out-String).Trim()
}

function Get-RandomByteArray {
    param([int]$Count)

    $bytes = [byte[]]::new($Count)
    [System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
    return $bytes
}

function ConvertTo-HexString {
    param([byte[]]$Bytes)

    return (($Bytes | ForEach-Object { $_.ToString('x2') }) -join '')
}

if (-not (Get-Command az -ErrorAction SilentlyContinue)) {
    Write-Host 'Azure CLI is required: https://aka.ms/azure-cli' -ForegroundColor Red
    exit 1
}

if (-not $GithubEnvironment) {
    $GithubEnvironment = if ($Environment -eq 'prod') { 'production' } else { 'development' }
}
if (-not $ResourceGroup) { $ResourceGroup = "kodem-$Environment-rg" }
if (-not $AppRegistrationName) { $AppRegistrationName = "kodem-$Environment-github-actions" }
if (-not $ManagedIdentityName) { $ManagedIdentityName = "kodem-$Environment-identity" }

$subscriptionId = Invoke-Az account show --query id -o tsv
$tenantId = Invoke-Az account show --query tenantId -o tsv
Write-Host "==> Subscription $subscriptionId (tenant $tenantId)"

# ACR names are globally unique, alphanumeric only, so derive a stable suffix from the
# subscription and resource group rather than asking for one. Same derivation as the
# bash script, so both produce the same registry name.
if (-not $AcrName) {
    $sha256 = [System.Security.Cryptography.SHA256]::Create()
    $digest = $sha256.ComputeHash([System.Text.Encoding]::UTF8.GetBytes("$subscriptionId$ResourceGroup"))
    $AcrName = "kodem$Environment$((ConvertTo-HexString $digest).Substring(0, 8))"
}

Write-Host '==> Registering resource providers...'
foreach ($provider in @(
        'Microsoft.App',
        'Microsoft.ContainerRegistry',
        'Microsoft.DBforPostgreSQL',
        'Microsoft.ManagedIdentity',
        'Microsoft.OperationalInsights')) {
    Invoke-Az provider register --namespace $provider --only-show-errors | Out-Null
}

# A resource group cannot move, so a different -Location means starting the environment
# over rather than updating it. Say so before anything else acts on the new region.
$existingRgLocation = Invoke-AzOrNull group show --name $ResourceGroup --query location -o tsv
if ($existingRgLocation -and $existingRgLocation -ne $Location) {
    Write-Host @"
$ResourceGroup already exists in $existingRgLocation and resource groups cannot move.

To keep it where it is:
  ./deploy/azure/bootstrap-azure.ps1 -Environment $Environment -GithubRepo $GithubRepo -Location $existingRgLocation

To move the environment to $Location, delete it first and re-run. This destroys the
registry, the container apps and the database, so only do it to an environment whose
data you are willing to lose:
  az group delete --name $ResourceGroup --yes
"@
    exit 1
}

# Subscriptions are not offered every service in every region, and a deployment only
# finds out a minute and a half in — for PostgreSQL, as the unhelpful
# "The value of the 'Version' should be in: []". Ask before creating anything.
function Test-PostgresAvailable {
    param([string]$Region)

    $skus = Invoke-AzOrNull postgres flexible-server list-skus --location $Region -o json --only-show-errors
    if (-not $skus) { return $false }
    return ($skus -replace '\s', '') -ne '[]'
}

# Provider metadata lists regions as display names ("North Europe"), so compare them
# the way ARM does: case-insensitively and ignoring spaces.
function Test-ProviderServesRegion {
    param([string]$Namespace, [string]$ResourceType, [string]$Region)

    $locations = Invoke-AzOrNull provider show --namespace $Namespace `
        --query "resourceTypes[?resourceType=='$ResourceType'].locations[]" -o tsv
    # An unreadable provider list is not evidence of anything; do not block on it.
    if (-not $locations) { return $true }
    $wanted = ($Region -replace '\s', '').ToLowerInvariant()
    foreach ($location in ($locations -split '\r?\n')) {
        if (($location -replace '\s', '').ToLowerInvariant() -eq $wanted) { return $true }
    }
    return $false
}

function Get-MissingComponents {
    param([string]$Region)

    $missing = @()
    if (-not (Test-ProviderServesRegion Microsoft.App managedEnvironments $Region)) { $missing += 'Container Apps' }
    if (-not (Test-ProviderServesRegion Microsoft.ContainerRegistry registries $Region)) { $missing += 'container registry' }
    if (-not (Test-PostgresAvailable $Region)) { $missing += 'PostgreSQL' }
    return ($missing -join ', ')
}

if ($env:SKIP_REGION_CHECK) { $SkipRegionCheck = $true }
if (-not $SkipRegionCheck) {
    Write-Host "==> Checking that $Location can host Container Apps, the registry and PostgreSQL..."
    $missing = Get-MissingComponents $Location
    if ($missing) {
        Write-Host "!!  This subscription cannot provision $missing in $Location."
        $geography = Invoke-AzOrNull account list-locations `
            --query "[?name=='$Location'].metadata.geographyGroup | [0]" -o tsv
        $alternatives = @()
        if ($geography) {
            Write-Host "!!  Looking for regions in $geography that can host all three..."
            $candidates = (Invoke-AzOrNull account list-locations `
                    --query "[?metadata.geographyGroup=='$geography' && metadata.regionType=='Physical'].name" `
                    -o tsv) -split '\r?\n'
            foreach ($candidate in $candidates) {
                if (-not $candidate -or $candidate -eq $Location) { continue }
                if (-not (Get-MissingComponents $candidate)) {
                    Write-Host "!!    $candidate"
                    $alternatives += $candidate
                }
                if ($alternatives.Count -ge 5) { break }
            }
            if ($alternatives.Count -eq 0) { Write-Host '!!    none found' }
        }
        $suggestion = if ($alternatives.Count -gt 0) { $alternatives[0] } else { '<region>' }
        Write-Host ''
        Write-Host 'Nothing has been created. Re-run in a region that works:'
        Write-Host "  ./deploy/azure/bootstrap-azure.ps1 -Environment $Environment -GithubRepo $GithubRepo -Location $suggestion"
        if ($missing -eq 'PostgreSQL') {
            Write-Host ''
            Write-Host "Or keep $Location and put only the database elsewhere: re-run with"
            Write-Host "-SkipRegionCheck and set POSTGRES_LOCATION=$suggestion on the"
            Write-Host 'GitHub Environment.'
        }
        exit 1
    }
}

Write-Host "==> Creating resource group $ResourceGroup in $Location..."
Invoke-Az group create --name $ResourceGroup --location $Location --only-show-errors | Out-Null

Write-Host "==> Creating container registry $AcrName..."
if (-not (Invoke-AzOrNull acr show --name $AcrName --only-show-errors)) {
    Invoke-Az acr create --name $AcrName --resource-group $ResourceGroup `
        --sku Basic --admin-enabled false --only-show-errors | Out-Null
}
$acrId = Invoke-Az acr show --name $AcrName --query id -o tsv

# The container apps pull images as this identity. It is created here rather than in
# the Bicep template so that the deploy principal never needs permission to hand out
# role assignments, and so the AcrPull grant has long since propagated by the time the
# first revision tries to pull.
Write-Host "==> Creating user-assigned identity $ManagedIdentityName..."
Invoke-Az identity create --name $ManagedIdentityName --resource-group $ResourceGroup `
    --location $Location --only-show-errors | Out-Null
$identityPrincipalId = Invoke-Az identity show --name $ManagedIdentityName `
    --resource-group $ResourceGroup --query principalId -o tsv

Write-Host "==> Creating Entra ID application $AppRegistrationName..."
$clientId = Invoke-Az ad app list --display-name $AppRegistrationName --query '[0].appId' -o tsv
if (-not $clientId) {
    $clientId = Invoke-Az ad app create --display-name $AppRegistrationName --query appId -o tsv
}

if (-not (Invoke-AzOrNull ad sp show --id $clientId --only-show-errors)) {
    Invoke-Az ad sp create --id $clientId --only-show-errors | Out-Null
}
$principalId = Invoke-Az ad sp show --id $clientId --query id -o tsv

# Every deploy job pins `environment:`, so GitHub always presents the environment
# subject regardless of whether the run came from a branch push or a tag.
$federatedName = "github-$GithubEnvironment"
Write-Host "==> Adding federated credential for repo:${GithubRepo}:environment:${GithubEnvironment}..."
if (-not (Invoke-AzOrNull ad app federated-credential show --id $clientId `
            --federated-credential-id $federatedName --only-show-errors)) {
    # Passed as a file because quoting inline JSON for a native command differs between
    # Windows PowerShell and PowerShell 7.
    $credentialFile = Join-Path ([System.IO.Path]::GetTempPath()) "kodem-federated-$([guid]::NewGuid()).json"
    $credential = [ordered]@{
        name      = $federatedName
        issuer    = 'https://token.actions.githubusercontent.com'
        subject   = "repo:${GithubRepo}:environment:${GithubEnvironment}"
        audiences = @('api://AzureADTokenExchange')
    }
    try {
        [System.IO.File]::WriteAllText($credentialFile, ($credential | ConvertTo-Json -Compress))
        Invoke-Az ad app federated-credential create --id $clientId `
            --parameters $credentialFile --only-show-errors | Out-Null
    }
    finally {
        Remove-Item $credentialFile -ErrorAction SilentlyContinue
    }
}

# A freshly created service principal takes a little while to become visible to ARM,
# so the first assignment after `az ad sp create` can fail with "principal not found".
function Grant-Role {
    param([string]$Principal, [string]$Role, [string]$Scope)

    if (Invoke-AzOrNull role assignment list --assignee $Principal --role $Role `
            --scope $Scope --query '[0].id' -o tsv) {
        Write-Host "    $Role on $Scope (already assigned)"
        return
    }
    foreach ($attempt in 1..5) {
        $assigned = Invoke-AzOrNull role assignment create --assignee-object-id $Principal `
            --assignee-principal-type ServicePrincipal --role $Role --scope $Scope --only-show-errors
        if ($null -ne $assigned) {
            Write-Host "    $Role on $Scope"
            return
        }
        Start-Sleep -Seconds ($attempt * 5)
    }
    throw "Failed to assign '$Role' on $Scope."
}

$resourceGroupId = "/subscriptions/$subscriptionId/resourceGroups/$ResourceGroup"
Write-Host '==> Assigning roles...'
Grant-Role -Principal $principalId -Role Contributor -Scope $resourceGroupId
Grant-Role -Principal $principalId -Role AcrPush -Scope $acrId
Grant-Role -Principal $identityPrincipalId -Role AcrPull -Scope $acrId

$suggestedJwtSecret = ConvertTo-HexString (Get-RandomByteArray 32)
$suggestedPgPassword = ([Convert]::ToBase64String((Get-RandomByteArray 24)) -replace '[/+=]', '') + 'Aa1'

if ($Environment -eq 'prod') {
    $defaultAppDomain = 'app.kodem.co.il'
    $defaultApiDomain = 'api.kodem.co.il'
    $firstDeployDescription = @'
tag a commit on main:

  git checkout main; git pull
  git tag v-0.1.0
  git push origin v-0.1.0

or start 'Deploy Production' from the Actions tab and give it an image tag.
'@
}
else {
    $defaultAppDomain = 'app.dev.kodem.co.il'
    $defaultApiDomain = 'api.dev.kodem.co.il'
    $firstDeployDescription = @'
push to the dev branch, or start 'Deploy Dev' from the
Actions tab.
'@
}

Write-Host @"

Bootstrap complete.

Configure GitHub Environment '$GithubEnvironment'
(Settings > Environments > $GithubEnvironment) as follows.

Variables:
  AZURE_CLIENT_ID            $clientId
  AZURE_TENANT_ID            $tenantId
  AZURE_SUBSCRIPTION_ID      $subscriptionId
  AZURE_RESOURCE_GROUP       $ResourceGroup
  AZURE_CONTAINER_REGISTRY   $AcrName
  APP_CUSTOM_DOMAIN          (optional override, defaults to $defaultAppDomain from main.parameters.$Environment.json)
  API_CUSTOM_DOMAIN          (optional override, defaults to $defaultApiDomain from main.parameters.$Environment.json)
  POSTGRES_LOCATION          (optional override, defaults to $Location)
  POSTGRES_VERSION           (optional override, defaults to 16)
  OAUTH_GOOGLE_CLIENT_ID     (optional)
  OAUTH_GITHUB_CLIENT_ID     (optional)
  OAUTH_FACEBOOK_CLIENT_ID   (optional)
  SUPER_ADMIN_EMAIL          (optional, platform super-admin login, default dev@kodem.co.il)
  AI_PROVIDER                (optional: openai, gemini, grok, or nvidia)
  AI_SEARCH_PROVIDER         (optional: openai or gemini; empty disables business name search)
  AI_SEARCH_MODEL            (optional; empty uses the provider default)

Secrets:
  POSTGRES_ADMIN_PASSWORD    $suggestedPgPassword
  JWT_SECRET                 $suggestedJwtSecret
  OAUTH_GOOGLE_CLIENT_SECRET     (optional)
  OAUTH_GITHUB_CLIENT_SECRET     (optional)
  OAUTH_FACEBOOK_CLIENT_SECRET   (optional)
  AI_API_KEY                     (optional; empty still boots the API)
  AI_SEARCH_API_KEY              (optional; empty reuses AI_API_KEY when AI_SEARCH_PROVIDER = AI_PROVIDER)

The two suggested values above are freshly generated; store them somewhere safe.
Changing POSTGRES_ADMIN_PASSWORD later resets the database administrator password.

Then deploy: $firstDeployDescription

That provisions Container Apps, PostgreSQL and logging and rolls out the first images.
The custom domains are skipped on this first pass, because the DNS records they are
validated against have to point at container apps that do not exist yet. The job summary
prints the CNAME and asuid TXT records for $defaultAppDomain and
$defaultApiDomain; create those records, then deploy again to bind the domains and
their managed certificates.
"@
