// SPDX-License-Identifier: MIT
pragma solidity 0.8.35;
import {ERC721} from "@openzeppelin/contracts/token/ERC721/ERC721.sol";
import {Strings} from "@openzeppelin/contracts/utils/Strings.sol";
import {TradeTaxes,SeasonPrizeVault} from "./TradeTaxes.sol";

contract SignalLandNFT is ERC721,TradeTaxes {
    using Strings for uint256;
    uint256 public constant MAX_SUPPLY = 128;
    uint256 public immutable opening;
    uint256 public totalSupply;
    string public baseURI;
    struct Setup {bytes32 layoutHash;uint8 fee;}
    struct Lease {address tenant;uint64 expires;Setup setup;}
    struct Offer {uint256 price;uint256 rent;uint64 duration;}
    struct Detail {
        uint256 id;address holder;address tenant;uint64 expires;uint8 fee;bytes32 layoutHash;
        uint256 price;uint256 rent;uint64 duration;bool auction;
    }
    mapping(uint256=>Setup) private ownerSetups;
    mapping(uint256=>Lease) private leases;
    mapping(uint256=>Offer) private offers;
    mapping(address=>mapping(bytes32=>bool)) public serviced;

    event Sold(uint256 indexed id,address indexed seller,address indexed buyer,uint256 amount);
    event Offered(uint256 indexed id,uint256 sale,uint256 rent,uint64 duration);
    event Leased(uint256 indexed id,address indexed tenant,uint64 expires,uint256 amount);
    event Layout(uint256 indexed id,address indexed builder,bytes32 layoutHash);
    event Rate(uint256 indexed id,address indexed controller,uint8 fee);
    event Service(uint256 indexed id,address indexed payer,bytes32 indexed serviceId,address beneficiary,uint256 gross,uint256 earnings,uint8 fee);

    constructor(SeasonPrizeVault vault,SeasonPrizeVault siege,string memory uri)
        ERC721("Signal Realm Land","SRL") TradeTaxes(vault,siege){
        opening=block.timestamp;
        baseURI=uri;
    }

    function area(uint256 id) public pure returns(uint8){
        if(id==0||id>MAX_SUPPLY)revert InvalidInput();
        return id<=36?0:id<=116?1:2;
    }
    function tokenURI(uint256 id) public view override returns(string memory){
        _requireOwned(id);
        return string.concat(baseURI,id.toString());
    }
    function _price(uint256 id) private view returns(uint256){
        uint8 zone=area(id);
        uint256 base=zone==0?0.03 ether:zone==1?0.01 ether:0.02 ether;
        if(id%2==1)return base;
        uint256 elapsed=block.timestamp-opening;
        if(elapsed>=2 days)return base/2;
        return 2*base-(3*base*elapsed)/(2*2 days);
    }
    function controller(uint256 id) public view returns(address){
        Lease storage l=leases[id];
        return l.expires>block.timestamp?l.tenant:ownerOf(id);
    }
    function _setup(uint256 id) private view returns(Setup storage){
        if(leases[id].expires>block.timestamp)return leases[id].setup;
        return ownerSetups[id];
    }
    function details(uint256 id) public view returns(Detail memory){
        area(id);
        address holder=_ownerOf(id);
        Offer storage o=offers[id];
        Lease storage l=leases[id];
        Setup storage s=_setup(id);
        bool leased=l.expires>block.timestamp;
        return Detail(id,holder,leased?l.tenant:address(0),leased?l.expires:0,
            s.fee==0?5:s.fee,s.layoutHash,holder==address(0)?_price(id):o.price,
            o.rent,o.duration,holder==address(0)&&id%2==0&&block.timestamp<opening+2 days);
    }
    function batch(uint256[] calldata ids) external view returns(Detail[] memory result){
        if(ids.length>MAX_SUPPLY)revert InvalidInput();
        result=new Detail[](ids.length);
        for(uint256 i;i<ids.length;i++)result[i]=details(ids[i]);
    }
    function buy(uint256 id) external payable whenNotPaused nonReentrant{
        Detail memory d=details(id);
        if(d.holder==msg.sender||d.price==0||treasury==address(0))revert InvalidInput();
        if(d.holder==address(0)){
            if(msg.value<d.price||(!d.auction && msg.value!=d.price && id%2==1))revert PaymentMismatch();
            if(msg.value>d.price)_credit(address(0),msg.sender,msg.value-d.price);
            _credit(address(0),treasury,d.price);
            totalSupply++;
            _safeMint(msg.sender,id);
        }else{
            if(msg.value!=d.price)revert PaymentMismatch();
            _credit(address(0),d.holder,_tax(address(0),d.price));
            _safeTransfer(d.holder,msg.sender,id);
        }
        emit Sold(id,d.holder,msg.sender,d.price);
    }
    function list(uint256 id,uint256 price) external whenNotPaused{
        if(ownerOf(id)!=msg.sender||leases[id].expires>block.timestamp||price<200)revert InvalidInput();
        offers[id]=Offer(price,0,0);
        emit Offered(id,price,0,0);
    }
    function cancel(uint256 id) external whenNotPaused{
        if(ownerOf(id)!=msg.sender||(offers[id].price==0&&offers[id].rent==0))revert InvalidInput();
        delete offers[id];
        emit Offered(id,0,0,0);
    }
    function offerRent(uint256 id,uint256 rentWei,uint64 duration) external whenNotPaused{
        if(ownerOf(id)!=msg.sender||leases[id].expires>block.timestamp||rentWei<200||duration<1 hours||duration>365 days)revert InvalidInput();
        offers[id]=Offer(0,rentWei,duration);
        emit Offered(id,0,rentWei,duration);
    }
    function rent(uint256 id) external payable whenNotPaused nonReentrant{
        Offer memory o=offers[id];
        address holder=ownerOf(id);
        if(holder==msg.sender||o.rent==0||msg.value!=o.rent)revert PaymentMismatch();
        delete offers[id];
        uint64 end=uint64(block.timestamp)+o.duration;
        leases[id]=Lease(msg.sender,end,Setup(0,5));
        _credit(address(0),holder,_tax(address(0),msg.value));
        emit Leased(id,msg.sender,end,msg.value);
    }
    function setLayout(uint256 id,bytes32 value) external whenNotPaused{
        if(controller(id)!=msg.sender)revert InvalidInput();
        _setup(id).layoutHash=value;
        emit Layout(id,msg.sender,value);
    }
    function setRate(uint256 id,uint8 fee) external whenNotPaused{
        if(controller(id)!=msg.sender||fee<1||fee>15)revert InvalidInput();
        _setup(id).fee=fee;
        emit Rate(id,msg.sender,fee);
    }
    function useService(uint256 id,bytes32 serviceId,uint8 expectedRate) external payable whenNotPaused nonReentrant{
        address who=controller(id);
        uint8 fee=details(id).fee;
        if(who==msg.sender||fee!=expectedRate||treasury==address(0)||msg.value<100||serviceId==bytes32(0)||
            serviced[msg.sender][serviceId])revert InvalidInput();
        serviced[msg.sender][serviceId]=true;
        uint256 earnings=msg.value*fee/100;
        _credit(address(0),who,earnings);
        _credit(address(0),treasury,msg.value-earnings);
        emit Service(id,msg.sender,serviceId,who,msg.value,earnings,fee);
    }
    function withdraw() external whenNotPaused nonReentrant{
        uint256 amount=credits[address(0)][msg.sender];
        if(amount==0)revert InvalidInput();
        delete credits[address(0)][msg.sender];
        _pay(address(0),msg.sender,amount);
        emit Withdrawn(address(0),msg.sender,amount);
    }
    function _update(address to,uint256 id,address auth) internal override whenNotPaused returns(address){
        if(leases[id].expires>block.timestamp)revert InvalidInput();
        delete leases[id];delete offers[id];delete ownerSetups[id];
        return super._update(to,id,auth);
    }
}
