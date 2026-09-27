use anchor_lang::prelude::*;

use crate::{constants::QUOTE_LEN, errors::KissError, state::Direction};

/// The 229-byte signed quote (PROTOCOL.md §6.1): Borsh, little-endian, no padding. The signed bytes
/// are the only source of a cover's terms.
#[derive(AnchorSerialize, AnchorDeserialize, Clone, PartialEq, Eq, Debug)]
pub struct Quote {
    pub domain: [u8; 16],
    pub program_id: Pubkey,
    pub usdc_mint: Pubkey,
    pub maker: Pubkey,
    pub buyer: Pubkey,
    pub feed_id: [u8; 32],
    pub direction: Direction,
    pub barrier: i64,
    pub expo: i32,
    pub window_end: i64,
    pub payout: u64,
    pub premium: u64,
    pub valid_until: i64,
    pub nonce: u64,
}

impl Quote {
    /// Decodes exactly `QUOTE_LEN` bytes; anything else, or a direction byte other than 0 or 1,
    /// is `QuoteMalformed`.
    pub fn decode(message: &[u8]) -> Result<Self> {
        require!(message.len() == QUOTE_LEN, KissError::QuoteMalformed);
        Quote::try_from_slice(message).map_err(|_| error!(KissError::QuoteMalformed))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::constants::QUOTE_DOMAIN;
    use std::str::FromStr;

    /// PROTOCOL.md §6.4.
    pub const GOLDEN_MESSAGE: &str = "4b4953535f51554f54455f303030303111111111111111111111111111111111111111111111111111111111111111113b442cb3912157f13a933d0134282d032b5ffecd01a2dbf1b7790608df002ea78a88e3dd7409f195fd52db2d3cba5d72ca6709bf1d94121bf3748801b40f6f5c8139770ea87d175f56a35466c34c7ecccb8d8a91b4ee37a25df60f5b8fc9b394ef0d8b6fda2ceba41da15d4095d1da392a0d2f8ed0c6c7bc0f4cfac8c280b56d000004f54304000000f8ffffff802ec86a0000000000e1f50500000000fef70700000000000addc66a000000002a00000000000000";

    fn hex(s: &str) -> Vec<u8> {
        (0..s.len())
            .step_by(2)
            .map(|i| u8::from_str_radix(&s[i..i + 2], 16).unwrap())
            .collect()
    }

    fn golden() -> Quote {
        Quote {
            domain: QUOTE_DOMAIN,
            program_id: Pubkey::new_from_array([0x11; 32]),
            usdc_mint: Pubkey::from_str("4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU").unwrap(),
            maker: Pubkey::from_str("AKnL4NNf3DGWZJS6cPknBuEGnVsV4A4m5tgebLHaRSZ9").unwrap(),
            buyer: Pubkey::from_str("9hSR6S7WPtxmTojgo6GG3k4yDPecgJY292j7xrsUGWBu").unwrap(),
            feed_id: hex("ef0d8b6fda2ceba41da15d4095d1da392a0d2f8ed0c6c7bc0f4cfac8c280b56d")
                .try_into()
                .unwrap(),
            direction: Direction::Down,
            barrier: 18_320_000_000,
            expo: -8,
            window_end: 1_791_504_000,
            payout: 100_000_000,
            premium: 522_238,
            valid_until: 1_791_417_610,
            nonce: 42,
        }
    }

    #[test]
    fn golden_message_decodes_to_the_spec_fields() {
        assert_eq!(Quote::decode(&hex(GOLDEN_MESSAGE)).unwrap(), golden());
    }

    #[test]
    fn golden_fields_encode_to_the_golden_bytes() {
        let bytes = borsh::to_vec(&golden()).unwrap();
        assert_eq!(bytes.len(), QUOTE_LEN);
        assert_eq!(bytes, hex(GOLDEN_MESSAGE));
    }

    #[test]
    fn wrong_lengths_are_malformed() {
        let mut bytes = hex(GOLDEN_MESSAGE);
        bytes.push(0);
        assert_eq!(
            Quote::decode(&bytes).unwrap_err(),
            KissError::QuoteMalformed.into()
        );
        bytes.truncate(QUOTE_LEN - 1);
        assert_eq!(
            Quote::decode(&bytes).unwrap_err(),
            KissError::QuoteMalformed.into()
        );
    }

    #[test]
    fn direction_byte_two_is_malformed() {
        let mut bytes = hex(GOLDEN_MESSAGE);
        bytes[176] = 2;
        assert_eq!(
            Quote::decode(&bytes).unwrap_err(),
            KissError::QuoteMalformed.into()
        );
        bytes[176] = 1;
        assert_eq!(Quote::decode(&bytes).unwrap().direction, Direction::Up);
    }
}
