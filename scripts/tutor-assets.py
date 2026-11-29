"""Generate the original Omni Tutor tray mark without external assets."""
from pathlib import Path
import struct
import zlib


def distance_to_segment(point, start, end):
    x, y = point
    ax, ay = start
    bx, by = end
    fraction = ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / ((bx - ax)**2 + (by - ay)**2)
    fraction = max(0, min(1, fraction))
    return ((x - ax - fraction * (bx - ax))**2 + (y - ay - fraction * (by - ay))**2)**0.5


def pixel(x, y):
    rr = (abs(x - 32) / 27)**5 + (abs(y - 32) / 27)**5
    if rr > 1:
        return (0, 0, 0, 0)
    radius = ((x - 32)**2 + (y - 32)**2)**0.5
    if 13.9 < radius < 17 and not (x > 40 and y < 24):
        return (235, 231, 255, 255)
    if distance_to_segment((x, y), (24, 40), (39, 25)) < 1.55:
        return (235, 231, 255, 255)
    if (x - 46)**2 + (y - 18)**2 < 10:
        return (155, 252, 225, 255)
    return (int(81 + (64 - y) * .47), int(75 + (64 - y) * .30), 177, 255)


def png(size):
    def chunk(kind, data):
        return struct.pack("!I", len(data)) + kind + data + struct.pack("!I", zlib.crc32(kind + data))
    raw = bytearray()
    for y in range(size):
        raw.append(0)
        for x in range(size):
            samples = [pixel((x + dx) * 64 / size, (y + dy) * 64 / size)
                       for dx in (.25, .75) for dy in (.25, .75)]
            visible = [sample for sample in samples if sample[-1]]
            if visible:
                raw.extend((*[sum(sample[i] for sample in visible) // len(visible) for i in range(3)], len(visible) * 255 // 4))
            else:
                raw.extend((0, 0, 0, 0))
    header = struct.pack("!2I5B", size, size, 8, 6, 0, 0, 0)
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", header) + chunk(b"IDAT", zlib.compress(raw)) + chunk(b"IEND", b"")


directory = Path(__file__).resolve().parents[1] / "src" / "tutor" / "view"
(directory / "badge.png").write_bytes(png(64))
sizes = (16, 32, 48, 256)
images = [png(size) for size in sizes]
offset = 6 + 16 * len(images)
icon = bytearray(struct.pack("<HHH", 0, 1, len(images)))
for size, image in zip(sizes, images):
    icon += struct.pack("<BBBBHHII", size % 256, size % 256, 0, 0, 1, 32, len(image), offset)
    offset += len(image)
(directory / "app.ico").write_bytes(icon + b"".join(images))
