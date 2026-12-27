# Inlines src/*.js and src/*.css into standalone pages: game.html and simulate.html (rule checks, bot balance).
# -Server wss://NAME.up.railway.app also writes dist/index.html, the page to upload to CrazyGames (with their SDK),
# and dist/itch/index.html, the page to upload to itch.io (no SDK).
param([ValidatePattern('^(wss://[A-Za-z0-9.-]+)?$')][string]$Server = '')
$src = Join-Path $PSScriptRoot 'src'
$pages = @{ 'index.html' = 'game.html'; 'simulate.html' = 'simulate.html' }
foreach ($page in $pages.Keys) {
  $html = [IO.File]::ReadAllText((Join-Path $src $page))
  $html = [regex]::Replace($html, '<script src="([^"]+)"></script>', { param($m) "<script>`n" + [IO.File]::ReadAllText((Join-Path $src $m.Groups[1].Value)) + "</script>" })
  $html = [regex]::Replace($html, '<link rel="stylesheet" href="([^"]+)">', { param($m) "<style>`n" + [IO.File]::ReadAllText((Join-Path $src $m.Groups[1].Value)) + "</style>" })
  $html = [regex]::Replace($html, 'url\("([\w-]+\.woff2)"\)', { param($m) 'url("data:font/woff2;base64,' + [Convert]::ToBase64String([IO.File]::ReadAllBytes((Join-Path $src $m.Groups[1].Value))) + '")' })
  [IO.File]::WriteAllText((Join-Path $PSScriptRoot $pages[$page]), $html)
  "built $($pages[$page]) ($([math]::Round($html.Length / 1kb)) KB)"
}
if ($Server) {
  $game = [IO.File]::ReadAllText((Join-Path $PSScriptRoot 'game.html'))
  if (-not $game.Contains("const SERVER = '';")) { throw 'SERVER setting not found in net.js' }
  $dist = Join-Path $PSScriptRoot 'dist'
  [void][IO.Directory]::CreateDirectory((Join-Path $dist 'itch'))
  $game = $game.Replace("const SERVER = '';", "const SERVER = '$Server';")
  [IO.File]::WriteAllText((Join-Path $dist 'itch\index.html'), $game)
  [IO.File]::WriteAllText((Join-Path $dist 'index.html'), $game.Replace('</head>', '<script src="https://sdk.crazygames.com/crazygames-sdk-v3.js"></script>' + "`n</head>"))
  "built dist/index.html and dist/itch/index.html for $Server"
}
