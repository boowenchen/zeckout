// SPDX-License-Identifier: MIT
// Adapted from Seam v0.2.0 ShieldedPaymentEscrow (Himess, MIT) with Zeckout v1.0 extensions (docs/SPEC.md §5).
pragma solidity 0.8.28;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {IERC721} from "@openzeppelin/contracts/token/ERC721/IERC721.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {EIP712} from "@openzeppelin/contracts/utils/cryptography/EIP712.sol";
import {ECDSA} from "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";
import {IZcashHeaderRelayReader} from "./interfaces/IZcashHeaderRelayReader.sol";
import {IZcashPaymentVerifier, ZcashPayment} from "./interfaces/IZcashPaymentVerifier.sol";
import {IZcashMaskedPaymentVerifier, ZcashMaskedPayment} from "./interfaces/IZcashMaskedPaymentVerifier.sol";
import {IZeckoutNotify} from "./interfaces/IZeckoutNotify.sol";
import {IZeckoutOrders} from "./IZeckoutOrders.sol";
import {ZcashFinalityGate} from "./ZcashFinalityGate.sol";

/// @title ZeckoutOrders
/// @notice Escrowed BNB Chain orders paid in shielded ZEC.
///         Supports BEP-20 (exact transfer, no fee-on-transfer/rebasing), native BNB, and ERC-721 custody.
///         Supports three modes (PayerEnforceable, OpenerTrusted, ProofOnly), dual settlement paths
///         (EIP-712 opener/watcher fast release & Seam ZK payment proof -> pending -> finalize),
///         stall-grace liveness bound, reorg drop & reopen, and timeout refund.
///         Immutable parameters; no owner, no pause, no upgrade. Zero Zcash txid/address/viewing-key on-chain.
contract ZeckoutOrders is IZeckoutOrders, ZcashFinalityGate, EIP712, ReentrancyGuard {
    using SafeERC20 for IERC20;

    /// @notice EIP-712 struct typehash for seller/watcher fast release.
    bytes32 public constant RELEASE_TYPEHASH =
        keccak256("Release(bytes32 orderId,bytes32 paymentRef,uint64 validUntil)");

    /// @notice Maximum plain Zcash note value in zatoshi (21,000,000 ZEC * 1e8).
    uint64 public constant MAX_ZATOSHI = 2_100_000_000_000_000;

    /// @notice Upper bound for time windows (`finalizeDelay`, `proveGrace`, `stallGrace`).
    uint64 public constant MAX_WINDOW = 365 days;

    /// @notice Minimum stall grace floor (ZK-RT-04) so transient relay outages cannot bypass `finalizeDepth`.
    uint64 public constant MIN_STALL_GRACE = 24 hours;

    /// @notice Gas stipend forwarded to the optional best-effort `notify` contract.
    uint256 public constant NOTIFY_GAS_STIPEND = 100_000;

    /// @notice Plain-amount Seam payment verifier (journal v1).
    IZcashPaymentVerifier public immutable verifier;

    /// @notice Optional amount-hidden Seam payment verifier (journal v2). address(0) disables masked proving.
    IZcashMaskedPaymentVerifier public immutable maskedVerifier;

    /// @notice Zcash headers that must follow the relay tip at prove time before finalize (unless stallGrace elapses).
    uint64 public immutable finalizeDepth;

    /// @notice Minimum wall-clock seconds after prove before finalize.
    uint64 public immutable finalizeDelay;

    /// @notice Seconds after `max(deadline, droppedAt)` during which a timely payment may still be proven.
    uint64 public immutable proveGrace;

    /// @notice Seconds after `readyTime` after which a stalled relay no longer blocks finalize (anchor must still be final).
    uint64 public immutable stallGrace;

    mapping(bytes32 orderId => Order) private _orders;
    mapping(bytes32 orderId => Pending) private _pending;

    constructor(
        IZcashPaymentVerifier verifier_,
        IZcashMaskedPaymentVerifier maskedVerifier_,
        uint256 minWork_,
        uint64 finalizeDepth_,
        uint64 finalizeDelay_,
        uint64 proveGrace_,
        uint64 stallGrace_
    )
        ZcashFinalityGate(
            IZcashHeaderRelayReader(_requireNonZeroVerifier(verifier_).relay()),
            verifier_.networkId(),
            minWork_
        )
        EIP712("Zeckout", "1")
    {
        if (finalizeDepth_ == 0 || finalizeDelay_ == 0 || proveGrace_ == 0 || stallGrace_ == 0) {
            revert ZeroWindow();
        }
        if (
            finalizeDepth_ > type(uint32).max || finalizeDelay_ > MAX_WINDOW || proveGrace_ > MAX_WINDOW
                || stallGrace_ > MAX_WINDOW
        ) {
            revert WindowTooLong();
        }
        if (stallGrace_ < MIN_STALL_GRACE) {
            revert StallGraceTooShort(stallGrace_, MIN_STALL_GRACE);
        }

        if (address(maskedVerifier_) != address(0)) {
            if (
                maskedVerifier_.relay() != verifier_.relay() || maskedVerifier_.networkId() != verifier_.networkId()
            ) {
                revert VerifierMismatch();
            }
        }

        verifier = verifier_;
        maskedVerifier = maskedVerifier_;
        finalizeDepth = finalizeDepth_;
        finalizeDelay = finalizeDelay_;
        proveGrace = proveGrace_;
        stallGrace = stallGrace_;
    }

    function _requireNonZeroVerifier(IZcashPaymentVerifier verifier_) private pure returns (IZcashPaymentVerifier) {
        if (address(verifier_) == address(0)) revert ZeroAddress();
        return verifier_;
    }

    /// @inheritdoc IZeckoutOrders
    function open(OpenParams calldata p) external payable nonReentrant returns (bytes32 orderId, bytes32 paymentRef) {
        if (p.payee == address(0) || p.payee == address(this)) revert InvalidOrder();
        if (p.receiverCommitment == bytes32(0)) revert InvalidOrder();
        if (p.deadline <= block.timestamp || p.deadline > type(uint64).max - proveGrace) revert InvalidOrder();

        if (!p.masked) {
            if (p.zatoshiOrMask == 0 || p.zatoshiOrMask > MAX_ZATOSHI) revert InvalidOrder();
        } else if (p.mode != OrderMode.OpenerTrusted && address(maskedVerifier) == address(0)) {
            revert MaskedVerifierNotConfigured();
        }

        if (p.assetKind == AssetKind.Erc20) {
            if (msg.value != 0 || p.asset == address(0) || p.asset == address(this) || p.amountOrTokenId == 0) {
                revert InvalidOrder();
            }
        } else if (p.assetKind == AssetKind.Native) {
            if (p.asset != address(0) || p.amountOrTokenId == 0 || msg.value != p.amountOrTokenId) {
                revert InvalidOrder();
            }
        } else {
            // AssetKind.Erc721 (tokenId 0 is valid)
            if (msg.value != 0 || p.asset == address(0) || p.asset == address(this)) {
                revert InvalidOrder();
            }
        }

        orderId = orderIdOf(msg.sender, p.openNonce);
        if (_orders[orderId].status != Status.None) revert OrderAlreadyExists(orderId);
        paymentRef = paymentRefOf(orderId);

        _orders[orderId] = Order({
            opener: msg.sender,
            assetKind: p.assetKind,
            asset: p.asset,
            amountOrTokenId: p.amountOrTokenId,
            payee: p.payee,
            receiverCommitment: p.receiverCommitment,
            masked: p.masked,
            zatoshiOrMask: p.zatoshiOrMask,
            deadline: p.deadline,
            droppedAt: 0,
            releaseKey: p.releaseKey,
            mode: p.mode,
            notify: p.notify,
            status: Status.Open,
            settlementKind: SettlementKind.None
        });

        emit OrderOpened(
            orderId,
            msg.sender,
            p.payee,
            paymentRef,
            p.assetKind,
            p.asset,
            p.amountOrTokenId,
            p.receiverCommitment,
            p.masked,
            p.zatoshiOrMask,
            p.deadline,
            p.mode
        );

        if (p.assetKind == AssetKind.Erc20) {
            IERC20 token = IERC20(p.asset);
            uint256 balanceBefore = token.balanceOf(address(this));
            token.safeTransferFrom(msg.sender, address(this), p.amountOrTokenId);
            uint256 received = token.balanceOf(address(this)) - balanceBefore;
            if (received != p.amountOrTokenId) revert TransferMismatch(received, p.amountOrTokenId);
        } else if (p.assetKind == AssetKind.Erc721) {
            IERC721 nft = IERC721(p.asset);
            nft.transferFrom(msg.sender, address(this), p.amountOrTokenId);
            if (nft.ownerOf(p.amountOrTokenId) != address(this)) revert Erc721CustodyFailed();
        }
    }

    /// @inheritdoc IZeckoutOrders
    function release(bytes32 orderId) external nonReentrant {
        Order storage o = _orders[orderId];
        if (o.status == Status.Pending) revert SettlementIsPending(orderId);
        if (o.status != Status.Open) revert OrderNotOpen(orderId);
        if (msg.sender != o.opener) revert NotOpener(orderId);
        if (o.mode == OrderMode.ProofOnly) revert ReleaseNotAllowed(orderId);

        _settle(orderId, SettlementKind.ReceiverReleased, o.payee);
    }

    /// @inheritdoc IZeckoutOrders
    function releaseWithSig(bytes32 orderId, uint64 validUntil, bytes calldata signature) external nonReentrant {
        Order storage o = _orders[orderId];
        if (o.status == Status.Pending) revert SettlementIsPending(orderId);
        if (o.status != Status.Open) revert OrderNotOpen(orderId);
        if (o.mode == OrderMode.ProofOnly) revert ReleaseNotAllowed(orderId);
        if (o.releaseKey == address(0)) revert ReleaseKeyNotSet(orderId);
        if (block.timestamp > validUntil) revert SignatureExpired(validUntil, block.timestamp);

        bytes32 digest = releaseDigest(orderId, validUntil);
        (address signer, ECDSA.RecoverError err,) = ECDSA.tryRecover(digest, signature);
        if (err != ECDSA.RecoverError.NoError || signer != o.releaseKey) revert InvalidSignature();

        _settle(orderId, SettlementKind.ReceiverReleased, o.payee);
    }

    /// @inheritdoc IZeckoutOrders
    function prove(bytes32 orderId, bytes calldata journal, bytes calldata seal) external nonReentrant {
        Order storage o = _orders[orderId];
        if (o.status == Status.Pending) {
            if (relay.isInBestChain(_pending[orderId].anchor)) revert SettlementAlreadyPending(orderId);
            _drop(orderId);
        } else if (o.status != Status.Open) {
            revert OrderNotOpen(orderId);
        }

        if (o.mode == OrderMode.OpenerTrusted) revert ProofNotAllowed(orderId);

        uint64 last = lastProofTime(orderId);
        if (block.timestamp > last) revert ProofWindowClosed(orderId, last);

        (bytes32 anchor, uint256 anchorWork) = _verifyProof(o, orderId, journal, seal);

        uint256 anchorTime = relay.headerOf(anchor).time;
        if (anchorTime > o.deadline) revert AnchorAfterDeadline(anchor, anchorTime, o.deadline);
        if (anchorWork < minWork) revert NotFinal(anchor, anchorWork, minWork);

        (, uint256 tipHeight,) = relay.bestChainTip();
        uint64 readyHeight = uint64(tipHeight) + finalizeDepth;
        uint64 readyTime = uint64(block.timestamp) + finalizeDelay;

        o.status = Status.Pending;
        _pending[orderId] = Pending({anchor: anchor, readyHeight: readyHeight, readyTime: readyTime});
        emit SettlementPending(orderId, anchor, readyHeight, readyTime);
    }

    function _verifyProof(Order storage o, bytes32 orderId, bytes calldata journal, bytes calldata seal)
        internal
        view
        returns (bytes32 anchor, uint256 anchorWork)
    {
        bytes32 expectedRef = paymentRefOf(orderId);
        if (!o.masked) {
            ZcashPayment memory p;
            (p, anchorWork) = verifier.verify(journal, seal);
            if (p.paymentRef != expectedRef) revert ReferenceMismatch(p.paymentRef);
            if (p.receiverCommitment != o.receiverCommitment) revert ReceiverMismatch(p.receiverCommitment);
            if (p.zatoshi < o.zatoshiOrMask) revert AmountTooLow(p.zatoshi, o.zatoshiOrMask);
            anchor = p.anchor;
        } else {
            if (address(maskedVerifier) == address(0)) revert MaskedVerifierNotConfigured();
            ZcashMaskedPayment memory mp;
            (mp, anchorWork) = maskedVerifier.verify(journal, seal);
            if (mp.paymentRef != expectedRef) revert ReferenceMismatch(mp.paymentRef);
            if (mp.receiverCommitment != o.receiverCommitment) revert ReceiverMismatch(mp.receiverCommitment);
            if (mp.maskedAmount != o.zatoshiOrMask) revert MaskedAmountMismatch(mp.maskedAmount, o.zatoshiOrMask);
            anchor = mp.anchor;
        }
    }

    /// @inheritdoc IZeckoutOrders
    function finalize(bytes32 orderId) external nonReentrant {
        _finalize(orderId, _orders[orderId].payee);
    }

    /// @inheritdoc IZeckoutOrders
    function finalizeTo(bytes32 orderId, address to) external nonReentrant {
        if (msg.sender != _orders[orderId].payee) revert NotPayee(orderId);
        if (to == address(0) || to == address(this)) revert InvalidRecipient();
        _finalize(orderId, to);
    }

    /// @inheritdoc IZeckoutOrders
    function drop(bytes32 orderId) external nonReentrant {
        Order storage o = _orders[orderId];
        Pending storage s = _pending[orderId];
        if (o.status != Status.Pending || s.anchor == bytes32(0)) revert NoPendingSettlement(orderId);
        if (relay.isInBestChain(s.anchor)) revert SettlementStillValid(orderId);
        _drop(orderId);
    }

    /// @inheritdoc IZeckoutOrders
    function refund(bytes32 orderId) external nonReentrant {
        _refund(orderId, _orders[orderId].opener);
    }

    /// @inheritdoc IZeckoutOrders
    function refundTo(bytes32 orderId, address to) external nonReentrant {
        if (msg.sender != _orders[orderId].opener) revert NotOpener(orderId);
        if (to == address(0) || to == address(this)) revert InvalidRecipient();
        _refund(orderId, to);
    }

    /// @inheritdoc IZeckoutOrders
    function orderIdOf(address opener, bytes32 openNonce) public pure returns (bytes32) {
        return keccak256(abi.encode(opener, openNonce));
    }

    /// @inheritdoc IZeckoutOrders
    function paymentRefOf(bytes32 orderId) public view returns (bytes32) {
        return keccak256(abi.encode(block.chainid, address(this), orderId));
    }

    /// @inheritdoc IZeckoutOrders
    function order(bytes32 orderId) external view returns (Order memory) {
        return _orders[orderId];
    }

    /// @inheritdoc IZeckoutOrders
    function pendingSettlement(bytes32 orderId) external view returns (Pending memory) {
        return _pending[orderId];
    }

    /// @inheritdoc IZeckoutOrders
    function lastProofTime(bytes32 orderId) public view returns (uint64) {
        Order storage o = _orders[orderId];
        uint64 from = o.droppedAt > o.deadline ? o.droppedAt : o.deadline;
        return from + proveGrace;
    }

    /// @inheritdoc IZeckoutOrders
    function isReleaseAllowed(bytes32 orderId) external view returns (bool) {
        Order storage o = _orders[orderId];
        return o.status != Status.None && o.mode != OrderMode.ProofOnly;
    }

    /// @inheritdoc IZeckoutOrders
    function isProofAllowed(bytes32 orderId) external view returns (bool) {
        Order storage o = _orders[orderId];
        return o.status != Status.None && o.mode != OrderMode.OpenerTrusted;
    }

    /// @inheritdoc IZeckoutOrders
    function domainSeparator() external view returns (bytes32) {
        return _domainSeparatorV4();
    }

    /// @inheritdoc IZeckoutOrders
    function releaseDigest(bytes32 orderId, uint64 validUntil) public view returns (bytes32) {
        bytes32 structHash = keccak256(abi.encode(RELEASE_TYPEHASH, orderId, paymentRefOf(orderId), validUntil));
        return _hashTypedDataV4(structHash);
    }

    function _finalize(bytes32 orderId, address to) internal {
        Order storage o = _orders[orderId];
        Pending memory s = _pending[orderId];
        if (o.status != Status.Pending || s.anchor == bytes32(0)) revert NoPendingSettlement(orderId);
        if (block.timestamp < s.readyTime) revert SettlementNotReady(orderId, s.readyHeight, s.readyTime);

        (, uint256 tipHeight,) = relay.bestChainTip();
        bool depthReached = tipHeight >= s.readyHeight;
        bool stallElapsed = block.timestamp >= uint256(s.readyTime) + uint256(stallGrace);
        if (!depthReached && !stallElapsed) revert SettlementNotReady(orderId, s.readyHeight, s.readyTime);

        _requireFinal(s.anchor);
        _settle(orderId, SettlementKind.PaymentProven, to);
    }

    /// @dev Single settlement choke point (SPEC §5 G06). Writes terminal state before any external call.
    function _settle(bytes32 orderId, SettlementKind kind, address to) internal {
        Order storage o = _orders[orderId];
        AssetKind assetKind = o.assetKind;
        address asset = o.asset;
        uint256 amountOrTokenId = o.amountOrTokenId;
        address notifyTarget = o.notify;

        delete _pending[orderId];
        o.status = Status.Settled;
        o.settlementKind = kind;

        emit OrderSettled(orderId, kind, to);

        _transferAsset(assetKind, asset, amountOrTokenId, to);

        if (notifyTarget != address(0)) {
            if (gasleft() < (NOTIFY_GAS_STIPEND * 64) / 63 + 5_000) revert InsufficientGasForNotify();
            bytes memory payload = abi.encodeCall(IZeckoutNotify.onZeckoutSettled, (orderId, kind, to));
            bool ok;
            // Bounded gas + zero returndata copy prevents return-bomb griefing while preserving best-effort delivery.
            assembly {
                ok := call(NOTIFY_GAS_STIPEND, notifyTarget, 0, add(payload, 32), mload(payload), 0, 0)
            }
            if (!ok) {
                emit NotifyFailed(orderId, notifyTarget);
            }
        }
    }

    function _refund(bytes32 orderId, address to) internal {
        Order storage o = _orders[orderId];
        if (o.status == Status.Pending) {
            if (relay.isInBestChain(_pending[orderId].anchor)) revert SettlementIsPending(orderId);
            revert SettlementIsStale(orderId);
        }
        if (o.status != Status.Open) revert OrderNotOpen(orderId);

        uint64 last = lastProofTime(orderId);
        if (block.timestamp <= last) revert ProofWindowOpen(orderId, last);

        AssetKind assetKind = o.assetKind;
        address asset = o.asset;
        uint256 amountOrTokenId = o.amountOrTokenId;

        o.status = Status.Refunded;
        emit OrderRefunded(orderId, to);

        _transferAsset(assetKind, asset, amountOrTokenId, to);
    }

    function _drop(bytes32 orderId) internal {
        delete _pending[orderId];
        _orders[orderId].status = Status.Open;
        _orders[orderId].droppedAt = uint64(block.timestamp);
        emit SettlementDropped(orderId);
    }

    function _transferAsset(AssetKind assetKind, address asset, uint256 amountOrTokenId, address to) internal {
        if (assetKind == AssetKind.Erc20) {
            IERC20(asset).safeTransfer(to, amountOrTokenId);
        } else if (assetKind == AssetKind.Native) {
            (bool ok,) = to.call{value: amountOrTokenId}("");
            if (!ok) revert NativeTransferFailed(to, amountOrTokenId);
        } else {
            IERC721(asset).safeTransferFrom(address(this), to, amountOrTokenId);
        }
    }
}
