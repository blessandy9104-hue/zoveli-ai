"""Special functions with explicit numeric-accuracy limits.

The Riemann zeta operation is a *numeric* specialist: it returns an
approximation, never a claim that an unsolved identity or the Riemann
hypothesis has been proved.  Two independent algorithms (mpmath's
implementation and a hand-written Euler-Maclaurin sum) must agree, and
witness checks probe the reflection formula, conjugate symmetry and, for
real arguments above 1, the Dirichlet-series tail.
"""
from __future__ import annotations

from typing import Any, Dict, Tuple

import mpmath as mp

from .framework import REGISTRY, Check, Method, Operation
from .numeric import close, fmt_mp, to_mp

DPS = 80
MAX_COMPONENT = 1000


def _limit(a: Dict[str, Any], what: str) -> Any:
    s = to_mp(a["s"])
    if not mp.isfinite(mp.re(s)) or not mp.isfinite(mp.im(s)):
        raise ValueError(f"{what} needs a finite argument")
    if abs(mp.re(s)) > MAX_COMPONENT or abs(mp.im(s)) > MAX_COMPONENT:
        raise ValueError(f"{what} argument exceeds the resource limit")
    if s == 1:
        raise ValueError(f"{what} has a pole at s = 1")
    return s


def _rising(s: Any, n: int) -> Any:
    value = mp.mpf(1)
    for k in range(n):
        value *= s + k
    return value


def _zeta_euler_maclaurin(s: Any) -> Any:
    """Euler-Maclaurin continuation, independent of ``mp.zeta``."""
    with mp.workdps(DPS):
        # More imaginary part needs a longer initial segment and more
        # Bernoulli terms.  The caps keep a hostile request bounded.
        im = abs(mp.im(s))
        n = min(700, max(80, 80 + int(2 * im)))
        m = 50 if im > 300 else 30
        total = mp.fsum(mp.power(k, -s) for k in range(1, n))
        total += mp.power(n, 1 - s) / (s - 1)
        total += mp.power(n, -s) / 2
        for k in range(1, m + 1):
            total += (
                mp.bernoulli(2 * k)
                / mp.factorial(2 * k)
                * _rising(s, 2 * k - 1)
                * mp.power(n, -s - 2 * k + 1)
            )
        return +total


def _zeta_manual_value(s: Any) -> Any:
    """Closed forms where they exist, Euler-Maclaurin elsewhere."""
    with mp.workdps(DPS):
        if mp.im(s) == 0 and mp.re(s) == int(mp.re(s)):
            n = int(mp.re(s))
            if n < 0:
                # zeta(-n) = (-1)^n B_(n+1)/(n+1) with B1 = -1/2.
                return (-1) ** (-n) * mp.bernoulli(-n + 1) / (-n + 1)
            if n == 0:
                return mp.mpf(-1) / 2
            if n % 2 == 0:
                half = n // 2
                return (
                    (-1) ** (half + 1)
                    * mp.bernoulli(n)
                    * mp.power(2 * mp.pi, n)
                    / (2 * mp.factorial(n))
                )
        if mp.re(s) > 0:
            return _zeta_euler_maclaurin(s)
        reflected = 1 - s
        return (
            mp.power(2, s)
            * mp.power(mp.pi, s - 1)
            * mp.sin(mp.pi * s / 2)
            * mp.gamma(reflected)
            * _zeta_manual_value(reflected)
        )


def _zeta_manual(a: Dict[str, Any]) -> Any:
    return _zeta_manual_value(_limit(a, "zeta"))


def _zeta_mpmath(a: Dict[str, Any]) -> Any:
    s = _limit(a, "zeta")
    with mp.workdps(DPS):
        return mp.zeta(s)


def _same_zeta(a: Any, b: Any) -> bool:
    return close(a, b, mp.mpf(10) ** -20)


def _show_zeta(value: Any) -> str:
    return "\u2248 " + fmt_mp(value, 20)


def _check_reflection(a: Dict[str, Any], value: Any) -> Tuple[bool, str]:
    s = _limit(a, "zeta")
    if mp.im(s) == 0 and mp.re(s) == int(mp.re(s)):
        return True, "integer argument: reflection formula has a removable limit (skipped)"
    with mp.workdps(DPS):
        rhs = (
            mp.power(2, s)
            * mp.power(mp.pi, s - 1)
            * mp.sin(mp.pi * s / 2)
            * mp.gamma(1 - s)
            * mp.zeta(1 - s)
        )
        ok = close(value, rhs, mp.mpf(10) ** -20)
    return ok, "zeta(s) agrees with the reflection formula"


def _check_conjugate(a: Dict[str, Any], value: Any) -> Tuple[bool, str]:
    s = _limit(a, "zeta")
    with mp.workdps(DPS):
        rhs = mp.conj(mp.zeta(mp.conj(s)))
        ok = close(value, rhs, mp.mpf(10) ** -20)
    return ok, "zeta(conj(s)) = conj(zeta(s))"


def _check_series_tail(a: Dict[str, Any], value: Any) -> Tuple[bool, str]:
    s = _limit(a, "zeta")
    if mp.im(s) != 0 or mp.re(s) <= 1:
        return True, "Dirichlet tail check applies only to real s > 1 (skipped)"
    with mp.workdps(DPS):
        n = 500
        partial = mp.fsum(mp.power(k, -s) for k in range(1, n))
        tail_bound = mp.power(n, 1 - s) / (s - 1)
        ok = abs(value - partial) <= 2 * tail_bound
    return ok, "value lies within the Euler-Maclaurin tail bound of the 500-term sum"


REGISTRY.add(Operation(
    "zeta",
    "Riemann zeta function at a numeric complex argument (approximation)",
    [Method("mpmath-zeta", "mpmath", _zeta_mpmath),
     Method("euler-maclaurin", "mathcore", _zeta_manual)],
    checks=[Check("reflection-formula", _check_reflection),
            Check("conjugate-symmetry", _check_conjugate),
            Check("dirichlet-tail", _check_series_tail)],
    same=_same_zeta,
    show=_show_zeta,
    caveats=lambda a, v: [
        "numeric approximation to 20 significant digits; not a closed-form proof "
        "or a claim about the Riemann hypothesis"
    ],
))
