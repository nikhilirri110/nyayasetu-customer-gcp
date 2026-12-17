$ErrorActionPreference = 'Stop'

$scriptPath = Join-Path $PSScriptRoot 'bootstrap-type3.ps1'
$tokens = $null
$parseErrors = $null
[System.Management.Automation.Language.Parser]::ParseFile($scriptPath, [ref]$tokens, [ref]$parseErrors) | Out-Null
if ($parseErrors.Count -gt 0) {
    throw "PowerShell parse failed: $($parseErrors[0].Message)"
}

$source = Get-Content -LiteralPath $scriptPath -Raw
$runnerStartIndex = $source.IndexOf('$runnerScript =', [StringComparison]::Ordinal)
$runnerProgressIndex = if ($runnerStartIndex -ge 0) {
    $source.IndexOf('$ProgressPreference =', $runnerStartIndex, [StringComparison]::Ordinal)
}
else {
    -1
}
$runnerInvocationIndex = if ($runnerStartIndex -ge 0) {
    $source.IndexOf('& $env:NYAYASETU_GCLOUD_WRAPPER', $runnerStartIndex, [StringComparison]::Ordinal)
}
else {
    -1
}
$assertions = @(
    @{
        Name = 'no custom-role update command'
        Condition = $source -notmatch "(?s)'iam'\s*,\s*'roles'\s*,\s*'update'"
    }
    @{
        Name = 'actAs is conditionally scoped to generated VM service accounts'
        Condition = $source -match "'iam\.serviceAccounts\.actAs'" -and
            $source -match "serviceAccounts/ns-" -and
            $source -match 'endsWith\(''-vm@'
    }
    @{
        Name = 'IAM conditions avoid unsupported regular expressions'
        Condition = $source -notmatch '\.matches\('
    }
    @{
        Name = 'secret lifecycle condition excludes the source secret'
        Condition = $source -match 'secretmanager\.secrets\.delete' -and
            $source -match 'resource\.name != ''\$sourceSecretResource'''
    }
    @{
        Name = 'compute mutations have a resource condition'
        Condition = $source -match 'Condition = \$computeCondition' -and
            $source -notmatch "(?m)^\s*'compute\.networks\.updatePolicy'\s*$"
    }
    @{
        Name = 'state listing is granted at the bucket while objects are prefix-limited'
        Condition = $source -match "'storage\.objects\.list'" -and
            $source -match "resource\.type == 'storage\.googleapis\.com/Bucket'" -and
            $source -match '/objects/nyayasetu/type3/'
    }
    @{
        Name = 'no Terraform apply or VM-create command'
        Condition = $source -notmatch '(?im)^\s*terraform\s+apply\b' -and
            $source -notmatch "(?s)'compute'\s*,\s*'instances'\s*,\s*'create'"
    }
    @{
        Name = 'source secret payload is never added'
        Condition = $source -notmatch "(?s)'secrets'\s*,\s*'versions'\s*,\s*'add'"
    }
    @{
        Name = 'existing IAM policies are not replaced or stripped'
        Condition = $source -notmatch "(?s)'set-iam-policy'" -and
            $source -notmatch "(?s)'remove-iam-policy-binding'"
    }
    @{
        Name = 'dry run exits before gcloud discovery or preflight'
        Condition = $source.IndexOf('if ($DryRun)', [StringComparison]::Ordinal) -lt
            $source.IndexOf('$gcloudCommand = Get-Command', [StringComparison]::Ordinal)
    }
    @{
        Name = 'confirmation and read-only preflight precede bootstrap execution'
        Condition = $source.IndexOf('Read-only preflight passed', [StringComparison]::Ordinal) -lt
            $source.IndexOf('Apply-Bootstrap -Plan $plan', [StringComparison]::Ordinal) -and
            $source.IndexOf('Read-Host', [StringComparison]::Ordinal) -lt
            $source.IndexOf('Apply-Bootstrap -Plan $plan', [StringComparison]::Ordinal)
    }
    @{
        Name = 'only structured NOT_FOUND errors are accepted as missing resources'
        Condition = $source -match 'Test-GcloudNotFoundError -ErrorText \$text' -and
            $source -notmatch '\(NOT_FOUND\|not found\|does not exist\|404\)'
    }
    @{
        Name = 'worker account lookup accepts NOT_FOUND only through its exact dedicated lookup'
        Condition = $source -match 'function Get-WorkerServiceAccount' -and
            $source -match '(?m)^\s*\$serviceAccount\s*=\s*Get-WorkerServiceAccount\s*$' -and
            $source -match 'Test-GoogleApiNotFoundResponse -ErrorOutput \$result\.Output'
    }
    @{
        Name = 'PowerShell and batch wrappers launch through a PowerShell host'
        Condition = $source -match 'function Resolve-GcloudCommandPath' -and
            $source -match 'function Get-PowerShellHostPath' -and
            $source -match '\^\\\.ps1\$\|\^\\\.cmd\$\|\^\\\.bat\$' -and
            $source -match '\$startInfo\.FileName = Get-PowerShellHostPath'
    }
    @{
        Name = 'PowerShell wrapper progress is suppressed before invocation and streams stay separate'
        Condition = $runnerStartIndex -ge 0 -and
            $runnerProgressIndex -gt $runnerStartIndex -and
            $runnerProgressIndex -lt $runnerInvocationIndex -and
            $source -match 'StandardOutput = \$standardOutput' -and
            $source -match 'StandardError = \$standardError'
    }
    @{
        Name = 'active project validation trims stdout and compares the exact ID'
        Condition = $source -match 'function Get-ActiveGcloudProject' -and
            $source -match '\$activeProject = \$activeProject\.Trim\(\)' -and
            $source -match 'return \[string\]\$result\.StandardOutput'
    }
    @{
        Name = 'preflight reports a missing worker service account and checks enabled APIs'
        Condition = $source -match 'NOT CREATED \(will be created during bootstrap\)' -and
            $source -match "'services'\s*,\s*'list'\s*,\s*'--enabled'"
    }
    @{
        Name = 'bucket ownership uses the raw bucket resource and the project-scoped listing'
        Condition = $source -match 'function Assert-StateBucket' -and
            $source -match "'--raw',\s*'--format=json'" -and
            $source -notmatch '\$bucket\.projectNumber' -and
            $source -match "'storage',\s*'buckets',\s*'list'"
    }
)

