/**
 * BLS signatures on the pairing-friendly curve BLS48-581, as Octez implements them for tz7 keys
 * (protocol Vienna: `octez-libs.bls48-581-signature`, MinPk).
 *
 * - The curve, tower, twist and generators are those of draft-irtf-cfrg-pairing-friendly-curves,
 *   section 4.4.3: E: y² = x³ + 1 over Fp (581 bits), E': y² = x³ − 1/w over
 *   Fp8 = Fp[u, v, w] (u² = −1, v² = −u − 1, w² = −v), subgroup order r (518 bits).
 * - Public keys are in G1 (73 bytes compressed), signatures in G2 (584 bytes compressed). A
 *   compressed point is x big-endian, an Fp8 coordinate as its coefficients highest first in the
 *   basis (1, u, v, uv, w, uw, vw, uvw), with the flags 0x80 (compressed), 0x40 (infinity) and
 *   0x20 (y is the larger root, lexicographically from the highest coefficient) in the first
 *   byte.
 * - Secret keys are scalars below r, 65 bytes little-endian; KeyGen follows
 *   draft-irtf-cfrg-bls-signature-05 with SHA-512 and L = 98.
 * - Hashing to G2 is RFC 9380's hash_to_curve with expand_message_xmd(SHA-512), L = 105, the
 *   Shallue-van de Woestijne map (Z = 2) and the Budroni-Pintore cofactor clearing.
 * - Signing is the proof-of-possession scheme (DST `BLS_SIG_BLS48581G2_XMD:SHA-512_SVDW_RO_POP_`);
 *   proofs of possession use `BLS_POP_BLS48581G2_XMD:SHA-512_SVDW_RO_POP_` and sign the public
 *   key, or the message given (protocol Vienna's consensus-key and keyring proofs).
 *
 * This is written from the specifications and Octez's independent reference implementation
 * (`src/lib_bls48_581_signature/test/reference`, MIT, Nomadic Labs), and checked against Octez's
 * test vectors. It uses JavaScript's BigInt, so it is not constant time. It does not verify
 * signatures: that needs the pairing, which is left out; the node checks every signature it is
 * given. Octez itself notes that the ciphersuite needs an external review before mainnet use.
 */
import { sha512 } from '@noble/hashes/sha2.js';
import { hmac } from '@noble/hashes/hmac.js';

// ---------------------------------------------------------------------------------------------
// Parameters
// ---------------------------------------------------------------------------------------------

const U = -1n + 2n ** 7n - 2n ** 10n - 2n ** 30n - 2n ** 32n;
/** The field modulus (581 bits). */
export const BLS48_581_P = ((U - 1n) ** 2n * (U ** 16n - U ** 8n + 1n)) / 3n + U;
/** The order of G1 and G2 (518 bits). */
export const BLS48_581_R = U ** 16n - U ** 8n + 1n;
const P = BLS48_581_P;
const R = BLS48_581_R;

/** Sizes in bytes. */
export const BLS48_581_SECRET_KEY_SIZE = 65;
export const BLS48_581_PUBLIC_KEY_SIZE = 73;
export const BLS48_581_SIGNATURE_SIZE = 584;
const FP_BYTES = 73;

