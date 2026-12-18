/**
 * SLH-DSA (FIPS 205) keys and signatures, as Octez encodes them from protocol Vienna, where they
 * only live in the keyrings of stateful accounts (a rescue key is one) and in Michelson.
 *
 * Vienna has one parameter set, SLH-DSA-SHA2-128s:
 * - A public key is the FIPS 205 public key (32 bytes), Base58Check `SLpk`; in binary, behind the
 *   key tag 5. A secret key is the FIPS 205 secret key (64 bytes), `SLsk`; encrypted, `SLesk`.
 * - A public key hash (tz6) is the Blake2b-160 hash of the public key.
 * - A signature (7856 bytes) carries no tag; its Base58Check encoding `SLsig` is multipart (see
 *   `b58Encode`). It signs the Blake2b-256 digest of the message (after the watermark, if any)
 *   with the pure FIPS 205 interface and an empty context, hedged, as Octez.
 */
import { PrefixV2 } from './constants';

/** The parameter set of SLH-DSA (Vienna has one). */
export interface SLHDSAParameterSet {
  /** Its short name, as octez-client (`--sig slhdsa:<name>`). */
  name: string;
  /** The length of its public keys, in bytes. */
  publicKeySize: number;
  /** The length of its secret keys, in bytes. */
  secretKeySize: number;
  /** The length of its signatures, in bytes. */
  signatureSize: number;
}

/** SLH-DSA-SHA2-128s, the parameter set of protocol Vienna. */
export const SLHDSA_SHA2_128S: SLHDSAParameterSet = {
  name: 'sha2-128s',
  publicKeySize: 32,
  secretKeySize: 64,
  signatureSize: 7856,
};

/** The parameter sets of SLH-DSA which Octez accepts. */
export const SLHDSA_PARAMETER_SETS: readonly SLHDSAParameterSet[] = [SLHDSA_SHA2_128S];

/** The Base58Check prefixes of SLH-DSA public keys. */
export const slhdsaPublicKeyPrefixes: readonly PrefixV2[] = [PrefixV2.SLHDSAPublicKey];

/** The Base58Check prefixes of SLH-DSA secret keys. */
export const slhdsaSecretKeyPrefixes: readonly PrefixV2[] = [PrefixV2.SLHDSASecretKey];

/** The Base58Check prefixes of SLH-DSA signatures, by signature length. */
export const slhdsaSignaturePrefixes: Readonly<Record<number, PrefixV2>> = {
  [SLHDSA_SHA2_128S.signatureSize]: PrefixV2.SLHDSASignature,
};

/** The parameter set of an SLH-DSA public key (its FIPS 205 bytes), if its length is one. */
export function slhdsaParameterSetOfPublicKey(key: Uint8Array): SLHDSAParameterSet | undefined {
  return key.length === SLHDSA_SHA2_128S.publicKeySize ? SLHDSA_SHA2_128S : undefined;
}

/** The Base58Check prefix of an SLH-DSA public key. */
export function slhdsaPublicKeyPrefix(_p: SLHDSAParameterSet = SLHDSA_SHA2_128S): PrefixV2 {
  return PrefixV2.SLHDSAPublicKey;
}