foreach ($assertion in $assertions) {
    if (-not $assertion.Condition) {
        throw "Safety validation failed: $($assertion.Name)"
    }
}

. $scriptPath -ValidateOnly

$notFoundError = 'ERROR: (gcloud.iam.service-accounts.describe) NOT_FOUND: Unknown resource.'
if (-not (Test-GcloudNotFoundError -ErrorText $notFoundError)) {
    throw 'A structured NOT_FOUND response was not recognized.'
}
if (-not (Test-GoogleApiNotFoundResponse -ErrorOutput $notFoundError)) {
    throw 'The worker-account lookup did not recognize an explicit Google API NOT_FOUND response.'
}
if (Test-GoogleApiNotFoundResponse -ErrorOutput "PERMISSION_DENIED: Permission denied (or the resource may not exist). NOT_FOUND: detail") {
    throw 'A permission-denied response was incorrectly treated as NOT_FOUND.'
}
if (Test-GoogleApiNotFoundResponse -ErrorOutput 'UNAUTHENTICATED: credentials expired') {
    throw 'An authentication failure was incorrectly treated as NOT_FOUND.'
}
if (Test-GoogleApiNotFoundResponse -ErrorOutput 'HTTPError 404: Not Found') {
    throw 'A generic HTTP 404 was incorrectly treated as an explicit Google API NOT_FOUND response.'
}
if (Test-GcloudNotFoundError -ErrorText 'INVALID_ARGUMENT: malformed request') {
    throw 'A non-NOT_FOUND error was incorrectly treated as NOT_FOUND.'
}
if (-not (Test-GcloudNotFoundError -ErrorText 'ERROR: gs://offline-state-bucket not found: 404.')) {
    throw 'The gcloud storage NOT_FOUND: 404 response was not recognized for an expected missing resource.'
}
if (Test-GoogleApiNotFoundResponse -ErrorOutput 'ERROR: gs://offline-state-bucket not found: 404.') {
    throw 'A generic storage 404 was incorrectly treated as the worker service account NOT_FOUND response.'
}

