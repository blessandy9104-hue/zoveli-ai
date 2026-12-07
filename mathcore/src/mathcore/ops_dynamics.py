"""Dynamical systems and fractals: honest finite-horizon numerics.

Lorenz trajectories are integrated by two independent schemes.  Because the
system is chaotic, point values are explicitly labelled as tolerance-limited
approximations, and the horizon is capped.  A detected Mandelbrot escape is a
checkable witness (``|z| > 2``), but a finite iteration limit can never prove
membership in the set; that limit is stated in every result and caveat.
"""
from __future__ import annotations

import math
from dataclasses import dataclass
from fractions import Fraction
from typing import Any, Dict, Tuple

import mpmath as mp

from .framework import REGISTRY, Check, Method, Operation
from .numeric import close, to_mp

MAX_HORIZON = 25.0
MAX_ITER = 100_000
DPS = 60


@dataclass(frozen=True)
class LorenzResult:
    sigma: float
    rho: float
    beta: float
    t0: float
    t1: float
    final: Tuple[float, float, float]
    minimum: Tuple[float, float, float]
    maximum: Tuple[float, float, float]
    divergence: float
    steps: int


@dataclass(frozen=True)
class MandelbrotResult:
    real: Fraction
    imag: Fraction
    escaped: bool
    iterations: int
    max_iter: int
    magnitude: float


# --------------------------------------------------------------------------- Lorenz
def _float_param(a: Dict[str, Any], name: str) -> float:
    value = float(to_mp(a[name]))
    if not math.isfinite(value):
        raise ValueError(f"{name} must be finite")
    return value


def _lorenz_parts(a: Dict[str, Any]) -> Tuple[float, float, float, Tuple[float, float, float], float, float]:
    sigma = _float_param(a, "sigma")
    rho = _float_param(a, "rho")
    beta = _float_param(a, "beta")
    if sigma <= 0 or beta <= 0:
        raise ValueError("sigma and beta must be positive")
    initial = tuple(_float_param(a, f"initial_{i}") for i in (0, 1, 2))
    t0, t1 = _float_param(a, "t0"), _float_param(a, "t1")
    if not t1 > t0:
        raise ValueError("the final time must be after the initial time")
    if t1 - t0 > MAX_HORIZON:
        raise ValueError(f"the Lorenz horizon is capped at {MAX_HORIZON:g} time units")
    return sigma, rho, beta, initial, t0, t1


def _lorenz_rhs(sigma: float, rho: float, beta: float, x: float, y: float, z: float) -> Tuple[float, float, float]:
    return sigma * (y - x), x * (rho - z) - y, x * y - beta * z


def _rk4_steps(span: float) -> int:
    return max(2_000, min(200_000, int(round(span * 2_500))))


def _lorenz_rk4(sigma: float, rho: float, beta: float,
                initial: Tuple[float, float, float], t0: float, t1: float,
                steps: int) -> LorenzResult:
    h = (t1 - t0) / steps
    half = 0.5 * h
    sixth = h / 6
    x, y, z = initial
    xmin = xmax = x
    ymin = ymax = y
    zmin = zmax = z
    for _ in range(steps):
        k1x, k1y, k1z = sigma * (y - x), x * (rho - z) - y, x * y - beta * z
        x2, y2, z2 = x + half * k1x, y + half * k1y, z + half * k1z
        k2x, k2y, k2z = sigma * (y2 - x2), x2 * (rho - z2) - y2, x2 * y2 - beta * z2
        x3, y3, z3 = x + half * k2x, y + half * k2y, z + half * k2z
        k3x, k3y, k3z = sigma * (y3 - x3), x3 * (rho - z3) - y3, x3 * y3 - beta * z3
        x4, y4, z4 = x + h * k3x, y + h * k3y, z + h * k3z
        k4x, k4y, k4z = sigma * (y4 - x4), x4 * (rho - z4) - y4, x4 * y4 - beta * z4
        x += sixth * (k1x + 2 * k2x + 2 * k3x + k4x)
        y += sixth * (k1y + 2 * k2y + 2 * k3y + k4y)
        z += sixth * (k1z + 2 * k2z + 2 * k3z + k4z)
        if x < xmin: xmin = x
        if x > xmax: xmax = x
        if y < ymin: ymin = y
        if y > ymax: ymax = y
        if z < zmin: zmin = z
        if z > zmax: zmax = z
    if not (math.isfinite(x) and math.isfinite(y) and math.isfinite(z)):
        raise ArithmeticError("the trajectory left the floating-point range")
    return LorenzResult(
        sigma=sigma, rho=rho, beta=beta, t0=t0, t1=t1,
        final=(x, y, z), minimum=(xmin, ymin, zmin), maximum=(xmax, ymax, zmax),
        divergence=-(sigma + 1 + beta), steps=steps,
    )


