// SPDX-License-Identifier: MIT
pragma solidity 0.8.35;

import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {Ownable2Step} from "@openzeppelin/contracts/access/Ownable2Step.sol";
import {Pausable} from "@openzeppelin/contracts/utils/Pausable.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {EIP712} from "@openzeppelin/contracts/utils/cryptography/EIP712.sol";
import {SignatureChecker} from "@openzeppelin/contracts/utils/cryptography/SignatureChecker.sol";
import {SafeERC20, IERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {Address} from "@openzeppelin/contracts/utils/Address.sol";

/// @dev Permits only attest to server facts. User-initiated actions are authorized
/// independently by the originating wallet. No transaction accepts a client result.
abstract contract RealmAuthority is EIP712, Ownable2Step, Pausable, ReentrancyGuard {
    bytes32 public constant PERMIT_TYPEHASH =
        keccak256("Permit(bytes32 action,address account,bytes32 data,uint256 nonce,uint256 deadline)");
    struct Permit { uint256 nonce; uint256 deadline; bytes signature; }
    mapping(address => mapping(uint256 => bool)) public usedNonce;
    address public signer;
    event SignerChanged(address indexed previous, address indexed current);
    event Authorized(bytes32 indexed action, address indexed account, uint256 indexed nonce, bytes32 data);
    error InvalidSigner();
    error Expired();
    error Replayed();
    error InvalidInput();

    constructor() EIP712("SignalRealm","1") Ownable(msg.sender) {}
    function setSigner(address next) external onlyOwner {
        if (next == address(0)) revert InvalidSigner();
        emit SignerChanged(signer, next);
        signer = next;
    }
    function pause() external onlyOwner { _pause(); }
    function unpause() external onlyOwner { _unpause(); }
    function renounceOwnership() public pure override { revert InvalidInput(); }
    function _authorize(bytes32 action, address account, bytes32 data, Permit calldata p) internal {
        if (block.timestamp > p.deadline) revert Expired();
        if (usedNonce[account][p.nonce]) revert Replayed();
        bytes32 payload = keccak256(abi.encode(PERMIT_TYPEHASH, action, account, data, p.nonce, p.deadline));
        if (signer == address(0) || !SignatureChecker.isValidSignatureNow(signer, _hashTypedDataV4(payload), p.signature)) {
            revert InvalidSigner();
        }
        usedNonce[account][p.nonce] = true;
        emit Authorized(action, account, p.nonce, data);
    }
}

/// @dev Native OKB uses address(0). Exact-transfer allowlisted ERC-20s only.
abstract contract RealmPayments is RealmAuthority {
    using SafeERC20 for IERC20;
    mapping(address => bool) public allowed;
    event CurrencyChanged(address indexed currency, bool allowed);
    error UnsupportedCurrency();
    error PaymentMismatch();

    constructor() { allowed[address(0)] = true; }
    function setCurrency(address currency, bool enable) external onlyOwner {
        if (currency == address(0) || (enable && currency.code.length == 0)) revert InvalidInput();
        allowed[currency] = enable;
        emit CurrencyChanged(currency, enable);
    }
    function _collect(address token, uint256 value) internal {
        if (!allowed[token]) revert UnsupportedCurrency();
        if (value == 0) revert PaymentMismatch();
        if (token == address(0)) {
            if (msg.value != value) revert PaymentMismatch();
        } else {
            if (msg.value != 0) revert PaymentMismatch();
            uint256 beforeBalance = IERC20(token).balanceOf(address(this));
            IERC20(token).safeTransferFrom(msg.sender, address(this), value);
            if (IERC20(token).balanceOf(address(this)) != beforeBalance + value) revert PaymentMismatch();
        }
    }
    function _pay(address token, address to, uint256 value) internal {
        if (value == 0) return;
        if (token == address(0)) Address.sendValue(payable(to), value);
        else IERC20(token).safeTransfer(to, value);
    }
}
