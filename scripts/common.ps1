# Shared helpers for start.ps1 and stop.ps1.
# Works with Windows PowerShell 5.1 (built into Windows) and PowerShell 7. Kept ASCII-only on purpose: Windows
# PowerShell 5.1 reads scripts without a byte-order mark in the system code page.

$script:Root = Split-Path -Parent $PSScriptRoot
$script:EnvFile = Join-Path $script:Root 'backend\.env'

# A plain setting from backend\.env (never used for secrets). Returns $Default when it is missing or empty.
function Get-EnvSetting([string]$Key, [string]$Default = '') {
  if (Test-Path $script:EnvFile) {
    foreach ($line in [IO.File]::ReadAllLines($script:EnvFile)) {
      if ($line -match "^\s*$([regex]::Escape($Key))\s*=\s*(.*)$") {
        $value = ($Matches[1] -replace '\s+#.*$', '').Trim().Trim('"', "'")
        if ($value) { return $value }
      }
    }
  }
  return $Default
}

# Port of the API: PORT in backend\.env, otherwise 3000.
function Get-ApiPort {
  $port = 0
  if ([int]::TryParse((Get-EnvSetting 'PORT' '3000'), [ref]$port) -and $port -gt 0) { return $port }
  return 3000
}

# Writes KEY=value into backend\.env, quoted so that any character is kept as typed. Returns $false when the
# value cannot be quoted safely (it contains all three quote characters).
function Set-EnvSecret([string]$Key, [string]$Value) {
  if ($Value -eq '') { $quoted = '' }
  elseif (-not $Value.Contains("'")) { $quoted = "'" + $Value + "'" }
  elseif (-not $Value.Contains('`')) { $quoted = '`' + $Value + '`' }
  elseif (-not $Value.Contains('"') -and -not $Value.Contains('\')) { $quoted = '"' + $Value + '"' }
  else { return $false }
  $text = [IO.File]::ReadAllText($script:EnvFile)
  $newline = if ($text.Contains("`r`n")) { "`r`n" } else { "`n" }
  $lines = [regex]::Split($text, "\r?\n")
  $found = $false
  for ($i = 0; $i -lt $lines.Count; $i++) {
    if ($lines[$i] -match "^\s*$([regex]::Escape($Key))\s*=") { $lines[$i] = "$Key=$quoted"; $found = $true; break }
  }
  $text = $lines -join $newline
  if (-not $found) { $text = $text.TrimEnd() + $newline + "$Key=$quoted" + $newline }
  [IO.File]::WriteAllText($script:EnvFile, $text, (New-Object System.Text.UTF8Encoding $false))
  return $true
}

# True when something accepts connections on the port. Checks IPv4 and IPv6: Vite may listen on ::1 only.
function Test-PortOpen([int]$Port) {
  foreach ($address in @('127.0.0.1', '::1')) {
    $family = if ($address -eq '::1') { [System.Net.Sockets.AddressFamily]::InterNetworkV6 } else { [System.Net.Sockets.AddressFamily]::InterNetwork }
    $client = New-Object System.Net.Sockets.TcpClient($family)
    try {
      $attempt = $client.BeginConnect($address, $Port, $null, $null)
      if ($attempt.AsyncWaitHandle.WaitOne(400) -and $client.Connected) { return $true }
    } catch {
      # not listening on this address
    } finally {
      $client.Close()
    }
  }
  return $false
}

# Ids of the processes listening on a TCP port (IPv4 and IPv6). A listening socket has the remote address
# 0.0.0.0:0 or [::]:0 - matched instead of the word LISTENING, which Windows translates.
function Get-ListenerPids([int]$Port) {
  $ids = @()
  foreach ($line in @(netstat -ano -p tcp) + @(netstat -ano -p tcpv6)) {
    if ($line -match "^\s*TCP\s+\S+:$Port\s+(?:0\.0\.0\.0|\[::\]):0\s+\S+\s+(\d+)\s*$") { $ids += [int]$Matches[1] }
  }
  return @($ids | Sort-Object -Unique)
}

# True when the TravelSphere API answers on the port.
function Test-TravelSphereApi([int]$Port) {
  try { return (Invoke-RestMethod "http://localhost:$Port/" -TimeoutSec 5).name -eq 'TravelSphere API' } catch { return $false }
}

# True when the TravelSphere website answers on the port.
function Test-TravelSphereWeb([int]$Port) {
  try { return (Invoke-WebRequest -UseBasicParsing "http://localhost:$Port/" -TimeoutSec 5).Content -match '<title>TravelSphere' } catch { return $false }
}

# A server process plus the processes that launched it: npm, concurrently, the tsx/vite helpers and - when it
# was started with "Start TravelSphere.bat" - the starter script and its window.
function Get-LaunchChain($Process, [hashtable]$All) {
  $chain = @($Process)
  $current = $Process
  while ($true) {
    $parent = $All[[int]$current.ParentProcessId]
    if (-not $parent -or -not $parent.CommandLine) { break }
    # Windows reuses process ids: a real parent is always older than its child.
    if ($parent.CreationDate -gt $current.CreationDate) { break }
    $launcher = $false
    if ($parent.Name -match '^(node|cmd)\.exe$') {
      $launcher = $parent.CommandLine -match 'concurrently|npm-cli\.js|npx-cli\.js|npm(\.cmd)?"?\s+(run|start|exec)\b|\btsx\b|\bvite\b|Start TravelSphere\.bat'
    } elseif ($parent.Name -match '^(powershell|pwsh)\.exe$') {
      $launcher = $parent.CommandLine -match 'scripts[\\/]start\.ps1'
    }
    if (-not $launcher) { break }
    $chain += $parent
    $current = $parent
  }
  return , $chain
}

# True when one of the processes runs from this project folder.
function Test-ProjectChain($Chain) {
  $folder = $script:Root.ToLower().Replace('\', '/') + '/'
  foreach ($p in $Chain) {
    if ($p.CommandLine -and $p.CommandLine.ToLower().Replace('\', '/').Replace('%20', ' ').Contains($folder)) { return $true }
  }
  return $false
}

# Stops TravelSphere on the two ports. Only Node.js servers that belong to TravelSphere (they answer as TravelSphere
# or run from this folder) are stopped, together with the processes that launched them; other programs are left
# alone. Returns how many process groups were stopped and the TravelSphere ports that are still busy.
function Stop-TravelSphere([int]$ApiPort, [int]$WebPort) {
  $all = $null
  $groups = @{}
  $ports = @()
  foreach ($port in @($ApiPort, $WebPort)) {
    $ids = @(Get-ListenerPids $port)
    if ($ids.Count -eq 0) { continue }
    if (-not $all) {
      $all = @{}
      foreach ($p in Get-CimInstance Win32_Process) { $all[[int]$p.ProcessId] = $p }
    }
    $answersAsTravelSphere = if ($port -eq $ApiPort) { Test-TravelSphereApi $port } else { Test-TravelSphereWeb $port }
    foreach ($procId in $ids) {
      $process = $all[$procId]
      if (-not $process) { continue }
      $chain = Get-LaunchChain $process $all
      if ($process.Name -ne 'node.exe' -or -not ($answersAsTravelSphere -or (Test-ProjectChain $chain))) {
        Write-Host "  Port $port is used by another program ($($process.Name)) - left running." -ForegroundColor Yellow
        continue
      }
      $groups[[int]$chain[-1].ProcessId] = $true
      $ports += $port
    }
  }
  foreach ($procId in @($groups.Keys)) { cmd /c "taskkill /PID $procId /T /F >nul 2>&1" }
  # Wait (up to 10 seconds) until the ports are free.
  $deadline = (Get-Date).AddSeconds(10)
  while ($ports.Count -gt 0 -and (Get-Date) -lt $deadline) {
    $ports = @($ports | Where-Object { @(Get-ListenerPids $_).Count -gt 0 })
    if ($ports.Count -gt 0) { Start-Sleep -Milliseconds 300 }
  }
  return [pscustomobject]@{ Stopped = $groups.Count; StillBusy = @($ports | Sort-Object -Unique) }
}
