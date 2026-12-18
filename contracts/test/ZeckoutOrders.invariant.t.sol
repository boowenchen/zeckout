// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test} from "forge-std/Test.sol";
import {ZeckoutOrders} from "../src/ZeckoutOrders.sol";
import {IZeckoutOrders} from "../src/IZeckoutOrders.sol";
import {ZcashPaymentVerifier} from "../src/ZcashPaymentVerifier.sol";
import {ZcashMaskedPaymentVerifier} from "../src/ZcashMaskedPaymentVerifier.sol";
import {ZcashNetworks} from "../src/interfaces/IZcashHeaderRelayReader.sol";
import {MockHeaderRelay, MockRiscZeroVerifier, MockERC20, MockERC721} from "./Mocks.sol";

contract ZeckoutHandler is Test {
    uint32 internal constant NU8_BRANCH_ID = 0x42E13092;
    bytes4 internal constant SELECTOR = 0x73c457ba;

    ZeckoutOrders public immutable escrow;
    MockHeaderRelay public immutable relay;
    MockERC20 public immutable token;
    MockERC721 public immutable nft;

    uint256 public constant OPENER_PK = 0xA11CE;
    uint256 public constant RELEASE_PK = 0xBEEF01;
    address public immutable opener;
    address public immutable releaseKey;
    address public immutable payee = address(0x2002);

    bytes32[] public orderIds;
    mapping(bytes32 => IZeckoutOrders.Status) public recordedTerminalStatus;
    mapping(bytes32 => IZeckoutOrders.SettlementKind) public recordedTerminalKind;
    mapping(bytes32 => bool) public everSettled;
    mapping(bytes32 => bool) public everRefunded;
    uint256 public nextNonce = 1;
    uint256 public nextTokenId = 100;
    uint256 public currentTipHeight = 4_758_600;
    bytes32[] public anchors;

    constructor(ZeckoutOrders escrow_, MockHeaderRelay relay_, MockERC20 token_, MockERC721 nft_) {
        escrow = escrow_;
        relay = relay_;
        token = token_;
        nft = nft_;
        opener = vm.addr(OPENER_PK);
        releaseKey = vm.addr(RELEASE_PK);

        token.mint(opener, 10_000_000 ether);
        vm.deal(opener, 10_000 ether);
        vm.startPrank(opener);
        token.approve(address(escrow), type(uint256).max);
        nft.setApprovalForAll(address(escrow), true);
        vm.stopPrank();
    }

    function orderCount() external view returns (uint256) {
        return orderIds.length;
    }

    function openOrder(uint8 kindSeed, uint8 modeSeed, bool masked, uint64 zatoshiSeed, uint256 amountSeed) external {
        if (orderIds.length >= 24) return;
        IZeckoutOrders.AssetKind assetKind = IZeckoutOrders.AssetKind(kindSeed % 3);
        IZeckoutOrders.OrderMode mode = IZeckoutOrders.OrderMode(modeSeed % 3);
        uint64 zatoshi = masked ? zatoshiSeed : uint64(bound(uint256(zatoshiSeed), 1, 100_000_000));

        address asset;
        uint256 amountOrTokenId;
        uint256 valueToSend;

        if (assetKind == IZeckoutOrders.AssetKind.Erc20) {
            asset = address(token);
            amountOrTokenId = bound(amountSeed, 1 ether, 500 ether);
        } else if (assetKind == IZeckoutOrders.AssetKind.Native) {
            asset = address(0);
            amountOrTokenId = bound(amountSeed, 0.01 ether, 5 ether);
            valueToSend = amountOrTokenId;
        } else {
            asset = address(nft);
            amountOrTokenId = nextTokenId++;
            nft.mint(opener, amountOrTokenId);
        }

        bytes32 nonce = bytes32(nextNonce++);
        IZeckoutOrders.OpenParams memory p = IZeckoutOrders.OpenParams({
            openNonce: nonce,
            assetKind: assetKind,
            asset: asset,
            amountOrTokenId: amountOrTokenId,
            payee: payee,
            receiverCommitment: keccak256(abi.encode("comm", nonce)),
            masked: masked,
            zatoshiOrMask: zatoshi,
            deadline: uint64(block.timestamp + 1 hours),
            releaseKey: releaseKey,
            mode: mode,
            notify: address(0)
        });

        vm.prank(opener);
        (bytes32 orderId,) = escrow.open{value: valueToSend}(p);
        orderIds.push(orderId);
    }

    function releaseOrder(uint256 idxSeed, bool useSig) external {
        if (orderIds.length == 0) return;
        bytes32 orderId = orderIds[idxSeed % orderIds.length];
        if (useSig) {
            uint64 validUntil = uint64(block.timestamp + 300);
            bytes32 digest = escrow.releaseDigest(orderId, validUntil);
            (uint8 v, bytes32 r, bytes32 s) = vm.sign(RELEASE_PK, digest);
            try escrow.releaseWithSig(orderId, validUntil, abi.encodePacked(r, s, v)) {
                _recordTerminal(orderId);
            } catch {}
        } else {
            vm.prank(opener);
            try escrow.release(orderId) {
                _recordTerminal(orderId);
            } catch {}
        }
    }

    function proveOrder(uint256 idxSeed) external {
        if (orderIds.length == 0) return;
        bytes32 orderId = orderIds[idxSeed % orderIds.length];
        IZeckoutOrders.Order memory o = escrow.order(orderId);

        currentTipHeight += 1;
        bytes32 anchor = keccak256(abi.encode("anchor", currentTipHeight, orderId));
        uint256 anchorTime = o.deadline > 10 ? o.deadline - 10 : o.deadline;
        relay.setHeader(anchor, currentTipHeight, anchorTime, escrow.minWork(), true);
        anchors.push(anchor);

        bytes memory journal = abi.encode(
            o.masked ? uint256(2) : uint256(1),
            uint256(NU8_BRANCH_ID),
            anchor,
            escrow.paymentRefOf(orderId),
            o.receiverCommitment,
            uint256(o.zatoshiOrMask)
        );
        bytes memory seal = abi.encodePacked(SELECTOR, bytes32(uint256(1)));

        try escrow.prove(orderId, journal, seal) {} catch {}
    }

    function finalizeOrder(uint256 idxSeed) external {
        if (orderIds.length == 0) return;
        bytes32 orderId = orderIds[idxSeed % orderIds.length];
        try escrow.finalize(orderId) {
            _recordTerminal(orderId);
        } catch {}
    }

    function dropOrder(uint256 idxSeed) external {
        if (orderIds.length == 0) return;
        bytes32 orderId = orderIds[idxSeed % orderIds.length];
        try escrow.drop(orderId) {} catch {}
    }

    function refundOrder(uint256 idxSeed) external {
        if (orderIds.length == 0) return;
        bytes32 orderId = orderIds[idxSeed % orderIds.length];
        try escrow.refund(orderId) {
            _recordTerminal(orderId);
        } catch {}
    }

    function advanceTimeAndRelay(uint64 dtSeed, uint64 dhSeed) external {
        uint64 dt = uint64(bound(uint256(dtSeed), 30, 3 hours));
        uint64 dh = uint64(bound(uint256(dhSeed), 0, 10));
        vm.warp(block.timestamp + dt);
        if (dh > 0) {
            currentTipHeight += dh;
            relay.setTipHeight(currentTipHeight);
        }
    }

    function reorgRandomAnchor(uint256 idxSeed) external {
        if (anchors.length == 0) return;
        bytes32 a = anchors[idxSeed % anchors.length];
        relay.setInBestChain(a, false, 0);
    }

    function _recordTerminal(bytes32 orderId) internal {
        IZeckoutOrders.Order memory o = escrow.order(orderId);
        if (o.status == IZeckoutOrders.Status.Settled) {
            everSettled[orderId] = true;
            if (recordedTerminalStatus[orderId] == IZeckoutOrders.Status.None) {
                recordedTerminalStatus[orderId] = o.status;
                recordedTerminalKind[orderId] = o.settlementKind;
            }
        } else if (o.status == IZeckoutOrders.Status.Refunded) {
            everRefunded[orderId] = true;
            if (recordedTerminalStatus[orderId] == IZeckoutOrders.Status.None) {
                recordedTerminalStatus[orderId] = o.status;
            }
        }
    }
}

