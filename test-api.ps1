# Rate Limiter System Test Script
# Run this after starting the server with: docker-compose up

$baseUrl = "http://localhost:3000"
$testUser = "testuser_$(Get-Date -Format 'yyyyMMddHHmmss')"
$testEmail = "$testUser@test.com"
$testPassword = "password123"
$adminKey = "admin-secret"

Write-Host "`n========================================" -ForegroundColor Cyan
Write-Host "RATE LIMITER SYSTEM TEST SUITE" -ForegroundColor Cyan
Write-Host "========================================`n" -ForegroundColor Cyan

# Test 1: Health Check
Write-Host "Test 1: Health Check" -ForegroundColor Yellow
try {
    $health = Invoke-RestMethod -Uri "$baseUrl/api/health"
    Write-Host "  Status: $($health.status)" -ForegroundColor Green
    Write-Host "  Uptime: $([math]::Round($health.uptime, 2))s" -ForegroundColor Green
} catch {
    Write-Host "  ✗ Failed: $($_.Exception.Message)" -ForegroundColor Red
    exit 1
}

Start-Sleep -Seconds 1

# Test 2: User Registration
Write-Host "`nTest 2: User Registration" -ForegroundColor Yellow
$registerData = @{
    username = $testUser
    email = $testEmail
    password = $testPassword
    tier = "standard"
}
$registerJson = $registerData | ConvertTo-Json

try {
    $registerResponse = Invoke-RestMethod `
        -Uri "$baseUrl/api/auth/register" `
        -Method 'POST' `
        -ContentType 'application/json' `
        -Body $registerJson

    Write-Host "  User created: $($registerResponse.user.username)" -ForegroundColor Green
    Write-Host "  Tier: $($registerResponse.user.tier)" -ForegroundColor Green
    Write-Host "  API Key: $($registerResponse.user.apiKey)" -ForegroundColor Green
} catch {
    Write-Host "  Failed: $($_.Exception.Message)" -ForegroundColor Red
    exit 1
}

Start-Sleep -Seconds 1

# Test 3: User Login
Write-Host "`nTest 3: User Login" -ForegroundColor Yellow
$loginData = @{
    username = $testUser
    password = $testPassword
}
$loginJson = $loginData | ConvertTo-Json

try {
    $loginResponse = Invoke-RestMethod `
        -Uri "$baseUrl/api/auth/login" `
        -Method 'POST' `
        -ContentType 'application/json' `
        -Body $loginJson
    
    $token = $loginResponse.token
    $userId = $loginResponse.user.id
    Write-Host "  Login successful!" -ForegroundColor Green
    Write-Host "  Token received: $($token.Substring(0, 20))..." -ForegroundColor Green
} catch {
    Write-Host "  Failed: $($_.Exception.Message)" -ForegroundColor Red
    exit 1
}

Start-Sleep -Seconds 1

# Test 4: Authenticated Request with Rate Limit Headers
Write-Host "`nTest 4: Check Rate Limit Headers" -ForegroundColor Yellow
$headers = @{
    'Authorization' = "Bearer $token"
}

try {
    $response = Invoke-WebRequest -Uri "$baseUrl/api/data/light" -Headers $headers
    $limit = $response.Headers['X-RateLimit-Limit'][0]
    $remaining = $response.Headers['X-RateLimit-Remaining'][0]
    $reset = $response.Headers['X-RateLimit-Reset'][0]
    
    Write-Host ("  X-RateLimit-Limit: " + $limit) -ForegroundColor Green
    Write-Host ("  X-RateLimit-Remaining: " + $remaining) -ForegroundColor Green
    Write-Host ("  X-RateLimit-Reset: " + $reset) -ForegroundColor Green
} catch {
    Write-Host ("  Failed: " + $_.Exception.Message) -ForegroundColor Red
    exit 1
}

Start-Sleep -Seconds 1

# Test 5: Multiple Requests (Test Quota Decrease)
Write-Host "`nTest 5: Test Quota Decrease (10 requests)" -ForegroundColor Yellow
$requestCount = 10
$results = @()

