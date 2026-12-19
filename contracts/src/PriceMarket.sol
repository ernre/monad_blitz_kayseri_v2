// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";

/// @title PriceMarket (FiyatMühür)
/// @notice Seller agents lock collateral and sign prices. Buyers submit signed prices from several sellers;
///         sellers that deviate from the median lose part of their stake to the buyer.
/// @dev No owner, no admin, no upgrades, no pause: every parameter is a constant.
///      State is kept per seller (one struct each) so that unrelated queries do not touch the same storage
///      slots, which matters for Monad's parallel execution and page-based storage pricing.
contract PriceMarket {
    using SafeERC20 for IERC20;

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

    IERC20 public immutable stakeToken;

    mapping(address seller => SellerInfo) public sellers;

    event Staked(address indexed seller, uint256 amount);
    event Withdrawn(address indexed seller, uint256 amount);

    error ZeroAmount();
    error InsufficientStake(uint256 available, uint256 requested);
    error StakeLocked(uint256 unlocksAt);

    constructor(IERC20 token) {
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

    /// @notice Current stake of `seller` (dashboard helper).
    function stakeOf(address seller) external view returns (uint256) {
        return sellers[seller].stake;
    }
}
