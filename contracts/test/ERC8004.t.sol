// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test, Vm} from "forge-std/Test.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {MockUSDC} from "../src/MockUSDC.sol";
import {PriceMarket} from "../src/PriceMarket.sol";

/// Minimal ERC-8004 Identity Registry: agents are tokens with incremental ids starting at 0.
contract MockIdentity {
    mapping(uint256 => address) internal owners;
    uint256 public next;

    function register() external returns (uint256 id) {
        id = next++;
        owners[id] = msg.sender;
    }

    function ownerOf(uint256 id) external view returns (address o) {
        o = owners[id];
        require(o != address(0), "no agent");
    }
}

/// Minimal ERC-8004 Reputation Registry that records feedback and can misbehave on demand.
contract MockReputation {
    struct Feedback {
        uint256 agentId;
        int128 value;
        uint8 decimals;
        string tag1;
        string tag2;
        address client;
    }

    enum Mode {
        Ok,
        Revert,
        BurnGas
    }

    MockIdentity public immutable identity;
    Mode public mode;
    Feedback[] public feedback;

    constructor(MockIdentity id) {
        identity = id;
    }

    function setMode(Mode m) external {
        mode = m;
    }

    function count() external view returns (uint256) {
        return feedback.length;
    }

    function giveFeedback(
        uint256 agentId,
        int128 value,
        uint8 valueDecimals,
        string calldata tag1,
        string calldata tag2,
        string calldata,
        string calldata,
        bytes32
    ) external {
        if (mode == Mode.Revert) revert("registry down");
        if (mode == Mode.BurnGas) {
            while (true) {} // consumes every bit of gas it is given
        }
        require(identity.ownerOf(agentId) != msg.sender, "Self-feedback not allowed");
        feedback.push(Feedback(agentId, value, valueDecimals, tag1, tag2, msg.sender));
    }
}

