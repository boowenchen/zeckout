// SPDX-License-Identifier: MIT
// Upstream: Seam v0.2.0 (Himess, MIT) - src/payment/IZcashPaymentVerifier.sol
pragma solidity ^0.8.20;

/// @notice A shielded Ironwood payment, as a Seam payment proof's journal (version 1) states it.
struct ZcashPayment {
    uint32 branchId;
    bytes32 anchor;
    bytes32 paymentRef;
    bytes32 receiverCommitment;
    uint64 zatoshi;
}

/// @title IZcashPaymentVerifier
/// @notice Checks a Seam plain-amount payment proof (journal v1).
interface IZcashPaymentVerifier {
    error InvalidJournalLength(uint256 length);
    error MalformedJournal();
    error UnsupportedJournalVersion(uint256 version);
    error BranchNotAllowed(uint256 branchId);
    error SelectorMismatch(bytes4 selector);
    error AnchorNotInBestChain(bytes32 anchor);

    function relay() external view returns (address);
    function riscZeroVerifier() external view returns (address);
    function selector() external view returns (bytes4);
    function imageId() external view returns (bytes32);
    function networkId() external view returns (bytes32);

    function verify(bytes calldata journal, bytes calldata seal)
        external
        view
        returns (ZcashPayment memory payment, uint256 anchorWork);
}