$global:bootstrapTestGcloudCalls = New-Object 'System.Collections.Generic.List[string]'
$global:bootstrapTestWorkerError = 'not-found'
$global:bootstrapTestBucketMode = 'missing'
$global:bootstrapTestEnabledApi = $requiredApis[0]
$global:bootstrapTestIamMode = 'grant-all'
function global:gcloud {
    $commandArguments = @($args | ForEach-Object { [string]$_ })
    $commandText = $commandArguments -join ' '
    [void]$global:bootstrapTestGcloudCalls.Add($commandText)
    $global:LASTEXITCODE = 0

    if ($commandText -like 'auth print-access-token*') {
        return 'offline-test-token'
    }
    if ($commandText -like 'config get-value project*') {
        return 'main-i59jif'
    }
    if ($commandText -like 'projects describe main-i59jif*') {
        return '{"projectNumber":"123456789"}'
    }
    if ($commandText -like 'projects get-iam-policy main-i59jif*') {
        return '{"bindings":[]}'
    }
    if ($commandText -like 'services list --enabled*') {
        return $global:bootstrapTestEnabledApi
    }
    if ($commandText -like 'iam service-accounts describe*') {
        $global:LASTEXITCODE = 1
        if ($global:bootstrapTestWorkerError -eq 'permission-denied') {
            return "ERROR: (gcloud.iam.service-accounts.describe) PERMISSION_DENIED: Permission denied (or the resource may not exist)."
        }
        return 'ERROR: (gcloud.iam.service-accounts.describe) NOT_FOUND: Unknown resource.'
    }
    if ($commandText -like 'storage buckets describe*') {
        if ($global:bootstrapTestBucketMode -eq 'missing') {
            $global:LASTEXITCODE = 1
            return 'ERROR: (gcloud.storage.buckets.describe) gs://offline-state-bucket not found: 404.'
        }
        $global:LASTEXITCODE = 0
        if ($commandText -match '--raw') {
            $owner = if ($global:bootstrapTestBucketMode -eq 'foreign') { '999999999' } else { '123456789' }
            return "{`"id`":`"$bucketName`",`"name`":`"$bucketName`",`"location`":`"ASIA-SOUTH1`",`"projectNumber`":`"$owner`"}"
        }
        return "{`"name`":`"$bucketName`",`"location`":`"ASIA-SOUTH1`"}"
    }
    if ($commandText -like 'storage buckets list*') {
        return $bucketName
    }
    if ($commandText -like 'storage buckets get-iam-policy*') {
        return '{"bindings":[]}'
    }
    if ($commandText -like 'storage ls*') {
        return "gs://$bucketName/:"
    }
    if ($commandText -like 'secrets describe*' -or $commandText -like 'iam roles describe*') {
        $global:LASTEXITCODE = 1
        return 'ERROR: NOT_FOUND: Unknown resource.'
    }

    throw "Unexpected offline gcloud command: $commandText"
}
function global:Invoke-RestMethod {
    param(
        [string]$Method,
        [string]$Uri,
        [hashtable]$Headers,
        [string]$ContentType,
        [string]$Body
    )

    if ($global:bootstrapTestIamMode -eq 'disabled-api') {
        throw 'SERVICE_DISABLED: cloudresourcemanager.googleapis.com is disabled for this project.'
    }
    if ($global:bootstrapTestIamMode -eq 'missing-resource') {
        throw 'NOT_FOUND: projects/main-i59jif/resources/missing'
    }
    if ($global:bootstrapTestIamMode -eq 'missing-permission') {
        return [pscustomobject]@{ permissions = @('resourcemanager.projects.get') }
    }

    $requested = @()
    if (-not [string]::IsNullOrWhiteSpace($Body)) {
        $requested = @((ConvertFrom-Json -InputObject $Body).permissions)
    }
    else {
        $requested = @([regex]::Matches($Uri, 'permissions=([^&]+)') | ForEach-Object {
                [uri]::UnescapeDataString($_.Groups[1].Value)
            })
    }
    return [pscustomobject]@{ permissions = $requested }
}

$script:gcloudPath = 'gcloud'
$preflightPlanRecords = @(& { Get-ReadOnlyPlan } 6>&1)
$missingWorkerPlan = $preflightPlanRecords | Where-Object { $_ -is [hashtable] } | Select-Object -First 1
$preflightDiagnosticText = @($preflightPlanRecords | ForEach-Object {
        if ($_.PSObject.Properties['MessageData']) { [string]$_.MessageData } else { '' }
    }) -join [Environment]::NewLine
if ($null -eq $missingWorkerPlan) {
    throw 'The offline read-only preflight did not return its plan.'
}
if ($null -ne $missingWorkerPlan.ServiceAccount) {
    throw 'The offline preflight did not preserve the missing worker-account state.'
}
if ((Get-WorkerServiceAccountStatus -WorkerServiceAccount $missingWorkerPlan.ServiceAccount -PreflightComplete) -cne
    'NOT CREATED (will be created during bootstrap)') {
    throw 'The missing worker service account did not produce the required preflight status.'
}
$requiredChecks = @(
    'services list --enabled'
    'storage buckets describe'
    'secrets describe'
    'iam roles describe'
)
foreach ($check in $requiredChecks) {
    if (-not ($global:bootstrapTestGcloudCalls | Where-Object { $_ -like "$check*" })) {
        throw "The preflight stopped before checking '$check' after the missing service account."
    }
}
if ($missingWorkerPlan.EnabledApis -notcontains $global:bootstrapTestEnabledApi -or
    $missingWorkerPlan.EnabledApis.Count -ne 1) {
    throw 'The offline preflight did not retain the enabled required API results.'
}
if ($preflightDiagnosticText -notmatch '\[PASS\] Required API compute\.googleapis\.com' -or
    $preflightDiagnosticText -notmatch '\[FAIL\] Required API secretmanager\.googleapis\.com' -or
    $preflightDiagnosticText -notmatch 'Not enabled; bootstrap will enable it only after confirmation' -or
    $preflightDiagnosticText -notmatch '\[FAIL\] State bucket resource' -or
    $preflightDiagnosticText -notmatch 'not found: 404') {
    throw 'Offline preflight diagnostics did not show per-API and resource PASS/FAIL status with actual responses.'
}
$mutatingCalls = @($global:bootstrapTestGcloudCalls | Where-Object {
        $_ -match '^(services enable|iam roles create|projects add-iam-policy-binding|storage buckets create|secrets create|iam service-accounts create)'
    })
if ($mutatingCalls.Count -gt 0) {
    throw "The offline preflight unexpectedly issued a mutating command: $($mutatingCalls[0])"
}

$global:bootstrapTestWorkerError = 'permission-denied'
$permissionDeniedRejected = $false
try {
    $null = Get-WorkerServiceAccount
}
catch {
    $permissionDeniedRejected = $_.Exception.Message -match 'PERMISSION_DENIED'
}
if (-not $permissionDeniedRejected) {
    throw 'A permission-denied service-account lookup was not surfaced as an error.'
}

function Invoke-CapturedOfflineCheck {
    param([Parameter(Mandatory = $true)][scriptblock]$Action)

    $state = [pscustomobject]@{ Failure = '' }
    $wrappedAction = {
        try {
            & $Action
        }
        catch {
            $state.Failure = $_.Exception.Message
        }
    }
    $records = @(& $wrappedAction 6>&1)
    $messages = @($records | ForEach-Object {
            if ($_.PSObject.Properties['MessageData']) { [string]$_.MessageData } else { "$_" }
        })
    return [pscustomobject]@{
        DiagnosticText = $messages -join [Environment]::NewLine
        Failure = $state.Failure
    }
}

$global:bootstrapTestWorkerError = 'not-found'
$global:bootstrapTestBucketMode = 'owned'
$ownedBucketRecords = @(& { Get-ReadOnlyPlan } 6>&1)
$ownedBucketPlan = $ownedBucketRecords | Where-Object { $_ -is [hashtable] } | Select-Object -First 1
$ownedBucketText = @($ownedBucketRecords | ForEach-Object {
        if ($_.PSObject.Properties['MessageData']) { [string]$_.MessageData } else { '' }
    }) -join [Environment]::NewLine
if ($null -eq $ownedBucketPlan) {
    throw 'The offline preflight did not return a plan for a bucket that exists and is owned by the project.'
}
if ($ownedBucketText -notmatch '\[PASS\] State bucket ownership' -or
    $ownedBucketText -notmatch '\[PASS\] State bucket resource') {
    throw 'A project-owned state bucket did not pass the raw-resource ownership and project-listing checks.'
}
if (-not ($global:bootstrapTestGcloudCalls | Where-Object { $_ -like 'storage buckets list*' })) {
    throw 'The state bucket ownership check did not use the project-scoped bucket listing.'
}

$global:bootstrapTestBucketMode = 'foreign'
$foreignBucket = Invoke-CapturedOfflineCheck -Action { Get-ReadOnlyPlan }
if ($foreignBucket.Failure -notmatch 'is owned by project number') {
    throw 'A bucket owned by another project number was not rejected.'
}
if ($foreignBucket.DiagnosticText -notmatch '\[FAIL\] State bucket ownership' -or
    $foreignBucket.DiagnosticText -notmatch '999999999') {
    throw 'The foreign-owner rejection did not report the FAIL status with the actual project number.'
}
$global:bootstrapTestBucketMode = 'missing'

$global:bootstrapTestIamMode = 'missing-permission'
$missingPermissionDiagnostic = Invoke-CapturedOfflineCheck -Action {
    Invoke-TestIamPermissions -Uri 'https://cloudresourcemanager.googleapis.com/testIamPermissions' `
        -Permissions @('resourcemanager.projects.get', 'resourcemanager.projects.setIamPolicy') `
        -ResourceLabel 'offline project' -CheckName 'Offline project permission check' `
        -ApiName 'cloudresourcemanager.googleapis.com' -Body '{"permissions":[]}'
}
if ($missingPermissionDiagnostic.DiagnosticText -notmatch '\[FAIL\] Offline project permission check permission' -or
    $missingPermissionDiagnostic.DiagnosticText -notmatch 'resourcemanager.projects.setIamPolicy' -or
    $missingPermissionDiagnostic.DiagnosticText -notmatch 'Not returned in granted permissions' -or
    $missingPermissionDiagnostic.Failure -notmatch 'Missing permissions') {
    throw "Missing-permission diagnostics did not include the exact permission, response, and FAIL status. Diagnostic='$($missingPermissionDiagnostic.DiagnosticText)' Failure='$($missingPermissionDiagnostic.Failure)'"
}