const G1X = BigInt(
  '0x02af59b7ac340f2baf2b73df1e93f860de3f257e0e86868cf61abdbaedffb9f7544550546a9df6f9645847665d859236ebdbc57db368b11786cb74da5d3a1e6d8c3bce8732315af640'
);
const G1Y = BigInt(
  '0x0cefda44f6531f91f86b3a2d1fb398a488a553c9efeb8a52e991279dd41b720ef7bb7beffb98aee53e80f678584c3ef22f487f77c2876d1b2e35f37aef7b926b576dbb5de3e2587a70'
);
// The coordinates of the G2 generator in the basis (1, u, v, uv, w, uw, vw, uvw).
const G2X = [
  '05d615d9a7871e4a38237fa45a2775debabbefc70344dbccb7de64db3a2ef156c46ff79baad1a8c42281a63ca0612f400503004d80491f510317b79766322154dec34fd0b4ace8bfab',
  '07c4973ece2258512069b0e86abc07e8b22bb6d980e1623e9526f6da12307f4e1c3943a00abfedf16214a76affa62504f0c3c7630d979630ffd75556a01afa143f1669b36676b47c57',
  '01fccc70198f1334e1b2ea1853ad83bc73a8a6ca9ae237ca7a6d6957ccbab5ab6860161c1dbd19242ffae766f0d2a6d55f028cbdfbb879d5fea8ef4cded6b3f0b46488156ca55a3e6a',
  '0be2218c25ceb6185c78d8012954d4bfe8f5985ac62f3e5821b7b92a393f8be0cc218a95f63e1c776e6ec143b1b279b9468c31c5257c200ca52310b8cb4e80bc3f09a7033cbb7feafe',
  '038b91c600b35913a3c598e4caa9dd63007c675d0b1642b5675ff0e7c5805386699981f9e48199d5ac10b2ef492ae589274fad55fc1889aa80c65b5f746c9d4cbb739c3a1c53f8cce5',
  '0c96c7797eb0738603f1311e4ecda088f7b8f35dcef0977a3d1a58677bb037418181df63835d28997eb57b40b9c0b15dd7595a9f177612f097fc7960910fce3370f2004d914a3c093a',
  '0b9b7951c6061ee3f0197a498908aee660dea41b39d13852b6db908ba2c0b7a449cef11f293b13ced0fd0caa5efcf3432aad1cbe4324c22d63334b5b0e205c3354e41607e60750e057',
  '0827d5c22fb2bdec5282624c4f4aaa2b1e5d7a9defaf47b5211cf741719728a7f9f8cfca93f29cff364a7190b7e2b0d4585479bd6aebf9fc44e56af2fc9e97c3f84e19da00fbc6ae34',
];
const G2Y = [
  '00eb53356c375b5dfa497216452f3024b918b4238059a577e6f3b39ebfc435faab0906235afa27748d90f7336d8ae5163c1599abf77eea6d659045012ab12c0ff323edd3fe4d2d7971',
  '0284dc75979e0ff144da6531815fcadc2b75a422ba325e6fba01d72964732fcbf3afb096b243b1f192c5c3d1892ab24e1dd212fa097d760e2e588b423525ffc7b111471db936cd5665',
  '0b36a201dd008523e421efb70367669ef2c2fc5030216d5b119d3a480d370514475f7d5c99d0e90411515536ca3295e5e2f0c1d35d51a652269cbc7c46fc3b8fde68332a526a2a8474',
  '0aec25a4621edc0688223fbbd478762b1c2cded3360dcee23dd8b0e710e122d2742c89b224333fa40dced2817742770ba10d67bda503ee5e578fb3d8b8a1e5337316213da92841589d',
  '0d209d5a223a9c46916503fa5a88325a2554dc541b43dd93b5a959805f1129857ed85c77fa238cdce8a1e2ca4e512b64f59f430135945d137b08857fdddfcf7a43f47831f982e50137',
  '07d0d03745736b7a513d339d5ad537b90421ad66eb16722b589d82e2055ab7504fa83420e8c270841f6824f47c180d139e3aafc198caa72b679da59ed8226cf3a594eedc58cf90bee4',
  '0896767811be65ea25c2d05dfdd17af8a006f364fc0841b064155f14e4c819a6df98f425ae3a2864f22c1fab8c74b2618b5bb40fa639f53dccc9e884017d9aa62b3d41faeafeb23986',
  '035e2524ff89029d393a5c07e84f981b5e068f1406be8e50c87549b6ef8eca9a9533a3f8e69c31e97e1ad0333ec719205417300d8c4ab33f748e5ac66e84069c55d667ffcb732718b6',
];

// ---------------------------------------------------------------------------------------------
// Fp
// ---------------------------------------------------------------------------------------------

const mod = (a: bigint): bigint => {
  const r = a % P;
  return r < 0n ? r + P : r;
};

function powMod(a: bigint, e: bigint, m: bigint): bigint {
  let res = 1n;
  let b = a % m;
  if (b < 0n) b += m;
  while (e > 0n) {
    if (e & 1n) res = (res * b) % m;
    b = (b * b) % m;
    e >>= 1n;
  }
  return res;
}

const fpInv = (a: bigint): bigint => powMod(a, P - 2n, P);

