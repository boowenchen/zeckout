// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

/// @title IZeckoutOrders (v1.0)
/// @notice Escrowed BSC orders paid in shielded ZEC. See docs/SPEC.md §3 and §5 for the modes and state machine.
///         An order escrows one deliverable asset (BEP-20, native BNB, or ERC-721) for a fixed payee. It settles once,
///         by the opener's release (`ReceiverReleased`) or by a Seam payment proof checked against a Zcash header relay
///         (`PaymentProven`); otherwise the opener is refunded after the proof window. No owner, pause, or upgrade.
///         No Zcash txid, Zcash address, or viewing key is ever stored or emitted on-chain.
interface IZeckoutOrders {
    enum AssetKind {
        Erc20,
        Native,
        Erc721
    }

    /// @notice Settlement guarantee mode (SPEC §3, G02):
    ///         - PayerEnforceable (default): opener release OR ZK proof -> finalize
    ///         - OpenerTrusted: opener release only (`prove` disallowed)
    ///         - ProofOnly: ZK proof -> finalize only (`release` and `releaseWithSig` disallowed)
    enum OrderMode {
        PayerEnforceable,
        OpenerTrusted,
        ProofOnly
    }

    enum Status {
        None,
        Open,
        Pending,
        Settled,
        Refunded
    }

    enum SettlementKind {
        None,
        ReceiverReleased,
        PaymentProven
    }

    /// @dev Amount mode: plain orders (`masked == false`, journal v1) require proven note value >= `zatoshiOrMask`
    ///      (valid range 1..2.1e15 zatoshi); masked orders (`masked == true`, journal v2) require journal `maskedAmount`
    ///      == `zatoshiOrMask` exactly (any uint64).
    struct OpenParams {
        bytes32 openNonce; // random 32 bytes chosen by opener; orderId = keccak256(abi.encode(opener, openNonce))
        AssetKind assetKind;
        address asset; // token contract; address(0) for Native
        uint256 amountOrTokenId; // BEP-20 amount, wei, or ERC-721 tokenId
        address payee; // fixed; receives the asset on settlement
        bytes32 receiverCommitment; // keccak256(salt32 || receiver43)
        bool masked; // journal v2 (true) or v1 (false)
        uint64 zatoshiOrMask; // v1: minimum zatoshi (1..2.1e15); v2: M = (Z + R) mod 2^64
        uint64 deadline; // latest header time of a payment's anchor (unix seconds)
        address releaseKey; // EIP-712 signer allowed to release this order; address(0) = no EIP-712 key
        OrderMode mode; // PayerEnforceable, OpenerTrusted, or ProofOnly
        address notify; // optional; best-effort callback after settlement
    }

    struct Order {
        address opener;
        AssetKind assetKind;
        address asset;
        uint256 amountOrTokenId;
        address payee;
        bytes32 receiverCommitment;
        bool masked;
        uint64 zatoshiOrMask;
        uint64 deadline;
        uint64 droppedAt;
        address releaseKey;
        OrderMode mode;
        address notify;
        Status status;
        SettlementKind settlementKind;
    }

    struct Pending {
        bytes32 anchor;
        uint64 readyHeight; // relay height that ends the pending window
        uint64 readyTime; // timestamp that ends the pending window
    }

    event OrderOpened(
        bytes32 indexed orderId,
        address indexed opener,
        address indexed payee,
        bytes32 paymentRef,
        AssetKind assetKind,
        address asset,
        uint256 amountOrTokenId,
        bytes32 receiverCommitment,
        bool masked,
        uint64 zatoshiOrMask,
        uint64 deadline,
        OrderMode mode
    );
    event SettlementPending(bytes32 indexed orderId, bytes32 anchor, uint64 readyHeight, uint64 readyTime);
    event SettlementDropped(bytes32 indexed orderId);
    event OrderSettled(bytes32 indexed orderId, SettlementKind kind, address to);
    event OrderRefunded(bytes32 indexed orderId, address to);
    event NotifyFailed(bytes32 indexed orderId, address notify);

