// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {MockUSDC} from "../src/MockUSDC.sol";
import {PriceMarket} from "../src/PriceMarket.sol";

contract SubmitBatchTest is Test {
    MockUSDC internal token;
    PriceMarket internal market;

    uint256 internal constant SELLERS = 5;
    uint256 internal constant STAKE = 100e6;
    bytes32 internal constant PRODUCT = keccak256("trendyol:p-123456:128gb-siyah");
    bytes32 internal constant OTHER_PRODUCT = keccak256("hepsiburada:HBC0001:");

    address[SELLERS] internal seller;
    uint256[SELLERS] internal key;
    address internal buyer = makeAddr("buyer");
    uint256 internal nextNonce = 1;

    function setUp() public {
        vm.warp(1_800_000_000); // realistic clock so "now - WINDOW" does not underflow
        token = new MockUSDC();
        market = new PriceMarket(IERC20(address(token)), address(0), address(0));
        for (uint256 i = 0; i < SELLERS; i++) {
            (seller[i], key[i]) = makeAddrAndKey(string.concat("seller", vm.toString(i)));
            token.mint(seller[i], STAKE);
            vm.startPrank(seller[i]);
            token.approve(address(market), STAKE);
            market.stake(STAKE);
            vm.stopPrank();
        }
    }

    // ------------------------------------------------------- required by the spec

    function test_honestBatch_noSlash() public {
        (PriceMarket.Attestation[] memory atts, bytes[] memory sigs) = _batch3(100_000, 100_500, 99_800);

        vm.expectEmit(true, false, false, true, address(market));
        emit PriceMarket.BatchVerified(PRODUCT, 100_000, 3);
        vm.prank(buyer);
        (uint256 median, uint256 compensation) = market.submitBatch(atts, sigs);

        assertEq(median, 100_000);
        assertEq(compensation, 0);
        assertEq(token.balanceOf(buyer), 0);
        for (uint256 i = 0; i < 3; i++) {
            assertEq(market.stakeOf(seller[i]), STAKE);
            (,, uint32 verified, uint32 slashed,,,,) = market.sellers(seller[i]);
            assertEq(verified, 1);
            assertEq(slashed, 0);
        }
    }

    function test_liarSlashed_buyerGetsExactlyTheSlashedAmount() public {
        // Seller 2 inflates by 20%: deviation 2000 bps > 200.
        (PriceMarket.Attestation[] memory atts, bytes[] memory sigs) = _batch3(100_000, 100_000, 120_000);
        uint256 expected = STAKE * market.SLASH_BPS() / 10_000;

        vm.expectEmit(true, true, false, true, address(market));
        emit PriceMarket.Slashed(seller[2], buyer, expected, 2000);
        vm.prank(buyer);
        (uint256 median, uint256 compensation) = market.submitBatch(atts, sigs);

        assertEq(median, 100_000);
        assertEq(compensation, expected);
        assertEq(token.balanceOf(buyer), expected);
        assertEq(market.stakeOf(seller[2]), STAKE - expected);
        assertEq(market.stakeOf(seller[0]), STAKE);
        assertEq(market.stakeOf(seller[1]), STAKE);
        (uint256 s, uint64 lastSlashedAt,, uint32 slashedCount,,,,) = market.sellers(seller[2]);
        assertEq(s, STAKE - expected);
        assertEq(lastSlashedAt, block.timestamp);
        assertEq(slashedCount, 1);
    }

    function test_badSignature_reverts() public {
        (PriceMarket.Attestation[] memory atts, bytes[] memory sigs) = _batch3(100_000, 100_000, 100_000);
        sigs[1] = _sign(key[0], atts[1]); // signed by the wrong seller
        vm.prank(buyer);
        vm.expectRevert(abi.encodeWithSelector(PriceMarket.BadSignature.selector, 1));
        market.submitBatch(atts, sigs);
    }

    function test_replayedNonce_reverts() public {
        (PriceMarket.Attestation[] memory atts, bytes[] memory sigs) = _batch3(100_000, 100_000, 100_000);
        vm.startPrank(buyer);
        market.submitBatch(atts, sigs);
        vm.expectRevert(abi.encodeWithSelector(PriceMarket.NonceUsed.selector, 0));
        market.submitBatch(atts, sigs);
        vm.stopPrank();
    }

    function test_wrongBuyer_reverts() public {
        (PriceMarket.Attestation[] memory atts, bytes[] memory sigs) = _batch3(100_000, 100_000, 100_000);
        vm.prank(makeAddr("thief"));
        vm.expectRevert(abi.encodeWithSelector(PriceMarket.WrongBuyer.selector, 0));
        market.submitBatch(atts, sigs);
    }

    function test_mixedProductKey_reverts() public {
        PriceMarket.Attestation[] memory atts = new PriceMarket.Attestation[](3);
        bytes[] memory sigs = new bytes[](3);
        for (uint256 i = 0; i < 3; i++) {
            atts[i] = _att(i, 100_000);
        }
        atts[1].productKey = OTHER_PRODUCT;
        for (uint256 i = 0; i < 3; i++) {
            sigs[i] = _sign(key[i], atts[i]);
        }
        vm.prank(buyer);
        vm.expectRevert(abi.encodeWithSelector(PriceMarket.MixedProduct.selector, 1));
        market.submitBatch(atts, sigs);
    }

    function test_unstakedSeller_reverts() public {
        (address outsider, uint256 outsiderKey) = makeAddrAndKey("outsider");
        (PriceMarket.Attestation[] memory atts, bytes[] memory sigs) = _batch3(100_000, 100_000, 100_000);
        atts[2].seller = outsider;
        sigs[2] = _sign(outsiderKey, atts[2]);
        vm.prank(buyer);
        vm.expectRevert(abi.encodeWithSelector(PriceMarket.SellerNotStaked.selector, 2));
        market.submitBatch(atts, sigs);
    }

    function test_staleTimestamp_reverts() public {
        (PriceMarket.Attestation[] memory atts, bytes[] memory sigs) = _batch3(100_000, 100_000, 100_000);
        vm.warp(block.timestamp + market.WINDOW() + 1);
        vm.prank(buyer);
        vm.expectRevert(abi.encodeWithSelector(PriceMarket.StaleAttestation.selector, 0));
        market.submitBatch(atts, sigs);
    }

    // ------------------------------------------------------------------- extras

    function test_exactlyWindowOld_isAccepted() public {
        (PriceMarket.Attestation[] memory atts, bytes[] memory sigs) = _batch3(100_000, 100_000, 100_000);
        vm.warp(block.timestamp + market.WINDOW());
        vm.prank(buyer);
        market.submitBatch(atts, sigs);
    }

    function test_futureTimestamp_reverts() public {
        PriceMarket.Attestation[] memory atts = new PriceMarket.Attestation[](3);
        bytes[] memory sigs = new bytes[](3);
        for (uint256 i = 0; i < 3; i++) {
            atts[i] = _att(i, 100_000);
        }
        atts[0].timestamp = uint64(block.timestamp + 1);
        for (uint256 i = 0; i < 3; i++) {
            sigs[i] = _sign(key[i], atts[i]);
        }
        vm.prank(buyer);
        vm.expectRevert(abi.encodeWithSelector(PriceMarket.FutureTimestamp.selector, 0));
        market.submitBatch(atts, sigs);
    }

    function test_tooFewAndTooManySources_revert() public {
        uint256[] memory two = new uint256[](2);
        two[0] = 100_000;
        two[1] = 100_000;
        (PriceMarket.Attestation[] memory a2, bytes[] memory s2) = _batch(two);
        vm.prank(buyer);
        vm.expectRevert(abi.encodeWithSelector(PriceMarket.BadSourceCount.selector, 2));
        market.submitBatch(a2, s2);

        PriceMarket.Attestation[] memory a6 = new PriceMarket.Attestation[](6);
        bytes[] memory s6 = new bytes[](6);
        vm.prank(buyer);
        vm.expectRevert(abi.encodeWithSelector(PriceMarket.BadSourceCount.selector, 6));
        market.submitBatch(a6, s6);
    }

    function test_lengthMismatch_reverts() public {
        (PriceMarket.Attestation[] memory atts,) = _batch3(100_000, 100_000, 100_000);
        vm.prank(buyer);
        vm.expectRevert(abi.encodeWithSelector(PriceMarket.LengthMismatch.selector, 3, 2));
        market.submitBatch(atts, new bytes[](2));
    }

    function test_duplicateSeller_reverts() public {
        PriceMarket.Attestation[] memory atts = new PriceMarket.Attestation[](3);
        bytes[] memory sigs = new bytes[](3);
        atts[0] = _att(0, 100_000);
        atts[1] = _att(1, 100_000);
        atts[2] = _att(0, 100_000); // seller 0 again, fresh nonce
        for (uint256 i = 0; i < 3; i++) {
            sigs[i] = _sign(key[i == 2 ? 0 : i], atts[i]);
        }
        vm.prank(buyer);
        vm.expectRevert(abi.encodeWithSelector(PriceMarket.DuplicateSeller.selector, 2));
        market.submitBatch(atts, sigs);
    }

    function test_thresholdIsExclusive() public {
        // 102_000 is exactly 200 bps away: not slashed. 102_010 is 201 bps: slashed.
        (PriceMarket.Attestation[] memory atts, bytes[] memory sigs) = _batch3(100_000, 100_000, 102_000);
        vm.prank(buyer);
        (, uint256 compensation) = market.submitBatch(atts, sigs);
        assertEq(compensation, 0);

        (atts, sigs) = _batch3(100_000, 100_000, 102_010);
        vm.prank(buyer);
        (, compensation) = market.submitBatch(atts, sigs);
        assertEq(compensation, STAKE * market.SLASH_BPS() / 10_000);
    }

    function test_evenCount_usesLowerMiddle() public {
        uint256[] memory prices = new uint256[](4);
        prices[0] = 101_000;
        prices[1] = 150_000;
        prices[2] = 99_000;
        prices[3] = 100_000;
        (PriceMarket.Attestation[] memory atts, bytes[] memory sigs) = _batch(prices);
        vm.prank(buyer);
        (uint256 median, uint256 compensation) = market.submitBatch(atts, sigs);
        assertEq(median, 100_000); // sorted: 99k, 100k, 101k, 150k
        assertEq(compensation, STAKE * market.SLASH_BPS() / 10_000); // only the 150k seller
        assertEq(market.stakeOf(seller[1]), STAKE - compensation);
    }

    function test_fiveSources_twoLiarsSlashed() public {
        uint256[] memory prices = new uint256[](5);
        prices[0] = 100_000;
        prices[1] = 80_000; // too low
        prices[2] = 100_500;
        prices[3] = 125_000; // too high
        prices[4] = 99_900;
        (PriceMarket.Attestation[] memory atts, bytes[] memory sigs) = _batch(prices);
        uint256 each = STAKE * market.SLASH_BPS() / 10_000;
        vm.prank(buyer);
        (uint256 median, uint256 compensation) = market.submitBatch(atts, sigs);
        assertEq(median, 100_000);
        assertEq(compensation, 2 * each);
        assertEq(token.balanceOf(buyer), 2 * each);
        assertEq(market.stakeOf(seller[1]), STAKE - each);
        assertEq(market.stakeOf(seller[3]), STAKE - each);
    }

    function test_slashDuringUnbonding_andLockAfterSlash() public {
        // The liar asks to withdraw everything, then gets slashed before the delay ends.
        vm.prank(seller[2]);
        market.requestWithdraw(STAKE);

        (PriceMarket.Attestation[] memory atts, bytes[] memory sigs) = _batch3(100_000, 100_000, 130_000);
        vm.prank(buyer);
        (, uint256 compensation) = market.submitBatch(atts, sigs);
        uint256 slashedAt = block.timestamp;
        assertEq(compensation, STAKE * market.SLASH_BPS() / 10_000);
        // Read constants before vm.prank: a prank applies to the very next call, even a view call.
        uint256 lockEnd = slashedAt + market.WITHDRAW_LOCK();
        uint256 unbondingEnd = slashedAt + market.UNBONDING();

        // Unbonding is over, but the post-slash lock still applies.
        vm.warp(unbondingEnd);
        vm.prank(seller[2]);
        vm.expectRevert(abi.encodeWithSelector(PriceMarket.StakeLocked.selector, lockEnd));
        market.withdraw();

        // After the lock, only what is left is paid out.
        vm.warp(lockEnd + 1);
        vm.prank(seller[2]);
        market.withdraw();
        assertEq(token.balanceOf(seller[2]), STAKE - compensation);
        assertEq(market.stakeOf(seller[2]), 0);
    }

    // ----------------------------------------------------------------- helpers

    function _att(uint256 i, uint256 price) internal returns (PriceMarket.Attestation memory) {
        return PriceMarket.Attestation({
            productKey: PRODUCT,
            price: price,
            timestamp: uint64(block.timestamp),
            seller: seller[i],
            buyer: buyer,
            nonce: nextNonce++
        });
    }

    function _sign(uint256 k, PriceMarket.Attestation memory a) internal view returns (bytes memory) {
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(k, market.hashAttestation(a));
        return abi.encodePacked(r, s, v);
    }

    /// Batch where seller i quotes prices[i].
    function _batch(uint256[] memory prices)
        internal
        returns (PriceMarket.Attestation[] memory atts, bytes[] memory sigs)
    {
        atts = new PriceMarket.Attestation[](prices.length);
        sigs = new bytes[](prices.length);
        for (uint256 i = 0; i < prices.length; i++) {
            atts[i] = _att(i, prices[i]);
            sigs[i] = _sign(key[i], atts[i]);
        }
    }

    function _batch3(uint256 p0, uint256 p1, uint256 p2)
        internal
        returns (PriceMarket.Attestation[] memory, bytes[] memory)
    {
        uint256[] memory prices = new uint256[](3);
        prices[0] = p0;
        prices[1] = p1;
        prices[2] = p2;
        return _batch(prices);
    }
}