function fpSqrt(a: bigint): bigint | undefined {
  // Tonelli-Shanks (p ≡ 1 mod 8 rules out the short cuts).
  a = mod(a);
  if (a === 0n) return 0n;
  if (powMod(a, (P - 1n) / 2n, P) !== 1n) return undefined;
  let q = P - 1n;
  let s = 0n;
  while ((q & 1n) === 0n) {
    q >>= 1n;
    s++;
  }
  let z = 2n;
  while (powMod(z, (P - 1n) / 2n, P) !== P - 1n) z++;
  let m = s;
  let c = powMod(z, q, P);
  let t = powMod(a, q, P);
  let x = powMod(a, (q + 1n) / 2n, P);
  while (t !== 1n) {
    let i = 0n;
    let t2 = t;
    while (t2 !== 1n) {
      t2 = (t2 * t2) % P;
      i++;
    }
    let b = c;
    for (let j = 0n; j < m - i - 1n; j++) b = (b * b) % P;
    m = i;
    c = (b * b) % P;
    t = (t * c) % P;
    x = (x * b) % P;
  }
  return x;
}

// ---------------------------------------------------------------------------------------------
// Fp8 = Fp[w] / (w⁸ + 2w⁴ + 2): the draft's tower flattened (u = −w⁴ − 1, v = −w²).
// Elements are 8 coefficients, lowest degree first.
// ---------------------------------------------------------------------------------------------

type Fp8 = bigint[];

const f8zero = (): Fp8 => [0n, 0n, 0n, 0n, 0n, 0n, 0n, 0n];
const f8one = (): Fp8 => [1n, 0n, 0n, 0n, 0n, 0n, 0n, 0n];
const f8const = (c: bigint): Fp8 => [mod(c), 0n, 0n, 0n, 0n, 0n, 0n, 0n];
const f8add = (a: Fp8, b: Fp8): Fp8 => a.map((x, i) => mod(x + b[i]));
const f8sub = (a: Fp8, b: Fp8): Fp8 => a.map((x, i) => mod(x - b[i]));
const f8neg = (a: Fp8): Fp8 => a.map((x) => mod(-x));
const f8scal = (c: bigint, a: Fp8): Fp8 => a.map((x) => mod(c * x));
const f8isZero = (a: Fp8): boolean => a.every((x) => x === 0n);
const f8eq = (a: Fp8, b: Fp8): boolean => a.every((x, i) => x === b[i]);

function f8reduce(c: bigint[]): Fp8 {
  // w⁸ = −2w⁴ − 2
  for (let i = c.length - 1; i >= 8; i--) {
    const x = c[i];
    if (x !== 0n) {
      c[i - 4] -= 2n * x;
      c[i - 8] -= 2n * x;
    }
  }
  return [0, 1, 2, 3, 4, 5, 6, 7].map((i) => mod(c[i]));
}

function f8mul(a: Fp8, b: Fp8): Fp8 {
  const c: bigint[] = new Array(15).fill(0n);
  for (let i = 0; i < 8; i++) {
    const x = a[i];
    if (x === 0n) continue;
    for (let j = 0; j < 8; j++) c[i + j] += x * b[j];
  }
  return f8reduce(c);
}

function f8sqr(a: Fp8): Fp8 {
  const c: bigint[] = new Array(15).fill(0n);
  for (let i = 0; i < 8; i++) {
    c[2 * i] += a[i] * a[i];
    const d = 2n * a[i];
    for (let j = i + 1; j < 8; j++) c[i + j] += d * a[j];
  }
  return f8reduce(c);
}

function f8pow(a: Fp8, e: bigint): Fp8 {
  let res = f8one();
  for (const bit of e.toString(2)) {
    res = f8sqr(res);
    if (bit === '1') res = f8mul(res, a);
  }
  return res;
}

/** The coefficients in the basis (1, u, v, uv, w, uw, vw, uvw), from the flattened form. */
function f8ToBasis(c: Fp8): bigint[] {
  const a1 = -c[4];
  const a5 = -c[5];
  const a3 = c[6];
  const a7 = c[7];
  return [c[0] + a1, a1, a3 - c[2], a3, c[1] + a5, a5, a7 - c[3], a7].map(mod);
}

/** The flattened form of a0 + a1 u + a2 v + a3 uv + a4 w + a5 uw + a6 vw + a7 uvw. */
function f8OfBasis(a: bigint[]): Fp8 {
  return [a[0] - a[1], a[4] - a[5], -a[2] + a[3], -a[6] + a[7], -a[1], -a[5], a[3], a[7]].map(mod);
}