def _lorenz_method(a: Dict[str, Any]) -> LorenzResult:
    sigma, rho, beta, initial, t0, t1 = _lorenz_parts(a)
    return _lorenz_rk4(sigma, rho, beta, initial, t0, t1, _rk4_steps(t1 - t0))


def _lorenz_scipy(a: Dict[str, Any]) -> LorenzResult:
    sigma, rho, beta, initial, t0, t1 = _lorenz_parts(a)
    try:
        from scipy.integrate import solve_ivp
    except ImportError as exc:  # pragma: no cover - scipy is a declared dependency
        raise RuntimeError("scipy is not installed") from exc
    solution = solve_ivp(
        lambda t, state: _lorenz_rhs(sigma, rho, beta, *state),
        (t0, t1), initial, method="DOP853", rtol=1e-12, atol=1e-14,
    )
    if not solution.success or solution.y.shape[1] == 0:
        raise RuntimeError(f"scipy integration failed: {solution.message}")
    xs, ys, zs = solution.y
    return LorenzResult(
        sigma=sigma, rho=rho, beta=beta, t0=t0, t1=t1,
        final=(float(xs[-1]), float(ys[-1]), float(zs[-1])),
        minimum=(float(xs.min()), float(ys.min()), float(zs.min())),
        maximum=(float(xs.max()), float(ys.max()), float(zs.max())),
        divergence=-(sigma + 1 + beta), steps=int(solution.t.size),
    )


def _same_lorenz(a: Any, b: Any) -> bool:
    if not isinstance(a, LorenzResult) or not isinstance(b, LorenzResult):
        return False
    if abs(a.t0 - b.t0) > 1e-12 or abs(a.t1 - b.t1) > 1e-12:
        return False
    # A relative 5e-4 band groups the two schemes up to the 25-unit cap while
    # refusing trajectories that have already diverged chaotically.
    return all(close(x, y, mp.mpf("5e-4")) for x, y in zip(a.final, b.final))


def _show_lorenz(r: Any) -> str:
    if not isinstance(r, LorenzResult):
        return str(r)
    final = ", ".join(f"{v:.8g}" for v in r.final)
    lo = ", ".join(f"{v:.6g}" for v in r.minimum)
    hi = ", ".join(f"{v:.6g}" for v in r.maximum)
    return (f"t {r.t0:g} -> {r.t1:g}: final \u2248 ({final}); "
            f"coordinate ranges [{lo}] to [{hi}]; "
            f"divergence {r.divergence:.8g}")


def _check_lorenz_bounded(a: Dict[str, Any], r: Any) -> Tuple[bool, str]:
    if not isinstance(r, LorenzResult):
        return False, "not a Lorenz result"
    values = r.final + r.minimum + r.maximum
    if not all(math.isfinite(v) for v in values):
        return False, "the trajectory contains a non-finite coordinate"
    largest = max(abs(v) for v in values)
    if largest > 1e6:
        return False, f"the trajectory left the bounded box (|coordinate| = {largest:.3g})"
    return True, f"all sampled coordinates stay finite (max |coordinate| = {largest:.3g})"


def _check_lorenz_stability(a: Dict[str, Any], r: Any) -> Tuple[bool, str]:
    if not isinstance(r, LorenzResult):
        return False, "not a Lorenz result"
    sigma, rho, beta, initial, t0, t1 = _lorenz_parts(a)
    base = _rk4_steps(t1 - t0)
    fine = _lorenz_rk4(sigma, rho, beta, initial, t0, t1, min(400_000, base * 2))
    ok = all(close(x, y, mp.mpf("5e-4")) for x, y in zip(r.final, fine.final))
    return ok, "a half-step RK4 re-integration stays within the stated 5e-4 tolerance"


def _check_lorenz_divergence(a: Dict[str, Any], r: Any) -> Tuple[bool, str]:
    if not isinstance(r, LorenzResult):
        return False, "not a Lorenz result"
    expected = -(r.sigma + 1 + r.beta)
    ok = abs(r.divergence - expected) <= 1e-9 * max(1.0, abs(expected))
    return ok, f"constant divergence equals -(sigma + 1 + beta) = {expected:.8g}"


REGISTRY.add(Operation(
    "lorenz",
    "Lorenz attractor trajectory over a finite horizon (numerical approximation)",
    [Method("scipy-dop853", "scipy", _lorenz_scipy),
     Method("rk4-fixed-step", "mathcore", _lorenz_method)],
    checks=[Check("bounded-orbit", _check_lorenz_bounded),
            Check("step-stability", _check_lorenz_stability),
            Check("divergence-invariant", _check_lorenz_divergence)],
    same=_same_lorenz,
    show=_show_lorenz,
    caveats=lambda a, v: [
        "numerical ODE integration (tolerance-limited); chaotic error growth means "
        "finite-horizon values are approximations, not proofs"
    ],
))


