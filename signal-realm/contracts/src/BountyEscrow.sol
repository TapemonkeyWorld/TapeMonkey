// SPDX-License-Identifier: MIT
pragma solidity 0.8.35;
import {RealmPayments} from "./RealmAuthority.sol";

contract BountyEscrow is RealmPayments {
    struct Reward { address issuer; address target; address currency; uint256 amount; uint256 posted; uint256 ends; address recipient; }
    uint256 public nextBounty;
    mapping(uint256 => Reward) public rewards;
    event Posted(uint256 indexed id,address indexed issuer,address indexed target,address currency,uint256 amount,uint256 ends);
    event Paid(uint256 indexed id,address indexed hunter,bytes32 indexed battleId,uint256 amount);
    event Refunded(uint256 indexed id,address indexed issuer,uint256 amount);

    function post(address target,address currency,uint256 amount) external payable whenNotPaused nonReentrant {
        if (target == msg.sender || target == address(0)) revert InvalidInput();
        _collect(currency,amount);
        uint256 ends = block.timestamp + 7 days;
        rewards[++nextBounty] = Reward(msg.sender,target,currency,amount,block.timestamp,ends,address(0));
        emit Posted(nextBounty,msg.sender,target,currency,amount,ends);
    }
    function collect(uint256 id,bytes32 battleId,uint256 killTime,Permit calldata p) external whenNotPaused nonReentrant {
        Reward storage b = rewards[id];
        if (b.recipient != address(0) || b.issuer == address(0) || msg.sender == b.target ||
            killTime <= b.posted || killTime > block.timestamp || block.timestamp >= b.ends || battleId == bytes32(0)) revert InvalidInput();
        _authorize(keccak256("kill"),msg.sender,keccak256(abi.encode(id,b.target,battleId,killTime)),p);
        b.recipient = msg.sender;
        _pay(b.currency,msg.sender,b.amount);
        emit Paid(id,msg.sender,battleId,b.amount);
    }
    function refund(uint256 id) external whenNotPaused nonReentrant {
        Reward storage b = rewards[id];
        if (b.issuer != msg.sender || b.recipient != address(0) || block.timestamp < b.ends) revert InvalidInput();
        b.recipient = msg.sender;
        _pay(b.currency,msg.sender,b.amount);
        emit Refunded(id,msg.sender,b.amount);
    }
}