$global:bootstrapTestIamMode = 'disabled-api'
$disabledApiDiagnostic = Invoke-CapturedOfflineCheck -Action {
    Invoke-TestIamPermissions -Uri 'https://cloudresourcemanager.googleapis.com/testIamPermissions' `
        -Permissions @('resourcemanager.projects.get') -ResourceLabel 'offline project' `
        -CheckName 'Offline disabled API check' -ApiName 'cloudresourcemanager.googleapis.com' `
        -Body '{"permissions":[]}'
}
if ($disabledApiDiagnostic.DiagnosticText -notmatch '\[FAIL\] Offline disabled API check endpoint' -or
    $disabledApiDiagnostic.DiagnosticText -notmatch 'DISABLED_API' -or
    $disabledApiDiagnostic.DiagnosticText -notmatch 'SERVICE_DISABLED' -or
    $disabledApiDiagnostic.Failure -notmatch 'DISABLED_API') {
    throw 'Disabled-API diagnostics did not preserve the underlying response and failure category.'
}

$global:bootstrapTestIamMode = 'missing-resource'
$missingResourceDiagnostic = Invoke-CapturedOfflineCheck -Action {
    Invoke-TestIamPermissions -Uri 'https://cloudresourcemanager.googleapis.com/testIamPermissions' `
        -Permissions @('resourcemanager.projects.get') -ResourceLabel 'offline project' `
        -CheckName 'Offline missing resource check' -ApiName 'cloudresourcemanager.googleapis.com' `
        -Body '{"permissions":[]}'
}
if ($missingResourceDiagnostic.DiagnosticText -notmatch '\[FAIL\] Offline missing resource check endpoint' -or
    $missingResourceDiagnostic.DiagnosticText -notmatch 'MISSING_RESOURCE' -or
    $missingResourceDiagnostic.DiagnosticText -notmatch 'NOT_FOUND' -or
    $missingResourceDiagnostic.Failure -notmatch 'MISSING_RESOURCE') {
    throw 'Missing-resource diagnostics did not preserve the underlying response and failure category.'
}
$global:bootstrapTestIamMode = 'grant-all'

