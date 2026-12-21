// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {EIP712} from "@openzeppelin/contracts/utils/cryptography/EIP712.sol";
import {ECDSA} from "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";
import {IERC8004Identity, IERC8004Reputation} from "./interfaces/IERC8004.sol";

/// @title PriceMarket (FiyatMühür)
/// @notice Seller agents lock collateral and sign prices. Buyers submit signed prices from several sellers;
///         sellers that deviate from the median lose part of their stake to the buyer.
/// @dev No owner, no admin, no upgrades, no pause: every parameter is a constant.
///      State is kept per seller (one struct each) so that unrelated queries do not touch the same storage
///      slots, which matters for Monad's parallel execution and page-based storage pricing.
///      Optional ERC-8004 link: sellers can link their ERC-8004 agent, and submitBatchWithFeedback records
///      each verified or slashed answer in the ERC-8004 Reputation Registry (registries fixed at deploy).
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
        uint256 stake; // includes any pending withdrawal: it stays slashable until withdrawn
        uint64 lastSlashedAt;
        uint32 verifiedCount;
        uint32 slashedCount;
        uint64 withdrawableAt; // 0 = no pending withdrawal
        bool hasAgent; // ERC-8004 agentId 0 exists, so a flag marks "linked"
        uint256 pendingWithdrawal;
        uint256 agentId; // ERC-8004 agent of this seller, if hasAgent
    }

    // --- Parameters (must match shared/constants.ts) ---
    uint256 public constant MIN_SOURCES = 3;
    uint256 public constant MAX_SOURCES = 5;
    uint256 public constant WINDOW = 300; // seconds
    uint256 public constant THRESHOLD_BPS = 200; // 2%
    uint256 public constant SLASH_BPS = 1000; // 10% of stake
    uint256 public constant MIN_STAKE = 10e6; // 10 tokens with 6 decimals
    uint256 public constant WITHDRAW_LOCK = 1 hours; // after the last slash
    /// @dev Longer than WINDOW, so every attestation a seller signed before requesting a withdrawal
    ///      expires while the stake is still slashable.
    uint256 public constant UNBONDING = 10 minutes;
    /// @dev Gas cap per ERC-8004 feedback call (~279k measured on Monad testnet incl. the 21k base cost),
    ///      so a misbehaving registry cannot consume the whole transaction.
    uint256 public constant FEEDBACK_GAS = 400_000;
    /// @dev Feedback score: price accuracy in percent with 2 decimals (10000 = 100.00%).
    uint8 public constant FEEDBACK_DECIMALS = 2;

    /// @dev Must equal ATTESTATION_TYPE in shared/eip712.ts.
    bytes32 public constant ATTESTATION_TYPEHASH = keccak256(
        "Attestation(bytes32 productKey,uint256 price,uint64 timestamp,address seller,address buyer,uint256 nonce)"
    );

    IERC20 public immutable stakeToken;
    /// @notice ERC-8004 registries; both address(0) when the feature is off (local chains, tests).
    IERC8004Identity public immutable identityRegistry;
    IERC8004Reputation public immutable reputationRegistry;

    mapping(address seller => SellerInfo) public sellers;
    mapping(address seller => mapping(uint256 nonce => bool)) public usedNonce;

    event Staked(address indexed seller, uint256 amount);
    event WithdrawRequested(address indexed seller, uint256 amount, uint256 withdrawableAt);
    event Withdrawn(address indexed seller, uint256 amount);
    event BatchVerified(bytes32 indexed productKey, uint256 median, uint256 count);
    event Slashed(address indexed seller, address indexed buyer, uint256 amount, uint256 deviationBps);
    event AgentLinked(address indexed seller, uint256 indexed agentId);
    /// @notice The registry rejected or failed a feedback; the batch result stands regardless.
    event FeedbackFailed(address indexed seller, uint256 indexed agentId);

    error ZeroAmount();
    error InsufficientStake(uint256 available, uint256 requested);
    error StakeLocked(uint256 unlocksAt);
    error NoPendingWithdrawal();
    error StillUnbonding(uint256 withdrawableAt);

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
    error ZeroMedian();

    // ERC-8004 errors
    error RegistriesMismatch();
    error ERC8004Disabled();
    error NotAgentOwner(uint256 agentId, address owner);
    error InsufficientGasForFeedback();

    /// @param identity ERC-8004 IdentityRegistry, or address(0) to disable the ERC-8004 link.
    /// @param reputation ERC-8004 ReputationRegistry, or address(0) (both set or both zero).
    constructor(IERC20 token, address identity, address reputation) EIP712("FiyatMuhur", "1") {
        if ((identity == address(0)) != (reputation == address(0))) revert RegistriesMismatch();
        stakeToken = token;
        identityRegistry = IERC8004Identity(identity);
        reputationRegistry = IERC8004Reputation(reputation);
    }

    /// @notice Link the caller (a seller) to its ERC-8004 agent. The caller must own the agent token.
    ///         Linking again replaces the previous agent.
    function linkAgent(uint256 agentId) external {
        if (address(identityRegistry) == address(0)) revert ERC8004Disabled();
        address owner = identityRegistry.ownerOf(agentId);
        if (owner != msg.sender) revert NotAgentOwner(agentId, owner);
        SellerInfo storage s = sellers[msg.sender];
        s.agentId = agentId;
        s.hasAgent = true;
        emit AgentLinked(msg.sender, agentId);
    }

    /// @notice Lock `amount` of the stake token as collateral. Requires prior approval.
    function stake(uint256 amount) external {
        if (amount == 0) revert ZeroAmount();
        sellers[msg.sender].stake += amount;
        emit Staked(msg.sender, amount);
        stakeToken.safeTransferFrom(msg.sender, address(this), amount);
    }

    /// @notice Start withdrawing `amount`. It can be taken out with withdraw() after UNBONDING; until then
    ///         it stays in `stake` and can still be slashed. A new request replaces the previous one.
    function requestWithdraw(uint256 amount) external {
        if (amount == 0) revert ZeroAmount();
        SellerInfo storage s = sellers[msg.sender];
        if (amount > s.stake) revert InsufficientStake(s.stake, amount);
        uint256 at = block.timestamp + UNBONDING;
        s.pendingWithdrawal = amount;
        s.withdrawableAt = uint64(at);
        emit WithdrawRequested(msg.sender, amount, at);
    }

    /// @notice Complete a requested withdrawal once UNBONDING has passed. Not allowed within WITHDRAW_LOCK of
    ///         the seller's last slash. Pays out the requested amount, or what is left if it was slashed since.
    function withdraw() external {
        SellerInfo storage s = sellers[msg.sender];
        if (s.withdrawableAt == 0) revert NoPendingWithdrawal();
        if (block.timestamp < s.withdrawableAt) revert StillUnbonding(s.withdrawableAt);
        if (s.lastSlashedAt != 0 && block.timestamp <= uint256(s.lastSlashedAt) + WITHDRAW_LOCK) {
            revert StakeLocked(uint256(s.lastSlashedAt) + WITHDRAW_LOCK);
        }
        uint256 amount = s.pendingWithdrawal < s.stake ? s.pendingWithdrawal : s.stake;
        s.stake -= amount;
        s.pendingWithdrawal = 0;
        s.withdrawableAt = 0;
        emit Withdrawn(msg.sender, amount);
        stakeToken.safeTransfer(msg.sender, amount);
    }

    /// @notice Submit signed prices for one product from MIN_SOURCES..MAX_SOURCES distinct staked sellers.
    ///         The contract computes the median; every seller more than THRESHOLD_BPS away from it loses
    ///         SLASH_BPS of its stake, paid to the buyer (msg.sender) as compensation.
    /// @dev Every attestation must name msg.sender as buyer, be at most WINDOW seconds old, carry a valid
    ///      signature by its seller and an unused nonce. Effects happen before the single token transfer.
    /// @return median The median price (lower middle for an even count).
    /// @return compensation Total amount slashed and paid to the buyer.
    function submitBatch(Attestation[] calldata atts, bytes[] calldata sigs)
        external
        returns (uint256 median, uint256 compensation)
    {
        (median, compensation,) = _submit(atts, sigs);
    }

    /// @notice submitBatch, then one ERC-8004 feedback per linked seller: tag1 "price-accuracy", tag2
    ///         "verified" or "slashed", value = 100% minus the deviation from the median (2 decimals).
    ///         Opt-in because each feedback costs ~279k gas on Monad testnet.
    /// @dev Feedback comes after every state change and the payout. A failing registry call only emits
    ///      FeedbackFailed; it can never undo a verification or a slash.
    function submitBatchWithFeedback(Attestation[] calldata atts, bytes[] calldata sigs)
        external
        returns (uint256 median, uint256 compensation)
    {
        if (address(reputationRegistry) == address(0)) revert ERC8004Disabled();
        uint256[] memory deviations;
        (median, compensation, deviations) = _submit(atts, sigs);
        for (uint256 i = 0; i < atts.length; i++) {
            SellerInfo storage s = sellers[atts[i].seller];
            if (!s.hasAgent) continue;
            _feedback(atts[i].seller, s.agentId, deviations[i]);
        }
    }

    function _feedback(address seller, uint256 agentId, uint256 deviationBps) internal {
        // Revert rather than run the capped call short of gas: otherwise eth_estimateGas could settle on a
        // limit where the feedback silently fails inside try/catch.
        if (gasleft() < FEEDBACK_GAS * 64 / 63 + 20_000) revert InsufficientGasForFeedback();
        uint256 accuracy = deviationBps >= 10_000 ? 0 : 10_000 - deviationBps;
        string memory outcome = deviationBps > THRESHOLD_BPS ? "slashed" : "verified";
        try reputationRegistry.giveFeedback{gas: FEEDBACK_GAS}(
            agentId,
            int128(int256(accuracy)),
            FEEDBACK_DECIMALS,
            "price-accuracy",
            outcome,
            "",
            "",
            bytes32(0)
        ) {}
        catch {
            emit FeedbackFailed(seller, agentId);
        }
    }

    function _submit(Attestation[] calldata atts, bytes[] calldata sigs)
        internal
        returns (uint256 median, uint256 compensation, uint256[] memory deviations)
    {
        _validateBatch(atts, sigs);

        uint256 n = atts.length;
        median = _median(atts);
        if (median == 0) revert ZeroMedian();
        deviations = new uint256[](n);

        for (uint256 i = 0; i < n; i++) {
            uint256 price = atts[i].price;
            uint256 diff = price > median ? price - median : median - price;
            uint256 deviationBps = diff * 10_000 / median;
            deviations[i] = deviationBps;
            SellerInfo storage s = sellers[atts[i].seller];
            if (deviationBps > THRESHOLD_BPS) {
                uint256 amount = s.stake * SLASH_BPS / 10_000;
                s.stake -= amount;
                s.lastSlashedAt = uint64(block.timestamp);
                s.slashedCount += 1;
                compensation += amount;
                emit Slashed(atts[i].seller, msg.sender, amount, deviationBps);
            } else {
                s.verifiedCount += 1;
            }
        }

        emit BatchVerified(atts[0].productKey, median, n);
        if (compensation > 0) stakeToken.safeTransfer(msg.sender, compensation);
    }

    /// @dev Insertion sort of at most MAX_SOURCES prices in memory; returns the (lower) middle value.
    function _median(Attestation[] calldata atts) internal pure returns (uint256) {
        uint256 n = atts.length;
        uint256[] memory p = new uint256[](n);
        for (uint256 i = 0; i < n; i++) {
            uint256 v = atts[i].price;
            uint256 j = i;
            while (j > 0 && p[j - 1] > v) {
                p[j] = p[j - 1];
                j--;
            }
            p[j] = v;
        }
        return p[(n - 1) / 2];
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
