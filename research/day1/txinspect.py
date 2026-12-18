"""Inspect one Zcash transaction via lightwalletd: mined height, version, size, and which compact fields it carries
(4/5 Sapling, 6 Orchard actions, 9 Ironwood actions, 7/8 transparent, 10/11 PQ). Usage: txinspect.py <host:port> <txid hex>"""
import struct, subprocess, sys, tempfile, os
HOST, TXID = sys.argv[1], sys.argv[2]
def varint(n):
    out=b""
    while True:
        b=n&0x7f; n>>=7; out+=bytes([b|(0x80 if n else 0)])
        if not n: return out
def fld(f,payload): return varint((f<<3)|2)+varint(len(payload))+payload
def call(method,msg):
    with tempfile.NamedTemporaryFile(delete=False) as f:
        f.write(b"\x00"+struct.pack(">I",len(msg))+msg); req=f.name
    out=subprocess.run(["curl","-sS","-m","30","--http2","-H","content-type: application/grpc","-H","te: trailers","--data-binary","@"+req,f"https://{HOST}/cash.z.wallet.sdk.rpc.CompactTxStreamer/{method}"],capture_output=True).stdout
    os.unlink(req)
    if len(out)<5: return b""
    n=struct.unpack(">I",out[1:5])[0]; return out[5:5+n]
def rv(b,i):
    s=sh=0
    while True:
        c=b[i];i+=1;s|=(c&0x7f)<<sh;sh+=7
        if c<0x80: return s,i
def parse(b):
    i=0; r=[]
    while i<len(b):
        k,i=rv(b,i); f,t=k>>3,k&7
        if t==0: v,i=rv(b,i)
        elif t==2: l,i=rv(b,i); v=b[i:i+l]; i+=l
        else: break
        r.append((f,v))
    return r
txid_internal=bytes.fromhex(TXID)[::-1]
raw=parse(call("GetTransaction",fld(3,txid_internal)))
data=[v for f,v in raw if f==1]; height=[v for f,v in raw if f==2]
if not data: print("not found"); sys.exit(1)
data=data[0]; h=height[0] if height else 0
ver=struct.unpack("<I",data[:4])[0]&0x7fffffff; br=struct.unpack("<I",data[8:12])[0]
print(f"height {h} version v{ver} branch {br:#x} bytes {len(data)}")
if h and h < 2**32-1:
    blk=parse(call("GetBlock",bytes([0x08])+varint(h)))
    for f,v in blk:
        if f==7:
            ct=parse(v)
            if [x for ff,x in ct if ff==2][0]==txid_internal:
                from collections import Counter
                c=Counter(ff for ff,x in ct if ff>=4)
                print("compact fields:", {{4:"sapling_spends",5:"sapling_outputs",6:"orchard_actions",9:"ironwood_actions",7:"t_in",8:"t_out",10:"pq_in",11:"pq_out"}.get(k,k):n for k,n in c.items()})