$savedGcloudPath = $script:gcloudPath
$powerShellFixture = Join-Path ([System.IO.Path]::GetTempPath()) ([guid]::NewGuid().ToString() + '.ps1')
$powerShellStreamsCaptured = $false
$powerShellFailureCaptured = $false
try {
    Set-Content -LiteralPath $powerShellFixture -Value @(
        'if ($args[0] -eq "config" -and $env:BOOTSTRAP_TEST_PROJECT_OUTPUT -eq "contaminated") {'
        '    Write-Output "main-i59jif #< CLIXML ... Preparing modules for first use."'
        '    exit 0'
        '}'
        'if ($args[0] -eq "config") {'
        '    Write-Progress -Activity "Preparing modules for first use" -Status "Loading"'
        '    Write-Output "main-i59jif"'
        '    [Console]::Error.WriteLine("#< CLIXML ... Preparing modules for first use.")'
        '    exit 0'
        '}'
        'if ($args[0] -eq "failure") {'
        '    [Console]::Error.WriteLine("gcloud genuine failure")'
        '    exit 17'
        '}'
        'Write-Output ("offline-args=" + ($args -join "|"))'
        '[Console]::Error.WriteLine("offline-wrapper-stderr")'
        'exit 23'
    ) -Encoding Ascii
    $resolvedPowerShellCommand = Get-Command -Name $powerShellFixture -ErrorAction Stop
    $script:gcloudPath = Resolve-GcloudCommandPath -Command $resolvedPowerShellCommand
    if ($script:gcloudPath -cne $powerShellFixture) {
        throw 'The PowerShell gcloud wrapper path was not resolved to its script file.'
    }
    $projectCapture = Invoke-GcloudCapture -Arguments @('config', 'get-value', 'project', '--quiet')
    if ($projectCapture.ExitCode -ne 0 -or
        $projectCapture.StandardOutput -cne 'main-i59jif' -or
        $projectCapture.StandardError -notmatch '#< CLIXML' -or
        $projectCapture.StandardOutput -match 'CLIXML|Preparing modules') {
        throw 'PowerShell progress or stderr contaminated the captured active-project stdout.'
    }
    if ((Get-ActiveGcloudProject) -cne 'main-i59jif') {
        throw 'The active project check did not compare the trimmed project ID.'
    }
    $contaminatedProjectRejected = $false
    $savedProjectOutput = $env:BOOTSTRAP_TEST_PROJECT_OUTPUT
    try {
        $env:BOOTSTRAP_TEST_PROJECT_OUTPUT = 'contaminated'
        $contaminatedProjectDiagnostic = Invoke-CapturedOfflineCheck -Action {
            Get-ActiveGcloudProject
        }
    }
    finally {
        if ($null -eq $savedProjectOutput) {
            Remove-Item Env:\BOOTSTRAP_TEST_PROJECT_OUTPUT -ErrorAction SilentlyContinue
        }
        else {
            $env:BOOTSTRAP_TEST_PROJECT_OUTPUT = $savedProjectOutput
        }
    }
    $contaminatedProjectRejected = $contaminatedProjectDiagnostic.Failure -match 'main-i59jif #< CLIXML' -and
        $contaminatedProjectDiagnostic.DiagnosticText -match '\[FAIL\] Active gcloud project'
    if (-not $contaminatedProjectRejected) {
        throw 'The active project check broadly stripped unexpected stdout diagnostics.'
    }
    $genuineErrorRejected = $false
    try {
        $null = Invoke-Gcloud -Arguments @('failure')
    }
    catch {
        $genuineErrorRejected = $_.Exception.Message -match 'exit code 17' -and
            $_.Exception.Message -match 'gcloud genuine failure'
    }
    if (-not $genuineErrorRejected) {
        throw 'A genuine gcloud stderr error with a non-zero exit code was ignored.'
    }
    $capture = Invoke-GcloudCapture -Arguments @('offline-test', '--value=has spaces', '--condition=expression=a && b')
    $powerShellStreamsCaptured = $capture.ExitCode -eq 23 -and
        $capture.StandardOutput -match 'value=has spaces' -and
        $capture.StandardOutput -match 'expression=a && b' -and
        $capture.StandardError -match 'offline-wrapper-stderr'
    try {
        $null = Invoke-Gcloud -Arguments @('offline-test', '--value=has spaces', '--condition=expression=a && b')
    }
    catch {
        $powerShellFailureCaptured = $_.Exception.Message -match 'exit code 23' -and
            $_.Exception.Message -match 'offline-wrapper-stderr' -and
            $_.Exception.Message -match 'value=has spaces' -and
            $_.Exception.Message -match 'expression=a && b'
    }
}
finally {
    $script:gcloudPath = $savedGcloudPath
    if (Test-Path -LiteralPath $powerShellFixture) {
        Remove-Item -LiteralPath $powerShellFixture -Force
    }
}
if (-not $powerShellStreamsCaptured -or -not $powerShellFailureCaptured) {
    throw 'PowerShell-wrapper stdout, stderr, arguments, or exit code were not captured reliably.'
}

