"""Scan recent Zcash blocks via a public lightwalletd (gRPC over curl --http2) and report raw transaction versions.
Usage: python3 txversions.py <host:port> <blocks back> [max txs]"""
import struct, subprocess, sys, tempfile, os
HOST, BACK = sys.argv[1], int(sys.argv[2]); MAXTX = int(sys.argv[3]) if len(sys.argv) > 3 else 60
def varint(n):
    out = b""
    while True:
        b = n & 0x7f; n >>= 7
        out += bytes([b | (0x80 if n else 0)])
        if not n: return out
def field(f, wt, payload):
    if wt == 0: return varint(f << 3) + varint(payload)
    return varint((f << 3) | 2) + varint(len(payload)) + payload
def call(method, msg):
    with tempfile.NamedTemporaryFile(delete=False) as f:
        f.write(b"\x00" + struct.pack(">I", len(msg)) + msg); req = f.name
    out = subprocess.run(["curl", "-sS", "-m", "60", "--http2", "-H", "content-type: application/grpc", "-H", "te: trailers",
                          "--data-binary", "@" + req, f"https://{HOST}/cash.z.wallet.sdk.rpc.CompactTxStreamer/{method}"],
                         capture_output=True).stdout
    os.unlink(req); msgs = []; i = 0
    while i + 5 <= len(out):
        n = struct.unpack(">I", out[i+1:i+5])[0]; msgs.append(out[i+5:i+5+n]); i += 5 + n
    return msgs
def rd_varint(b, i):
    s = sh = 0
    while True:
        c = b[i]; i += 1; s |= (c & 0x7f) << sh; sh += 7
        if c < 0x80: return s, i
def parse(b):
    i = 0; fs = []
    while i < len(b):
        k, i = rd_varint(b, i); f, t = k >> 3, k & 7
        if t == 0: v, i = rd_varint(b, i)
        elif t == 2: l, i = rd_varint(b, i); v = b[i:i+l]; i += l
        elif t == 5: v = b[i:i+4]; i += 4
        elif t == 1: v = b[i:i+8]; i += 8
        else: raise ValueError(t)
        fs.append((f, t, v))
    return fs
info = parse(call("GetLatestBlock", b"")[0]); tip = [v for f, t, v in info if f == 1][0]
blocks = call("GetBlockRange", field(1, 2, field(1, 0, tip - BACK)) + field(2, 2, field(1, 0, tip)))
txs = []
for blk in blocks:
    fs = parse(blk); h = [v for f, t, v in fs if f == 2][0]
    for f, t, v in fs:
        if f == 7:
            ct = parse(v); txid = [x for ff, tt, x in ct if ff == 2][0]
            kinds = sorted({ff for ff, tt, x in ct if tt == 2 and ff not in (2,)})
            txs.append((h, txid, kinds))
print(f"tip {tip}; blocks {len(blocks)}; compact txs {len(txs)}")
from collections import Counter
cnt = Counter(); sizes = Counter()
for h, txid, kinds in txs[-MAXTX:]:
    raw = call("GetTransaction", field(3, 2, txid))
    if not raw: continue
    data = [v for f, t, v in parse(raw[0]) if f == 1][0]
    hdr = struct.unpack("<I", data[:4])[0]; ver = hdr & 0x7fffffff
    vg = struct.unpack("<I", data[4:8])[0]; br = struct.unpack("<I", data[8:12])[0]
    key = (ver, hex(vg), hex(br)); cnt[key] += 1; sizes[(ver, len(data))] += 1
    print(h, txid[::-1].hex()[:16], "v%d" % ver, hex(vg), hex(br), "compact-fields", kinds, "bytes", len(data))
print("summary (version, versionGroupId, branch):", dict(cnt))
print("by (version, size):", dict(sizes))
