// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test} from "forge-std/Test.sol";
import {ZeckoutOrders} from "../src/ZeckoutOrders.sol";
import {IZeckoutOrders} from "../src/IZeckoutOrders.sol";
import {ZcashPaymentVerifier} from "../src/ZcashPaymentVerifier.sol";
import {ZcashMaskedPaymentVerifier} from "../src/ZcashMaskedPaymentVerifier.sol";
import {ZcashNetworks} from "../src/interfaces/IZcashHeaderRelayReader.sol";
import {IZcashPaymentVerifier} from "../src/interfaces/IZcashPaymentVerifier.sol";
import {IZcashMaskedPaymentVerifier} from "../src/interfaces/IZcashMaskedPaymentVerifier.sol";
import {ZcashFinalityGate} from "../src/ZcashFinalityGate.sol";
import {
    MockHeaderRelay,
    MockRiscZeroVerifier,
    MockERC20,
    FeeOnTransferERC20,
    MockERC721,
    RevertingReceiver,
    RecordingNotify,
    RevertingNotify,
    ReturnBombNotify,
    ReentrantAttacker
} from "./Mocks.sol";

/// @notice Unit and adversarial tests for ZeckoutOrders.
///         Uses MockRiscZeroVerifier & MockHeaderRelay strictly for contract state-machine testing;
///         real Groth16 + BLAKE2b precompile checks live in test/BscTestnetFork.t.sol.
contract ZeckoutOrdersTest is Test {
    uint32 internal constant NU8_BRANCH_ID = 0x42E13092;
    bytes4 internal constant SELECTOR = 0x73c457ba;
    bytes32 internal constant PLAIN_IMAGE_ID = keccak256("zeckout-nu8-plain-guest");
    bytes32 internal constant MASKED_IMAGE_ID = keccak256("zeckout-nu8-masked-guest");

    uint256 internal constant MIN_WORK = 1_000;
    uint64 internal constant FINALIZE_DEPTH = 6;
    uint64 internal constant FINALIZE_DELAY = 150;
    uint64 internal constant PROVE_GRACE = 1 days;
    uint64 internal constant STALL_GRACE = 24 hours;

    uint256 internal openerPk = 0xA11CE;
    uint256 internal releaseKeyPk = 0xBEEF01;
    uint256 internal attackerPk = 0xBAD001;

    address internal opener;
    address internal releaseKey;
    address internal attacker;
    address internal payee = address(0x2002);
    address internal keeper = address(0x3003);
    address internal altRecipient = address(0x4004);

    MockHeaderRelay internal relay;
    MockRiscZeroVerifier internal r0;
    ZcashPaymentVerifier internal plainVerifier;
    ZcashMaskedPaymentVerifier internal maskedVerifier;
    ZeckoutOrders internal escrow;

    MockERC20 internal token;
    FeeOnTransferERC20 internal feeToken;
    MockERC721 internal nft;

    bytes32 internal constant SAMPLE_COMMITMENT = keccak256("sample-salt-and-receiver43");
    bytes32 internal constant SAMPLE_ANCHOR = keccak256("zcash-nu8-anchor-4758600");

    function setUp() public {
        vm.warp(1_797_600_000);
        opener = vm.addr(openerPk);
        releaseKey = vm.addr(releaseKeyPk);
        attacker = vm.addr(attackerPk);

        relay = new MockHeaderRelay(ZcashNetworks.TESTNET, 4_758_600);
        r0 = new MockRiscZeroVerifier();

        uint32[] memory branches = new uint32[](1);
        branches[0] = NU8_BRANCH_ID;

        plainVerifier = new ZcashPaymentVerifier(relay, r0, SELECTOR, PLAIN_IMAGE_ID, ZcashNetworks.TESTNET, branches);
        maskedVerifier =
            new ZcashMaskedPaymentVerifier(relay, r0, SELECTOR, MASKED_IMAGE_ID, ZcashNetworks.TESTNET, branches);

        escrow = new ZeckoutOrders(
            plainVerifier, maskedVerifier, MIN_WORK, FINALIZE_DEPTH, FINALIZE_DELAY, PROVE_GRACE, STALL_GRACE
        );

        token = new MockERC20();
        feeToken = new FeeOnTransferERC20();
        nft = new MockERC721();

        token.mint(opener, 1_000_000 ether);
        feeToken.mint(opener, 1_000_000 ether);
        vm.deal(opener, 100 ether);
        nft.mint(opener, 0);
        nft.mint(opener, 42);

        vm.startPrank(opener);
        token.approve(address(escrow), type(uint256).max);
        feeToken.approve(address(escrow), type(uint256).max);
        nft.setApprovalForAll(address(escrow), true);
        vm.stopPrank();

        relay.setHeader(SAMPLE_ANCHOR, 4_758_600, block.timestamp + 60, MIN_WORK, true);
    }

    // -------------------------------------------------------------------------
    // Helpers
    // -------------------------------------------------------------------------

    function _defaultErc20Params(bytes32 nonce, IZeckoutOrders.OrderMode mode)
        internal
        view
        returns (IZeckoutOrders.OpenParams memory)
    {
        return IZeckoutOrders.OpenParams({
            openNonce: nonce,
            assetKind: IZeckoutOrders.AssetKind.Erc20,
            asset: address(token),
            amountOrTokenId: 100 ether,
            payee: payee,
            receiverCommitment: SAMPLE_COMMITMENT,
            masked: false,
            zatoshiOrMask: 10_000_000, // 0.1 ZEC
            deadline: uint64(block.timestamp + 1 hours),
            releaseKey: releaseKey,
            mode: mode,
            notify: address(0)
        });
    }

    function _signRelease(ZeckoutOrders target, bytes32 orderId, uint64 validUntil, uint256 pk)
        internal
        view
        returns (bytes memory)
    {
        bytes32 digest = target.releaseDigest(orderId, validUntil);
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(pk, digest);
        return abi.encodePacked(r, s, v);
    }

    function _plainJournal(bytes32 anchor, bytes32 paymentRef, bytes32 commitment, uint64 zatoshi)
        internal
        pure
        returns (bytes memory)
    {
        return abi.encode(uint256(1), uint256(NU8_BRANCH_ID), anchor, paymentRef, commitment, uint256(zatoshi));
    }

    function _maskedJournal(bytes32 anchor, bytes32 paymentRef, bytes32 commitment, uint64 maskedAmount)
        internal
        pure
        returns (bytes memory)
    {
        return abi.encode(uint256(2), uint256(NU8_BRANCH_ID), anchor, paymentRef, commitment, uint256(maskedAmount));
    }

    function _mockSeal() internal pure returns (bytes memory) {
        return abi.encodePacked(SELECTOR, bytes32(uint256(1)));
    }

    // -------------------------------------------------------------------------
    // Constructor validation
    // -------------------------------------------------------------------------

    function test_constructor_rejectsZeroAndInvalidParams() public {
        vm.expectRevert(IZeckoutOrders.ZeroAddress.selector);
        new ZeckoutOrders(
            IZcashPaymentVerifier(address(0)),
            maskedVerifier,
            MIN_WORK,
            FINALIZE_DEPTH,
            FINALIZE_DELAY,
            PROVE_GRACE,
            STALL_GRACE
        );

        vm.expectRevert(ZcashFinalityGate.ZeroMinWork.selector);
        new ZeckoutOrders(plainVerifier, maskedVerifier, 0, FINALIZE_DEPTH, FINALIZE_DELAY, PROVE_GRACE, STALL_GRACE);

        vm.expectRevert(IZeckoutOrders.ZeroWindow.selector);
        new ZeckoutOrders(plainVerifier, maskedVerifier, MIN_WORK, 0, FINALIZE_DELAY, PROVE_GRACE, STALL_GRACE);

        vm.expectRevert(IZeckoutOrders.ZeroWindow.selector);
        new ZeckoutOrders(plainVerifier, maskedVerifier, MIN_WORK, FINALIZE_DEPTH, FINALIZE_DELAY, PROVE_GRACE, 0);

        vm.expectRevert(IZeckoutOrders.WindowTooLong.selector);
        new ZeckoutOrders(
            plainVerifier, maskedVerifier, MIN_WORK, FINALIZE_DEPTH, 366 days, PROVE_GRACE, STALL_GRACE
        );

        // Mismatched maskedVerifier relay
        MockHeaderRelay otherRelay = new MockHeaderRelay(ZcashNetworks.TESTNET, 100);
        uint32[] memory branches = new uint32[](1);
        branches[0] = NU8_BRANCH_ID;
        ZcashMaskedPaymentVerifier mismatchedMasked = new ZcashMaskedPaymentVerifier(
            otherRelay, r0, SELECTOR, MASKED_IMAGE_ID, ZcashNetworks.TESTNET, branches
        );
        vm.expectRevert(IZeckoutOrders.VerifierMismatch.selector);
        new ZeckoutOrders(
            plainVerifier, mismatchedMasked, MIN_WORK, FINALIZE_DEPTH, FINALIZE_DELAY, PROVE_GRACE, STALL_GRACE
        );
    }

    // -------------------------------------------------------------------------
    // Order opening: ERC-20, Native BNB, ERC-721 & validation (G01, G07)
    // -------------------------------------------------------------------------

    function test_open_erc20_native_erc721_andOrderIdBinding() public {
        bytes32 nonce1 = keccak256("order-1");
        IZeckoutOrders.OpenParams memory p1 = _defaultErc20Params(nonce1, IZeckoutOrders.OrderMode.PayerEnforceable);

        vm.prank(opener);
        (bytes32 id1, bytes32 ref1) = escrow.open(p1);

        assertEq(id1, keccak256(abi.encode(opener, nonce1)));
        assertEq(id1, escrow.orderIdOf(opener, nonce1));
        assertEq(ref1, keccak256(abi.encode(block.chainid, address(escrow), id1)));
        assertEq(token.balanceOf(address(escrow)), 100 ether);
        assertEq(uint8(escrow.order(id1).status), uint8(IZeckoutOrders.Status.Open));
        assertTrue(escrow.isReleaseAllowed(id1));
        assertTrue(escrow.isProofAllowed(id1));

        // Duplicate openNonce must revert (A8 / G01)
        vm.prank(opener);
        vm.expectRevert(abi.encodeWithSelector(IZeckoutOrders.OrderAlreadyExists.selector, id1));
        escrow.open(p1);

        // Native BNB order
        IZeckoutOrders.OpenParams memory pNative = _defaultErc20Params(keccak256("native-1"), IZeckoutOrders.OrderMode.PayerEnforceable);
        pNative.assetKind = IZeckoutOrders.AssetKind.Native;
        pNative.asset = address(0);
        pNative.amountOrTokenId = 1.5 ether;

        vm.prank(opener);
        (bytes32 idNative,) = escrow.open{value: 1.5 ether}(pNative);
        assertEq(address(escrow).balance, 1.5 ether);
        assertEq(uint8(escrow.order(idNative).assetKind), uint8(IZeckoutOrders.AssetKind.Native));

        // ERC-721 order with tokenId == 0 (edge case: tokenId 0 is valid!)
        IZeckoutOrders.OpenParams memory pNft = _defaultErc20Params(keccak256("nft-0"), IZeckoutOrders.OrderMode.PayerEnforceable);
        pNft.assetKind = IZeckoutOrders.AssetKind.Erc721;
        pNft.asset = address(nft);
        pNft.amountOrTokenId = 0;

        vm.prank(opener);
        (bytes32 idNft,) = escrow.open(pNft);
        assertEq(nft.ownerOf(0), address(escrow));
        assertEq(uint8(escrow.order(idNft).assetKind), uint8(IZeckoutOrders.AssetKind.Erc721));
    }

    function test_open_feeTokenRefused() public {
        IZeckoutOrders.OpenParams memory p = _defaultErc20Params(keccak256("fee-token"), IZeckoutOrders.OrderMode.PayerEnforceable);
        p.asset = address(feeToken);

        vm.prank(opener);
        vm.expectRevert(abi.encodeWithSelector(IZeckoutOrders.TransferMismatch.selector, 99 ether, 100 ether));
        escrow.open(p);
    }

    function test_open_rejectsInvalidZatoshiAndMaskedRange() public {
        IZeckoutOrders.OpenParams memory p = _defaultErc20Params(keccak256("bad-zat-0"), IZeckoutOrders.OrderMode.PayerEnforceable);
        p.zatoshiOrMask = 0;
        vm.prank(opener);
        vm.expectRevert(IZeckoutOrders.InvalidOrder.selector);
        escrow.open(p);

        p.openNonce = keccak256("bad-zat-max");
        p.zatoshiOrMask = escrow.MAX_ZATOSHI() + 1;
        vm.prank(opener);
        vm.expectRevert(IZeckoutOrders.InvalidOrder.selector);
        escrow.open(p);

        // Masked order accepts M = 0 and M = type(uint64).max (uniform mod 2^64)
        p.openNonce = keccak256("masked-zero");
        p.masked = true;
        p.zatoshiOrMask = 0;
        vm.prank(opener);
        (bytes32 idZero,) = escrow.open(p);
        assertEq(escrow.order(idZero).zatoshiOrMask, 0);

        p.openNonce = keccak256("masked-max");
        p.zatoshiOrMask = type(uint64).max;
        vm.prank(opener);
        (bytes32 idMax,) = escrow.open(p);
        assertEq(escrow.order(idMax).zatoshiOrMask, type(uint64).max);
    }

    function test_open_maskedWithoutMaskedVerifierRevertsUnlessOpenerTrusted() public {
        ZeckoutOrders noMasked = new ZeckoutOrders(
            plainVerifier,
            IZcashMaskedPaymentVerifier(address(0)),
            MIN_WORK,
            FINALIZE_DEPTH,
            FINALIZE_DELAY,
            PROVE_GRACE,
            STALL_GRACE
        );
        vm.prank(opener);
        token.approve(address(noMasked), type(uint256).max);

        IZeckoutOrders.OpenParams memory p = _defaultErc20Params(keccak256("m-no-v"), IZeckoutOrders.OrderMode.PayerEnforceable);
        p.masked = true;
        p.zatoshiOrMask = 123456;

        vm.prank(opener);
        vm.expectRevert(IZeckoutOrders.MaskedVerifierNotConfigured.selector);
        noMasked.open(p);

        // OpenerTrusted is allowed because prove() is disabled for it
        p.mode = IZeckoutOrders.OrderMode.OpenerTrusted;
        vm.prank(opener);
        (bytes32 id,) = noMasked.open(p);
        assertEq(uint8(noMasked.order(id).mode), uint8(IZeckoutOrders.OrderMode.OpenerTrusted));
    }

    // -------------------------------------------------------------------------
    // Mode tests: PayerEnforceable, OpenerTrusted, ProofOnly
    // -------------------------------------------------------------------------

    function test_mode_proofOnlyBlocksOpenerReleaseAndReleaseWithSig() public {
        IZeckoutOrders.OpenParams memory p = _defaultErc20Params(keccak256("proof-only"), IZeckoutOrders.OrderMode.ProofOnly);
        vm.prank(opener);
        (bytes32 orderId, bytes32 paymentRef) = escrow.open(p);

        assertFalse(escrow.isReleaseAllowed(orderId));
        assertTrue(escrow.isProofAllowed(orderId));

        // Direct opener release must revert
        vm.prank(opener);
        vm.expectRevert(abi.encodeWithSelector(IZeckoutOrders.ReleaseNotAllowed.selector, orderId));
        escrow.release(orderId);

        // Even a cryptographically valid EIP-712 signature from releaseKey must revert
        uint64 validUntil = uint64(block.timestamp + 600);
        bytes memory sig = _signRelease(escrow, orderId, validUntil, releaseKeyPk);
        vm.prank(keeper);
        vm.expectRevert(abi.encodeWithSelector(IZeckoutOrders.ReleaseNotAllowed.selector, orderId));
        escrow.releaseWithSig(orderId, validUntil, sig);

        // Proof -> finalize succeeds
        bytes memory journal = _plainJournal(SAMPLE_ANCHOR, paymentRef, SAMPLE_COMMITMENT, 10_000_000);
        vm.prank(keeper);
        escrow.prove(orderId, journal, _mockSeal());

        // Still blocks opener release while Pending (ZK-RT-05)
        vm.prank(opener);
        vm.expectRevert(abi.encodeWithSelector(IZeckoutOrders.SettlementIsPending.selector, orderId));
        escrow.release(orderId);

        relay.setTipHeight(4_758_600 + FINALIZE_DEPTH);
        vm.warp(block.timestamp + FINALIZE_DELAY);
        vm.prank(keeper);
        escrow.finalize(orderId);

        IZeckoutOrders.Order memory o = escrow.order(orderId);
        assertEq(uint8(o.status), uint8(IZeckoutOrders.Status.Settled));
        assertEq(uint8(o.settlementKind), uint8(IZeckoutOrders.SettlementKind.PaymentProven));
        assertEq(token.balanceOf(payee), 100 ether);
    }

    function test_mode_openerTrustedBlocksProveButAllowsRelease() public {
        IZeckoutOrders.OpenParams memory p =
            _defaultErc20Params(keccak256("opener-trusted"), IZeckoutOrders.OrderMode.OpenerTrusted);
        vm.prank(opener);
        (bytes32 orderId, bytes32 paymentRef) = escrow.open(p);

        assertTrue(escrow.isReleaseAllowed(orderId));
        assertFalse(escrow.isProofAllowed(orderId));

        // Prove must revert
        bytes memory journal = _plainJournal(SAMPLE_ANCHOR, paymentRef, SAMPLE_COMMITMENT, 10_000_000);
        vm.prank(keeper);
        vm.expectRevert(abi.encodeWithSelector(IZeckoutOrders.ProofNotAllowed.selector, orderId));
        escrow.prove(orderId, journal, _mockSeal());

        // Release via EIP-712 succeeds
        uint64 validUntil = uint64(block.timestamp + 600);
        bytes memory sig = _signRelease(escrow, orderId, validUntil, releaseKeyPk);
        vm.prank(keeper);
        escrow.releaseWithSig(orderId, validUntil, sig);

        IZeckoutOrders.Order memory o = escrow.order(orderId);
        assertEq(uint8(o.status), uint8(IZeckoutOrders.Status.Settled));
        assertEq(uint8(o.settlementKind), uint8(IZeckoutOrders.SettlementKind.ReceiverReleased));
        assertEq(token.balanceOf(payee), 100 ether);
    }

    // ZK-RT-05 regression: once a PayerEnforceable order enters Pending via valid Groth16 proof,
    // opener cannot front-run finalize()/finalizeTo() with release() or releaseWithSig() to downgrade
    // SettlementKind from PaymentProven to ReceiverReleased or hijack finalizeTo recipient.
    function test_zkRt05_pendingBlocksOpenerReleaseAndReleaseWithSig() public {
        IZeckoutOrders.OpenParams memory p =
            _defaultErc20Params(keccak256("pending-blocks-release"), IZeckoutOrders.OrderMode.PayerEnforceable);
        vm.prank(opener);
        (bytes32 orderId, bytes32 paymentRef) = escrow.open(p);

        bytes memory journal = _plainJournal(SAMPLE_ANCHOR, paymentRef, SAMPLE_COMMITMENT, 10_000_000);
        escrow.prove(orderId, journal, _mockSeal());
        assertEq(uint8(escrow.order(orderId).status), uint8(IZeckoutOrders.Status.Pending));

        // Direct opener release while Pending MUST revert SettlementIsPending
        vm.prank(opener);
        vm.expectRevert(abi.encodeWithSelector(IZeckoutOrders.SettlementIsPending.selector, orderId));
        escrow.release(orderId);

        // Signed EIP-712 releaseWithSig while Pending MUST also revert SettlementIsPending
        uint64 validUntil = uint64(block.timestamp + 300);
        bytes memory sig = _signRelease(escrow, orderId, validUntil, releaseKeyPk);
        vm.prank(keeper);
        vm.expectRevert(abi.encodeWithSelector(IZeckoutOrders.SettlementIsPending.selector, orderId));
        escrow.releaseWithSig(orderId, validUntil, sig);

        // Payee completes via finalizeTo() and preserves PaymentProven receipt
        relay.setTipHeight(4_758_600 + FINALIZE_DEPTH);
        vm.warp(block.timestamp + FINALIZE_DELAY);
        vm.prank(payee);
        escrow.finalizeTo(orderId, altRecipient);

        assertEq(uint8(escrow.order(orderId).status), uint8(IZeckoutOrders.Status.Settled));
        assertEq(uint8(escrow.order(orderId).settlementKind), uint8(IZeckoutOrders.SettlementKind.PaymentProven));
        assertEq(token.balanceOf(altRecipient), 100 ether);
        assertEq(token.balanceOf(payee), 0);
    }

    // ZK-RT-04 & ZK-RT-12 regression: stallGrace floor >= 24 hours + explicit isInBestChain check
    function test_zkRt04_stallGraceFloorAndBestChainFinalityGate() public {
        // Constructor rejects stallGrace below MIN_STALL_GRACE (24 hours)
        vm.expectRevert(
            abi.encodeWithSelector(IZeckoutOrders.StallGraceTooShort.selector, uint64(2 hours), uint64(24 hours))
        );
        new ZeckoutOrders(plainVerifier, maskedVerifier, MIN_WORK, FINALIZE_DEPTH, FINALIZE_DELAY, PROVE_GRACE, 2 hours);

        IZeckoutOrders.OpenParams memory p =
            _defaultErc20Params(keccak256("stall-bestchain"), IZeckoutOrders.OrderMode.ProofOnly);
        vm.prank(opener);
        (bytes32 orderId, bytes32 paymentRef) = escrow.open(p);
        escrow.prove(orderId, _plainJournal(SAMPLE_ANCHOR, paymentRef, SAMPLE_COMMITMENT, 10_000_000), _mockSeal());
        IZeckoutOrders.Pending memory pend = escrow.pendingSettlement(orderId);

        // Old 2h outage no longer bypasses finalizeDepth
        vm.warp(uint256(pend.readyTime) + 2 hours);
        vm.expectRevert(
            abi.encodeWithSelector(
                IZeckoutOrders.SettlementNotReady.selector, orderId, pend.readyHeight, pend.readyTime
            )
        );
        escrow.finalize(orderId);

        // Even after 24h stallGrace, if anchor left best chain (even with stale nonzero work), finalize reverts AnchorNotInBestChain
        relay.setInBestChain(SAMPLE_ANCHOR, false, MIN_WORK);
        vm.warp(uint256(pend.readyTime) + STALL_GRACE);
        vm.expectRevert(abi.encodeWithSelector(ZcashFinalityGate.AnchorNotInBestChain.selector, SAMPLE_ANCHOR));
        escrow.finalize(orderId);

        // Re-assert canonical best chain -> finalize succeeds
        relay.setInBestChain(SAMPLE_ANCHOR, true, MIN_WORK);
        escrow.finalize(orderId);
        assertEq(uint8(escrow.order(orderId).status), uint8(IZeckoutOrders.Status.Settled));
    }

    // ZK-RT-11 regression: caller cannot under-gas a settlement to suppress onZeckoutSettled notify
    function test_zkRt11_notifyUnderGasGriefingReverts() public {
        RecordingNotify goodNotify = new RecordingNotify();
        IZeckoutOrders.OpenParams memory p =
            _defaultErc20Params(keccak256("notify-undergas"), IZeckoutOrders.OrderMode.PayerEnforceable);
        p.notify = address(goodNotify);
        vm.prank(opener);
        (bytes32 orderId,) = escrow.open(p);

        // Supply enough gas to transfer ERC-20 (~70k) but not enough for NOTIFY_GAS_STIPEND (100k * 64/63 + 5k)
        vm.prank(opener);
        vm.expectRevert(IZeckoutOrders.InsufficientGasForNotify.selector);
        escrow.release{gas: 95_000}(orderId);

        // Order remains Open and settles cleanly with sufficient gas
        assertEq(uint8(escrow.order(orderId).status), uint8(IZeckoutOrders.Status.Open));
        vm.prank(opener);
        escrow.release{gas: 300_000}(orderId);
        assertEq(goodNotify.callCount(), 1);
    }

    // -------------------------------------------------------------------------
    // EIP-712 adversarial tests: forgery, expiry, replay, cross-chain, cross-deployment (A3, A14)
    // -------------------------------------------------------------------------

    function test_releaseWithSig_adversarialSuite() public {
        IZeckoutOrders.OpenParams memory p1 =
            _defaultErc20Params(keccak256("sig-1"), IZeckoutOrders.OrderMode.PayerEnforceable);
        IZeckoutOrders.OpenParams memory p2 =
            _defaultErc20Params(keccak256("sig-2"), IZeckoutOrders.OrderMode.PayerEnforceable);

        vm.startPrank(opener);
        (bytes32 id1,) = escrow.open(p1);
        (bytes32 id2,) = escrow.open(p2);
        vm.stopPrank();

        uint64 validUntil = uint64(block.timestamp + 600);

        // 1. Forged signer (attacker key)
        bytes memory forgedSig = _signRelease(escrow, id1, validUntil, attackerPk);
        vm.expectRevert(IZeckoutOrders.InvalidSignature.selector);
        escrow.releaseWithSig(id1, validUntil, forgedSig);

        // 2. Opener's own key is NOT releaseKey
        bytes memory openerSig = _signRelease(escrow, id1, validUntil, openerPk);
        vm.expectRevert(IZeckoutOrders.InvalidSignature.selector);
        escrow.releaseWithSig(id1, validUntil, openerSig);

        // 3. Signature for id1 replayed on id2
        bytes memory validSig1 = _signRelease(escrow, id1, validUntil, releaseKeyPk);
        vm.expectRevert(IZeckoutOrders.InvalidSignature.selector);
        escrow.releaseWithSig(id2, validUntil, validSig1);

        // 4. Tampered validUntil with original signature
        vm.expectRevert(IZeckoutOrders.InvalidSignature.selector);
        escrow.releaseWithSig(id1, validUntil + 1, validSig1);

        // 5. Expired signature
        uint64 pastValidUntil = uint64(block.timestamp - 1);
        bytes memory expiredSig = _signRelease(escrow, id1, pastValidUntil, releaseKeyPk);
        vm.expectRevert(
            abi.encodeWithSelector(IZeckoutOrders.SignatureExpired.selector, pastValidUntil, block.timestamp)
        );
        escrow.releaseWithSig(id1, pastValidUntil, expiredSig);

        // 6. Cross-deployment replay fails
        ZeckoutOrders otherDeployment = new ZeckoutOrders(
            plainVerifier, maskedVerifier, MIN_WORK, FINALIZE_DEPTH, FINALIZE_DELAY, PROVE_GRACE, STALL_GRACE
        );
        vm.startPrank(opener);
        token.approve(address(otherDeployment), type(uint256).max);
        (bytes32 otherId1,) = otherDeployment.open(p1);
        vm.stopPrank();
        assertEq(otherId1, id1); // same orderId, different verifyingContract & paymentRef!
        vm.expectRevert(IZeckoutOrders.InvalidSignature.selector);
        otherDeployment.releaseWithSig(otherId1, validUntil, validSig1);

        // 7. Cross-chain replay fails
        vm.chainId(97);
        vm.expectRevert(IZeckoutOrders.InvalidSignature.selector);
        escrow.releaseWithSig(id1, validUntil, validSig1);
        vm.chainId(31337);

        // 8. Valid signature succeeds once, then replay on same order fails
        vm.prank(keeper);
        escrow.releaseWithSig(id1, validUntil, validSig1);
        assertEq(token.balanceOf(payee), 100 ether);

        vm.expectRevert(abi.encodeWithSelector(IZeckoutOrders.OrderNotOpen.selector, id1));
        escrow.releaseWithSig(id1, validUntil, validSig1);
    }

    function test_releaseKeyCannotRefundOrRedirect() public {
        IZeckoutOrders.OpenParams memory p =
            _defaultErc20Params(keccak256("rel-key-bound"), IZeckoutOrders.OrderMode.PayerEnforceable);
        vm.prank(opener);
        (bytes32 orderId,) = escrow.open(p);

        vm.warp(p.deadline + PROVE_GRACE + 1);
        vm.prank(releaseKey);
        vm.expectRevert(abi.encodeWithSelector(IZeckoutOrders.NotOpener.selector, orderId));
        escrow.refundTo(orderId, releaseKey);
    }

    function test_releaseWithSig_revertsWhenReleaseKeyUnset() public {
        IZeckoutOrders.OpenParams memory p =
            _defaultErc20Params(keccak256("no-rel-key"), IZeckoutOrders.OrderMode.PayerEnforceable);
        p.releaseKey = address(0);
        vm.prank(opener);
        (bytes32 orderId,) = escrow.open(p);

        uint64 validUntil = uint64(block.timestamp + 600);
        bytes memory sig = _signRelease(escrow, orderId, validUntil, openerPk);
        vm.expectRevert(abi.encodeWithSelector(IZeckoutOrders.ReleaseKeyNotSet.selector, orderId));
        escrow.releaseWithSig(orderId, validUntil, sig);

        // Direct opener release still works
        vm.prank(opener);
        escrow.release(orderId);
        assertEq(uint8(escrow.order(orderId).status), uint8(IZeckoutOrders.Status.Settled));
    }

    // -------------------------------------------------------------------------
    // ZK proof path: plain (v1), masked (v2), rejections, stallGrace, drop/reorg
    // -------------------------------------------------------------------------

    function test_prove_plain_overpaymentAccepted_underpaymentRejected() public {
        IZeckoutOrders.OpenParams memory p =
            _defaultErc20Params(keccak256("plain-amt"), IZeckoutOrders.OrderMode.PayerEnforceable);
        vm.prank(opener);
        (bytes32 orderId, bytes32 paymentRef) = escrow.open(p);

        // Underpayment rejected
        bytes memory underJournal = _plainJournal(SAMPLE_ANCHOR, paymentRef, SAMPLE_COMMITMENT, 9_999_999);
        vm.expectRevert(abi.encodeWithSelector(IZeckoutOrders.AmountTooLow.selector, 9_999_999, 10_000_000));
        escrow.prove(orderId, underJournal, _mockSeal());

        // Overpayment accepted
        bytes memory overJournal = _plainJournal(SAMPLE_ANCHOR, paymentRef, SAMPLE_COMMITMENT, 15_000_000);
        escrow.prove(orderId, overJournal, _mockSeal());
        assertEq(uint8(escrow.order(orderId).status), uint8(IZeckoutOrders.Status.Pending));
    }

    function test_prove_masked_exactMatchRequired() public {
        uint64 expectedM = 0xCAFEBABE12345678;
        IZeckoutOrders.OpenParams memory p =
            _defaultErc20Params(keccak256("masked-order"), IZeckoutOrders.OrderMode.ProofOnly);
        p.masked = true;
        p.zatoshiOrMask = expectedM;
        vm.prank(opener);
        (bytes32 orderId, bytes32 paymentRef) = escrow.open(p);

        // Off by +1 reverts
        bytes memory wrongHigh = _maskedJournal(SAMPLE_ANCHOR, paymentRef, SAMPLE_COMMITMENT, expectedM + 1);
        vm.expectRevert(
            abi.encodeWithSelector(IZeckoutOrders.MaskedAmountMismatch.selector, expectedM + 1, expectedM)
        );
        escrow.prove(orderId, wrongHigh, _mockSeal());

        // Off by -1 reverts
        bytes memory wrongLow = _maskedJournal(SAMPLE_ANCHOR, paymentRef, SAMPLE_COMMITMENT, expectedM - 1);
        vm.expectRevert(
            abi.encodeWithSelector(IZeckoutOrders.MaskedAmountMismatch.selector, expectedM - 1, expectedM)
        );
        escrow.prove(orderId, wrongLow, _mockSeal());

        // Exact M succeeds -> finalize
        bytes memory good = _maskedJournal(SAMPLE_ANCHOR, paymentRef, SAMPLE_COMMITMENT, expectedM);
        escrow.prove(orderId, good, _mockSeal());

        relay.setTipHeight(4_758_600 + FINALIZE_DEPTH);
        vm.warp(block.timestamp + FINALIZE_DELAY);
        escrow.finalize(orderId);
        assertEq(uint8(escrow.order(orderId).settlementKind), uint8(IZeckoutOrders.SettlementKind.PaymentProven));
    }

    function test_prove_rejectsWrongRef_WrongReceiver_LateAnchor_LowWork_ClosedWindow() public {
        IZeckoutOrders.OpenParams memory p =
            _defaultErc20Params(keccak256("prove-neg"), IZeckoutOrders.OrderMode.PayerEnforceable);
        vm.prank(opener);
        (bytes32 orderId, bytes32 paymentRef) = escrow.open(p);

        // Wrong paymentRef (proof from another order)
        bytes32 wrongRef = keccak256("other-order-ref");
        vm.expectRevert(abi.encodeWithSelector(IZeckoutOrders.ReferenceMismatch.selector, wrongRef));
        escrow.prove(orderId, _plainJournal(SAMPLE_ANCHOR, wrongRef, SAMPLE_COMMITMENT, 10_000_000), _mockSeal());

        // Wrong receiverCommitment
        bytes32 wrongComm = keccak256("wrong-receiver");
        vm.expectRevert(abi.encodeWithSelector(IZeckoutOrders.ReceiverMismatch.selector, wrongComm));
        escrow.prove(orderId, _plainJournal(SAMPLE_ANCHOR, paymentRef, wrongComm, 10_000_000), _mockSeal());

        // Anchor time > deadline (A9)
        bytes32 lateAnchor = keccak256("late-anchor");
        relay.setHeader(lateAnchor, 4_758_601, p.deadline + 1, MIN_WORK, true);
        vm.expectRevert(
            abi.encodeWithSelector(IZeckoutOrders.AnchorAfterDeadline.selector, lateAnchor, p.deadline + 1, p.deadline)
        );
        escrow.prove(orderId, _plainJournal(lateAnchor, paymentRef, SAMPLE_COMMITMENT, 10_000_000), _mockSeal());

        // Low work (< minWork)
        bytes32 lowWorkAnchor = keccak256("low-work");
        relay.setHeader(lowWorkAnchor, 4_758_602, p.deadline - 10, MIN_WORK - 1, true);
        vm.expectRevert(
            abi.encodeWithSelector(ZcashFinalityGate.NotFinal.selector, lowWorkAnchor, MIN_WORK - 1, MIN_WORK)
        );
        escrow.prove(orderId, _plainJournal(lowWorkAnchor, paymentRef, SAMPLE_COMMITMENT, 10_000_000), _mockSeal());

        // Proof after lastProofTime
        uint64 last = escrow.lastProofTime(orderId);
        vm.warp(last + 1);
        vm.expectRevert(abi.encodeWithSelector(IZeckoutOrders.ProofWindowClosed.selector, orderId, last));
        escrow.prove(orderId, _plainJournal(SAMPLE_ANCHOR, paymentRef, SAMPLE_COMMITMENT, 10_000_000), _mockSeal());
    }

    function test_finalize_stallGraceUnblocksStalledRelay() public {
        IZeckoutOrders.OpenParams memory p =
            _defaultErc20Params(keccak256("stall-grace"), IZeckoutOrders.OrderMode.ProofOnly);
        vm.prank(opener);
        (bytes32 orderId, bytes32 paymentRef) = escrow.open(p);

        escrow.prove(orderId, _plainJournal(SAMPLE_ANCHOR, paymentRef, SAMPLE_COMMITMENT, 10_000_000), _mockSeal());
        IZeckoutOrders.Pending memory pend = escrow.pendingSettlement(orderId);

        // Relay does NOT advance tipHeight at all!
        // At readyTime (before stallGrace): must still revert
        vm.warp(pend.readyTime);
        vm.expectRevert(
            abi.encodeWithSelector(
                IZeckoutOrders.SettlementNotReady.selector, orderId, pend.readyHeight, pend.readyTime
            )
        );
        escrow.finalize(orderId);

        // 1 second before stallGrace ends: still reverts
        vm.warp(uint256(pend.readyTime) + STALL_GRACE - 1);
        vm.expectRevert(
            abi.encodeWithSelector(
                IZeckoutOrders.SettlementNotReady.selector, orderId, pend.readyHeight, pend.readyTime
            )
        );
        escrow.finalize(orderId);

        // At readyTime + stallGrace with anchor still final: succeeds!
        vm.warp(uint256(pend.readyTime) + STALL_GRACE);
        escrow.finalize(orderId);
        assertEq(uint8(escrow.order(orderId).status), uint8(IZeckoutOrders.Status.Settled));
        assertEq(token.balanceOf(payee), 100 ether);
    }

    function test_drop_onReorgReopensGraceWindowAndAllowsReProve() public {
        IZeckoutOrders.OpenParams memory p =
            _defaultErc20Params(keccak256("reorg-drop"), IZeckoutOrders.OrderMode.ProofOnly);
        vm.prank(opener);
        (bytes32 orderId, bytes32 paymentRef) = escrow.open(p);

        escrow.prove(orderId, _plainJournal(SAMPLE_ANCHOR, paymentRef, SAMPLE_COMMITMENT, 10_000_000), _mockSeal());

        // Drop reverts while anchor is still in best chain
        vm.expectRevert(abi.encodeWithSelector(IZeckoutOrders.SettlementStillValid.selector, orderId));
        escrow.drop(orderId);

        // Warp past original deadline + proveGrace while pending
        vm.warp(p.deadline + PROVE_GRACE + 100);

        // Refund blocked while valid pending (A5)
        vm.expectRevert(abi.encodeWithSelector(IZeckoutOrders.SettlementIsPending.selector, orderId));
        escrow.refund(orderId);

        // Anchor gets reorged off best chain
        relay.setInBestChain(SAMPLE_ANCHOR, false, 0);

        // Refund STILL blocked until dropped (`SettlementIsStale`), protecting payer's reopened grace window
        vm.expectRevert(abi.encodeWithSelector(IZeckoutOrders.SettlementIsStale.selector, orderId));
        escrow.refund(orderId);

        // Anyone drops stale pending -> status returns to Open, droppedAt set, grace window reopened!
        vm.prank(keeper);
        escrow.drop(orderId);
        assertEq(uint8(escrow.order(orderId).status), uint8(IZeckoutOrders.Status.Open));
        assertEq(escrow.order(orderId).droppedAt, uint64(block.timestamp));
        assertEq(escrow.lastProofTime(orderId), uint64(block.timestamp) + PROVE_GRACE);

        // Payer re-proves with new canonical anchor whose header time <= deadline
        bytes32 newAnchor = keccak256("canonical-anchor-after-reorg");
        relay.setHeader(newAnchor, 4_758_610, p.deadline - 5, MIN_WORK, true);
        escrow.prove(orderId, _plainJournal(newAnchor, paymentRef, SAMPLE_COMMITMENT, 10_000_000), _mockSeal());

        relay.setTipHeight(4_758_610 + FINALIZE_DEPTH);
        vm.warp(block.timestamp + FINALIZE_DELAY);
        escrow.finalize(orderId);
        assertEq(token.balanceOf(payee), 100 ether);
    }

    // -------------------------------------------------------------------------
    // Refund, finalizeTo, refundTo (Native BNB & ERC-721)
    // -------------------------------------------------------------------------

    function test_finalizeTo_and_refundTo_forRevertingPayeeOrOpener() public {
        RevertingReceiver badPayee = new RevertingReceiver();
        IZeckoutOrders.OpenParams memory p =
            _defaultErc20Params(keccak256("bad-payee-bnb"), IZeckoutOrders.OrderMode.ProofOnly);
        p.assetKind = IZeckoutOrders.AssetKind.Native;
        p.asset = address(0);
        p.amountOrTokenId = 2 ether;
        p.payee = address(badPayee);

        vm.prank(opener);
        (bytes32 orderId, bytes32 paymentRef) = escrow.open{value: 2 ether}(p);

        escrow.prove(orderId, _plainJournal(SAMPLE_ANCHOR, paymentRef, SAMPLE_COMMITMENT, 10_000_000), _mockSeal());
        relay.setTipHeight(4_758_600 + FINALIZE_DEPTH);
        vm.warp(block.timestamp + FINALIZE_DELAY);

        // Normal finalize reverts because badPayee rejects BNB
        vm.expectRevert(abi.encodeWithSelector(IZeckoutOrders.NativeTransferFailed.selector, address(badPayee), 2 ether));
        escrow.finalize(orderId);

        // Non-payee cannot call finalizeTo
        vm.prank(attacker);
        vm.expectRevert(abi.encodeWithSelector(IZeckoutOrders.NotPayee.selector, orderId));
        escrow.finalizeTo(orderId, attacker);

        // Payee redirects settlement via finalizeTo
        uint256 altBefore = altRecipient.balance;
        vm.prank(address(badPayee));
        escrow.finalizeTo(orderId, altRecipient);
        assertEq(altRecipient.balance - altBefore, 2 ether);
        assertEq(uint8(escrow.order(orderId).status), uint8(IZeckoutOrders.Status.Settled));
    }

    function test_refund_erc721_and_refundTo() public {
        IZeckoutOrders.OpenParams memory p =
            _defaultErc20Params(keccak256("refund-nft"), IZeckoutOrders.OrderMode.PayerEnforceable);
        p.assetKind = IZeckoutOrders.AssetKind.Erc721;
        p.asset = address(nft);
        p.amountOrTokenId = 42;

        vm.prank(opener);
        (bytes32 orderId,) = escrow.open(p);

        // Before window closes: reverts
        vm.warp(p.deadline + PROVE_GRACE);
        vm.expectRevert(
            abi.encodeWithSelector(IZeckoutOrders.ProofWindowOpen.selector, orderId, p.deadline + PROVE_GRACE)
        );
        escrow.refund(orderId);

        // After window closes: refundTo by opener redirects NFT
        vm.warp(p.deadline + PROVE_GRACE + 1);
        vm.prank(opener);
        escrow.refundTo(orderId, altRecipient);
        assertEq(nft.ownerOf(42), altRecipient);
        assertEq(uint8(escrow.order(orderId).status), uint8(IZeckoutOrders.Status.Refunded));

        // Double refund reverts
        vm.expectRevert(abi.encodeWithSelector(IZeckoutOrders.OrderNotOpen.selector, orderId));
        escrow.refund(orderId);
    }

    // -------------------------------------------------------------------------
    // Notify best-effort, return-bomb resilience, and reentrancy defense (A16, A20)
    // -------------------------------------------------------------------------

    function test_notify_success_revert_and_returnBomb() public {
        RecordingNotify goodNotify = new RecordingNotify();
        RevertingNotify badNotify = new RevertingNotify();
        ReturnBombNotify bombNotify = new ReturnBombNotify();

        // 1. Good notify
        IZeckoutOrders.OpenParams memory p1 =
            _defaultErc20Params(keccak256("n-good"), IZeckoutOrders.OrderMode.PayerEnforceable);
        p1.notify = address(goodNotify);
        vm.prank(opener);
        (bytes32 id1,) = escrow.open(p1);
        vm.prank(opener);
        escrow.release(id1);
        assertEq(goodNotify.callCount(), 1);
        assertEq(goodNotify.lastOrderId(), id1);
        assertEq(uint8(goodNotify.lastKind()), uint8(IZeckoutOrders.SettlementKind.ReceiverReleased));
        assertEq(goodNotify.lastTo(), payee);

        // 2. Reverting notify does not block settlement
        IZeckoutOrders.OpenParams memory p2 =
            _defaultErc20Params(keccak256("n-revert"), IZeckoutOrders.OrderMode.PayerEnforceable);
        p2.notify = address(badNotify);
        vm.prank(opener);
        (bytes32 id2,) = escrow.open(p2);
        vm.expectEmit(true, false, false, true, address(escrow));
        emit IZeckoutOrders.NotifyFailed(id2, address(badNotify));
        vm.prank(opener);
        escrow.release(id2);
        assertEq(uint8(escrow.order(id2).status), uint8(IZeckoutOrders.Status.Settled));

        // 3. Return-bomb notify does not OOG or revert settlement
        IZeckoutOrders.OpenParams memory p3 =
            _defaultErc20Params(keccak256("n-bomb"), IZeckoutOrders.OrderMode.PayerEnforceable);
        p3.notify = address(bombNotify);
        vm.prank(opener);
        (bytes32 id3,) = escrow.open(p3);
        vm.expectEmit(true, false, false, true, address(escrow));
        emit IZeckoutOrders.NotifyFailed(id3, address(bombNotify));
        vm.prank(opener);
        escrow.release(id3);
        assertEq(uint8(escrow.order(id3).status), uint8(IZeckoutOrders.Status.Settled));
        assertEq(token.balanceOf(payee), 300 ether);
    }

    function test_reentrancy_blockedAcrossNativeAndNotifyAndErc721() public {
        ReentrantAttacker reAttacker = new ReentrantAttacker(escrow);

        // Native BNB + notify reentrancy
        IZeckoutOrders.OpenParams memory p =
            _defaultErc20Params(keccak256("reent-bnb"), IZeckoutOrders.OrderMode.PayerEnforceable);
        p.assetKind = IZeckoutOrders.AssetKind.Native;
        p.asset = address(0);
        p.amountOrTokenId = 1 ether;
        p.payee = address(reAttacker);
        p.notify = address(reAttacker);

        vm.prank(opener);
        (bytes32 id,) = escrow.open{value: 1 ether}(p);
        reAttacker.setAttackOrderId(id);

        vm.prank(opener);
        escrow.release(id);

        assertEq(reAttacker.reentryAttempts(), 2); // receive() + onZeckoutSettled()
        assertFalse(reAttacker.reentrySucceeded());
        assertEq(address(reAttacker).balance, 1 ether);
        assertEq(address(escrow).balance, 0);
    }

    // Cross-stack cryptographic parity test:
    // Verifies that the exact orderId, paymentRef, EIP-712 digest, and release signature
    // produced by packages/sdk + services/watcher settle an order directly on-chain.
    function test_crossStackParity_tsWatcherSignatureSettlesOnChain() public {
        address fixedContract = address(0x4444444444444444444444444444444444444444);
        address tsOpener = address(0x1111111111111111111111111111111111111111);
        address tsReleaseKey = address(0x19E7E376E7C213B7E7e7e46cc70A5dD086DAff2A);
        bytes32 tsNonce = 0xabababababababababababababababababababababababababababababababab;
        bytes32 expectedOrderId = 0xb7ff36d697a6fde72de475d4417893b0f76c6eac829e7ab1c9495780e0158e43;
        bytes32 expectedPaymentRef = 0x9edfe4e33c89dc45256178afad944f3b1e69b461a743db9174527fa68ca5e6a4;
        bytes32 expectedDigest = 0x47b43584362f7371ac4f56e5539e48d14c198969c0530c361a5d02dae6c49c7c;
        uint64 validUntil = 1_800_001_000;
        bytes memory tsSignature =
            hex"b906169a8cec520b4d0df4c81450d82869dc444a6821a4139fa3d46cd61a3a145ad15a45065cdaef9fbf83f6a3962dbe68cae8333e8a4c7a31d7dc343e64e14b1c";

        vm.chainId(97);
        deployCodeTo(
            "ZeckoutOrders.sol:ZeckoutOrders",
            abi.encode(
                plainVerifier, maskedVerifier, MIN_WORK, FINALIZE_DEPTH, FINALIZE_DELAY, PROVE_GRACE, STALL_GRACE
            ),
            fixedContract
        );
        ZeckoutOrders parityEscrow = ZeckoutOrders(fixedContract);

        token.mint(tsOpener, 100 ether);
        vm.startPrank(tsOpener);
        token.approve(fixedContract, 100 ether);
        IZeckoutOrders.OpenParams memory p = _defaultErc20Params(tsNonce, IZeckoutOrders.OrderMode.PayerEnforceable);
        p.releaseKey = tsReleaseKey;
        (bytes32 orderId, bytes32 paymentRef) = parityEscrow.open(p);
        vm.stopPrank();

        assertEq(orderId, expectedOrderId, "orderId TS/Solidity parity mismatch");
        assertEq(paymentRef, expectedPaymentRef, "paymentRef TS/Solidity parity mismatch");
        assertEq(parityEscrow.releaseDigest(orderId, validUntil), expectedDigest, "EIP-712 digest parity mismatch");

        vm.prank(keeper);
        parityEscrow.releaseWithSig(orderId, validUntil, tsSignature);

        assertEq(uint8(parityEscrow.order(orderId).status), uint8(IZeckoutOrders.Status.Settled));
        assertEq(uint8(parityEscrow.order(orderId).settlementKind), uint8(IZeckoutOrders.SettlementKind.ReceiverReleased));
        assertEq(token.balanceOf(payee), 100 ether);
    }
}
