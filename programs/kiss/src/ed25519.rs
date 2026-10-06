//! Parsing of the Ed25519-program instruction that carries a quote (PROTOCOL.md §6.3).
//!
//! The precompile verifies whatever its offsets point at, including bytes in *other*
//! instructions. Requiring all three instruction indices to be `0xFFFF` ("this instruction") and
//! reading the key and message from this instruction's own data makes the bytes Kiss reads the
//! bytes the precompile verified.

use anchor_lang::prelude::*;

use crate::errors::KissError;

/// The instruction index that means "this instruction".
pub const THIS_INSTRUCTION: u16 = u16::MAX;
const HEADER_LEN: usize = 16;
const PUBKEY_LEN: usize = 32;
const SIGNATURE_LEN: usize = 64;

/// The signer and message of an Ed25519 instruction holding exactly one signature.
#[derive(Debug, PartialEq, Eq)]
pub struct Signed<'a> {
    pub pubkey: Pubkey,
    pub message: &'a [u8],
}

/// Parses Ed25519-program instruction data. Any structural problem is
/// `InvalidEd25519Instruction`; the message length is checked later, by the quote decoder.
pub fn parse(data: &[u8]) -> Result<Signed<'_>> {
    // web3.js builds exactly 16 + 32 + 64 + 229 = 341 bytes. Trailing bytes would be
    // unverified malleability: the precompile only checks what the offsets point at.
    require!(data.len() == 341, KissError::InvalidEd25519Instruction);
    let header: &[u8; HEADER_LEN] = data
        .get(..HEADER_LEN)
        .and_then(|h| h.try_into().ok())
        .ok_or(KissError::InvalidEd25519Instruction)?;
    let field = |at: usize| u16::from_le_bytes([header[at], header[at + 1]]);

    // Exactly one signature, and a zero padding byte.
    require!(
        header[0] == 1 && header[1] == 0,
        KissError::InvalidEd25519Instruction
    );
    let (signature_offset, signature_ix) = (field(2), field(4));
    let (pubkey_offset, pubkey_ix) = (field(6), field(8));
    let (message_offset, message_size, message_ix) = (field(10), field(12), field(14));
    require!(
        signature_ix == THIS_INSTRUCTION
            && pubkey_ix == THIS_INSTRUCTION
            && message_ix == THIS_INSTRUCTION,
        KissError::InvalidEd25519Instruction
    );

    within(data, signature_offset, SIGNATURE_LEN)?;
    let pubkey: [u8; PUBKEY_LEN] = within(data, pubkey_offset, PUBKEY_LEN)?
        .try_into()
        .map_err(|_| KissError::InvalidEd25519Instruction)?;
    let message = within(data, message_offset, usize::from(message_size))?;
    Ok(Signed {
        pubkey: Pubkey::new_from_array(pubkey),
        message,
    })
}

/// `data[offset..offset + len]`, or `InvalidEd25519Instruction` if it runs past the end.
fn within(data: &[u8], offset: u16, len: usize) -> Result<&[u8]> {
    let start = usize::from(offset);
    let end = start
        .checked_add(len)
        .ok_or(KissError::InvalidEd25519Instruction)?;
    Ok(data
        .get(start..end)
        .ok_or(KissError::InvalidEd25519Instruction)?)
}

#[cfg(test)]
mod tests {
    use super::*;

    // PROTOCOL.md §6.4: the golden Ed25519 instruction, as web3.js builds it.
    const HEADER: &str = "01003000ffff1000ffff7000e500ffff";
    const MAKER: &str = "8a88e3dd7409f195fd52db2d3cba5d72ca6709bf1d94121bf3748801b40f6f5c";
    const SIGNATURE: &str = "80ae2ff3fc6d4e309af711f25ad1970031355db8b1d394268bb2348cfad6ad379b2b11e0f3cb62093e760e08269135dd02ca5d1c19c8d5715cfe9a779c484106";
    const MESSAGE: &str = "4b4953535f51554f54455f303030303111111111111111111111111111111111111111111111111111111111111111113b442cb3912157f13a933d0134282d032b5ffecd01a2dbf1b7790608df002ea78a88e3dd7409f195fd52db2d3cba5d72ca6709bf1d94121bf3748801b40f6f5c8139770ea87d175f56a35466c34c7ecccb8d8a91b4ee37a25df60f5b8fc9b394ef0d8b6fda2ceba41da15d4095d1da392a0d2f8ed0c6c7bc0f4cfac8c280b56d000004f54304000000f8ffffff802ec86a0000000000e1f50500000000fef70700000000000addc66a000000002a00000000000000";

    fn hex(s: &str) -> Vec<u8> {
        (0..s.len())
            .step_by(2)
            .map(|i| u8::from_str_radix(&s[i..i + 2], 16).unwrap())
            .collect()
    }

    fn golden() -> Vec<u8> {
        [HEADER, MAKER, SIGNATURE, MESSAGE]
            .iter()
            .flat_map(|s| hex(s))
            .collect()
    }

    fn set_u16(data: &mut [u8], at: usize, value: u16) {
        data[at..at + 2].copy_from_slice(&value.to_le_bytes());
    }

    fn rejects(data: &[u8]) {
        assert_eq!(
            parse(data).unwrap_err(),
            KissError::InvalidEd25519Instruction.into()
        );
    }

    #[test]
    fn golden_instruction_parses_to_the_maker_and_message() {
        let data = golden();
        assert_eq!(data.len(), 341);
        let signed = parse(&data).unwrap();
        assert_eq!(signed.pubkey.to_bytes().to_vec(), hex(MAKER));
        assert_eq!(signed.message, hex(MESSAGE).as_slice());
    }

    #[test]
    fn short_header_is_rejected() {
        rejects(&[]);
        rejects(&golden()[..15]);
    }

    #[test]
    fn signature_count_other_than_one_is_rejected() {
        for count in [0u8, 2, 255] {
            let mut data = golden();
            data[0] = count;
            rejects(&data);
        }
    }

    #[test]
    fn nonzero_padding_is_rejected() {
        let mut data = golden();
        data[1] = 1;
        rejects(&data);
    }

    #[test]
    fn every_instruction_index_must_be_this_instruction() {
        for at in [4, 8, 14] {
            for index in [0u16, 1, 2, 0xFFFE] {
                let mut data = golden();
                set_u16(&mut data, at, index);
                rejects(&data);
            }
        }
    }

    #[test]
    fn offsets_running_past_the_data_are_rejected() {
        let len = golden().len() as u16;
        // (field offset, value): each region ends one byte past the data.
        for (at, value) in [
            (2, len - 63),
            (6, len - 31),
            (10, len - 228),
            (2, u16::MAX),
            (6, u16::MAX),
            (10, u16::MAX),
        ] {
            let mut data = golden();
            set_u16(&mut data, at, value);
            rejects(&data);
        }
        let mut data = golden();
        set_u16(&mut data, 12, 230); // message size one past the end
        rejects(&data);
    }

    #[test]
    fn trailing_bytes_are_rejected() {
        let mut data = golden();
        data.push(0);
        rejects(&data);
        let mut data = golden();
        data.extend_from_slice(&[0u8; 32]);
        rejects(&data);
    }

    #[test]
    fn regions_ending_exactly_at_the_end_are_accepted() {
        let data = golden();
        let len = data.len() as u16;
        let mut moved = data.clone();
        set_u16(&mut moved, 10, len - 229);
        assert_eq!(parse(&moved).unwrap().message, &data[112..]);
        let mut short = data.clone();
        set_u16(&mut short, 12, 228);
        assert_eq!(parse(&short).unwrap().message.len(), 228);
    }
}