// The p-power Frobenius is Fp-linear: the images of w⁰ … w⁷.
let frobTable: Fp8[] | undefined;
function f8frob(a: Fp8): Fp8 {
  if (!frobTable) {
    const wp = f8pow([0n, 1n, 0n, 0n, 0n, 0n, 0n, 0n], P);
    frobTable = [f8one()];
    for (let i = 1; i < 8; i++) frobTable.push(f8mul(frobTable[i - 1], wp));
  }
  const out: bigint[] = new Array(8).fill(0n);
  for (let i = 0; i < 8; i++) {
    const x = a[i];
    if (x === 0n) continue;
    const row = frobTable[i];
    for (let j = 0; j < 8; j++) out[j] += x * row[j];
  }
  return out.map(mod);
}

/** a^(p + p² + … + p⁷), so that a times it is the norm of a, in Fp. */
function f8conjugates(a: Fp8): Fp8 {
  let c = f8frob(a);
  let acc = c;
  for (let k = 2; k < 8; k++) {
    c = f8frob(c);
    acc = f8mul(acc, c);
  }
  return acc;
}

function f8inv(a: Fp8): Fp8 {
  if (f8isZero(a)) throw new Error('BLS48-581: inverse of zero');
  const conj = f8conjugates(a);
  const norm = f8mul(a, conj)[0];
  return f8scal(fpInv(norm), conj);
}

/** a is a square in Fp8 exactly when its norm is a square in Fp. */
function f8isSquare(a: Fp8): boolean {
  if (f8isZero(a)) return true;
  const norm = f8mul(a, f8conjugates(a))[0];
  return powMod(norm, (P - 1n) / 2n, P) === 1n;
}

// Tonelli-Shanks in Fp8: q⁸ − 1 = 2^S · Q with Q odd, and a non-residue.
let tonelli: { s: number; q: bigint; c: Fp8 } | undefined;
function f8sqrt(a: Fp8): Fp8 {
  if (f8isZero(a)) return f8zero();
  if (!tonelli) {
    let q = P ** 8n - 1n;
    let s = 0;
    while ((q & 1n) === 0n) {
      q >>= 1n;
      s++;
    }
    let k = 1n;
    let nr: Fp8;
    for (;;) {
      nr = [k, 1n, 0n, 0n, 0n, 0n, 0n, 0n];
      if (!f8isSquare(nr)) break;
      k++;
    }
    tonelli = { s, q, c: f8pow(nr, q) };
  }
  let m = tonelli.s;
  let c = tonelli.c;
  const w = f8pow(a, (tonelli.q - 1n) / 2n);
  let x = f8mul(a, w);
  let t = f8mul(x, w);
  const one = f8one();
  while (!f8eq(t, one)) {
    let i = 0;
    let t2 = t;
    while (!f8eq(t2, one)) {
      t2 = f8sqr(t2);
      i++;
      if (i === m) throw new Error('BLS48-581: not a square');
    }
    let b = c;
    for (let j = 0; j < m - i - 1; j++) b = f8sqr(b);
    m = i;
    c = f8sqr(b);
    t = f8mul(t, c);
    x = f8mul(x, b);
  }
  return x;
}

/** RFC 9380's sgn0 for Fp8, over the coefficients in the basis (1, u, v, uv, …). */
function f8sgn0(a: Fp8): number {
  let sign = 0;
  let zero = 1;
  for (const x of f8ToBasis(a)) {
    const signI = Number(x & 1n);
    const zeroI = x === 0n ? 1 : 0;
    sign |= zero & signI;
    zero &= zeroI;
  }
  return sign;
}

/** MIRACL's and the draft's order: the larger root, highest coefficient first. */
function f8isLarger(y: Fp8): boolean {
  const a = f8ToBasis(y);
  for (let i = 7; i >= 0; i--) if (a[i] !== 0n) return a[i] > P - a[i];
  return false;
}

// ---------------------------------------------------------------------------------------------
// Curves, in Jacobian coordinates (x = X/Z², y = Y/Z³), a = 0.
// ---------------------------------------------------------------------------------------------

interface Field<F> {
  add(a: F, b: F): F;
  sub(a: F, b: F): F;
  mul(a: F, b: F): F;
  sqr(a: F): F;
  neg(a: F): F;
  scal(c: bigint, a: F): F;
  isZero(a: F): boolean;
  inv(a: F): F;
  one(): F;
  zero(): F;
}

const FP: Field<bigint> = {
  add: (a, b) => mod(a + b),
  sub: (a, b) => mod(a - b),
  mul: (a, b) => (a * b) % P,
  sqr: (a) => (a * a) % P,
  neg: (a) => mod(-a),
  scal: (c, a) => mod(c * a),
  isZero: (a) => a === 0n,
  inv: fpInv,
  one: () => 1n,
  zero: () => 0n,
};

