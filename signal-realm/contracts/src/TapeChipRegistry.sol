// SPDX-License-Identifier: MIT
pragma solidity 0.8.35;
import {TradeTaxes,SeasonPrizeVault} from "./TradeTaxes.sol";

contract TapeChipRegistry is TradeTaxes {
    struct Design { address author; uint16 gates; uint256 circuitId; address currency; uint256 fee; }
    mapping(bytes32 => Design) public designs;
    mapping(bytes32 => mapping(address => uint256)) public expires;
    event Registered(bytes32 indexed hash,address indexed author,uint16 gates,uint256 circuitId,address currency,uint256 fee);
    event Licensed(bytes32 indexed hash,address indexed player,uint256 expiresAt,address indexed author,uint256 royalty);
    constructor(SeasonPrizeVault vault,SeasonPrizeVault siege) TradeTaxes(vault,siege) {}
    function register(bytes32 hash,uint16 gates,uint256 circuitId,address token,uint256 fee,Permit calldata p) external whenNotPaused nonReentrant {
        if (hash == bytes32(0) || designs[hash].author != address(0) || gates == 0 || gates > 256 || fee < 200 || !allowed[token]) revert InvalidInput();
        _authorize(keccak256("register"),msg.sender,keccak256(abi.encode(hash,gates,circuitId)),p);
        designs[hash] = Design(msg.sender,gates,circuitId,token,fee);
        emit Registered(hash,msg.sender,gates,circuitId,token,fee);
    }
    function rent(bytes32 hash) external payable whenNotPaused nonReentrant {
        Design memory d = designs[hash];
        if (d.author == address(0) || msg.sender == d.author) revert InvalidInput();
        _collect(d.currency,d.fee);
        uint256 end = expires[hash][msg.sender];
        end = (end < block.timestamp ? block.timestamp : end) + 7 days;
        expires[hash][msg.sender] = end;
        uint256 royalty = d.fee/10;
        _credit(d.currency,d.author,royalty);
        // Licences have no third-party reseller. Residual proceeds augment the season pool.
        _fund(prizes,d.currency,_tax(d.currency,d.fee)-royalty);
        emit Licensed(hash,msg.sender,end,d.author,royalty);
    }
}