contract ERC8004Test is Test {
    MockUSDC internal token;
    MockIdentity internal identity;
    MockReputation internal reputation;
    PriceMarket internal market;

    bytes32 internal constant PRODUCT = keccak256("trendyol:p-123456:128gb-siyah");
    uint256 internal constant STAKE = 100e6;
    address[3] internal seller;
    uint256[3] internal key;
    uint256[3] internal agent;
    address internal buyer = makeAddr("buyer");
    uint256 internal nextNonce = 1;

    function setUp() public {
        vm.warp(1_800_000_000);
        token = new MockUSDC();
        identity = new MockIdentity();
        reputation = new MockReputation(identity);
        market = new PriceMarket(IERC20(address(token)), address(identity), address(reputation));
        for (uint256 i = 0; i < 3; i++) {
            (seller[i], key[i]) = makeAddrAndKey(string.concat("seller", vm.toString(i)));
            token.mint(seller[i], STAKE);
            vm.startPrank(seller[i]);
            token.approve(address(market), STAKE);
            market.stake(STAKE);
            agent[i] = identity.register(); // seller 0 gets agentId 0, which must work too
            vm.stopPrank();
        }
    }

    // ------------------------------------------------------------------ linking

    function test_constructor_requiresBothRegistriesOrNone() public {
        vm.expectRevert(PriceMarket.RegistriesMismatch.selector);
        new PriceMarket(IERC20(address(token)), address(identity), address(0));
        vm.expectRevert(PriceMarket.RegistriesMismatch.selector);
        new PriceMarket(IERC20(address(token)), address(0), address(reputation));
    }

    function test_linkAgent_byOwner_includingAgentZero() public {
        assertEq(agent[0], 0);
        vm.expectEmit(true, true, false, false, address(market));
        emit PriceMarket.AgentLinked(seller[0], 0);
        vm.prank(seller[0]);
        market.linkAgent(0);
        (,,,,, bool hasAgent,, uint256 agentId) = market.sellers(seller[0]);
        assertTrue(hasAgent);
        assertEq(agentId, 0);
    }

    function test_linkAgent_revertsForSomeoneElsesAgent() public {
        vm.prank(seller[1]);
        vm.expectRevert(abi.encodeWithSelector(PriceMarket.NotAgentOwner.selector, agent[0], seller[0]));
        market.linkAgent(agent[0]);
    }

    function test_disabledMarket_rejectsErc8004Calls() public {
        PriceMarket plain = new PriceMarket(IERC20(address(token)), address(0), address(0));
        vm.prank(seller[0]);
        vm.expectRevert(PriceMarket.ERC8004Disabled.selector);
        plain.linkAgent(0);
        (PriceMarket.Attestation[] memory atts, bytes[] memory sigs) = _batch(100_000, 100_000, 100_000);
        vm.prank(buyer);
        vm.expectRevert(PriceMarket.ERC8004Disabled.selector);
        plain.submitBatchWithFeedback(atts, sigs);
    }

    // ----------------------------------------------------------------- feedback

    function test_feedback_recordsAccuracyAndOutcome() public {
        _linkAll();
        // seller 2 lies by 20%: 2000 bps from the median.
        (PriceMarket.Attestation[] memory atts, bytes[] memory sigs) = _batch(100_000, 100_400, 120_000);
        vm.prank(buyer);
        (uint256 median, uint256 compensation) = market.submitBatchWithFeedback(atts, sigs);

        assertEq(median, 100_400);
        assertEq(compensation, STAKE * market.SLASH_BPS() / 10_000);
        assertEq(token.balanceOf(buyer), compensation);
        assertEq(reputation.count(), 3);

        // 100_000 vs 100_400: 39 bps -> 99.61%
        _assertFeedback(0, agent[0], 9961, "verified");
        _assertFeedback(1, agent[1], 10_000, "verified");
        // 120_000 vs 100_400: 1952 bps -> 80.48%
        _assertFeedback(2, agent[2], 8048, "slashed");
    }

    function test_feedback_onlyForLinkedSellers() public {
        vm.prank(seller[2]);
        market.linkAgent(agent[2]);
        (PriceMarket.Attestation[] memory atts, bytes[] memory sigs) = _batch(100_000, 100_000, 130_000);
        vm.prank(buyer);
        market.submitBatchWithFeedback(atts, sigs);
        assertEq(reputation.count(), 1);
        _assertFeedback(0, agent[2], 7000, "slashed");
    }

    function test_plainSubmitBatch_givesNoFeedback() public {
        _linkAll();
        (PriceMarket.Attestation[] memory atts, bytes[] memory sigs) = _batch(100_000, 100_000, 130_000);
        vm.prank(buyer);
        market.submitBatch(atts, sigs);
        assertEq(reputation.count(), 0);
    }

    function test_failingRegistry_neverBlocksTheSlash() public {
        _linkAll();
        reputation.setMode(MockReputation.Mode.Revert);
        (PriceMarket.Attestation[] memory atts, bytes[] memory sigs) = _batch(100_000, 100_000, 130_000);
        vm.expectEmit(true, true, false, false, address(market));
        emit PriceMarket.FeedbackFailed(seller[0], agent[0]);
        vm.prank(buyer);
        (, uint256 compensation) = market.submitBatchWithFeedback(atts, sigs);
        assertEq(compensation, STAKE * market.SLASH_BPS() / 10_000);
        assertEq(token.balanceOf(buyer), compensation);
        assertEq(market.stakeOf(seller[2]), STAKE - compensation);
    }

    function test_gasBurningRegistry_isCappedAndTheSlashStands() public {
        _linkAll();
        reputation.setMode(MockReputation.Mode.BurnGas);
        (PriceMarket.Attestation[] memory atts, bytes[] memory sigs) = _batch(100_000, 100_000, 130_000);
        vm.recordLogs();
        vm.prank(buyer);
        (, uint256 compensation) = market.submitBatchWithFeedback{gas: 3_000_000}(atts, sigs);
        assertGt(compensation, 0);
        assertEq(_countLogs(PriceMarket.FeedbackFailed.selector), 3);
    }

    function test_tooLittleGas_revertsInsteadOfSkippingFeedback() public {
        _linkAll();
        (PriceMarket.Attestation[] memory atts, bytes[] memory sigs) = _batch(100_000, 100_000, 130_000);
        vm.prank(buyer);
        // Enough for the batch itself, not for a capped feedback call.
        vm.expectRevert(PriceMarket.InsufficientGasForFeedback.selector);
        market.submitBatchWithFeedback{gas: 300_000}(atts, sigs);
    }

    // ------------------------------------------------------------------ helpers

    function _linkAll() internal {
        for (uint256 i = 0; i < 3; i++) {
            vm.prank(seller[i]);
            market.linkAgent(agent[i]);
        }
    }

    function _batch(uint256 p0, uint256 p1, uint256 p2)
        internal
        returns (PriceMarket.Attestation[] memory atts, bytes[] memory sigs)
    {
        uint256[3] memory prices = [p0, p1, p2];
        atts = new PriceMarket.Attestation[](3);
        sigs = new bytes[](3);
        for (uint256 i = 0; i < 3; i++) {
            atts[i] = PriceMarket.Attestation({
                productKey: PRODUCT,
                price: prices[i],
                timestamp: uint64(block.timestamp),
                seller: seller[i],
                buyer: buyer,
                nonce: nextNonce++
            });
            (uint8 v, bytes32 r, bytes32 s) = vm.sign(key[i], market.hashAttestation(atts[i]));
            sigs[i] = abi.encodePacked(r, s, v);
        }
    }

    function _assertFeedback(uint256 i, uint256 agentId, int128 value, string memory outcome) internal view {
        (uint256 id, int128 v, uint8 d, string memory t1, string memory t2, address client) =
            reputation.feedback(i);
        assertEq(id, agentId);
        assertEq(v, value);
        assertEq(d, 2);
        assertEq(t1, "price-accuracy");
        assertEq(t2, outcome);
        assertEq(client, address(market));
    }

    function _countLogs(bytes32 topic) internal view returns (uint256 n) {
        Vm.Log[] memory logs = vm.getRecordedLogs();
        for (uint256 i = 0; i < logs.length; i++) {
            if (logs[i].topics[0] == topic) n++;
        }
    }
}