const FP8: Field<Fp8> = {
  add: f8add,
  sub: f8sub,
  mul: f8mul,
  sqr: f8sqr,
  neg: f8neg,
  scal: f8scal,
  isZero: f8isZero,
  inv: f8inv,
  one: f8one,
  zero: f8zero,
};

interface Jacobian<F> {
  x: F;
  y: F;
  z: F;
}

class Curve<F> {
  readonly F: Field<F>;
  readonly b: F;

  constructor(field: Field<F>, b: F) {
    this.F = field;
    this.b = b;
  }

  infinity(): Jacobian<F> {
    return { x: this.F.one(), y: this.F.one(), z: this.F.zero() };
  }

  isInfinity(p: Jacobian<F>): boolean {
    return this.F.isZero(p.z);
  }

  fromAffine(x: F, y: F): Jacobian<F> {
    return { x, y, z: this.F.one() };
  }

  toAffine(p: Jacobian<F>): [F, F] | undefined {
    if (this.isInfinity(p)) return undefined;
    const F = this.F;
    const zi = F.inv(p.z);
    const zi2 = F.sqr(zi);
    return [F.mul(p.x, zi2), F.mul(p.y, F.mul(zi2, zi))];
  }

  onCurve(x: F, y: F): boolean {
    const F = this.F;
    return F.isZero(F.sub(F.sqr(y), F.add(F.mul(F.sqr(x), x), this.b)));
  }

  neg(p: Jacobian<F>): Jacobian<F> {
    return { x: p.x, y: this.F.neg(p.y), z: p.z };
  }

  double(p: Jacobian<F>): Jacobian<F> {
    // dbl-2009-l
    const F = this.F;
    if (this.isInfinity(p) || F.isZero(p.y)) return this.infinity();
    const a = F.sqr(p.x);
    const b = F.sqr(p.y);
    const c = F.sqr(b);
    const d = F.scal(2n, F.sub(F.sub(F.sqr(F.add(p.x, b)), a), c));
    const e = F.scal(3n, a);
    const f = F.sqr(e);
    const x3 = F.sub(f, F.scal(2n, d));
    const y3 = F.sub(F.mul(e, F.sub(d, x3)), F.scal(8n, c));
    const z3 = F.scal(2n, F.mul(p.y, p.z));
    return { x: x3, y: y3, z: z3 };
  }

  add(p: Jacobian<F>, q: Jacobian<F>): Jacobian<F> {
    // add-2007-bl
    const F = this.F;
    if (this.isInfinity(p)) return q;
    if (this.isInfinity(q)) return p;
    const z1z1 = F.sqr(p.z);
    const z2z2 = F.sqr(q.z);
    const u1 = F.mul(p.x, z2z2);
    const u2 = F.mul(q.x, z1z1);
    const s1 = F.mul(F.mul(p.y, q.z), z2z2);
    const s2 = F.mul(F.mul(q.y, p.z), z1z1);
    const h = F.sub(u2, u1);
    const rr = F.sub(s2, s1);
    if (F.isZero(h)) return F.isZero(rr) ? this.double(p) : this.infinity();
    const i = F.sqr(F.scal(2n, h));
    const j = F.mul(h, i);
    const r = F.scal(2n, rr);
    const v = F.mul(u1, i);
    const x3 = F.sub(F.sub(F.sqr(r), j), F.scal(2n, v));
    const y3 = F.sub(F.mul(r, F.sub(v, x3)), F.scal(2n, F.mul(s1, j)));
    const z3 = F.mul(F.sub(F.sub(F.sqr(F.add(p.z, q.z)), z1z1), z2z2), h);
    return { x: x3, y: y3, z: z3 };
  }

  mul(p: Jacobian<F>, k: bigint): Jacobian<F> {
    if (k < 0n) return this.mul(this.neg(p), -k);
    let res = this.infinity();
    for (const bit of k.toString(2)) {
      res = this.double(res);
      if (bit === '1') res = this.add(res, p);
    }
    return res;
  }
}

const E1 = new Curve<bigint>(FP, 1n);
let twist: { E2: Curve<Fp8>; g2: Jacobian<Fp8>; cx: Fp8; cy: Fp8 } | undefined;

