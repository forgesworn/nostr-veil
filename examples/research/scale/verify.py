"""Second reader for the synthetic count, using libsecp256k1 via coincurve."""
import json
import re
from hashlib import sha256
from pathlib import Path
from time import perf_counter

from coincurve import PublicKeyXOnly


def encode(data):
    return json.dumps(data, separators=(",", ":")).encode()


def digest(purpose, *args):
    return sha256(encode(["nostr-veil:research:count:v1", purpose, *args])).hexdigest()


def verify(policy, packets):
    """Policy is agreed independently. Any disagreement withholds the count."""
    size, limit = policy["size"], policy["maxChecks"]
    if type(size) is not int or type(limit) is not int or not 1 <= size <= min(limit, 4096):
        return None
    if not re.fullmatch("[a-f0-9]{64}", policy["round"]) or len(packets) != (size+31)//32:
        return None
    rows = []
    hashes = []
    for packet in packets:
        if type(packet) is not str or len(packet.encode()) > 8192:
            return None
        chunk = json.loads(packet)
        if type(chunk) is not list or len(chunk) != min(32, size - len(rows)) or encode(chunk) != packet.encode():
            return None
        hashes.append(digest("packet", packet))
        rows.extend(chunk)
    if digest("close", hashes) != policy["close"]:
        return None
    if any(type(row) is not list or len(row) != 2 for row in rows):
        return None
    keys = [row[0] for row in rows]
    if keys != sorted(set(keys)) or digest("roster", keys) != policy["roster"]:
        return None
    accepted = 0
    for key, signature in rows:
        if not re.fullmatch("[a-f0-9]{64}", key):
            return None
        signer = PublicKeyXOnly(bytes.fromhex(key))
        if signature is None:
            continue
        message = digest("participate", policy["round"], policy["roster"], key)
        if not re.fullmatch("[a-f0-9]{128}", signature) or not signer.verify(bytes.fromhex(signature), bytes.fromhex(message)):
            return None
        accepted += 1
    return accepted


if __name__ == "__main__":
    sample = json.loads(Path(__file__).with_name("fixture.json").read_text())
    policy, packets = sample["policy"], sample["packets"]
    for run in ("first", "repeat"):
        start = perf_counter()
        count = verify(policy, packets)
        if count != 2048:
            raise ValueError("unexpected count")
        print(run, count, round((perf_counter()-start)*1000), "ms")
    altered = json.loads(packets[0])
    altered[0][1] = altered[1][1]
    swapped = [encode(altered).decode(), *packets[1:]]
    for variant, data in [
        (policy, packets[1:]), (policy, list(reversed(packets))),
        (dict(policy, maxChecks=2047), packets), (dict(policy, round="0"*64), packets),
        (dict(policy, close=digest("close", [digest("packet", p) for p in swapped])), swapped),
    ]:
        if verify(variant, data) is not None:
            raise ValueError("unexpected acceptance")
    print("Five changes refused")
