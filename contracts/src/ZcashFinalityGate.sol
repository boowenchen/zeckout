// SPDX-License-Identifier: MIT
// Upstream: Seam v0.2.0 (Himess, MIT) - src/examples/ZcashFinalityGate.sol
pragma solidity 0.8.28;

import {IZcashHeaderRelayReader} from "./interfaces/IZcashHeaderRelayReader.sol";

/// @title ZcashFinalityGate
/// @notice Gates settlement on a Zcash block being on the relay's best chain with at least `minWork` cumulative work.
abstract contract ZcashFinalityGate {
    IZcashHeaderRelayReader public immutable relay;
    uint256 public immutable minWork;

    error ZeroMinWork();
    error WrongNetwork(bytes32 networkId);
    error AnchorNotInBestChain(bytes32 blockHash);
    error NotFinal(bytes32 blockHash, uint256 work, uint256 required);

    constructor(IZcashHeaderRelayReader relay_, bytes32 expectedNetworkId, uint256 minWork_) {
        if (minWork_ == 0) revert ZeroMinWork();
        bytes32 id = relay_.networkId();
        if (id != expectedNetworkId) revert WrongNetwork(id);
        relay = relay_;
        minWork = minWork_;
    }

    function isFinal(bytes32 blockHash) public view returns (bool) {
        return relay.isInBestChain(blockHash) && relay.confirmationWork(blockHash) >= minWork;
    }

    function _requireFinal(bytes32 blockHash) internal view {
        if (!relay.isInBestChain(blockHash)) revert AnchorNotInBestChain(blockHash);
        uint256 work = relay.confirmationWork(blockHash);
        if (work < minWork) revert NotFinal(blockHash, work, minWork);
    }
}