function twisted() {
  if (!twist) {
    const w: Fp8 = [0n, 1n, 0n, 0n, 0n, 0n, 0n, 0n];
    const E2 = new Curve<Fp8>(FP8, f8neg(f8inv(w)));
    const gx = f8OfBasis(G2X.map((x) => BigInt('0x' + x)));
    const gy = f8OfBasis(G2Y.map((y) => BigInt('0x' + y)));
    if (!E2.onCurve(gx, gy)) throw new Error('BLS48-581: the G2 generator is not on the twist');
    // psi = untwist, the p-power Frobenius, twist. With the untwist (x, y) ↦ (x λ², y λ³), where
    // λ⁶ = −w, psi(x, y) = (frob(x) · (−w)^((p−1)/3), frob(y) · (−w)^((p−1)/2)).
    const minusW = f8neg(w);
    twist = {
      E2,
      g2: E2.fromAffine(gx, gy),
      cx: f8pow(minusW, (P - 1n) / 3n),
      cy: f8pow(minusW, (P - 1n) / 2n),
    };
  }
  return twist;
}

function psi(q: Jacobian<Fp8>): Jacobian<Fp8> {
  const { cx, cy } = twisted();
  // In Jacobian coordinates the Frobenius applies to X, Y and Z alike.
  return { x: f8mul(f8frob(q.x), cx), y: f8mul(f8frob(q.y), cy), z: f8frob(q.z) };
}

// ---------------------------------------------------------------------------------------------
// RFC 9380
// ---------------------------------------------------------------------------------------------

const concat = (...parts: Uint8Array[]): Uint8Array => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let off = 0;
  for (const p of parts) {
    out.set(p, off);
    off += p.length;
  }
  return out;
};

const ascii = (s: string): Uint8Array => new Uint8Array([...s].map((c) => c.charCodeAt(0)));

const toHex = (b: Uint8Array): string =>
  Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');

const beToBigInt = (b: Uint8Array): bigint => (b.length === 0 ? 0n : BigInt('0x' + toHex(b)));

function bigIntToBe(x: bigint, len: number): Uint8Array {
  const hex = x.toString(16).padStart(len * 2, '0');
  if (hex.length > len * 2) throw new Error('BLS48-581: integer too large');
  const out = new Uint8Array(len);
  for (let i = 0; i < len; i++) out[i] = parseInt(hex.slice(2 * i, 2 * i + 2), 16);
  return out;
}

/** expand_message_xmd with SHA-512 (RFC 9380, section 5.3.1). */
export function expandMessageXmd(msg: Uint8Array, dst: Uint8Array, lenInBytes: number): Uint8Array {
  if (dst.length > 255) dst = sha512(concat(ascii('H2C-OVERSIZE-DST-'), dst));
  const ell = Math.ceil(lenInBytes / 64);
  if (ell > 255 || lenInBytes > 65535) throw new Error('expand_message_xmd: output too long');
  const dstPrime = concat(dst, new Uint8Array([dst.length]));
  const b0 = sha512(
    concat(
      new Uint8Array(128),
      msg,
      new Uint8Array([lenInBytes >> 8, lenInBytes & 255, 0]),
      dstPrime
    )
  );
  const b: Uint8Array[] = [sha512(concat(b0, new Uint8Array([1]), dstPrime))];
  for (let i = 2; i <= ell; i++) {
    const prev = b0.map((x, k) => x ^ b[b.length - 1][k]);
    b.push(sha512(concat(prev, new Uint8Array([i]), dstPrime)));
  }
  return concat(...b).slice(0, lenInBytes);
}

const HTF_L = 105; // ceil((581 + 256) / 8)

function g(x: Fp8): Fp8 {
  return f8add(f8mul(f8sqr(x), x), twisted().E2.b);
}

let svdw: { c1: Fp8; c2: Fp8; c3: Fp8; c4: Fp8; z: Fp8 } | undefined;

