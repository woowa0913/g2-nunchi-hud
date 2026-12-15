"""24x24 Even Hub 아이콘(미소 말풍선과 별). 규칙: 픽셀은 투명 또는 불투명 #F4F4F4, 켜진 픽셀은 2x2 블록 정렬.
12x12 격자로 그리고 2배 확대한다. 사용: python3 store/make_icon.py store/icon.png
"""
import sys
from PIL import Image

GRID = [
    ".........#..",
    "..#####..#..",
    ".#####.#####",
    "#######..#..",
    "########.#..",
    "###########.",
    "##.#####.##.",
    ".##.....###.",
    ".#########..",
    "..#######...",
    "..##........",
    "..#.........",
]

out = sys.argv[1] if len(sys.argv) > 1 else "icon.png"
img = Image.new("RGBA", (24, 24), (0, 0, 0, 0))
px = img.load()
for r, row in enumerate(GRID):
    assert len(row) == 12, r
    for c, ch in enumerate(row):
        if ch == "#":
            for dy in (0, 1):
                for dx in (0, 1):
                    px[c * 2 + dx, r * 2 + dy] = (0xF4, 0xF4, 0xF4, 255)
img.save(out)
print("wrote", out)
