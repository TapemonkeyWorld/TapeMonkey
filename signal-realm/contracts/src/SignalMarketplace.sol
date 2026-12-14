// SPDX-License-Identifier: MIT
pragma solidity 0.8.35;
import {TradeTaxes,SeasonPrizeVault} from "./TradeTaxes.sol";
import {IERC721} from "@openzeppelin/contracts/token/ERC721/IERC721.sol";

contract SignalMarketplace is TradeTaxes {
    struct Order {address seller; address currency; uint256 price; uint256 monkey; bytes32 lot; bool open;}
    struct Lot {uint256 amount; address recipient;}
    IERC721 public immutable nft;
    mapping(uint256 => Order) public orders;
    mapping(bytes32 => Lot) public lots;
    uint256 public nextOrder;
    event Listed(uint256 indexed id,address indexed seller,address currency,uint256 price,uint256 monkey,bytes32 lot);
    event Closed(uint256 indexed id,address indexed recipient,bool sold);
    event CrystalReleased(bytes32 indexed lot,address indexed recipient,uint256 amount);
    constructor(SeasonPrizeVault vault,SeasonPrizeVault siege,IERC721 monkeys) TradeTaxes(vault,siege) {
        if (address(monkeys).code.length == 0) revert InvalidInput();
        nft = monkeys;
    }
    function _open(address token,uint256 price,uint256 tokenId,bytes32 lot) internal {
        if (!allowed[token] || price < 200) revert InvalidInput();
        orders[++nextOrder] = Order(msg.sender,token,price,tokenId,lot,true);
        emit Listed(nextOrder,msg.sender,token,price,tokenId,lot);
    }
    function list(uint256 tokenId,address currency,uint256 price) external whenNotPaused nonReentrant {
        if (tokenId == 0) revert InvalidInput();
        nft.transferFrom(msg.sender,address(this),tokenId);
        _open(currency,price,tokenId,bytes32(0));
    }
    /// @notice A database lot can be listed once. price=0 cancels a reserved but never posted lot.
    function listCrystal(bytes32 lot,uint256 quantity,address currency,uint256 price,Permit calldata p) external whenNotPaused nonReentrant {
        if (lot == bytes32(0) || lots[lot].amount != 0 || quantity == 0 || quantity > 1000000) revert InvalidInput();
        _authorize(keccak256("crystal"),msg.sender,keccak256(abi.encode(lot,quantity)),p);
        lots[lot].amount = quantity;
        if (price == 0) _release(lot,msg.sender);
        else _open(currency,price,0,lot);
    }
    function _release(bytes32 lot,address to) internal {
        lots[lot].recipient = to;
        emit CrystalReleased(lot,to,lots[lot].amount);
    }
    function buy(uint256 id) external payable whenNotPaused nonReentrant {
        Order memory o = orders[id];
        if (!o.open || msg.sender == o.seller) revert InvalidInput();
        orders[id].open = false;
        _collect(o.currency,o.price);
        _credit(o.currency,o.seller,_tax(o.currency,o.price));
        if (o.monkey != 0) nft.safeTransferFrom(address(this),msg.sender,o.monkey);
        else _release(o.lot,msg.sender);
        emit Closed(id,msg.sender,true);
    }
    function cancel(uint256 id) external whenNotPaused nonReentrant {
        Order memory o = orders[id];
        if (!o.open || msg.sender != o.seller) revert InvalidInput();
        orders[id].open = false;
        if (o.monkey != 0) nft.transferFrom(address(this),msg.sender,o.monkey);
        else _release(o.lot,msg.sender);
        emit Closed(id,msg.sender,false);
    }
}