/** Shallue-van de Woestijne (RFC 9380, section 6.6.1) with A = 0 and Z = 2. */
function mapToCurve(u: Fp8): Jacobian<Fp8> {
  if (!svdw) {
    const z = f8const(2n);
    const c1 = g(z);
    const c2 = f8neg(f8mul(z, f8inv(f8const(2n))));
    let c3 = f8sqrt(f8neg(f8mul(c1, f8scal(3n, f8sqr(z)))));
    if (f8sgn0(c3) === 1) c3 = f8neg(c3);
    const c4 = f8neg(f8mul(f8scal(4n, c1), f8inv(f8scal(3n, f8sqr(z)))));
    svdw = { c1, c2, c3, c4, z };
  }
  const { c1, c2, c3, c4, z } = svdw;
  let tv1 = f8mul(f8sqr(u), c1);
  const tv2 = f8add(f8one(), tv1);
  tv1 = f8sub(f8one(), tv1);
  const d = f8mul(tv1, tv2);
  const tv3 = f8isZero(d) ? f8zero() : f8inv(d);
  const tv4 = f8mul(f8mul(f8mul(u, tv1), tv3), c3);
  const x1 = f8sub(c2, tv4);
  const x2 = f8add(c2, tv4);
  let x: Fp8;
  if (f8isSquare(g(x1))) x = x1;
  else if (f8isSquare(g(x2))) x = x2;
  else x = f8add(f8mul(f8sqr(f8mul(f8sqr(tv2), tv3)), c4), z);
  let y = f8sqrt(g(x));
  if (f8sgn0(u) !== f8sgn0(y)) y = f8neg(y);
  return twisted().E2.fromAffine(x, y);
}

/**
 * Budroni-Pintore cofactor clearing for BLS48 G2:
 * [u⁸ − u⁷ − 1] Q + Σ_{k=1..7} psi^k([u^(8−k) − u^(7−k)] Q) + psi⁸([2] Q).
 */
function clearCofactor(q: Jacobian<Fp8>): Jacobian<Fp8> {
  const { E2 } = twisted();
  const uq = [q];
  for (let i = 0; i < 8; i++) uq.push(E2.mul(uq[i], U));
  let res = E2.add(E2.add(uq[8], E2.neg(uq[7])), E2.neg(q));
  for (let k = 1; k < 8; k++) {
    let t = E2.add(uq[8 - k], E2.neg(uq[7 - k]));
    for (let i = 0; i < k; i++) t = psi(t);
    res = E2.add(res, t);
  }
  let t = E2.double(q);
  for (let i = 0; i < 8; i++) t = psi(t);
  return E2.add(res, t);
}

function hashToG2Point(msg: Uint8Array, dst: Uint8Array): Jacobian<Fp8> {
  const uniform = expandMessageXmd(msg, dst, 2 * 8 * HTF_L);
  const us: Fp8[] = [0, 1].map((i) => {
    const coeffs: bigint[] = [];
    for (let j = 0; j < 8; j++) {
      const off = HTF_L * (j + 8 * i);
      coeffs.push(mod(beToBigInt(uniform.slice(off, off + HTF_L))));
    }
    return f8OfBasis(coeffs);
  });
  const { E2 } = twisted();
  return clearCofactor(E2.add(mapToCurve(us[0]), mapToCurve(us[1])));
}

// ---------------------------------------------------------------------------------------------
// Encodings
// ---------------------------------------------------------------------------------------------

function g1Compress(p: Jacobian<bigint>): Uint8Array {
  const a = E1.toAffine(p);
  if (!a) {
    const out = new Uint8Array(FP_BYTES);
    out[0] = 0xc0;
    return out;
  }
  const out = bigIntToBe(a[0], FP_BYTES);
  out[0] |= 0x80;
  if (a[1] > P - a[1]) out[0] |= 0x20;
  return out;
}

function g2Compress(q: Jacobian<Fp8>): Uint8Array {
  const a = twisted().E2.toAffine(q);
  if (!a) {
    const out = new Uint8Array(BLS48_581_SIGNATURE_SIZE);
    out[0] = 0xc0;
    return out;
  }
  const coeffs = f8ToBasis(a[0]).reverse();
  const out = concat(...coeffs.map((c) => bigIntToBe(c, FP_BYTES)));
  out[0] |= 0x80;
  if (f8isLarger(a[1])) out[0] |= 0x20;
  return out;
}

/**
 * Decodes a compressed G1 point (a public key), strictly: canonical encoding, on the curve and
 * not the identity. The subgroup is not checked (E(Fp) has cofactor; the node checks keys).
 */
export function bls48PublicKeyIsWellFormed(pk: Uint8Array): boolean {
  if (pk.length !== BLS48_581_PUBLIC_KEY_SIZE) return false;
  const flags = pk[0] & 0xe0;
  if (!(flags & 0x80) || flags & 0x40) return false;
  const buf = pk.slice();
  buf[0] &= 0x1f;
  const x = beToBigInt(buf);
  if (x >= P) return false;
  const y = fpSqrt(mod(x * x * x + 1n));
  if (y === undefined || y === 0n) return false;
  return true;
}

