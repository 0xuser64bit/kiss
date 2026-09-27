// biome-ignore-all lint/correctness/noPrecisionLoss: Cody's published 18-digit coefficients, kept verbatim for provenance; they round to doubles exactly as CALERF's do.
// The complementary error function by W. J. Cody's rational Chebyshev approximations:
// W. J. Cody, "Rational Chebyshev approximations for the error function", Mathematics of
// Computation 23 (1969), 631–637; coefficients and algorithm as in netlib specfun CALERF
// (JINT = 1). Maximum relative error about 1e-16 (PRICING.md §2: N(x) to 1e-15 absolute).

// erf on |x| ≤ 0.46875.
const A4 = 0.185777706184603153;
const A_B: ReadonlyArray<readonly [number, number]> = [
  [3.1611237438705656, 23.6012909523441209],
  [113.864154151050156, 244.024637934444173],
  [377.485237685302021, 1282.61652607737228],
];
const A3 = 3209.37758913846947;
const B3 = 2844.23683343917062;

// erfc on 0.46875 < |x| ≤ 4.
const C8 = 2.15311535474403846e-8;
const C_D: ReadonlyArray<readonly [number, number]> = [
  [0.564188496988670089, 15.7449261107098347],
  [8.88314979438837594, 117.693950891312499],
  [66.1191906371416295, 537.181101862009858],
  [298.635138197400131, 1621.38957456669019],
  [881.95222124176909, 3290.79923573345963],
  [1712.04761263407058, 4362.61909014324716],
  [2051.07837782607147, 3439.36767414372164],
];
const C7 = 1230.33935479799725;
const D7 = 1230.33935480374942;

// erfc on |x| > 4.
const P5 = 0.0163153871373020978;
const P_Q: ReadonlyArray<readonly [number, number]> = [
  [0.305326634961232344, 2.56852019228982242],
  [0.360344899949804439, 1.87295284992346725],
  [0.125781726111229246, 0.527905102951428412],
  [0.0160837851487422766, 0.0605183413124413191],
];
const P4 = 0.000658749161529837803;
const Q4 = 0.00233520497626869185;

const ONE_OVER_SQRT_PI = 0.56418958354775628695;
const THRESH = 0.46875;
const XSMALL = 1.11e-16;
const XBIG = 26.543;

/** exp(−y²) without the cancellation of squaring y directly (CALERF's split). */
function expMinusSquare(y: number): number {
  const ysq = Math.trunc(y * 16) / 16;
  const del = (y - ysq) * (y + ysq);
  return Math.exp(-ysq * ysq) * Math.exp(-del);
}

export function erfc(x: number): number {
  const y = Math.abs(x);
  if (y <= THRESH) {
    const ysq = y > XSMALL ? y * y : 0;
    let xnum = A4 * ysq;
    let xden = ysq;
    for (const [a, b] of A_B) {
      xnum = (xnum + a) * ysq;
      xden = (xden + b) * ysq;
    }
    return 1 - (x * (xnum + A3)) / (xden + B3);
  }
  let result = 0;
  if (y <= 4) {
    let xnum = C8 * y;
    let xden = y;
    for (const [c, d] of C_D) {
      xnum = (xnum + c) * y;
      xden = (xden + d) * y;
    }
    result = expMinusSquare(y) * ((xnum + C7) / (xden + D7));
  } else if (y < XBIG) {
    const ysq = 1 / (y * y);
    let xnum = P5 * ysq;
    let xden = ysq;
    for (const [p, q] of P_Q) {
      xnum = (xnum + p) * ysq;
      xden = (xden + q) * ysq;
    }
    const tail = (ysq * (xnum + P4)) / (xden + Q4);
    result = expMinusSquare(y) * ((ONE_OVER_SQRT_PI - tail) / y);
  }
  return x < 0 ? 2 - result : result;
}

/** The standard normal CDF, N(x) = erfc(−x/√2) / 2. */
export function normalCdf(x: number): number {
  return 0.5 * erfc(-x / Math.SQRT2);
}
