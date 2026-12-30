"""Optional offline SDK verification of the same replay verified by Node."""
import sys
from pathlib import Path
import sign_draft

log = sign_draft.read_chronicle(Path(sys.argv[1]))
image = Path(sys.argv[2])
if log[2] != sys.argv[3] or image.stat().st_size > 80*1024*1024:
    raise ValueError("Replay changed or signed PNG too large")
print(sign_draft.verify_chronicle(image.read_bytes(),log))
