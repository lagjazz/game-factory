import numpy as np
import pytest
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


def _take(path, lead, swell, gap=0.0, second=0.0, sr=SR, seed=0):
    """A generated whoosh take: silence, one swell of `swell` seconds, then (after `gap`) a smaller second one."""
    rng = np.random.default_rng(seed)

    def bump(secs, gain):
        t = np.linspace(0, 1, int(secs * sr))
        return rng.standard_normal(len(t)) * np.sin(np.pi * t) ** 2 * gain

    x = np.concatenate([rng.standard_normal(int(lead * sr)) * 1e-3, bump(swell, 0.6)])
    if second:
        x = np.concatenate([x, np.zeros(int(gap * sr)), bump(second, 0.3)])
    x = np.concatenate([x, rng.standard_normal(int(0.3 * sr)) * 1e-3])
    sf.write(path, x.astype(np.float32), sr)


def test_whiffs_are_cut_from_recorded_takes_one_swell_each(tmp_path):
    takes, lib = tmp_path / "takes", tmp_path / "lib"
    takes.mkdir()
    lib.mkdir()
    for k in range(fight_sfx.VARIANTS + 1):
        _take(takes / f"light_{k}.wav", 0.3, 0.09, gap=0.4, second=0.1, seed=k)
        _take(takes / f"medium_{k}.wav", 0.2, 0.18, seed=k)
        _take(takes / f"heavy_{k}.wav", 0.1, 0.9, sr=44100, seed=k)  # longer than a heavy swish may be
    made = fight_sfx.whiffs(lib, takes)
    assert set(made) == set(fight_sfx.WHIFFS)
    for tier, paths in made.items():
        assert len(paths) == fight_sfx.VARIANTS
        for p in paths:
            x, sr = sf.read(p)
            assert sr == SR and 0.5 < np.abs(x).max() <= 0.9
            assert abs(x[0]) < 0.02 and abs(x[-1]) < 0.02  # no click either end
            assert len(x) <= fight_sfx.WHIFFS[tier] * SR + 1
    light = sf.read(made["light"][0])[0]
    assert len(light) < 0.25 * SR  # the silence before and the second swell after are gone
    env = np.convolve(np.abs(light), np.ones(240) / 240, "same")
    assert np.argmax(env) < len(light) * 0.6  # it plays on the strike frame: the swell comes at once


def test_whiffs_need_their_takes(tmp_path):
    with pytest.raises(FileNotFoundError, match="whoosh takes light"):
        fight_sfx.whiffs(tmp_path, tmp_path)


def _hiss_share(x):
    spec = np.abs(np.fft.rfft(x)) ** 2
    hz = np.fft.rfftfreq(len(x), 1 / SR)
    return spec[hz > 4000].sum() / spec.sum()


def _hit_sources(lib):
    for k in range(4):  # white-noise bursts: as bright as a source can be
        _burst(lib / f"punch_light_{k + 1:02d}.wav", 0.25, k)
        _burst(lib / f"punch_deep_{k + 1:02d}.wav", 0.3, 10 + k, tone=1)
        _burst(lib / f"punch_huge_{k + 1:02d}.wav", 0.35, 20 + k, tone=1)
        _burst(lib / f"thud_deep_{k + 1:02d}.wav", 0.5, 30 + k, tone=2)


def test_layered_hits_carry_no_hiss_whatever_the_takes(tmp_path):
    _hit_sources(tmp_path)
    made = fight_sfx.hits(tmp_path)
    assert set(made) == set(fight_sfx.HITS)
    for tier, paths in made.items():
        assert len(paths) == fight_sfx.VARIANTS
        for p in paths:
            x, sr = sf.read(p)
            assert p.name.startswith(f"hit_{tier}_")
            assert sr == SR and 0.5 < np.abs(x).max() <= 0.9
            assert abs(x[-1]) < 0.01
            assert _hiss_share(x) < 0.02, (p.name, _hiss_share(x))  # a punch lands low: no sharp high-frequency hiss


def test_heavier_hits_last_longer_and_sit_lower(tmp_path):
    _hit_sources(tmp_path)
    made = fight_sfx.hits(tmp_path)
    x = {t: sf.read(made[t][0])[0] for t in fight_sfx.HITS}
    assert len(x["light"]) < len(x["medium"]) < len(x["heavy"]) < len(x["crit"])
    assert _low_share(x["light"]) < _low_share(x["heavy"]) < _low_share(x["crit"])


def test_hits_name_the_takes_they_need(tmp_path):
    with pytest.raises(FileNotFoundError, match="punch_deep"):
        fight_sfx.hits(tmp_path)


def test_a_prop_smash_is_a_wooden_thud_then_its_pieces(tmp_path):
    for k in range(4):
        _burst(tmp_path / f"wood_hit_{k + 1:02d}.wav", 0.3, 40 + k, tone=1)
        _burst(tmp_path / f"wood_bits_{k + 1:02d}.wav", 0.6, 50 + k)
    made = fight_sfx.smashes(tmp_path)
    assert set(made) == {"prop_smash", "prop_knock"}
    for name, paths in made.items():
        assert len(paths) == fight_sfx.VARIANTS
        for p in paths:
            x, sr = sf.read(p)
            assert p.name.startswith(name + "_") and sr == SR
            assert 0.5 < np.abs(x).max() <= 0.9 and abs(x[-1]) < 0.01
            assert _hiss_share(x) < 0.05, (p.name, _hiss_share(x))  # wood, not a hiss
    smash, knock = (sf.read(made[n][0])[0] for n in ("prop_smash", "prop_knock"))
    assert len(smash) > len(knock)  # the pieces fall after the blow


def test_smashes_name_the_takes_they_need(tmp_path):
    with pytest.raises(FileNotFoundError, match="wood_hit"):
        fight_sfx.smashes(tmp_path)
