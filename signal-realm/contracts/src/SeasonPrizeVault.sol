// SPDX-License-Identifier: MIT
pragma solidity 0.8.35;

import {RealmPayments} from "./RealmAuthority.sol";
import {MerkleProof} from "@openzeppelin/contracts/utils/cryptography/MerkleProof.sol";

/// @dev A separate accumulator and tree for each currency and UTC Thursday epoch.
/// The checkpoint signer commits exactly the accumulated amount, never the live balance.
contract SeasonPrizeVault is RealmPayments {
    struct Round { uint256 total; uint256 paid; bytes32 root; }
    mapping(uint256 => mapping(address => Round)) public rounds;
    mapping(uint256 => mapping(address => mapping(address => bool))) public claimed;
    mapping(address => bool) public funders;
    event FunderChanged(address indexed account, bool enabled);
    event Funded(uint256 indexed season, address indexed currency, uint256 amount);
    event Finalized(uint256 indexed season, address indexed currency, uint256 amount, bytes32 root);
    event Claimed(uint256 indexed season, address indexed currency, address indexed account, uint256 amount);
    function setFunder(address who, bool enabled) external onlyOwner {
        if (who == address(0)) revert InvalidInput();
        funders[who] = enabled;
        emit FunderChanged(who, enabled);
    }
    function currentSeason() public view returns (uint256) { return block.timestamp / 7 days; }
    function deposit(address token, uint256 amount) external payable whenNotPaused nonReentrant {
        if (!funders[msg.sender]) revert InvalidInput();
        _collect(token,amount);
        uint256 season = currentSeason();
        rounds[season][token].total += amount;
        emit Funded(season,token,amount);
    }
    function finalize(uint256 season,address token,bytes32 root,Permit calldata p) external whenNotPaused nonReentrant {
        Round storage r = rounds[season][token];
        if (season >= currentSeason() || root == bytes32(0) || r.total == 0 || r.root != bytes32(0)) revert InvalidInput();
        _authorize(keccak256("finalize"), address(0), keccak256(abi.encode(season,token,r.total,root)),p);
        r.root = root;
        emit Finalized(season,token,r.total,root);
    }
    function claim(uint256 season,address token,uint256 amount,bytes32[] calldata proof) external whenNotPaused nonReentrant {
        Round storage r = rounds[season][token];
        if (claimed[season][token][msg.sender]) revert Replayed();
        bytes32 leaf = keccak256(bytes.concat(keccak256(abi.encode(block.chainid,address(this),season,token,msg.sender,amount))));
        if (amount == 0 || r.root == bytes32(0) || r.paid + amount > r.total ||
            !MerkleProof.verifyCalldata(proof,r.root,leaf)) revert InvalidInput();
        claimed[season][token][msg.sender] = true;
        r.paid += amount;
        _pay(token,msg.sender,amount);
        emit Claimed(season,token,msg.sender,amount);
    }
}