contract ZeckoutOrdersInvariantTest is Test {
    ZeckoutOrders internal escrow;
    MockHeaderRelay internal relay;
    MockRiscZeroVerifier internal r0;
    MockERC20 internal token;
    MockERC721 internal nft;
    ZeckoutHandler internal handler;

    function setUp() public {
        vm.warp(1_797_600_000);
        relay = new MockHeaderRelay(ZcashNetworks.TESTNET, 4_758_600);
        r0 = new MockRiscZeroVerifier();

        uint32[] memory branches = new uint32[](1);
        branches[0] = 0x42E13092;

        ZcashPaymentVerifier pv =
            new ZcashPaymentVerifier(relay, r0, 0x73c457ba, keccak256("plain"), ZcashNetworks.TESTNET, branches);
        ZcashMaskedPaymentVerifier mv =
            new ZcashMaskedPaymentVerifier(relay, r0, 0x73c457ba, keccak256("masked"), ZcashNetworks.TESTNET, branches);

        escrow = new ZeckoutOrders(pv, mv, 1_000, 6, 150, 1 hours, 24 hours);
        token = new MockERC20();
        nft = new MockERC721();

        handler = new ZeckoutHandler(escrow, relay, token, nft);
        targetContract(address(handler));
    }

    /// @notice Invariant 1: Exact asset conservation across ERC-20, Native BNB, and ERC-721.
    function invariant_assetConservation() public view {
        uint256 expectedErc20;
        uint256 expectedNative;
        uint256 n = handler.orderCount();

        for (uint256 i; i < n; ++i) {
            bytes32 id = handler.orderIds(i);
            IZeckoutOrders.Order memory o = escrow.order(id);
            bool active = o.status == IZeckoutOrders.Status.Open || o.status == IZeckoutOrders.Status.Pending;

            if (active) {
                if (o.assetKind == IZeckoutOrders.AssetKind.Erc20) {
                    expectedErc20 += o.amountOrTokenId;
                } else if (o.assetKind == IZeckoutOrders.AssetKind.Native) {
                    expectedNative += o.amountOrTokenId;
                } else {
                    assertEq(nft.ownerOf(o.amountOrTokenId), address(escrow), "active NFT not held by escrow");
                }
            }
        }

        assertEq(token.balanceOf(address(escrow)), expectedErc20, "ERC20 conservation violated");
        assertEq(address(escrow).balance, expectedNative, "Native BNB conservation violated");
    }

    /// @notice Invariant 2: Terminal immutability & mutual exclusion of Settled and Refunded.
    function invariant_singleTerminalState() public view {
        uint256 n = handler.orderCount();
        for (uint256 i; i < n; ++i) {
            bytes32 id = handler.orderIds(i);
            assertFalse(handler.everSettled(id) && handler.everRefunded(id), "order both settled and refunded");

            IZeckoutOrders.Status recorded = handler.recordedTerminalStatus(id);
            if (recorded != IZeckoutOrders.Status.None) {
                IZeckoutOrders.Order memory o = escrow.order(id);
                assertEq(uint8(o.status), uint8(recorded), "terminal status mutated");
                if (recorded == IZeckoutOrders.Status.Settled) {
                    assertEq(uint8(o.settlementKind), uint8(handler.recordedTerminalKind(id)), "settlementKind mutated");
                }
            }
        }
    }

    /// @notice Invariant 3: Mode enforcement (ProofOnly never ReceiverReleased; OpenerTrusted never PaymentProven/Pending).
    function invariant_modeEnforcement() public view {
        uint256 n = handler.orderCount();
        for (uint256 i; i < n; ++i) {
            bytes32 id = handler.orderIds(i);
            IZeckoutOrders.Order memory o = escrow.order(id);
            if (o.mode == IZeckoutOrders.OrderMode.ProofOnly) {
                assertTrue(
                    o.settlementKind != IZeckoutOrders.SettlementKind.ReceiverReleased,
                    "ProofOnly settled by ReceiverReleased"
                );
            } else if (o.mode == IZeckoutOrders.OrderMode.OpenerTrusted) {
                assertTrue(o.status != IZeckoutOrders.Status.Pending, "OpenerTrusted entered Pending");
                assertTrue(
                    o.settlementKind != IZeckoutOrders.SettlementKind.PaymentProven,
                    "OpenerTrusted settled by PaymentProven"
                );
            }
        }
    }

    /// @notice Invariant 4: Pending state <-> pending anchor coherence.
    function invariant_pendingCoherence() public view {
        uint256 n = handler.orderCount();
        for (uint256 i; i < n; ++i) {
            bytes32 id = handler.orderIds(i);
            IZeckoutOrders.Order memory o = escrow.order(id);
            IZeckoutOrders.Pending memory pend = escrow.pendingSettlement(id);
            if (o.status == IZeckoutOrders.Status.Pending) {
                assertTrue(pend.anchor != bytes32(0), "Pending order missing anchor");
            } else {
                assertEq(pend.anchor, bytes32(0), "Non-pending order retains stale anchor");
            }
        }
    }
}
