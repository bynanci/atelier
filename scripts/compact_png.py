"""Lossless packaging for public Studio fixtures, never for a user's artwork.

Only recompress the existing PNG filter stream. No colour conversion, change
of filters, palette generation or external image codec is involved.
"""
from __future__ import annotations

import struct
import zlib

_SIGNATURE = b"\x89PNG\r\n\x1a\n"
_MAX_PIXELS = 1500 * 1620
_ANCILLARY_BYTES = {b"sRGB": 1, b"gAMA": 4, b"cHRM": 32, b"pHYs": 9}


def checked_stream(data: bytes, expected: tuple[int, int]) -> tuple[int, int, bytes]:
    """Locate the contiguous IDAT run and bound inflation by the expected raster."""
    if not data.startswith(_SIGNATURE) or len(data) < 33 or data[12:16] != b"IHDR":
        raise ValueError("Expected a PNG with an IHDR header")
    w, h, depth, colour, compression, mode, interlace = struct.unpack(">2I5B", data[16:29])
    if (w, h) != expected or not 0 < w * h <= _MAX_PIXELS:
        raise ValueError(f"Expected a {expected[0]} × {expected[1]} studio export")
    if depth != 8 or colour not in (2, 6) or compression or mode or interlace:
        raise ValueError("Expected non-interlaced 8-bit RGB or RGBA")
    offset = len(_SIGNATURE)
    first = end = 0
    chunks = []
    seen = set()
    while offset + 12 <= len(data):
        size, kind = struct.unpack_from(">I4s", data, offset)
        crc = offset + 8 + size
        if crc + 4 > len(data) or zlib.crc32(data[offset + 4:crc]) != struct.unpack_from(">I", data, crc)[0]:
            raise ValueError("Damaged PNG chunk")
        if kind == b"IHDR":
            if offset != 8 or size != 13:
                raise ValueError("Invalid PNG header")
        elif kind == b"IDAT":
            if end and offset != end:
                raise ValueError("Non-contiguous PNG data")
            first = first or offset
            end = crc + 4
            chunks.append(data[offset + 8:crc])
        elif kind == b"IEND":
            if not first or size or crc + 4 != len(data):
                raise ValueError("Invalid PNG ending")
            break
        elif kind in _ANCILLARY_BYTES:
            if first or kind in seen or size != _ANCILLARY_BYTES[kind]:
                raise ValueError("Invalid PNG ancillary chunk order, duplicate or length")
            payload = data[offset + 8:crc]
            if ((kind == b"sRGB" and payload[0] > 3)
                    or (kind == b"gAMA" and not any(payload))
                    or (kind == b"pHYs" and payload[-1] > 1)):
                raise ValueError("Invalid PNG ancillary chunk value")
            seen.add(kind)
        else:
            raise ValueError("Unexpected chunk or metadata in example")
        offset = crc + 4
    else:
        raise ValueError("Truncated or invalid PNG")
    stride = 1 + w * (3 if colour == 2 else 4)
    limit = stride * h
    inflater = zlib.decompressobj()
    try:
        rows = inflater.decompress(b"".join(chunks), limit + 1)
    except zlib.error as exc:
        raise ValueError("Damaged PNG deflate stream") from exc
    if not inflater.eof or inflater.unused_data or len(rows) != limit or max(rows[::stride]) > 4:
        raise ValueError("Invalid PNG scanlines")
    return first, end, rows


def compact(data: bytes, expected: tuple[int, int], *, level: int = 6) -> bytes:
    first, end, rows = checked_stream(data, expected)
    packed = zlib.compress(rows, level)
    if len(packed) + 12 >= end - first:
        return data
    chunk = b"IDAT" + packed
    result = (data[:first] + struct.pack(">I", len(packed)) + chunk +
              struct.pack(">I", zlib.crc32(chunk)) + data[end:])
    if checked_stream(result, expected)[2] != rows:
        raise ValueError("Recompression changed the PNG filter stream")
    return result
