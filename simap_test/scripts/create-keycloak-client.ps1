# Creates (or updates) public Keycloak client "simap-test" for local demo.
# Supports BOTH apps:
#   - D:\demo\simap_test              -> http://localhost:3010
#   - D:\demo\dasso_test\simap_test   -> http://localhost:3011
# Requires Keycloak at http://localhost:8080 with admin/admin.

$ErrorActionPreference = 'Stop'
$kcUrl = if ($env:KEYCLOAK_URL) { $env:KEYCLOAK_URL.TrimEnd('/') } else { 'http://localhost:8080' }
$realm = 'dasso'
$clientId = 'simap-test'
$redirectUris = @(
	'http://localhost:3010/*',
	'http://localhost:3011/*'
)

Write-Host "Getting admin token from $kcUrl ..."
$tokenRes = Invoke-RestMethod -Method Post -Uri "$kcUrl/realms/master/protocol/openid-connect/token" -ContentType 'application/x-www-form-urlencoded' -Body @{
	client_id = 'admin-cli'
	username = 'admin'
	password = 'admin'
	grant_type = 'password'
}
$headers = @{ Authorization = "Bearer $($tokenRes.access_token)" }

$existing = Invoke-RestMethod -Method Get -Uri "$kcUrl/admin/realms/$realm/clients?clientId=$clientId" -Headers $headers
$payload = @{
	clientId = $clientId
	name = 'Simap Test'
	enabled = $true
	publicClient = $true
	protocol = 'openid-connect'
	standardFlowEnabled = $true
	implicitFlowEnabled = $false
	directAccessGrantsEnabled = $false
	rootUrl = 'http://localhost:3010'
	baseUrl = '/'
	redirectUris = $redirectUris
	webOrigins = @('+')
	attributes = @{
		'pkce.code.challenge.method' = 'S256'
		'post.logout.redirect.uris' = '+'
	}
} | ConvertTo-Json -Depth 6

if ($existing -and $existing.Count -gt 0) {
	$id = $existing[0].id
	Write-Host "Updating existing client $clientId ($id) ..."
	Invoke-RestMethod -Method Put -Uri "$kcUrl/admin/realms/$realm/clients/$id" -Headers $headers -ContentType 'application/json' -Body $payload | Out-Null
	Write-Host "Updated. Redirect URIs: $($redirectUris -join ', ')"
} else {
	Write-Host "Creating client $clientId ..."
	Invoke-RestMethod -Method Post -Uri "$kcUrl/admin/realms/$realm/clients" -Headers $headers -ContentType 'application/json' -Body $payload | Out-Null
	Write-Host "Created. Redirect URIs: $($redirectUris -join ', ')"
}
