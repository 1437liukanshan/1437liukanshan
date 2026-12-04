Add-Type -AssemblyName System.Drawing
$bmp = [Drawing.Bitmap]::new(1280,900)
$g = [Drawing.Graphics]::FromImage($bmp)
$g.SmoothingMode = 'AntiAlias'
$g.TextRenderingHint = 'AntiAliasGridFit'
function Brush($hex) { [Drawing.SolidBrush]::new([Drawing.ColorTranslator]::FromHtml($hex)) }
function Stroke($hex,$width) { [Drawing.Pen]::new([Drawing.ColorTranslator]::FromHtml($hex),$width) }
function Box($x,$y,$w,$h,$color) { $b = Brush $color; $g.FillRectangle($b,$x,$y,$w,$h); $b.Dispose() }
function Rule($x,$y,$x2,$y2,$color,$w) { $p = Stroke $color $w; $g.DrawLine($p,$x,$y,$x2,$y2); $p.Dispose() }
function Label($s,$x,$y,$size,$color,$bold=$false) {
    $style = if ($bold) { 'Bold' } else { 'Regular' }
    $font = [Drawing.Font]::new('Microsoft YaHei',$size,$style,[Drawing.GraphicsUnit]::Pixel)
    $b = Brush $color
    $g.DrawString($s,$font,$b,[single]$x,[single]$y)
    $font.Dispose(); $b.Dispose()
}
$ink = '#263D36'
$soft = '#566B61'
$wall = '#4B5D52'
Box 0 0 1280 900 '#F6F4ED'
Label '高中教室 · 座位与视线' 60 34 42 $ink $true
Label '平面草图　/　面向黑板辨认左右' 62 98 20 $soft
Rule 62 147 1218 147 '#BFCCC0' 2
Box 96 208 672 586 '#EEEDE2'
Rule 96 208 768 208 $wall 6
Rule 96 208 96 794 $wall 6
Rule 96 794 768 794 $wall 6
Rule 768 208 768 704 $wall 6
Rule 768 779 768 794 $wall 6
# Hinged rear door in plan.
Rule 768 779 693 779 $wall 3
$arc = Stroke '#879488' 2
$g.DrawArc($arc,693,704,150,150,180,90); $arc.Dispose()
foreach ($winY in @(321,471,621)) {
    Box 90 $winY 12 100 '#B6D8D5'
    Rule 93 $winY 93 ($winY+100) '#508C8F' 2
    Rule 99 $winY 99 ($winY+100) '#508C8F' 2
}
Box 289 205 285 9 '#2F5147'
Label '黑板' 406 171 20 $ink $true
Box 364 236 133 39 '#D6C4A5'
Label '讲台' 408 243 16 $ink
$xs = @(145,215,343,413,541,611)
for ($r=0; $r -lt 6; $r++) {
    for ($c=0; $c -lt 6; $c++) {
        $x=$xs[$c]; $y=311+$r*72
        $top='#CFCEC0'; $seat='#B6B8AB'
        if ($c -eq 0 -and $r -eq 3) { $top='#C78647'; $seat='#AF6C35' }
        if ($c -eq 0 -and $r -eq 4) { $top='#47786F'; $seat='#356158' }
        Box $x $y 66 30 $top
        Box ($x+14) ($y+34) 38 10 $seat
    }
}
# Draw the opening camera direction from the doorway.
$p = Stroke '#708B87' 3
$p.DashStyle='Dash'
$g.DrawLine($p,745,741,611,622); $p.Dispose()
Rule 611 622 630 626 '#708B87' 3
Rule 611 622 616 641 '#708B87' 3
Label '后门' 776 725 18 $ink $true
Label '窗' 55 509 23 '#427879' $true
Label '教室后方' 383 809 18 $soft
Rule 852 180 852 825 '#C9D1C6' 2
Label '从后门望进去' 894 209 28 $ink $true
Label '右后角入镜，斜看讲台。' 894 262 20 $soft
Label '夕阳从左侧窗户照进来。' 894 296 20 $soft
Rule 896 367 1216 367 '#C9D1C6' 2
Label '坐下之后' 894 399 28 $ink $true
Box 900 472 24 18 '#C78647'
Label '刘看山 · 靠窗第 4 排' 938 462 20 $ink
Box 900 529 24 18 '#47786F'
Label '你 · 同列第 5 排' 938 519 20 $ink
Label '两人都面向黑板。' 894 594 20 $soft
Rule 896 662 1216 662 '#C9D1C6' 2
Label '暂拟 36 席' 894 698 21 $ink $true
Label '6 排，每排 3 组双桌。' 894 742 19 $soft
Label '示意图，未按施工比例绘制' 60 850 16 $soft
$path = Join-Path $PSScriptRoot '../outputs/classroom/layout-study.png'
$bmp.Save($path,[Drawing.Imaging.ImageFormat]::Png)
$g.Dispose(); $bmp.Dispose()