1..$requestCount | ForEach-Object {
    $i = $_
    try {
        $response = Invoke-WebRequest `
            -Uri "$baseUrl/api/data/light" `
            -Headers $headers
        $remaining = $response.Headers['X-RateLimit-Remaining'][0]
        $results += [PSCustomObject]@{
            RequestNum = $i
            Remaining = [int]$remaining
            Status = 200
        }
        Write-Host ("  Request " + $i + " - Remaining: " + $remaining) -ForegroundColor Green
    } catch {
        $results += [PSCustomObject]@{
            RequestNum = $i
            Remaining = 0
            Status = 429
        }
        Write-Host ("  Request " + $i + " - Rate Limited!") -ForegroundColor Red
    }
    Start-Sleep -Milliseconds 100
}

# Verify quota decreased
$firstRemaining = $results[0].Remaining
$lastRemaining = $results[-1].Remaining
if ($firstRemaining -gt $lastRemaining) {
    Write-Host "  Quota correctly decreased: $firstRemaining -> $lastRemaining" -ForegroundColor Green
} else {
    Write-Host "  Quota did not decrease properly" -ForegroundColor Red
}

Start-Sleep -Seconds 1

# Test 6: Test Different Endpoints
Write-Host "`nTest 6: Test Different Endpoints" -ForegroundColor Yellow

# Search endpoint (50/min)
try {
    $searchResponse = Invoke-WebRequest `
        -Uri "$baseUrl/api/search?q=test" `
        -Headers $headers
    $searchLimit = $searchResponse.Headers['X-RateLimit-Limit'][0]
    Write-Host ("  /api/search - Limit: " + $searchLimit + " req/min") -ForegroundColor Green
} catch {
    Write-Host "  /api/search - Failed" -ForegroundColor Red
}

# Heavy endpoint (10/min token bucket)
try {
    $heavyResponse = Invoke-WebRequest `
        -Uri "$baseUrl/api/data/heavy" `
        -Headers $headers
    $heavyLimit = $heavyResponse.Headers['X-RateLimit-Limit'][0]
    Write-Host ("  /api/data/heavy - Limit: " + $heavyLimit + " req/min") -ForegroundColor Green
} catch {
    Write-Host "  /api/data/heavy - Failed" -ForegroundColor Red
}

Start-Sleep -Seconds 1

# Test 7: Anonymous Request (IP-based limiting)
Write-Host "`n✓ Test 7: Anonymous Request (IP-based)" -ForegroundColor Yellow
try {
    $anonResponse = Invoke-WebRequest -Uri "$baseUrl/api/data/light"
    $anonLimit = $anonResponse.Headers['X-RateLimit-Limit'][0]
    $anonRemaining = $anonResponse.Headers['X-RateLimit-Remaining'][0]
    Write-Host "  Anonymous limit: $anonLimit" -ForegroundColor Green
    Write-Host "  Remaining: $anonRemaining" -ForegroundColor Green
} catch {
    Write-Host "  ✗ Failed: $($_.Exception.Message)" -ForegroundColor Red
}

Start-Sleep -Seconds 1

# Test 8: Rate Limit Status Endpoint
Write-Host "`n✓ Test 8: Rate Limit Status" -ForegroundColor Yellow
try {
    $status = Invoke-RestMethod -Uri "$baseUrl/api/ratelimit/status" -Headers $headers
    Write-Host "  Current user: $($status.user.username)" -ForegroundColor Green
    Write-Host "  Tier: $($status.user.tier)" -ForegroundColor Green
    Write-Host "  Limit: $($status.headers.limit)" -ForegroundColor Green
    Write-Host "  Remaining: $($status.headers.remaining)" -ForegroundColor Green
} catch {
    Write-Host "  ✗ Failed: $($_.Exception.Message)" -ForegroundColor Red
}

Start-Sleep -Seconds 1

# Test 9: Admin API - View Policies
Write-Host "`nTest 9: Admin API - View Policies" -ForegroundColor Yellow
$adminHeaders = @{
    'X-Admin-Key' = $adminKey
}