$nativeFixture = Join-Path ([System.IO.Path]::GetTempPath()) ([guid]::NewGuid().ToString() + '.cmd')
$savedGcloudPath = $script:gcloudPath
$nativePreference = Get-Variable -Name PSNativeCommandUseErrorActionPreference -ErrorAction SilentlyContinue
if ($null -ne $nativePreference) {
    $savedNativePreference = $PSNativeCommandUseErrorActionPreference
    $PSNativeCommandUseErrorActionPreference = $true
}
$nativeFailureCaptured = $false
try {
    Set-Content -LiteralPath $nativeFixture -Value @(
        '@echo off'
        'echo offline-args=%*'
        'echo offline-native-stderr 1>&2'
        'exit /b 23'
    ) -Encoding Ascii
    $resolvedBatchCommand = Get-Command -Name $nativeFixture -ErrorAction Stop
    $script:gcloudPath = Resolve-GcloudCommandPath -Command $resolvedBatchCommand
    if ($script:gcloudPath -cne $nativeFixture) {
        throw 'The batch gcloud launcher path was not resolved to its application file.'
    }
    try {
        $null = Invoke-Gcloud -Arguments @('offline-test', '--condition=expression=a && b')
    }
    catch {
        $nativeFailureCaptured = $_.Exception.Message -match 'exit code 23' -and
            $_.Exception.Message -match 'offline-native-stderr' -and
            $_.Exception.Message -match 'expression=a && b'
    }
}
finally {
    $script:gcloudPath = $savedGcloudPath
    if ($null -ne $nativePreference) {
        $PSNativeCommandUseErrorActionPreference = $savedNativePreference
    }
    if (Test-Path -LiteralPath $nativeFixture) {
        Remove-Item -LiteralPath $nativeFixture -Force
    }
}
if (-not $nativeFailureCaptured) {
    throw 'Native gcloud stderr or its non-zero exit code was not captured reliably.'
}

