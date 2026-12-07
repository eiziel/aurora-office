# Aurora Assinador: lets the Aurora Office PDF app sign with an A3 certificate (USB token or smart card)
# or any certificate installed in Windows. The browser cannot reach a token by itself; this program
# listens on this computer only (http://127.0.0.1:47222), lists the signing certificates of the Windows
# store and signs what the app sends. The token's driver opens its own window for the PIN; the PIN never
# passes through this program or the browser.
#
# Runs on Windows PowerShell 5.1 (built into Windows 10 and 11) and PowerShell 7. Close the window to stop it.

$ErrorActionPreference = 'Stop'
$Port = 47222
$Version = '1.0.0'
# only these pages may ask for a signature; any other site gets 403
$Allowed = @(
  'https://eiziel.github.io',
  'http://localhost:5180', 'http://127.0.0.1:5180',
  'http://localhost:5191', 'http://127.0.0.1:5191',
  'http://localhost:4173', 'http://127.0.0.1:4173'
)

Add-Type -AssemblyName System.Security
try { Add-Type -AssemblyName System.Security.Cryptography.Pkcs } catch { }

function Get-SigningCerts {
  $now = Get-Date
  Get-ChildItem Cert:\CurrentUser\My | Where-Object {
    $_.HasPrivateKey -and $_.NotAfter -gt $now -and $_.NotBefore -lt $now -and (
      -not ($_.Extensions | Where-Object { $_ -is [System.Security.Cryptography.X509Certificates.X509KeyUsageExtension] }) -or
      ($_.Extensions | Where-Object { $_ -is [System.Security.Cryptography.X509Certificates.X509KeyUsageExtension] } |
        ForEach-Object { ($_.KeyUsages -band ([System.Security.Cryptography.X509Certificates.X509KeyUsageFlags]::DigitalSignature -bor [System.Security.Cryptography.X509Certificates.X509KeyUsageFlags]::NonRepudiation)) -ne 0 }))
  }
}

function Send-Json($ctx, [int]$code, $obj) {
  $res = $ctx.Response
  $origin = $ctx.Request.Headers['Origin']
  if ($origin -and $Allowed -contains $origin) {
    $res.Headers['Access-Control-Allow-Origin'] = $origin
    $res.Headers['Vary'] = 'Origin'
  }
  $res.Headers['Access-Control-Allow-Methods'] = 'GET, POST, OPTIONS'
  $res.Headers['Access-Control-Allow-Headers'] = 'Content-Type'
  $res.Headers['Access-Control-Allow-Private-Network'] = 'true'
  $res.StatusCode = $code
  if ($null -ne $obj) {
    $bytes = [System.Text.Encoding]::UTF8.GetBytes(($obj | ConvertTo-Json -Depth 5 -Compress))
    $res.ContentType = 'application/json; charset=utf-8'
    $res.ContentLength64 = $bytes.Length
    $res.OutputStream.Write($bytes, 0, $bytes.Length)
  }
  $res.Close()
}

function Get-CN([string]$dn) {
  if ($dn -match '(?:^|,\s*)CN=("([^"]*)"|[^,]*)') { if ($matches[2]) { return $matches[2] } return $matches[1].Trim() }
  return $dn
}

function Invoke-Sign($thumbprint, [byte[]]$data) {
  $cert = Get-SigningCerts | Where-Object { $_.Thumbprint -eq $thumbprint } | Select-Object -First 1
  if (-not $cert) { throw 'Certificado não encontrado. Confira se o token está conectado.' }
  $content = New-Object System.Security.Cryptography.Pkcs.ContentInfo (, $data)
  $cms = New-Object System.Security.Cryptography.Pkcs.SignedCms ($content, $true)
  $signer = New-Object System.Security.Cryptography.Pkcs.CmsSigner ($cert)
  $signer.DigestAlgorithm = New-Object System.Security.Cryptography.Oid '2.16.840.1.101.3.4.2.1'
  $signer.IncludeOption = [System.Security.Cryptography.X509Certificates.X509IncludeOption]::WholeChain
  [void]$signer.SignedAttributes.Add((New-Object System.Security.Cryptography.Pkcs.Pkcs9SigningTime (Get-Date)))
  # silent = false: the token's driver may show its PIN window
  $cms.ComputeSignature($signer, $false)
  return [Convert]::ToBase64String($cms.Encode())
}

$listener = New-Object System.Net.HttpListener
$listener.Prefixes.Add("http://127.0.0.1:$Port/")
try { $listener.Start() } catch {
  Write-Host "Não foi possível abrir a porta $Port. O Aurora Assinador já está aberto em outra janela?" -ForegroundColor Red
  Read-Host 'Enter para fechar'; exit 1
}
$host.UI.RawUI.WindowTitle = 'Aurora Assinador'
Write-Host ''
Write-Host '  Aurora Assinador está aberto.' -ForegroundColor Green
Write-Host '  Volte ao Aurora Office e assine o PDF com o seu token.'
Write-Host '  Deixe esta janela aberta enquanto assina; feche-a para encerrar.'
Write-Host ''

while ($listener.IsListening) {
  $ctx = $listener.GetContext()
  try {
    $req = $ctx.Request
    $origin = $req.Headers['Origin']
    if ($origin -and -not ($Allowed -contains $origin)) { Send-Json $ctx 403 @{ error = 'Origem não permitida.' }; continue }
    $path = $req.Url.AbsolutePath.TrimEnd('/')
    if ($req.HttpMethod -eq 'OPTIONS') { Send-Json $ctx 204 $null; continue }
    if ($req.HttpMethod -eq 'GET' -and $path -eq '/status') { Send-Json $ctx 200 @{ ok = $true; version = $Version }; continue }
    if ($req.HttpMethod -eq 'GET' -and $path -eq '/certs') {
      $list = @(Get-SigningCerts | ForEach-Object {
        @{ thumbprint = $_.Thumbprint; subject = (Get-CN $_.Subject); issuer = (Get-CN $_.Issuer); notAfter = $_.NotAfter.ToString('o') }
      })
      Send-Json $ctx 200 @{ certs = $list }; continue
    }
    if ($req.HttpMethod -eq 'POST' -and $path -eq '/sign') {
      if (-not $origin) { Send-Json $ctx 403 @{ error = 'Origem não permitida.' }; continue }
      $reader = New-Object System.IO.StreamReader ($req.InputStream, [System.Text.Encoding]::UTF8)
      $body = $reader.ReadToEnd() | ConvertFrom-Json
      $stamp = Get-Date -Format 'HH:mm:ss'
      Write-Host "  [$stamp] Pedido de assinatura de $origin" -ForegroundColor Cyan
      $cms = Invoke-Sign $body.thumbprint ([Convert]::FromBase64String($body.data))
      Write-Host "  [$stamp] Assinado." -ForegroundColor Green
      Send-Json $ctx 200 @{ cms = $cms }; continue
    }
    Send-Json $ctx 404 @{ error = 'Caminho desconhecido.' }
  } catch {
    $msg = $_.Exception.Message
    if ($_.Exception.InnerException) { $msg = $_.Exception.InnerException.Message }
    if ($msg -match 'cancel') { $msg = 'A assinatura foi cancelada no token.' }
    Write-Host "  Erro: $msg" -ForegroundColor Red
    try { Send-Json $ctx 500 @{ error = $msg } } catch { }
  }
}
