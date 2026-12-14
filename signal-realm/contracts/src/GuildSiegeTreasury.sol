// SPDX-License-Identifier: MIT
pragma solidity 0.8.35;
import {SeasonPrizeVault} from "./SeasonPrizeVault.sol";

/// @notice Independent funds and domain for the prior week's siege winners.
/// The server archives a snapshot of the winning guild's eligible wallets at settlement.
contract GuildSiegeTreasury is SeasonPrizeVault {
    function winningSeason(uint256 revenueSeason) external pure returns (uint256) {
        return revenueSeason - 1;
    }
}
