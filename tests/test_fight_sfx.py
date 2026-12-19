import numpy as np
import soundfile as sf

from factory.workers import fight_sfx
from factory.workers.sfx_library import SR


def _burst(path, secs, seed, tone=0.0):
    rng = np.random.default_rng(seed)
    t = np.arange(int(secs * SR)) / SR
    x = (rng.standard_normal(len(t)) + np.sin(2 * np.pi * 200 * t) * tone) * np.exp(-t / 0.05)
    x = np.concatenate([np.zeros(int(0.02 * SR)), x])
    sf.write(path, (x / np.abs(x).max() * 0.8).astype(np.float32), SR)


def _low_share(x):
    spec = np.abs(np.fft.rfft(x)) ** 2
    hz = np.fft.rfftfreq(len(x), 1 / SR)
    return spec[hz < 120].sum() / spec.sum()


def test_every_tier_gets_its_variants_peaking_under_full_scale(tmp_path):
    for k in range(2):
        _burst(tmp_path / f"punch_{k + 1:02d}.wav", 0.4, k, tone=1)
    _burst(tmp_path / "gore_hit_01.wav", 0.3, 5)
    _burst(tmp_path / "war_boom_01.wav", 1.0, 6)
    made = fight_sfx.build(tmp_path)
    assert set(made) == set(fight_sfx.TIERS)
    for paths in made.values():
        assert len(paths) == fight_sfx.VARIANTS
        for p in paths:
            x, sr = sf.read(p)
            assert sr == SR and 0.5 < np.abs(x).max() <= 0.9
            assert abs(x[-1]) < 0.01  # faded out, no click


def test_a_heavier_tier_is_longer_and_carries_more_low_end(tmp_path):
    _burst(tmp_path / "punch_01.wav", 0.4, 1, tone=1)
    made = fight_sfx.build(tmp_path)
    light, heavy, crit = (sf.read(made[t][0])[0] for t in ("light", "heavy", "crit"))
    assert len(light) < len(heavy) < len(crit)
    assert _low_share(light) < _low_share(heavy)


def test_no_punches_says_what_to_do(tmp_path):
    try:
        fight_sfx.build(tmp_path)
    except SystemExit as e:
        assert "punch" in str(e)
    else:
        raise AssertionError("expected SystemExit")


def _centroid(x):
    spec = np.abs(np.fft.rfft(x)) ** 2
    hz = np.fft.rfftfreq(len(x), 1 / SR)
    return (spec * hz).sum() / spec.sum()


def test_whiffs_swish_shorter_and_higher_for_a_light_blow(tmp_path):
    made = fight_sfx.whiffs(tmp_path)
    assert set(made) == set(fight_sfx.WHIFFS)
    for paths in made.values():
        assert len(paths) == fight_sfx.VARIANTS
        for p in paths:
            x, sr = sf.read(p)
            assert sr == SR and 0.5 < np.abs(x).max() <= 0.9
            assert abs(x[0]) < 0.02 and abs(x[-1]) < 0.02  # swells in and out: no click either end
    light, heavy = (sf.read(made[t][0])[0] for t in ("light", "heavy"))
    assert len(light) < len(heavy)
    assert _centroid(light) > _centroid(heavy) * 1.5
    # the swell peaks before the middle: a blow cuts the air, then trails off
    env = np.abs(heavy)
    assert np.argmax(np.convolve(env, np.ones(480) / 480, "same")) < len(heavy) * 0.5
