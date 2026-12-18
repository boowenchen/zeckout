// SPDX-License-Identifier: MIT
// Upstream: Seam v0.2.0 (Himess, MIT) - src/interfaces/IZcashHeaderRelayReader.sol
pragma solidity ^0.8.20;

/// @title ZcashNetworks
/// @notice `networkId()` of a relay that follows a public Zcash network.
library ZcashNetworks {
    bytes32 internal constant TESTNET = keccak256("zcash-testnet");
    bytes32 internal constant MAINNET = keccak256("zcash-mainnet");
}

/// @title IZcashHeaderRelayReader
/// @notice The read side of a ZcashHeaderRelay.
interface IZcashHeaderRelayReader {
    struct HeaderInfo {
        bool known;
        bytes32 prevHash;
        uint256 height;
        uint256 time;
        uint256 bits;
        uint256 chainWork;
        bytes32 merkleRoot;
        bytes32 blockCommitments;
    }

    function networkId() external view returns (bytes32);
    function isInBestChain(bytes32 blockHash) external view returns (bool);
    function confirmations(bytes32 blockHash) external view returns (uint256);
    function confirmationWork(bytes32 blockHash) external view returns (uint256);
    function headerOf(bytes32 blockHash) external view returns (HeaderInfo memory);
    function bestChainTip() external view returns (bytes32 blockHash, uint256 height, uint256 chainWork);
    function bestBlockHashAt(uint256 height) external view returns (bytes32);
}
