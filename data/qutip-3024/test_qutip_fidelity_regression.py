import numpy as np
import qutip


def rank_deficient_state():
    # QVerif reduced this failing state from dimension 6 to 3.
    return qutip.Qobj(np.array([
        [0.07155568763457103, -0.12966581490964907, -0.22276051635227315],
        [-0.12966581490964907, 0.23496697623880172, 0.4036635638248921],
        [-0.22276051635227315, 0.4036635638248921, 0.6934773361266272],
    ]))


def test_rank_deficient_self_fidelity():
    rho = rank_deficient_state()
    assert np.isclose(qutip.fidelity(rho, rho), 1.0, atol=1e-12, rtol=0)


def test_rank_deficient_bures_distance_is_finite():
    rho = rank_deficient_state()
    assert np.isfinite(qutip.bures_dist(rho, rho))
