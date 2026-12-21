// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Script, console} from "forge-std/Script.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {MockUSDC} from "../src/MockUSDC.sol";
import {PriceMarket} from "../src/PriceMarket.sol";

/// @notice Deploys MockUSDC (stake token) and PriceMarket, then writes the addresses to a JSON file.
/// @dev Run through `pnpm contracts:deploy` (scripts/deploy.ts), which passes DEPLOYER_PK and
///      DEPLOYMENTS_FILE from the root .env. No owner or admin is set anywhere.
contract Deploy is Script {
    /// Monad testnet. Sellers sign EIP-712 with this chain id, so a local anvil must use it too.
    uint256 internal constant CHAIN_ID = 10143;

    function run() external returns (MockUSDC token, PriceMarket market) {
        require(block.chainid == CHAIN_ID, "wrong chain: use Monad testnet or anvil --chain-id 10143");
        uint256 pk = vm.envUint("DEPLOYER_PK");
        string memory out = vm.envOr("DEPLOYMENTS_FILE", string("../shared/deployments.json"));
        uint256 deployBlock = block.number;

        vm.startBroadcast(pk);
        token = new MockUSDC();
        market = new PriceMarket(IERC20(address(token)), address(0), address(0));
        vm.stopBroadcast();

        string memory obj = "deployments";
        vm.serializeUint(obj, "chainId", block.chainid);
        vm.serializeAddress(obj, "priceMarket", address(market));
        vm.serializeAddress(obj, "stakeToken", address(token));
        string memory json = vm.serializeUint(obj, "deployBlock", deployBlock);
        vm.writeJson(json, out);

        console.log("MockUSDC   ", address(token));
        console.log("PriceMarket", address(market));
        console.log("written to ", out);
    }
}
