"""从待机 GIF 生成托盘图标。

用法（在项目根目录）：
    python -m pip install pillow
    python scripts/make-tray-icon.py

会生成：
    resources/tray.png
    resources/tray.ico
"""

from pathlib import Path

from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
RESOURCES = ROOT / "resources"
RESOURCES.mkdir(exist_ok=True)

CANDIDATES = [
    ROOT / "assets" / "liukanshan" / "idle.gif",
    ROOT.parent / "liukanshan_assets" / "刘看山动态" / "待机_5秒_320x320_20fps_透明.gif",
]

source = next((path for path in CANDIDATES if path.exists()), None)
if source is None:
    raise SystemExit(
        "找不到待机 GIF。请把 idle.gif 放到 assets/liukanshan/，"
        "或确认 ../liukanshan_assets/刘看山动态/待机_5秒_320x320_20fps_透明.gif 存在。"
    )

gif = Image.open(source)
gif.seek(0)
frame = gif.convert("RGBA")

# 按比例裁头部和鼻子，兼容 320x320 和更大的源图
width, height = frame.size
box = (
    int(width * 0.31),
    int(height * 0.12),
    int(width * 0.88),
    int(height * 0.63),
)
head = frame.crop(box)
head.thumbnail((200, 200), Image.Resampling.LANCZOS)

icon = Image.new("RGBA", (256, 256), (0, 0, 0, 0))
draw = ImageDraw.Draw(icon)
# 深色圆底：浅色/深色任务栏都能看见
draw.ellipse(
    (8, 8, 248, 248),
    fill=(31, 31, 36, 255),
    outline=(255, 255, 255, 50),
    width=4,
)

x = (256 - head.width) // 2
y = (256 - head.height) // 2 + 6
icon.alpha_composite(head, (x, y))

icon.save(RESOURCES / "tray.png")
icon.save(
    RESOURCES / "tray.ico",
    sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)],
)
print(f"source: {source}")
print(f"saved: {RESOURCES / 'tray.ico'}")
