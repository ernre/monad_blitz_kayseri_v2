// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";

/// @title MockUSDC
/// @notice Testnet-only stake token with 6 decimals like USDC. Anyone can mint.
/// @dev Used for seller stakes so the demo does not depend on faucet limits.
///      x402 query payments use the real testnet USDC, not this token.
contract MockUSDC is ERC20 {
    constructor() ERC20("Mock USD Coin", "mUSDC") {}

    function decimals() public pure override returns (uint8) {
        return 6;
    }

    /// @notice Mint test tokens to any address. Testnet only.
    function mint(address to, uint256 amount) external {
        _mint(to, amount);
    }
}
