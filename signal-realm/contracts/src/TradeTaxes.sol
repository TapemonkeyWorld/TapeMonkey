// SPDX-License-Identifier: MIT
pragma solidity 0.8.35;
import {RealmPayments} from "./RealmAuthority.sol";
import {SeasonPrizeVault} from "./SeasonPrizeVault.sol";
import {SafeERC20,IERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";

abstract contract TradeTaxes is RealmPayments {
    using SafeERC20 for IERC20;
    SeasonPrizeVault public immutable prizes;
    SeasonPrizeVault public immutable guild;
    address public treasury;
    mapping(address => uint256) public totalFees;
    mapping(address => mapping(address => uint256)) public credits;
    event TreasuryChanged(address indexed treasury);
    event Tax(address indexed currency,uint256 prize,uint256 guild,uint256 treasury);
    event Credited(address indexed currency,address indexed account,uint256 amount);
    event Withdrawn(address indexed currency,address indexed account,uint256 amount);
    constructor(SeasonPrizeVault vault,SeasonPrizeVault siege) {
        if (address(vault).code.length == 0 || address(siege).code.length == 0 || address(siege) == address(vault)) revert InvalidInput();
        prizes = vault;
        guild = siege;
    }
    function setTreasury(address to) external onlyOwner {
        if (to == address(0)) revert InvalidInput();
        treasury = to;
        emit TreasuryChanged(to);
    }
    function _fund(SeasonPrizeVault vault,address token,uint256 amount) internal {
        if (token == address(0)) vault.deposit{value:amount}(token,amount);
        else {
            IERC20(token).forceApprove(address(vault),amount);
            vault.deposit(token,amount);
        }
    }
    function _credit(address token,address account,uint256 amount) internal {
        credits[token][account] += amount;
        emit Credited(token,account,amount);
    }
    function withdraw(address token) external whenNotPaused nonReentrant {
        uint256 value = credits[token][msg.sender];
        if (value == 0) revert InvalidInput();
        delete credits[token][msg.sender];
        _pay(token,msg.sender,value);
        emit Withdrawn(token,msg.sender,value);
    }
    function _tax(address token,uint256 value) internal returns (uint256 net) {
        if (value < 200 || treasury == address(0)) revert InvalidInput();
        // 4% rounded down once, split residual atomic units to the protocol.
        uint256 tax = value/25;
        uint256 season = value/40;
        uint256 kingdom = value/100;
        totalFees[token] += tax;
        _fund(prizes,token,season);
        _fund(guild,token,kingdom);
        _credit(token,treasury,tax-season-kingdom);
        emit Tax(token,season,kingdom,tax-season-kingdom);
        return value-tax;
    }
}
