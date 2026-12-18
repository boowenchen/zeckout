"""Day-1: BSC testnet precompile checks with eth_call only (no gas, no tx).
1) EIP-152 BLAKE2b F (0x09) against the EIP's test vector 5.
2) BN254 pairing via RISC Zero's official Groth16 verifier runtime code (3.0.0, taken from Base Sepolia),
   placed by state override, verifying Seam's real Zcash testnet payment seal; then a tampered journal must revert."""
import json, sys, hashlib, urllib.request
RPC = sys.argv[1] if len(sys.argv) > 1 else "https://data-seed-prebsc-1-s1.bnbchain.org:8545"
SEAM = "vendor/seam/contracts/test/examples/fixtures/testnet_real_payment.json"
def rpc(method, params):
    req = urllib.request.Request(RPC, data=json.dumps({"jsonrpc":"2.0","id":1,"method":method,"params":params}).encode(),
                                 headers={"Content-Type":"application/json"})
    return json.load(urllib.request.urlopen(req, timeout=30))
out = {"rpc": RPC, "chainId": int(rpc("eth_chainId", [])["result"], 16), "block": int(rpc("eth_blockNumber", [])["result"], 16)}
# 1) EIP-152 vector 5
vin = ("0000000c48c9bdf267e6096a3ba7ca8485ae67bb2bf894fe72f36e3cf1361d5f3af54fa5d182e6ad7f520e511f6c3e2b8c68059b6bbd41fbabd9831f79217e1319cde05b"
       "6162630000000000000000000000000000000000000000000000000000000000" + "00"*96 +
       "0300000000000000" "0000000000000000" "01")
expect = "ba80a53f981c4d0d6a2797b69f12f6e94c212f14685ac4b74b12bb6fdbffa2d17d87c5392aab792dc252d5de4533cc9518d38aa8dbf1925ab92386edd4009923"
r = rpc("eth_call", [{"to":"0x0000000000000000000000000000000000000009","data":"0x"+vin}, "latest"])
out["blake2f_vector5"] = {"ok": r.get("result","")[2:] == expect, "result": r.get("result"), "error": r.get("error")}
g = rpc("eth_estimateGas", [{"to":"0x0000000000000000000000000000000000000009","data":"0x"+vin}])
out["blake2f_estimateGas"] = g.get("result") and int(g["result"],16)
# 2) Groth16 via state override
fx = json.load(open(SEAM))
code = open("groth16-verifier-3.0.0.runtime.hex").read().strip()
V = "0x00000000000000000000000000000000000c0de0"
def verify_calldata(seal, image_id, journal_hex):
    digest = hashlib.sha256(bytes.fromhex(journal_hex[2:])).hexdigest()
    sel = hashlib.new("sha3_256")  # placeholder, replaced below via cast-computed selector
    return digest
import subprocess
def calldata(seal, image_id, journal_hex):
    digest = "0x" + hashlib.sha256(bytes.fromhex(journal_hex[2:])).hexdigest()
    return subprocess.check_output(["cast","calldata","verify(bytes,bytes32,bytes32)",seal,image_id,digest], text=True).strip()
cd = calldata(fx["seal"], fx["imageId"], fx["journal"])
ov = {V: {"code": code}}
r = rpc("eth_call", [{"to": V, "data": cd, "gas": hex(5_000_000)}, "latest", ov])
out["groth16_real_seal"] = {"ok": ("result" in r and "error" not in r), "result": r.get("result"), "error": r.get("error")}
g = rpc("eth_estimateGas", [{"to": V, "data": cd}, "latest", ov])
out["groth16_estimateGas"] = {"result": g.get("result") and int(g["result"],16), "error": g.get("error")}
# tampered: flip last byte of journal (the amount) -> must revert
j = fx["journal"]; bad = j[:-2] + ("%02x" % (int(j[-2:],16) ^ 1))
r = rpc("eth_call", [{"to": V, "data": calldata(fx["seal"], fx["imageId"], bad), "gas": hex(5_000_000)}, "latest", ov])
out["groth16_tampered_journal_reverts"] = {"ok": "error" in r, "error": r.get("error")}
# tampered image id -> must revert
bad_img = fx["imageId"][:-2] + ("%02x" % (int(fx["imageId"][-2:],16) ^ 1))
r = rpc("eth_call", [{"to": V, "data": calldata(fx["seal"], bad_img, fx["journal"]), "gas": hex(5_000_000)}, "latest", ov])
out["groth16_tampered_imageid_reverts"] = {"ok": "error" in r, "error": r.get("error")}
print(json.dumps(out, indent=1))
