// SPDX-License-Identifier: MIT
pragma solidity 0.8.35;

import {ERC721} from "@openzeppelin/contracts/token/ERC721/ERC721.sol";
import {Strings} from "@openzeppelin/contracts/utils/Strings.sol";
import {RealmAuthority} from "./RealmAuthority.sol";

contract SignalMonkeyNFT is ERC721, RealmAuthority {
    using Strings for uint256;
    struct Gene { uint32 art; uint8 family; uint8 rarity; uint8 stars; bool mutant; bytes32 trait; }
    mapping(uint256 => Gene) public genes;
    mapping(uint256 => bool) public issued;
    mapping(address => bool) public minters;
    string public baseURI;
    event MinterChanged(address indexed minter,bool enabled);
    event Summoned(address indexed player,uint256 indexed tokenId, Gene gene);
    event Fused(address indexed player,uint256 indexed retained,uint256 indexed burned,Gene gene);
    constructor(string memory uri) ERC721("Signal Realm Expedition","SRE") { baseURI = uri; }
    function setMinter(address minter,bool enabled) external onlyOwner {
        if (minter == address(0)) revert InvalidInput();
        minters[minter] = enabled;
        emit MinterChanged(minter, enabled);
    }
    function tokenURI(uint256 id) public view override returns (string memory) {
        _requireOwned(id);
        return string.concat(baseURI, id.toString());
    }
    function summon(uint256 id, Gene calldata g, Permit calldata p) external whenNotPaused nonReentrant {
        if (issued[id] || id == 0 || g.art >= 1048 || g.rarity > 4 ||
            g.family >= 8 || g.stars == 0 || g.stars > 5 || !minters[signer]) revert InvalidInput();
        _authorize(keccak256("summon"), msg.sender, keccak256(abi.encode(id,g)), p);
        issued[id] = true;
        genes[id] = g;
        _safeMint(msg.sender,id);
        emit Summoned(msg.sender,id,g);
    }
    function fuse(uint256 keep, uint256 burnId) external whenNotPaused nonReentrant {
        Gene storage g = genes[keep];
        Gene memory material = genes[burnId];
        if (keep == burnId || ownerOf(keep) != msg.sender || ownerOf(burnId) != msg.sender ||
            g.stars != material.stars || g.stars >= 5) revert InvalidInput();
        // Mutation randomness originates in the signed game result; no miner-controlled random source.
        g.stars++;
        g.trait = material.trait;
        if (material.rarity > g.rarity) g.rarity = material.rarity;
        g.mutant = g.mutant || material.mutant;
        _burn(burnId);
        delete genes[burnId];
        emit Fused(msg.sender,keep,burnId,g);
    }
    function _update(address to, uint256 id, address auth) internal override whenNotPaused returns(address) {
        return super._update(to,id,auth);
    }
}