# --------------------------------------------------------------------------- Mandelbrot
def _mandelbrot_parts(a: Dict[str, Any]) -> Tuple[Fraction, Fraction, int]:
    real, imag = Fraction(a["real"]), Fraction(a["imag"])
    max_iter = int(a["max_iter"])
    if not 1 <= max_iter <= MAX_ITER:
        raise ValueError(f"max_iter must be between 1 and {MAX_ITER}")
    return real, imag, max_iter


def _mandelbrot_mp(a: Dict[str, Any]) -> MandelbrotResult:
    real, imag, max_iter = _mandelbrot_parts(a)
    with mp.workdps(DPS):
        c = mp.mpc(to_mp(real), to_mp(imag))
        z = mp.mpc(0)
        for n in range(1, max_iter + 1):
            z = z * z + c
            magnitude = abs(z)
            if magnitude > 2:
                return MandelbrotResult(real, imag, True, n, max_iter, float(magnitude))
        return MandelbrotResult(real, imag, False, max_iter, max_iter, float(abs(z)))


def _mandelbrot_double(a: Dict[str, Any]) -> MandelbrotResult:
    real, imag, max_iter = _mandelbrot_parts(a)
    c = complex(float(real), float(imag))
    z = 0j
    for n in range(1, max_iter + 1):
        z = z * z + c
        magnitude = abs(z)
        if magnitude > 2 or not math.isfinite(magnitude):
            return MandelbrotResult(real, imag, True, n, max_iter, float(magnitude))
    return MandelbrotResult(real, imag, False, max_iter, max_iter, float(abs(z)))


def _same_mandelbrot(a: Any, b: Any) -> bool:
    return (isinstance(a, MandelbrotResult) and isinstance(b, MandelbrotResult)
            and a.real == b.real and a.imag == b.imag
            and a.escaped == b.escaped and a.iterations == b.iterations
            and a.max_iter == b.max_iter)


def _mandelbrot_escape(real: Fraction, imag: Fraction, max_iter: int) -> Tuple[bool, int]:
    with mp.workdps(DPS):
        c = mp.mpc(to_mp(real), to_mp(imag))
        z = mp.mpc(0)
        for n in range(1, max_iter + 1):
            z = z * z + c
            if abs(z) > 2:
                return True, n
    return False, max_iter


def _show_mandelbrot(r: Any) -> str:
    if not isinstance(r, MandelbrotResult):
        return str(r)
    if r.imag == 0:
        point = f"{r.real.numerator}/{r.real.denominator}" if r.real.denominator != 1 else str(r.real.numerator)
    else:
        real = str(r.real.numerator) if r.real.denominator == 1 else f"{r.real.numerator}/{r.real.denominator}"
        imag = str(abs(r.imag.numerator)) if r.imag.denominator == 1 else f"{abs(r.imag.numerator)}/{r.imag.denominator}"
        point = f"{real} {'+' if r.imag > 0 else '-'} {imag}i"
    if r.escaped:
        return f"c = {point}: escaped at iteration {r.iterations} (|z| > 2, limit {r.max_iter})"
    return (f"c = {point}: did not escape within {r.max_iter} iterations "
            "(membership unknown; not a proof)")


def _check_mandelbrot_witness(a: Dict[str, Any], r: Any) -> Tuple[bool, str]:
    if not isinstance(r, MandelbrotResult):
        return False, "not a Mandelbrot result"
    escaped, iterations = _mandelbrot_escape(r.real, r.imag, r.max_iter)
    if escaped != r.escaped or iterations != r.iterations:
        return False, "an independent high-precision orbit disagrees with the escape count"
    if escaped:
        return True, f"first escape occurs exactly at iteration {iterations}"
    return True, f"the orbit stays bounded through all {r.max_iter} iterations (membership still unknown)"


def _check_mandelbrot_conjugate(a: Dict[str, Any], r: Any) -> Tuple[bool, str]:
    if not isinstance(r, MandelbrotResult):
        return False, "not a Mandelbrot result"
    escaped, iterations = _mandelbrot_escape(r.real, -r.imag, r.max_iter)
    ok = escaped == r.escaped and iterations == r.iterations
    return ok, "the conjugate point has the same escape classification"


REGISTRY.add(Operation(
    "mandelbrot",
    "Mandelbrot escape classification for a rational point (finite iteration limit)",
    [Method("mpmath-orbit", "mpmath", _mandelbrot_mp),
     Method("complex-double-orbit", "cpython", _mandelbrot_double)],
    checks=[Check("escape-witness", _check_mandelbrot_witness),
            Check("conjugate-symmetry", _check_mandelbrot_conjugate)],
    same=_same_mandelbrot,
    show=_show_mandelbrot,
    caveats=lambda a, v: [
        "finite-iteration classification: a detected escape is a witness "
        "(|z| > 2), but 'did not escape' within the limit is never a proof of "
        "membership in the Mandelbrot set"
    ],
))