    error ZeroAddress();
    error VerifierMismatch();
    error ZeroWindow();
    error WindowTooLong();
    error StallGraceTooShort(uint64 stallGrace, uint64 minStallGrace);
    error InsufficientGasForNotify();
    error InvalidOrder();
    error InvalidRecipient();
    error OrderAlreadyExists(bytes32 orderId);
    error MaskedVerifierNotConfigured();
    error TransferMismatch(uint256 received, uint256 expected);
    error Erc721CustodyFailed();
    error NativeTransferFailed(address to, uint256 amount);
    error OrderNotOpen(bytes32 orderId);
    error OrderNotActive(bytes32 orderId);
    error NotOpener(bytes32 orderId);
    error NotPayee(bytes32 orderId);
    error ReleaseNotAllowed(bytes32 orderId);
    error ReleaseKeyNotSet(bytes32 orderId);
    error ProofNotAllowed(bytes32 orderId);
    error SignatureExpired(uint64 validUntil, uint256 currentTime);
    error InvalidSignature();
    error ProofWindowClosed(bytes32 orderId, uint64 lastProofTime);
    error ProofWindowOpen(bytes32 orderId, uint64 lastProofTime);
    error AnchorAfterDeadline(bytes32 anchor, uint256 anchorTime, uint64 deadline);
    error SettlementAlreadyPending(bytes32 orderId);
    error SettlementIsPending(bytes32 orderId);
    error SettlementIsStale(bytes32 orderId);
    error NoPendingSettlement(bytes32 orderId);
    error SettlementStillValid(bytes32 orderId);
    error SettlementNotReady(bytes32 orderId, uint64 readyHeight, uint64 readyTime);
    error ReferenceMismatch(bytes32 paymentRef);
    error ReceiverMismatch(bytes32 receiverCommitment);
    error AmountTooLow(uint64 zatoshi, uint64 required);
    error MaskedAmountMismatch(uint64 maskedAmount, uint64 expected);

    /// @notice Opens an order and escrows the asset (exact amount for BEP-20, `msg.value` for Native, token for ERC-721).
    function open(OpenParams calldata p) external payable returns (bytes32 orderId, bytes32 paymentRef);

    /// @notice Opener settles to the fixed payee (allowed only in Open, unless ProofOnly; Pending must finalize).
    function release(bytes32 orderId) external;

    /// @notice Anyone settles to the fixed payee with an EIP-712 Release signature from `releaseKey`
    ///         (allowed only in Open, unless ProofOnly; Pending must finalize as PaymentProven).
    function releaseWithSig(bytes32 orderId, uint64 validUntil, bytes calldata signature) external;

    /// @notice Anyone proves payment with a Seam journal and seal; starts the pending finality window.
    function prove(bytes32 orderId, bytes calldata journal, bytes calldata seal) external;

    /// @notice Anyone settles a pending order to its fixed payee once ready (or after `stallGrace`) with final anchor.
    function finalize(bytes32 orderId) external;

    /// @notice Payee settles a pending order to another address (for payees unable to receive the asset directly).
    function finalizeTo(bytes32 orderId, address to) external;

    /// @notice Anyone drops a pending settlement whose anchor left the relay's best chain; reopens proof window.
    function drop(bytes32 orderId) external;

    /// @notice Anyone returns the asset to the opener after `max(deadline, droppedAt) + proveGrace` with nothing pending.
    function refund(bytes32 orderId) external;

    /// @notice Opener returns the asset to another address after the proof window closes.
    function refundTo(bytes32 orderId, address to) external;

    function orderIdOf(address opener, bytes32 openNonce) external pure returns (bytes32);

    /// @notice keccak256(abi.encode(block.chainid, address(this), orderId))
    function paymentRefOf(bytes32 orderId) external view returns (bytes32);

    function order(bytes32 orderId) external view returns (Order memory);

    function pendingSettlement(bytes32 orderId) external view returns (Pending memory);

    function lastProofTime(bytes32 orderId) external view returns (uint64);

    function isReleaseAllowed(bytes32 orderId) external view returns (bool);

    function isProofAllowed(bytes32 orderId) external view returns (bool);

    function domainSeparator() external view returns (bytes32);

    function releaseDigest(bytes32 orderId, uint64 validUntil) external view returns (bytes32);
}