interface IReputationSummary {
    function getSummary(
        uint256 agentId,
        address[] calldata clients,
        string calldata tag1,
        string calldata tag2
    ) external view returns (uint64 count, int128 summaryValue, uint8 summaryValueDecimals);
}

interface IIdentityRegister {
    function register(string calldata agentURI) external returns (uint256 agentId);
}

/// Against the real ERC-8004 registries on Monad testnet. Skipped unless the test runs on a Monad testnet fork
/// (Foundry selects its Monad EVM from --fork-url, so the fork cannot be created inside the test):
///   forge test --fork-url https://testnet-rpc.monad.xyz --match-contract ERC8004ForkTest
contract ERC8004ForkTest is Test {
    address internal constant IDENTITY = 0x8004A818BFB912233c491871b3d84c89A494BD9e;
    address internal constant REPUTATION = 0x8004B663056A597Dffe9eCcC1965A193B7388713;

    function test_fork_realRegistriesReceiveFeedback() public {
        if (block.chainid != 10143 || IDENTITY.code.length == 0) vm.skip(true);

        MockUSDC token = new MockUSDC();
        PriceMarket market = new PriceMarket(IERC20(address(token)), IDENTITY, REPUTATION);
        address buyer = makeAddr("fork-buyer");
        address[3] memory s;
        uint256[3] memory k;
        uint256[3] memory ids;
        uint256[3] memory prices = [uint256(100_000), 100_200, 125_000];
        PriceMarket.Attestation[] memory atts = new PriceMarket.Attestation[](3);
        bytes[] memory sigs = new bytes[](3);
        for (uint256 i = 0; i < 3; i++) {
            (s[i], k[i]) = makeAddrAndKey(string.concat("fork-seller", vm.toString(i)));
            token.mint(s[i], 100e6);
            vm.startPrank(s[i]);
            token.approve(address(market), 100e6);
            market.stake(100e6);
            ids[i] = IIdentityRegister(IDENTITY).register("data:application/json,{}");
            market.linkAgent(ids[i]);
            vm.stopPrank();
            atts[i] = PriceMarket.Attestation(
                keccak256("fork"), prices[i], uint64(block.timestamp), s[i], buyer, i + 1
            );
            (uint8 v, bytes32 r, bytes32 ss) = vm.sign(k[i], market.hashAttestation(atts[i]));
            sigs[i] = abi.encodePacked(r, ss, v);
        }

        vm.recordLogs();
        vm.prank(buyer);
        (, uint256 compensation) = market.submitBatchWithFeedback(atts, sigs);
        assertGt(compensation, 0);
        Vm.Log[] memory logs = vm.getRecordedLogs();
        for (uint256 i = 0; i < logs.length; i++) {
            assertTrue(
                logs[i].topics[0] != PriceMarket.FeedbackFailed.selector, "real registry rejected feedback"
            );
        }

        address[] memory clients = new address[](1);
        clients[0] = address(market);
        (uint64 count, int128 value, uint8 decimals) =
            IReputationSummary(REPUTATION).getSummary(ids[2], clients, "price-accuracy", "slashed");
        assertEq(count, 1);
        emit log_named_int("liar accuracy (2 decimals)", value);
        emit log_named_uint("decimals", decimals);
    }
}
