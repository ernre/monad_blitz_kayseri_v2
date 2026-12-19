// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {EIP712} from "@openzeppelin/contracts/utils/cryptography/EIP712.sol";
import {ECDSA} from "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";

/// @title PriceMarket (FiyatMühür)
/// @notice Seller agents lock collateral and sign prices. Buyers submit signed prices from several sellers;
///         sellers that deviate from the median lose part of their stake to the buyer.
/// @dev No owner, no admin, no upgrades, no pause: every parameter is a constant.
///      State is kept per seller (one struct each) so that unrelated queries do not touch the same storage
///      slots, which matters for Monad's parallel execution and page-based storage pricing.
contract PriceMarket is EIP712 {
    using SafeERC20 for IERC20;

    /// @notice A price signed by a seller ("seal"). Mirrors shared/types.ts.
    struct Attestation {
        bytes32 productKey; // keccak256("site:productCode:variant")
        uint256 price; // kuruş
        uint64 timestamp; // unix seconds
        address seller; // signer
        address buyer; // only this address may submit the attestation
        uint256 nonce; // unique per seller
    }

    struct SellerInfo {
        uint256 stake;
        uint64 lastSlashedAt;
        uint32 verifiedCount;
        uint32 slashedCount;
    }

    // --- Parameters (must match shared/constants.ts) ---
    uint256 public constant MIN_SOURCES = 3;
    uint256 public constant MAX_SOURCES = 5;
    uint256 public constant WINDOW = 300; // seconds
    uint256 public constant THRESHOLD_BPS = 200; // 2%
    uint256 public constant SLASH_BPS = 1000; // 10% of stake
    uint256 public constant MIN_STAKE = 10e6; // 10 tokens with 6 decimals
    uint256 public constant WITHDRAW_LOCK = 1 hours; // after the last slash

    /// @dev Must equal ATTESTATION_TYPE in shared/eip712.ts.
    bytes32 public constant ATTESTATION_TYPEHASH = keccak256(
        "Attestation(bytes32 productKey,uint256 price,uint64 timestamp,address seller,address buyer,uint256 nonce)"
    );

    IERC20 public immutable stakeToken;

    mapping(address seller => SellerInfo) public sellers;
    mapping(address seller => mapping(uint256 nonce => bool)) public usedNonce;

    event Staked(address indexed seller, uint256 amount);
    event Withdrawn(address indexed seller, uint256 amount);

    error ZeroAmount();
    error InsufficientStake(uint256 available, uint256 requested);
    error StakeLocked(uint256 unlocksAt);

    // submitBatch errors; `index` is the position of the offending attestation.
    error BadSourceCount(uint256 count);
    error LengthMismatch(uint256 attestations, uint256 signatures);
    error MixedProduct(uint256 index);
    error WrongBuyer(uint256 index);
    error FutureTimestamp(uint256 index);
    error StaleAttestation(uint256 index);
    error DuplicateSeller(uint256 index);
    error SellerNotStaked(uint256 index);
    error BadSignature(uint256 index);
    error NonceUsed(uint256 index);

    constructor(IERC20 token) EIP712("FiyatMuhur", "1") {
        stakeToken = token;
    }

    /// @notice Lock `amount` of the stake token as collateral. Requires prior approval.
    function stake(uint256 amount) external {
        if (amount == 0) revert ZeroAmount();
        sellers[msg.sender].stake += amount;
        emit Staked(msg.sender, amount);
        stakeToken.safeTransferFrom(msg.sender, address(this), amount);
    }

    /// @notice Withdraw stake. Not allowed within WITHDRAW_LOCK of the seller's last slash.
    function withdraw(uint256 amount) external {
        if (amount == 0) revert ZeroAmount();
        SellerInfo storage s = sellers[msg.sender];
        if (s.lastSlashedAt != 0 && block.timestamp <= uint256(s.lastSlashedAt) + WITHDRAW_LOCK) {
            revert StakeLocked(uint256(s.lastSlashedAt) + WITHDRAW_LOCK);
        }
        if (amount > s.stake) revert InsufficientStake(s.stake, amount);
        s.stake -= amount;
        emit Withdrawn(msg.sender, amount);
        stakeToken.safeTransfer(msg.sender, amount);
    }

    /// @notice Submit signed prices for one product from MIN_SOURCES..MAX_SOURCES distinct staked sellers.
    /// @dev Every attestation must name msg.sender as buyer, be at most WINDOW seconds old, carry a valid
    ///      signature by its seller and an unused nonce. Nonces are consumed here.
    function submitBatch(Attestation[] calldata atts, bytes[] calldata sigs) external {
        _validateBatch(atts, sigs);
    }

    function _validateBatch(Attestation[] calldata atts, bytes[] calldata sigs) internal {
        uint256 n = atts.length;
        if (n < MIN_SOURCES || n > MAX_SOURCES) revert BadSourceCount(n);
        if (sigs.length != n) revert LengthMismatch(n, sigs.length);

        bytes32 key = atts[0].productKey;
        for (uint256 i = 0; i < n; i++) {
            Attestation calldata a = atts[i];
            if (a.productKey != key) revert MixedProduct(i);
            if (a.buyer != msg.sender) revert WrongBuyer(i);
            if (a.timestamp > block.timestamp) revert FutureTimestamp(i);
            // All attestations are within WINDOW of now, hence also within WINDOW of each other.
            if (block.timestamp - a.timestamp > WINDOW) revert StaleAttestation(i);
            for (uint256 j = 0; j < i; j++) {
                if (atts[j].seller == a.seller) revert DuplicateSeller(i);
            }
            if (sellers[a.seller].stake < MIN_STAKE) revert SellerNotStaked(i);
            if (!isValidAttestation(a, sigs[i])) revert BadSignature(i);
            if (usedNonce[a.seller][a.nonce]) revert NonceUsed(i);
            usedNonce[a.seller][a.nonce] = true;
        }
    }

    /// @notice Current stake of `seller` (dashboard helper).
    function stakeOf(address seller) external view returns (uint256) {
        return sellers[seller].stake;
    }

    /// @notice EIP-712 digest of an attestation for this contract and chain.
    function hashAttestation(Attestation calldata a) public view returns (bytes32) {
        return _hashTypedDataV4(
            keccak256(
                abi.encode(
                    ATTESTATION_TYPEHASH, a.productKey, a.price, a.timestamp, a.seller, a.buyer, a.nonce
                )
            )
        );
    }

    /// @notice True if `signature` is a valid signature of `a` by `a.seller`. Never reverts.
    function isValidAttestation(Attestation calldata a, bytes calldata signature) public view returns (bool) {
        (address signer, ECDSA.RecoverError err,) = ECDSA.tryRecover(hashAttestation(a), signature);
        return err == ECDSA.RecoverError.NoError && signer == a.seller;
    }

    /// @notice EIP-712 domain separator (exposed for off-chain checks).
    function domainSeparator() external view returns (bytes32) {
        return _domainSeparatorV4();
    }
}
