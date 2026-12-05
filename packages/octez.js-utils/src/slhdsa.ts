/**
 * SLH-DSA (FIPS 205) keys and signatures, as Octez encodes them (protocol Alpha onwards, where
 * they only live in the keyrings of stateful accounts and in Michelson).
 *
 * - A public key is the tag of its parameter set (its index in FIPS 205, Table 2) followed by the
 *   FIPS 205 public key (32, 48 or 64 bytes); so is a secret key. Keys use one Base58Check prefix
 *   per security category (SLpk1, SLpk3, SLpk5; SLsk1...; SLesk1...).
 * - A public key hash (tz6) is the Blake2b-160 hash of the tagged key, so a key is bound to its
 *   parameter set.
 * - A signature carries no tag: its length is that of the parameter set of the key which checks
 *   it. The six lengths are distinct (the SHA2 and SHAKE parameter sets of a category and
 *   trade-off share one), each with its multipart Base58Check prefix (SLsig1s to SLsig5f).
 *
 * octez.js decodes, encodes and hashes these keys and signatures, and checks their lengths, but
 * neither signs nor verifies with them: the node checks their signatures.
 */
import { PrefixV2 } from './constants';

/** A parameter set of SLH-DSA. */
export interface SLHDSAParameterSet {
  /** Its short name, as octez-client (`--sig slhdsa:<name>`), e.g. `sha2-128s`. */
  name: string;
  /** Its tag: the first byte of its keys (its index in FIPS 205, Table 2). */
  tag: number;
  /** Its NIST security category. */
  category: 1 | 3 | 5;
  /** The length of its FIPS 205 public key (without the tag), in bytes. */
  publicKeySize: number;
  /** The length of its signatures, in bytes. */
  signatureSize: number;
}

const sizes = {
  1: { publicKeySize: 32, s: 7856, f: 17088 },
  3: { publicKeySize: 48, s: 16224, f: 35664 },
  5: { publicKeySize: 64, s: 29792, f: 49856 },
} as const;

/** The twelve parameter sets of SLH-DSA, by tag (FIPS 205, Table 2). */
export const SLHDSA_PARAMETER_SETS: readonly SLHDSAParameterSet[] = ([1, 3, 5] as const).flatMap(
  (category, level) =>
    (['s', 'f'] as const).flatMap((tradeOff, t) =>
      (['sha2', 'shake'] as const).map((hash, h) => ({
        name: `${hash}-${{ 1: 128, 3: 192, 5: 256 }[category]}${tradeOff}`,
        tag: level * 4 + t * 2 + h,
        category,
        publicKeySize: sizes[category].publicKeySize,
        signatureSize: sizes[category][tradeOff],
      }))
    )
);

const publicKeyPrefixOfCategory = {
  1: PrefixV2.SLHDSA1PublicKey,
  3: PrefixV2.SLHDSA3PublicKey,
  5: PrefixV2.SLHDSA5PublicKey,
} as const;

const secretKeyPrefixOfCategory = {
  1: PrefixV2.SLHDSA1SecretKey,
  3: PrefixV2.SLHDSA3SecretKey,
  5: PrefixV2.SLHDSA5SecretKey,
} as const;

/** The Base58Check prefixes of SLH-DSA public keys, one per security category. */
export const slhdsaPublicKeyPrefixes: readonly PrefixV2[] =
  Object.values(publicKeyPrefixOfCategory);

/** The Base58Check prefixes of SLH-DSA secret keys, one per security category. */
export const slhdsaSecretKeyPrefixes: readonly PrefixV2[] =
  Object.values(secretKeyPrefixOfCategory);

/** The Base58Check prefixes of SLH-DSA signatures, by signature length. */
export const slhdsaSignaturePrefixes: Readonly<Record<number, PrefixV2>> = {
  7856: PrefixV2.SLHDSA1sSignature,
  17088: PrefixV2.SLHDSA1fSignature,
  16224: PrefixV2.SLHDSA3sSignature,
  35664: PrefixV2.SLHDSA3fSignature,
  29792: PrefixV2.SLHDSA5sSignature,
  49856: PrefixV2.SLHDSA5fSignature,
};

/** The parameter set of a tag, if any. */
export function slhdsaParameterSetOfTag(tag: number): SLHDSAParameterSet | undefined {
  return SLHDSA_PARAMETER_SETS[tag];
}

/** The parameter set of an SLH-DSA public key (tag and FIPS 205 key), if it is consistent. */
export function slhdsaParameterSetOfPublicKey(key: Uint8Array): SLHDSAParameterSet | undefined {
  const p = key.length > 0 ? slhdsaParameterSetOfTag(key[0]) : undefined;
  return p !== undefined && key.length === 1 + p.publicKeySize ? p : undefined;
}

/** The Base58Check prefix of an SLH-DSA public key of a parameter set. */
export function slhdsaPublicKeyPrefix(p: SLHDSAParameterSet): PrefixV2 {
  return publicKeyPrefixOfCategory[p.category];
}

/**
 * Whether the payload of a Base58Check SLH-DSA key (public or secret) is consistent with its
 * prefix, as Octez checks it: its tag is that of a parameter set of the security category of the
 * prefix (its length is checked with the prefix).
 */
export function isConsistentSLHDSAKey(pre: PrefixV2, payload: Uint8Array): boolean {
  const p = payload.length > 0 ? slhdsaParameterSetOfTag(payload[0]) : undefined;
  return (
    p !== undefined &&
    (publicKeyPrefixOfCategory[p.category] === pre || secretKeyPrefixOfCategory[p.category] === pre)
  );
}