// ---------------------------------------------------------------------------------------------
// Keys and signatures
// ---------------------------------------------------------------------------------------------

function scalarOfSecretKey(sk: Uint8Array): bigint {
  if (sk.length !== BLS48_581_SECRET_KEY_SIZE) {
    throw new Error(`BLS48-581: a secret key is ${BLS48_581_SECRET_KEY_SIZE} bytes`);
  }
  const s = beToBigInt(sk.slice().reverse());
  if (s === 0n || s >= R) throw new Error('BLS48-581: invalid secret key');
  return s;
}

const littleEndian = (s: bigint, len: number): Uint8Array => bigIntToBe(s, len).reverse();

function hkdfExtract(salt: Uint8Array, ikm: Uint8Array): Uint8Array {
  return hmac(sha512, salt, ikm);
}

function hkdfExpand(prk: Uint8Array, info: Uint8Array, length: number): Uint8Array {
  const out: Uint8Array[] = [];
  let t = new Uint8Array(0);
  let total = 0;
  for (let i = 1; total < length; i++) {
    t = hmac(sha512, prk, concat(t, info, new Uint8Array([i])));
    out.push(t);
    total += t.length;
  }
  return concat(...out).slice(0, length);
}

/**
 * KeyGen of draft-irtf-cfrg-bls-signature-05 (SHA-512, L = 98), as Octez's `generate_sk`: a
 * secret key, 65 bytes little-endian, from at least 32 bytes of key material.
 */
export function bls48KeyGen(ikm: Uint8Array, keyInfo: Uint8Array = new Uint8Array(0)): Uint8Array {
  if (ikm.length < 32) throw new Error('BLS48-581: KeyGen needs at least 32 bytes of ikm');
  if (keyInfo.length > 512) throw new Error('BLS48-581: key_info too long');
  const L = 98;
  const ikm0 = concat(ikm, new Uint8Array([0]));
  const info = concat(keyInfo, new Uint8Array([L >> 8, L & 255]));
  let salt = ascii('BLS-SIG-KEYGEN-SALT-');
  let sk = 0n;
  while (sk === 0n) {
    salt = sha512(salt);
    const okm = hkdfExpand(hkdfExtract(salt, ikm0), info, L);
    sk = beToBigInt(okm) % R;
  }
  return littleEndian(sk, BLS48_581_SECRET_KEY_SIZE);
}

/** The public key (compressed G1, 73 bytes) of a secret key. */
export function bls48PublicKey(sk: Uint8Array): Uint8Array {
  return g1Compress(E1.mul(E1.fromAffine(G1X, G1Y), scalarOfSecretKey(sk)));
}

/** The domain separation tag of a scheme (`NUL`, `AUG` or `POP`). */
export const bls48Dst = (scheme: 'NUL' | 'AUG' | 'POP'): Uint8Array =>
  ascii(`BLS_SIG_BLS48581G2_XMD:SHA-512_SVDW_RO_${scheme}_`);

/** The domain separation tag of proofs of possession. */
export const BLS48_581_POP_DST = ascii('BLS_POP_BLS48581G2_XMD:SHA-512_SVDW_RO_POP_');

/** hash_to_curve to G2, compressed (for tests). */
export function bls48HashToG2(msg: Uint8Array, dst: Uint8Array): Uint8Array {
  return g2Compress(hashToG2Point(msg, dst));
}

/** CoreSign: [sk] H(msg), compressed (584 bytes). */
export function bls48CoreSign(sk: Uint8Array, msg: Uint8Array, dst: Uint8Array): Uint8Array {
  const s = scalarOfSecretKey(sk);
  return g2Compress(twisted().E2.mul(hashToG2Point(msg, dst), s));
}

/** A signature of the proof-of-possession scheme, as Octez signs with a tz7 key. */
export function bls48Sign(sk: Uint8Array, msg: Uint8Array): Uint8Array {
  return bls48CoreSign(sk, msg, bls48Dst('POP'));
}

/**
 * A proof of possession: the public key signed with the proof DST, or the message given, as
 * Octez's `pop_prove ?msg` (Vienna's consensus-key and keyring proofs give theirs).
 */
export function bls48PopProve(sk: Uint8Array, msg?: Uint8Array): Uint8Array {
  return bls48CoreSign(sk, msg ?? bls48PublicKey(sk), BLS48_581_POP_DST);
}
