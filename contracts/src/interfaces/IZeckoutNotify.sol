// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {IZeckoutOrders} from "../IZeckoutOrders.sol";

/// @title IZeckoutNotify
/// @notice Optional best-effort post-settlement notification target. Never controls asset delivery.
interface IZeckoutNotify {
    function onZeckoutSettled(bytes32 orderId, IZeckoutOrders.SettlementKind kind, address to) external;
}
