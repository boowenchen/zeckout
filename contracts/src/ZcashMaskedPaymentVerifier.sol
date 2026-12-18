// SPDX-License-Identifier: MIT
// Upstream: Seam v0.2.0 (Himess, MIT) - src/payment/ZcashMaskedPaymentVerifier.sol
pragma solidity 0.8.28;

import {IZcashHeaderRelayReader} from "./interfaces/IZcashHeaderRelayReader.sol";
import {IRiscZeroVerifier} from "./interfaces/IRiscZeroVerifier.sol";
import {IZcashMaskedPaymentVerifier, ZcashMaskedPayment} from "./interfaces/IZcashMaskedPaymentVerifier.sol";

/// @title ZcashMaskedPaymentVerifier
/// @notice Checks Seam amount-hidden payment proofs (journal v2) for one pinned guest and one relay.
///         Immutable, no owner, no upgrade. Supports NU8 branch id (0x42E13092) via constructor `branchIds`.
contract ZcashMaskedPaymentVerifier is IZcashMaskedPaymentVerifier {
    uint256 public constant JOURNAL_LENGTH = 6 * 32;
    uint256 public constant JOURNAL_VERSION = 2;
    uint256 public constant MAX_BRANCH_IDS = 4;

    address public immutable relay;
    address public immutable riscZeroVerifier;
    bytes4 public immutable selector;
    bytes32 public immutable imageId;
    bytes32 public immutable networkId;

    uint32 private immutable _branch0;
    uint32 private immutable _branch1;
    uint32 private immutable _branch2;
    uint32 private immutable _branch3;

    error ZeroAddress();
    error ZeroSelectorOrImageId();
    error WrongNetwork(bytes32 relayNetworkId, bytes32 networkId);
    error InvalidBranchIds();

    constructor(
        IZcashHeaderRelayReader relay_,
        IRiscZeroVerifier riscZeroVerifier_,
        bytes4 selector_,
        bytes32 imageId_,
        bytes32 networkId_,
        uint32[] memory branchIds
    ) {
        if (address(relay_) == address(0) || address(riscZeroVerifier_) == address(0)) {
            revert ZeroAddress();
        }
        if (selector_ == bytes4(0) || imageId_ == bytes32(0)) revert ZeroSelectorOrImageId();
        bytes32 relayNetworkId = relay_.networkId();
        if (relayNetworkId != networkId_) revert WrongNetwork(relayNetworkId, networkId_);
        if (branchIds.length == 0 || branchIds.length > MAX_BRANCH_IDS) revert InvalidBranchIds();
        uint32[MAX_BRANCH_IDS] memory b;
        for (uint256 i; i < branchIds.length; ++i) {
            if (branchIds[i] == 0) revert InvalidBranchIds();
            b[i] = branchIds[i];
        }
        relay = address(relay_);
        riscZeroVerifier = address(riscZeroVerifier_);
        selector = selector_;
        imageId = imageId_;
        networkId = networkId_;
        (_branch0, _branch1, _branch2, _branch3) = (b[0], b[1], b[2], b[3]);
    }

    function branchAllowed(uint256 branchId) public view returns (bool) {
        return
            branchId != 0
                && (branchId == _branch0 || branchId == _branch1 || branchId == _branch2 || branchId == _branch3);
    }

    function verify(bytes calldata journal, bytes calldata seal)
        external
        view
        returns (ZcashMaskedPayment memory payment, uint256 anchorWork)
    {
        payment = _decode(journal);
        bytes4 sealSelector = seal.length >= 4 ? bytes4(seal[:4]) : bytes4(0);
        if (sealSelector != selector) revert SelectorMismatch(sealSelector);
        IZcashHeaderRelayReader r = IZcashHeaderRelayReader(relay);
        if (!r.isInBestChain(payment.anchor)) revert AnchorNotInBestChain(payment.anchor);
        IRiscZeroVerifier(riscZeroVerifier).verify(seal, imageId, sha256(journal));
        anchorWork = r.confirmationWork(payment.anchor);
    }

    function _decode(bytes calldata journal) internal view returns (ZcashMaskedPayment memory p) {
        if (journal.length != JOURNAL_LENGTH) revert InvalidJournalLength(journal.length);
        (uint256 version, uint256 branchId, bytes32 anchor, bytes32 ref, bytes32 receiver, uint256 masked) =
            abi.decode(journal, (uint256, uint256, bytes32, bytes32, bytes32, uint256));
        if (version != JOURNAL_VERSION) revert UnsupportedJournalVersion(version);
        if (!branchAllowed(branchId)) revert BranchNotAllowed(branchId);
        if (masked > type(uint64).max) revert MalformedJournal();
        p = ZcashMaskedPayment(uint32(branchId), anchor, ref, receiver, uint64(masked));
    }
}
