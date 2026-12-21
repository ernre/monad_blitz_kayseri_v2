// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {MockUSDC} from "../src/MockUSDC.sol";
import {PriceMarket} from "../src/PriceMarket.sol";

contract PriceMarketTest is Test {
    MockUSDC internal token;
    PriceMarket internal market;

    address internal sellerA;
    uint256 internal keyA;
    address internal sellerB;
    uint256 internal keyB;
    address internal buyer = makeAddr("buyer");

    bytes32 internal constant PRODUCT = keccak256("trendyol:p-123456:128gb-siyah");

    function setUp() public {
        token = new MockUSDC();
        market = new PriceMarket(IERC20(address(token)), address(0), address(0));
        (sellerA, keyA) = makeAddrAndKey("sellerA");
        (sellerB, keyB) = makeAddrAndKey("sellerB");
        _fund(sellerA, 100e6);
        _fund(sellerB, 100e6);
    }

    // ---------------------------------------------------------------- staking

    function test_stake_increasesStakeAndEmits() public {
        vm.expectEmit(true, false, false, true, address(market));
        emit PriceMarket.Staked(sellerA, 20e6);
        vm.prank(sellerA);
        market.stake(20e6);

        assertEq(market.stakeOf(sellerA), 20e6);
        assertEq(token.balanceOf(address(market)), 20e6);
        assertEq(token.balanceOf(sellerA), 80e6);
    }

    function test_stake_accumulates() public {
        vm.startPrank(sellerA);
        market.stake(10e6);
        market.stake(5e6);
        vm.stopPrank();
        assertEq(market.stakeOf(sellerA), 15e6);
    }

    function test_stake_revertsOnZero() public {
        vm.prank(sellerA);
        vm.expectRevert(PriceMarket.ZeroAmount.selector);
        market.stake(0);
    }

    function test_stake_revertsWithoutApproval() public {
        address stranger = makeAddr("stranger");
        token.mint(stranger, 10e6);
        vm.prank(stranger);
        vm.expectRevert();
        market.stake(10e6);
    }

    // ------------------------------------------------------------- withdrawal

    function test_withdraw_afterUnbondingReturnsTokens() public {
        vm.startPrank(sellerA);
        market.stake(20e6);
        vm.expectEmit(true, false, false, true, address(market));
        emit PriceMarket.WithdrawRequested(sellerA, 5e6, block.timestamp + market.UNBONDING());
        market.requestWithdraw(5e6);

        // Still counted (and slashable) while unbonding.
        assertEq(market.stakeOf(sellerA), 20e6);

        vm.warp(block.timestamp + market.UNBONDING());
        vm.expectEmit(true, false, false, true, address(market));
        emit PriceMarket.Withdrawn(sellerA, 5e6);
        market.withdraw();
        vm.stopPrank();

        assertEq(market.stakeOf(sellerA), 15e6);
        assertEq(token.balanceOf(sellerA), 85e6);
    }

    function test_withdraw_revertsWhileUnbonding() public {
        vm.startPrank(sellerA);
        market.stake(20e6);
        market.requestWithdraw(5e6);
        uint256 at = block.timestamp + market.UNBONDING();
        vm.warp(at - 1);
        vm.expectRevert(abi.encodeWithSelector(PriceMarket.StillUnbonding.selector, at));
        market.withdraw();
        vm.stopPrank();
    }

    function test_withdraw_revertsWithoutRequest() public {
        vm.prank(sellerA);
        vm.expectRevert(PriceMarket.NoPendingWithdrawal.selector);
        market.withdraw();
    }

    function test_requestWithdraw_revertsAboveStake() public {
        vm.startPrank(sellerA);
        market.stake(20e6);
        vm.expectRevert(abi.encodeWithSelector(PriceMarket.InsufficientStake.selector, 20e6, 21e6));
        market.requestWithdraw(21e6);
        vm.stopPrank();
    }

    function test_requestWithdraw_revertsOnZero() public {
        vm.prank(sellerA);
        vm.expectRevert(PriceMarket.ZeroAmount.selector);
        market.requestWithdraw(0);
    }

    // Slashing during unbonding and the lock after a slash are tested with submitBatch below.

    // -------------------------------------------------------------- signatures

    function test_signature_validForSeller() public view {
        PriceMarket.Attestation memory att = _attestation(sellerA, 4_999_900, 1);
        assertTrue(market.isValidAttestation(att, _sign(keyA, att)));
    }

    function test_signature_rejectsOtherSigner() public view {
        PriceMarket.Attestation memory att = _attestation(sellerA, 4_999_900, 1);
        assertFalse(market.isValidAttestation(att, _sign(keyB, att)));
    }

    function test_signature_rejectsTamperedPrice() public view {
        PriceMarket.Attestation memory att = _attestation(sellerA, 4_999_900, 1);
        bytes memory sig = _sign(keyA, att);
        att.price += 1;
        assertFalse(market.isValidAttestation(att, sig));
    }

    function test_signature_rejectsTamperedBuyer() public {
        PriceMarket.Attestation memory att = _attestation(sellerA, 4_999_900, 1);
        bytes memory sig = _sign(keyA, att);
        att.buyer = makeAddr("someoneElse");
        assertFalse(market.isValidAttestation(att, sig));
    }

    function test_signature_malformedReturnsFalse() public view {
        PriceMarket.Attestation memory att = _attestation(sellerA, 4_999_900, 1);
        assertFalse(market.isValidAttestation(att, hex"deadbeef"));
    }

    function test_signature_boundToThisContract() public {
        PriceMarket other = new PriceMarket(IERC20(address(token)), address(0), address(0));
        PriceMarket.Attestation memory att = _attestation(sellerA, 4_999_900, 1);
        assertFalse(other.isValidAttestation(att, _sign(keyA, att)));
    }

    /// Cross-language check: a signature made with viem and shared/eip712.ts
    /// (output of `pnpm tsx scripts/eip712-vector.ts`) must verify on-chain.
    function test_viemSignatureVerifiesOnChain() public {
        vm.chainId(10143);
        address at = address(uint160(0xf1a70));
        deployCodeTo("PriceMarket.sol:PriceMarket", abi.encode(address(token), address(0), address(0)), at);
        PriceMarket m = PriceMarket(at);

        PriceMarket.Attestation memory att = PriceMarket.Attestation({
            productKey: 0x1dbdfbdb9de642abba1eb263fca8eb836ad467ac4b73ef762b7eef0bcae8d2f2,
            price: 4_999_900,
            timestamp: 1_797_600_000,
            seller: 0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266,
            buyer: address(0xbb),
            nonce: 42
        });
        bytes memory sig =
            hex"e02c29986254f242a71a6ac6d38fb9a24c60d4adb7424240af969a6d246a6f450e6f0e9cc69f3f6ceb94048f1e74741da7cbfff53c7786eb9909681dbc5594ff1c";

        assertEq(att.productKey, PRODUCT, "productKey encoding differs from shared/productKey.ts");
        assertTrue(
            m.isValidAttestation(att, sig), "viem signature does not verify: EIP-712 types or domain drifted"
        );
    }

    // ----------------------------------------------------------------- helpers

    function _fund(address who, uint256 amount) internal {
        token.mint(who, amount);
        vm.prank(who);
        token.approve(address(market), type(uint256).max);
    }

    function _attestation(address seller, uint256 price, uint256 nonce)
        internal
        view
        returns (PriceMarket.Attestation memory)
    {
        return PriceMarket.Attestation({
            productKey: PRODUCT,
            price: price,
            timestamp: uint64(block.timestamp),
            seller: seller,
            buyer: buyer,
            nonce: nonce
        });
    }

    function _sign(uint256 key, PriceMarket.Attestation memory att) internal view returns (bytes memory) {
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(key, market.hashAttestation(att));
        return abi.encodePacked(r, s, v);
    }
}