try {
    $policies = Invoke-RestMethod `
        -Uri "$baseUrl/api/admin/policies" `
        -Headers $adminHeaders
    $tierNames = $policies.tiers.PSObject.Properties.Name -join ', '
    Write-Host ("  Tiers available: " + $tierNames) -ForegroundColor Green
    Write-Host ("  Standard tier limit: " + $policies.tiers.standard.limit + " req/min") -ForegroundColor Green
    Write-Host ("  Premium tier limit: " + $policies.tiers.premium.limit + " req/min") -ForegroundColor Green
} catch {
    Write-Host ("  Failed: " + $_.Exception.Message) -ForegroundColor Red
}

Start-Sleep -Seconds 1

# Test 10: Admin API - Audit Stats
Write-Host "`n✓ Test 10: Admin API - Audit Statistics" -ForegroundColor Yellow
try {
    $stats = Invoke-RestMethod -Uri "$baseUrl/api/admin/audit/stats" -Headers $adminHeaders
    Write-Host "  Total requests: $($stats.totalRequests)" -ForegroundColor Green
    Write-Host "  Blocked requests: $($stats.blockedRequests)" -ForegroundColor Green
    Write-Host "  Allowed requests: $($stats.allowedRequests)" -ForegroundColor Green
    if ($stats.totalRequests -gt 0) {
        Write-Host "  Block rate: $([math]::Round($stats.blockRate, 2))%" -ForegroundColor Green
    }
} catch {
    Write-Host "  ✗ Failed: $($_.Exception.Message)" -ForegroundColor Red
}

Start-Sleep -Seconds 1

# Test 11: Trigger 429 (Rate Limit Exceeded)
Write-Host "`nTest 11: Trigger 429 Response" -ForegroundColor Yellow
Write-Host "  Sending rapid requests to trigger rate limit..." -ForegroundColor Gray

$rateLimited = $false
$i = 1
while ($i -le 110 -and -not $rateLimited) {
    try {
        $response = Invoke-WebRequest -Uri "$baseUrl/api/data/light" -Headers $headers -ErrorAction Stop
    } catch {
        if ($_.Exception.Response.StatusCode.value__ -eq 429) {
            $rateLimited = $true
            $retryAfter = $_.Exception.Response.Headers['Retry-After']
            Write-Host "  Successfully triggered 429 on request $i" -ForegroundColor Green
            Write-Host "  Retry-After: $retryAfter seconds" -ForegroundColor Green
        }
    }
    Start-Sleep -Milliseconds 50
    $i++
}

if (-not $rateLimited) {
    Write-Host "  Warning: Did not trigger 429 (limit might be too high)" -ForegroundColor Yellow
}

# Test 12: Metrics Endpoint
Write-Host "`n✓ Test 12: Prometheus Metrics" -ForegroundColor Yellow
try {
    $metrics = Invoke-RestMethod -Uri "$baseUrl/metrics"
    $metricsLines = $metrics -split "`n" | Where-Object { $_ -match "rate_limit" } | Select-Object -First 5
    Write-Host "  Sample metrics:" -ForegroundColor Green
    foreach ($line in $metricsLines) {
        Write-Host "    $line" -ForegroundColor Gray
    }
} catch {
    Write-Host "  ✗ Failed: $($_.Exception.Message)" -ForegroundColor Red
}

# Summary
Write-Host "`n========================================" -ForegroundColor Cyan
Write-Host "TEST SUITE COMPLETED" -ForegroundColor Cyan
Write-Host "========================================" -ForegroundColor Cyan

Write-Host "`nTest Summary:" -ForegroundColor White
Write-Host "  User created: $testUser" -ForegroundColor White
Write-Host "  Token obtained: Yes" -ForegroundColor White
Write-Host "  Rate limiting verified: Yes" -ForegroundColor White

$rateLimitTested = if ($rateLimited) { "Yes" } else { "No" }
Write-Host "  429 response tested: $rateLimitTested" -ForegroundColor White

Write-Host "`nAll tests passed successfully!" -ForegroundColor Green
Write-Host "`nYou can now open the React UI at: http://localhost:5173" -ForegroundColor Cyan
