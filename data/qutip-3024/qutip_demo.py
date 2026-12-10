"""Adapt QuTiP's fidelity to QVerif's NumPy-array interface.

With qverif 1.0.0 and qutip 5.3.1 installed, run from scripts/:

    python -m qverif.ci --fuzz qutip_demo:fidelity --cases 30 --emit-repro ./repro

The failing check exits with status 1. Replay the emitted witness with
`PYTHONPATH=. python repro/repro.py` from the same directory.
"""

from qutip import Qobj, fidelity as qutip_fidelity


def fidelity(rho, sigma) -> float:
    return float(qutip_fidelity(Qobj(rho), Qobj(sigma)))
