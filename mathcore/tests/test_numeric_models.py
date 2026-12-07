"""Honest numeric specialists: zeta, Lorenz and Mandelbrot.

These tests pin the two promises that make the tools trustworthy: known
answers where they exist, and an explicit approximation/limit caveat instead of
a plain VERIFIED badge for every numerical result.
"""
from __future__ import annotations

from fractions import Fraction

import mpmath as mp
import pytest

from mathcore import Orchestrator, PARTIAL, VERIFIED, ParseError
from mathcore.command import parse
from mathcore.ops_dynamics import LorenzResult, MandelbrotResult


@pytest.fixture(scope="module")
def orch():
    return Orchestrator()


def _cert(orch, text):
    return orch.ask(text).certificates[0]


def test_zeta_known_values(orch):
    cases = [
        ("zeta 2", mp.pi ** 2 / 6),
        ("zeta 0", mp.mpf(-1) / 2),
        ("zeta -1", mp.mpf(-1) / 12),
        ("zeta 3", mp.zeta(3)),
        ("zeta 0.5+14.134725i", mp.zeta(mp.mpc("0.5", "14.134725"))),
        ("zeta -2.5+3i", mp.zeta(mp.mpc("-2.5", "3"))),
    ]
    for text, expected in cases:
        cert = _cert(orch, text)
        assert cert.status == PARTIAL, (text, cert.status, cert.rejected, cert.errors)
        assert abs(cert.raw - expected) <= mp.mpf(10) ** -18 * max(1, abs(expected)), text
        assert any("numeric approximation" in caveat for caveat in cert.caveats), text


def test_zeta_rejects_pole_and_hostile_arguments(orch):
    with pytest.raises(ParseError, match="pole"):
        parse("zeta 1")
    with pytest.raises(ParseError, match="numeric"):
        parse("zeta x")
    with pytest.raises(ParseError, match="resource limit"):
        parse("zeta 1001")
    assert orch.answer("zeta 1").startswith("WITHHELD")
    assert orch.answer("zeta x").startswith("WITHHELD")


def test_lorenz_known_trajectory_and_invariant(orch):
    cert = _cert(orch, "lorenz from 0 to 5")
    assert cert.status == PARTIAL, (cert.status, cert.rejected, cert.errors)
    result = cert.raw
    assert isinstance(result, LorenzResult)
    assert result.divergence == pytest.approx(-(10 + 1 + 8 / 3))
    assert result.final == pytest.approx(
        (-6.5121137, -6.9740428, 23.92413), abs=5e-6
    )
    assert any("chaotic" in caveat for caveat in cert.caveats)
    assert "divergence -13.666667" in cert.value


def test_lorenz_parsing_and_horizon(orch):
    cmd = parse("lorenz sigma 10 rho 28 beta 8/3 initial 1 1 1 from 0 to 2")[0]
    assert cmd.op == "lorenz"
    assert cmd.args["t1"] == "2"
    with pytest.raises(ParseError, match="capped"):
        parse("lorenz from 0 to 26")
    with pytest.raises(ParseError, match="unrecognized"):
        parse("lorenz sigma 10 sigma 12")
    with pytest.raises(ParseError, match="after"):
        parse("lorenz from 5 to 5")
    assert orch.answer("lorenz from 0 to 26").startswith("WITHHELD")


@pytest.mark.parametrize(
    ("text", "escaped", "iterations"),
    [
        ("mandelbrot 0 0", False, 1000),
        ("mandelbrot -1 0", False, 1000),
        ("mandelbrot 1 0", True, 3),
        ("mandelbrot 2 0", True, 2),
        ("mandelbrot 50000 0", True, 1),
        ("mandelbrot 0.25 0 max 10", False, 10),
    ],
)
def test_mandelbrot_known_classifications(orch, text, escaped, iterations):
    cert = _cert(orch, text)
    assert cert.status == PARTIAL, (text, cert.status, cert.rejected, cert.errors)
    result = cert.raw
    assert isinstance(result, MandelbrotResult)
    assert result.escaped is escaped
    assert result.iterations == iterations
    assert any("finite-iteration" in caveat for caveat in cert.caveats)


def test_mandelbrot_complex_point_and_limits(orch):
    cert = _cert(orch, "mandelbrot -0.5+0.5i max 100")
    assert cert.status == PARTIAL
    assert cert.raw.real == Fraction(-1, 2)
    assert cert.raw.imag == Fraction(1, 2)
    with pytest.raises(ParseError, match="needs a point"):
        parse("mandelbrot")
    with pytest.raises(ParseError, match="between 1 and 100000"):
        parse("mandelbrot 0 0 max 0")
    with pytest.raises(ParseError, match="rational"):
        parse("mandelbrot sqrt(2)+0i")
    assert orch.answer("mandelbrot 0 0 max 0").startswith("WITHHELD")


def test_numeric_specialists_never_claim_plain_verified(orch):
    for text in ("zeta 2", "lorenz from 0 to 1", "mandelbrot 0 0 max 5"):
        cert = _cert(orch, text)
        assert cert.status == PARTIAL, (text, cert.status)
        assert cert.status != VERIFIED
        assert cert.caveats, text
