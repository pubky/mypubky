import { base58check, bech32, bech32m } from "@scure/base";
import { sha256 } from "@noble/hashes/sha2.js";
import { PAYKIT_BITCOIN_METHOD_IDS } from "./config.js";

const base58 = base58check(sha256);

// Check the checksum, network, witness version and payload length before publishing a payment target.
export function getBitcoinMethodId(address = "") {
  if (typeof address !== "string" || !address || address.length > 90) return "";
  try {
    if (/^(bc1|tb1|bcrt1)/i.test(address)) {
      let decoded;
      let version;
      try {
        decoded = bech32.decode(address);
        version = decoded.words[0];
        if (version !== 0) return "";
      } catch {
        decoded = bech32m.decode(address);
        version = decoded.words[0];
        if (version !== 1) return "";
      }
      const program = bech32.fromWords(decoded.words.slice(1));
      // These are the address types currently represented by this app's Paykit method IDs.
      if (program.length !== (version === 0 ? 20 : 32)) return "";
      const network = { bc: "bitcoin", tb: "testnet", bcrt: "regtest" }[decoded.prefix];
      return PAYKIT_BITCOIN_METHOD_IDS[`${network}${version === 0 ? "P2wpkh" : "P2tr"}`] || "";
    }
    const decoded = base58.decode(address);
    if (decoded.length !== 21) return "";
    const method = { 0: "bitcoinP2pkh", 5: "bitcoinP2sh", 111: "testnetP2pkh", 196: "testnetP2sh" }[decoded[0]];
    return PAYKIT_BITCOIN_METHOD_IDS[method] || "";
  } catch {
    return "";
  }
}
