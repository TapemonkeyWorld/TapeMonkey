// SPDX-License-Identifier: MIT
pragma solidity 0.8.35;
import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
contract TestAsset is ERC20 {
    constructor() ERC20("Signal fixture","SIG") { _mint(msg.sender, 1000000000000); }
}
/// @dev Isolated local regression fixture for the withdrawals guard.
contract Receiver {
    address private market;
    bool public blocked;
    function take(address place) external {
        market = place;
        (bool ok,)=market.call(abi.encodeWithSignature("withdraw(address)",address(0)));
        require(ok);
    }
    receive() external payable {
        (bool ok,bytes memory data)=market.call(abi.encodeWithSignature("withdraw(address)",address(0)));
        blocked = !ok && bytes4(data)==bytes4(keccak256("ReentrancyGuardReentrantCall()"));
    }
}
