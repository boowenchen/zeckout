// SPDX-License-Identifier: MIT
// Upstream: RISC Zero / Seam v0.2.0 (MIT)
pragma solidity ^0.8.20;

/// @title IRiscZeroVerifier
/// @notice Minimal interface to RISC Zero's Groth16 verifier / router.
interface IRiscZeroVerifier {
    function verify(bytes calldata seal, bytes32 imageId, bytes32 journalDigest) external view;
}
