# Gera as imagens do instalador (tema escuro): faixa lateral 164x314 e cabeçalho 150x57, BMP 24 bits.
Add-Type -AssemblyName System.Drawing
$dir = Join-Path $PSScriptRoot '..\src-tauri\nsis'
$cores = @('#F6B8D4','#C7B6F5','#A9D6F5','#F7ECC9') | % { [Drawing.ColorTranslator]::FromHtml($_) }
$fundo = [Drawing.ColorTranslator]::FromHtml('#08090b')

function Novo-Degrade($r) {
  $b = New-Object Drawing.Drawing2D.LinearGradientBrush($r, $cores[0], $cores[3], 0.0)
  $cb = New-Object Drawing.Drawing2D.ColorBlend
  $cb.Colors = $cores; $cb.Positions = [single[]](0, 0.35, 0.7, 1)
  $b.InterpolationColors = $cb; $b
}

function Desenhar-LY($g, $cx, $cy, $tam) {
  $f = New-Object Drawing.Font('Segoe UI Black', $tam, [Drawing.FontStyle]::Regular, [Drawing.GraphicsUnit]::Pixel)
  $s = $g.MeasureString('LY', $f)
  $r = New-Object Drawing.RectangleF(($cx - $s.Width / 2), ($cy - $s.Height / 2), $s.Width, $s.Height)
  $g.DrawString('LY', $f, (Novo-Degrade $r), $r.Location)
}

function Salvar($w, $h, $nome, $bloco) {
  $bmp = New-Object Drawing.Bitmap($w, $h, [Drawing.Imaging.PixelFormat]::Format24bppRgb)
  $g = [Drawing.Graphics]::FromImage($bmp)
  $g.SmoothingMode = 'AntiAlias'; $g.TextRenderingHint = 'AntiAliasGridFit'
  $g.Clear($fundo)
  & $bloco $g
  $bmp.Save((Join-Path $dir $nome), [Drawing.Imaging.ImageFormat]::Bmp)
  $g.Dispose(); $bmp.Dispose()
}

Salvar 164 314 'sidebar.bmp' {
  param($g)
  Desenhar-LY $g 82 140 68
  $f = New-Object Drawing.Font('Segoe UI', 13, [Drawing.FontStyle]::Regular, [Drawing.GraphicsUnit]::Pixel)
  $sb = New-Object Drawing.SolidBrush([Drawing.ColorTranslator]::FromHtml('#8E8AA3'))
  $s = $g.MeasureString('(wall)', $f); $g.DrawString('(wall)', $f, $sb, (82 - $s.Width / 2), 180)
  $g.FillRectangle((Novo-Degrade (New-Object Drawing.RectangleF(0, 310, 164, 4))), 0, 310, 164, 4)
}
Salvar 150 57 'header.bmp' {
  param($g)
  $g.Clear([Drawing.ColorTranslator]::FromHtml('#101116'))
  Desenhar-LY $g 118 28 30
}
'ok'
