// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @notice The parts of ERC-8004 ("Trustless Agents", Draft) that PriceMarket uses.
/// @dev Signatures from github.com/erc-8004/erc-8004-contracts (ERC8004SPEC.md). Checked on Monad testnet:
///      the deployed implementations behind IdentityRegistry 0x8004A818BFB912233c491871b3d84c89A494BD9e and
///      ReputationRegistry 0x8004B663056A597Dffe9eCcC1965A193B7388713 contain these selectors, and
///      giveFeedback reverts with "Self-feedback not allowed" when the agent's owner calls it.
interface IERC8004Identity {
    /// @dev Agents are ERC-721 tokens; agentId is the tokenId.
    function ownerOf(uint256 agentId) external view returns (address);
}

interface IERC8004Reputation {
    /// @param value Signed fixed-point score: value * 10^-valueDecimals.
    /// @param valueDecimals 0..18.
    function giveFeedback(
        uint256 agentId,
        int128 value,
        uint8 valueDecimals,
        string calldata tag1,
        string calldata tag2,
        string calldata endpoint,
        string calldata feedbackURI,
        bytes32 feedbackHash
    ) external;
}