$roleDefinition = @{
    Id = 'testRole'
    Title = 'Test role'
    Description = 'Test description'
    Permissions = @('example.permission.one', 'example.permission.two')
}
$matchingRole = [pscustomobject]@{
    title = $roleDefinition.Title
    description = $roleDefinition.Description
    stage = 'GA'
    includedPermissions = @($roleDefinition.Permissions)
}
Assert-CustomRole -Role $matchingRole -Definition $roleDefinition

$driftRejected = $false
try {
    $driftedRole = [pscustomobject]@{
        title = $roleDefinition.Title
        description = $roleDefinition.Description
        stage = 'GA'
        includedPermissions = @($roleDefinition.Permissions) + @('example.permission.extra')
    }
    Assert-CustomRole -Role $driftedRole -Definition $roleDefinition
}
catch {
    $driftRejected = $true
}
if (-not $driftRejected) {
    throw 'Custom-role permission drift was not rejected.'
}

$expectedBinding = @{
    Role = $secretRoleName
    Condition = $secretCondition
}
$matchingPolicy = @{
    bindings = @(@{
        role = $secretRoleName
        members = @($workerMember)
        condition = @{ expression = $secretCondition }
    })
}
$missingBindings = Test-ManagedBindings -Policy $matchingPolicy -ExpectedBindings @($expectedBinding) -Scope 'test project'
if ($missingBindings.Count -ne 0) {
    throw 'An exact existing conditional binding was not recognized.'
}

$broadBindingRejected = $false
try {
    $broadPolicy = @{
        bindings = @(@{
            role = $secretRoleName
            members = @($workerMember)
        })
    }
    Test-ManagedBindings -Policy $broadPolicy -ExpectedBindings @($expectedBinding) -Scope 'test project'
}
catch {
    $broadBindingRejected = $true
}
if (-not $broadBindingRejected) {
    throw 'An unconditional pre-existing worker binding was not rejected.'
}

& $scriptPath -DryRun

Write-Output "Passed $($assertions.Count + 25) bootstrap safety checks."
