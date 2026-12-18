// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {ERC721} from "@openzeppelin/contracts/token/ERC721/ERC721.sol";
import {IERC721Receiver} from "@openzeppelin/contracts/token/ERC721/IERC721Receiver.sol";
import {IZcashHeaderRelayReader} from "../src/interfaces/IZcashHeaderRelayReader.sol";
import {IRiscZeroVerifier} from "../src/interfaces/IRiscZeroVerifier.sol";
import {IZeckoutNotify} from "../src/interfaces/IZeckoutNotify.sol";
import {IZeckoutOrders} from "../src/IZeckoutOrders.sol";

/// @dev CONTRACT-TESTING-ONLY MOCKS. Never deploy to production or claim as real Zcash verification.

contract MockHeaderRelay is IZcashHeaderRelayReader {
    bytes32 public immutable override networkId;
    bytes32 private _tipHash;
    uint256 private _tipHeight;
    uint256 private _tipWork;

    mapping(bytes32 => HeaderInfo) private _headers;
    mapping(bytes32 => bool) private _inBestChain;
    mapping(bytes32 => uint256) private _confirmWork;
    mapping(uint256 => bytes32) private _hashAt;

    constructor(bytes32 networkId_, uint256 initialTipHeight) {
        networkId = networkId_;
        _tipHeight = initialTipHeight;
        _tipHash = keccak256(abi.encode("genesis", initialTipHeight));
    }

    function setHeader(bytes32 blockHash, uint256 height, uint256 time, uint256 confirmWork, bool inBest) external {
        _headers[blockHash] = HeaderInfo({
            known: true,
            prevHash: bytes32(0),
            height: height,
            time: time,
            bits: 0,
            chainWork: confirmWork,
            merkleRoot: bytes32(0),
            blockCommitments: bytes32(0)
        });
        _inBestChain[blockHash] = inBest;
        _confirmWork[blockHash] = inBest ? confirmWork : 0;
        if (inBest) {
            _hashAt[height] = blockHash;
            if (height >= _tipHeight) {
                _tipHeight = height;
                _tipHash = blockHash;
                _tipWork = confirmWork;
            }
        }
    }

    function setTipHeight(uint256 newTipHeight) external {
        _tipHeight = newTipHeight;
        _tipHash = keccak256(abi.encode("tip", newTipHeight));
    }

    function setInBestChain(bytes32 blockHash, bool inBest, uint256 confirmWork) external {
        _inBestChain[blockHash] = inBest;
        _confirmWork[blockHash] = inBest ? confirmWork : 0;
    }

    function isInBestChain(bytes32 blockHash) external view override returns (bool) {
        return _inBestChain[blockHash];
    }

    function confirmations(bytes32 blockHash) external view override returns (uint256) {
        if (!_inBestChain[blockHash]) return 0;
        uint256 h = _headers[blockHash].height;
        return _tipHeight >= h ? (_tipHeight - h + 1) : 0;
    }

    function confirmationWork(bytes32 blockHash) external view override returns (uint256) {
        if (!_inBestChain[blockHash]) return 0;
        return _confirmWork[blockHash];
    }

    function headerOf(bytes32 blockHash) external view override returns (HeaderInfo memory) {
        return _headers[blockHash];
    }

    function bestChainTip() external view override returns (bytes32 blockHash, uint256 height, uint256 chainWork) {
        return (_tipHash, _tipHeight, _tipWork);
    }

    function bestBlockHashAt(uint256 height) external view override returns (bytes32) {
        return _hashAt[height];
    }
}

/// @dev CONTRACT-TESTING-ONLY MOCK RISC Zero verifier for state-machine unit tests.
///      Real Groth16 verification is tested separately against the official RISC Zero 3.0.0 verifier on BSC testnet fork.
contract MockRiscZeroVerifier is IRiscZeroVerifier {
    error MockInvalidProof();

    bool public shouldReject;
    bytes32 public requiredSealTag;

    function setReject(bool reject_) external {
        shouldReject = reject_;
    }

    function setRequiredSealTag(bytes32 tag_) external {
        requiredSealTag = tag_;
    }

    function verify(bytes calldata seal, bytes32 imageId, bytes32 journalDigest) external view override {
        if (shouldReject) revert MockInvalidProof();
        if (imageId == bytes32(0) || journalDigest == bytes32(0) || seal.length < 4) revert MockInvalidProof();
        if (requiredSealTag != bytes32(0)) {
            if (seal.length < 36 || bytes32(seal[4:36]) != requiredSealTag) revert MockInvalidProof();
        }
    }
}

contract MockERC20 is ERC20 {
    constructor() ERC20("Mock USDT", "mUSDT") {}

    function mint(address to, uint256 amount) external {
        _mint(to, amount);
    }
}

contract FeeOnTransferERC20 is ERC20 {
    uint256 public constant FEE_BPS = 100; // 1%

    constructor() ERC20("Fee Token", "FEE") {}

    function mint(address to, uint256 amount) external {
        _mint(to, amount);
    }

    function _update(address from, address to, uint256 value) internal override {
        if (from != address(0) && to != address(0)) {
            uint256 fee = (value * FEE_BPS) / 10_000;
            super._update(from, address(0), fee);
            super._update(from, to, value - fee);
        } else {
            super._update(from, to, value);
        }
    }
}

contract MockERC721 is ERC721 {
    constructor() ERC721("Mock Pass", "MPASS") {}

    function mint(address to, uint256 tokenId) external {
        _mint(to, tokenId);
    }
}

contract RevertingReceiver {
    receive() external payable {
        revert("cannot receive BNB");
    }
}

contract RecordingNotify is IZeckoutNotify {
    uint256 public callCount;
    bytes32 public lastOrderId;
    IZeckoutOrders.SettlementKind public lastKind;
    address public lastTo;

    function onZeckoutSettled(bytes32 orderId, IZeckoutOrders.SettlementKind kind, address to) external override {
        callCount++;
        lastOrderId = orderId;
        lastKind = kind;
        lastTo = to;
    }
}

contract RevertingNotify is IZeckoutNotify {
    function onZeckoutSettled(bytes32, IZeckoutOrders.SettlementKind, address) external pure override {
        revert("notify boom");
    }
}

contract ReturnBombNotify is IZeckoutNotify {
    function onZeckoutSettled(bytes32, IZeckoutOrders.SettlementKind, address) external pure override {
        assembly {
            // Allocate and revert with 64 KB of data to test return-bomb resilience.
            revert(0, 65536)
        }
    }
}

contract ReentrantAttacker is IZeckoutNotify, IERC721Receiver {
    IZeckoutOrders public immutable target;
    bytes32 public attackOrderId;
    uint256 public reentryAttempts;
    bool public reentrySucceeded;

    constructor(IZeckoutOrders target_) {
        target = target_;
    }

    function setAttackOrderId(bytes32 orderId) external {
        attackOrderId = orderId;
    }

    function _attemptReentry() internal {
        reentryAttempts++;
        try target.release(attackOrderId) {
            reentrySucceeded = true;
        } catch {}
        try target.finalize(attackOrderId) {
            reentrySucceeded = true;
        } catch {}
        try target.refund(attackOrderId) {
            reentrySucceeded = true;
        } catch {}
    }

    receive() external payable {
        _attemptReentry();
    }

    function onZeckoutSettled(bytes32, IZeckoutOrders.SettlementKind, address) external override {
        _attemptReentry();
    }

    function onERC721Received(address, address, uint256, bytes calldata) external override returns (bytes4) {
        _attemptReentry();
        return IERC721Receiver.onERC721Received.selector;
    }
}
