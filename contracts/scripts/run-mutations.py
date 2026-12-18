"""Substantive mutation testing harness for ZeckoutOrders.sol.

Each mutation breaks a critical security invariant in src/ZeckoutOrders.sol and runs
`forge test --match-contract ZeckoutOrders`. Every mutation MUST be killed (non-zero exit).
Original file bytes are verified by SHA-256 and ALWAYS restored in `finally`.
"""
from __future__ import annotations

import hashlib
import json
import os
import shutil
import subprocess
import sys
from pathlib import Path

CONTRACTS_DIR = Path(__file__).resolve().parent.parent
TARGET = CONTRACTS_DIR / "src" / "ZeckoutOrders.sol"
FORGE = os.environ.get("FORGE_BIN") or shutil.which("forge") or "forge"

MUTATIONS = [
    {
        "id": "M1_PROOF_ONLY_RELEASE_BYPASS",
        "description": "Remove ProofOnly guard in releaseWithSig (allows watcher/opener to release ProofOnly order)",
        "old": "        if (o.mode == OrderMode.ProofOnly) revert ReleaseNotAllowed(orderId);\n        if (o.releaseKey == address(0))",
        "new": "        // MUTATED: bypass ProofOnly check in releaseWithSig\n        if (o.releaseKey == address(0))",
    },
    {
        "id": "M2_EIP712_EXPIRY_BYPASS",
        "description": "Remove validUntil expiry check in releaseWithSig (allows expired signatures)",
        "old": "        if (block.timestamp > validUntil) revert SignatureExpired(validUntil, block.timestamp);",
        "new": "        // MUTATED: bypass signature expiry check",
    },
    {
        "id": "M3_MASKED_AMOUNT_EXACT_BYPASS",
        "description": "Relax maskedAmount exact equality check to >= (violates SPEC G05 / TM A7)",
        "old": "            if (mp.maskedAmount != o.zatoshiOrMask) revert MaskedAmountMismatch(mp.maskedAmount, o.zatoshiOrMask);",
        "new": "            if (mp.maskedAmount < o.zatoshiOrMask) revert MaskedAmountMismatch(mp.maskedAmount, o.zatoshiOrMask);",
    },
    {
        "id": "M4_ANCHOR_DEADLINE_BYPASS",
        "description": "Remove anchorTime <= deadline check in prove (allows late Zcash payments, TM A9)",
        "old": "        if (anchorTime > o.deadline) revert AnchorAfterDeadline(anchor, anchorTime, o.deadline);",
        "new": "        // MUTATED: allow anchor after deadline",
    },
    {
        "id": "M5_PENDING_REFUND_BYPASS",
        "description": "Allow refund while a valid pending proof exists (lets opener steal ZEC + asset, TM A5)",
        "old": "        if (o.status == Status.Pending) {\n            if (relay.isInBestChain(_pending[orderId].anchor)) revert SettlementIsPending(orderId);\n            revert SettlementIsStale(orderId);\n        }\n        if (o.status != Status.Open) revert OrderNotOpen(orderId);",
        "new": "        // MUTATED: allow refunding Pending orders\n        if (o.status != Status.Open && o.status != Status.Pending) revert OrderNotOpen(orderId);",
    },
]


def main() -> int:
    original_bytes = TARGET.read_bytes()
    original_sha = hashlib.sha256(original_bytes).hexdigest()
    original_text = original_bytes.decode("utf-8")

    results = []
    killed_count = 0

    try:
        for mut in MUTATIONS:
            assert mut["old"] in original_text, f"Target snippet not found for {mut['id']}"
            mutated_text = original_text.replace(mut["old"], mut["new"], 1)
            TARGET.write_bytes(mutated_text.encode("utf-8"))

            proc = subprocess.run(
                [FORGE, "test", "--match-contract", "ZeckoutOrders", "--summary"],
                cwd=str(CONTRACTS_DIR),
                capture_output=True,
                text=True,
            )
            killed = proc.returncode != 0
            if killed:
                killed_count += 1

            failing = [
                line.strip()
                for line in (proc.stdout + "\n" + proc.stderr).splitlines()
                if "[FAIL" in line
            ]
            results.append(
                {
                    "id": mut["id"],
                    "description": mut["description"],
                    "killed": killed,
                    "exitCode": proc.returncode,
                    "failingTests": failing[:10],
                }
            )
            print(f"[{ 'KILLED' if killed else 'SURVIVED' }] {mut['id']} -> {len(failing)} failing test(s)")
            for f in failing[:5]:
                print(f"    {f}")
    finally:
        TARGET.write_bytes(original_bytes)
        restored_sha = hashlib.sha256(TARGET.read_bytes()).hexdigest()
        assert restored_sha == original_sha, "CRITICAL: failed to restore ZeckoutOrders.sol"

    summary = {
        "total": len(MUTATIONS),
        "killed": killed_count,
        "survived": len(MUTATIONS) - killed_count,
        "killRate": f"{killed_count}/{len(MUTATIONS)}",
        "originalSha256": original_sha,
        "results": results,
    }
    print("\nSUMMARY_JSON:")
    print(json.dumps(summary, indent=2))
    return 0 if killed_count == len(MUTATIONS) else 1


if __name__ == "__main__":
    sys.exit(main())
