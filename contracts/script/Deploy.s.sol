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
    /// ERC-8004 registries on Monad testnet (github.com/erc-8004/erc-8004-contracts README; checked on-chain).
    address internal constant ERC8004_IDENTITY = 0x8004A818BFB912233c491871b3d84c89A494BD9e;
    address internal constant ERC8004_REPUTATION = 0x8004B663056A597Dffe9eCcC1965A193B7388713;

    function run() external returns (MockUSDC token, PriceMarket market) {
        require(block.chainid == CHAIN_ID, "wrong chain: use Monad testnet or anvil --chain-id 10143");
        uint256 pk = vm.envUint("DEPLOYER_PK");
        string memory out = vm.envOr("DEPLOYMENTS_FILE", string("../shared/deployments.json"));
        uint256 deployBlock = block.number;

        // ERC-8004 on when the registries exist on this chain (testnet, or a fork of it); a plain local anvil
        // has no code there. ERC8004=off forces it off.
        bool erc8004 = keccak256(bytes(vm.envOr("ERC8004", string("auto")))) != keccak256("off")
            && ERC8004_IDENTITY.code.length > 0 && ERC8004_REPUTATION.code.length > 0;
        address identity = erc8004 ? ERC8004_IDENTITY : address(0);
        address reputation = erc8004 ? ERC8004_REPUTATION : address(0);

        vm.startBroadcast(pk);
        token = new MockUSDC();
        market = new PriceMarket(IERC20(address(token)), identity, reputation);
        vm.stopBroadcast();

        string memory obj = "deployments";
        vm.serializeUint(obj, "chainId", block.chainid);
        vm.serializeAddress(obj, "priceMarket", address(market));
        vm.serializeAddress(obj, "stakeToken", address(token));
        string memory json = vm.serializeUint(obj, "deployBlock", deployBlock);
        vm.writeJson(json, out);

        console.log("MockUSDC   ", address(token));
        console.log("PriceMarket", address(market));
        console.log("ERC-8004   ", erc8004 ? "on (Monad testnet registries)" : "off");
        console.log("written to ", out);
    }
}
