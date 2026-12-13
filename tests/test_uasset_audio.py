"""Sounds kept inside Unreal .uasset files come out as plain .wav files under the names a game asks for."""
from __future__ import annotations

import io
import json
import struct
import wave
from pathlib import Path

import pytest
from click.testing import CliRunner

from factory.workers import uasset_audio


def _wav(frames: int = 480) -> bytes:
    out = io.BytesIO()
    with wave.open(out, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(48000)
        w.writeframes(struct.pack(f"<{frames}h", *([1000, -1000] * (frames // 2))))
    return out.getvalue()


def _asset(path: Path, body: bytes | None) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    head = b"\xc1\x83\x2a\x9e" + b"x" * 300 + b"OggS-not-this"  # the package header comes first
    path.write_bytes(head + (body or b"") + b"\x00" * 40)


def test_carve_returns_the_whole_wav_and_nothing_after_it(tmp_path):
    good = _wav()
    _asset(tmp_path / "a.uasset", good)
    assert uasset_audio.carve(tmp_path / "a.uasset") == good


def test_carve_gives_none_when_there_is_no_sound(tmp_path):
    _asset(tmp_path / "cue.uasset", None)
    assert uasset_audio.carve(tmp_path / "cue.uasset") is None


@pytest.fixture
def pack(tmp_path: Path) -> Path:
    root = tmp_path / "Pack/Content/Guns"
    for n in (1, 2, 3):
        _asset(root / f"Wavs/gun_rifle_shot_0{n}.uasset", _wav())
        _asset(root / f"Cues/gun_rifle_shot_0{n}_Cue.uasset", None)  # cues point at the waves: skipped
    _asset(root / "Wavs/gun_rifle_shot_silenced_01.uasset", _wav())
    _asset(root / "Wavs/bullet_flyby_01.uasset", _wav())
    _asset(root / "bullet_flyby_01.uasset", None)  # a stub of the same name with no sound in it
    _asset(tmp_path / "Pack/ContentMONO/Guns/Wavs/gun_rifle_shot_01.uasset", _wav(240))  # the same take again, in mono
    return tmp_path / "Pack"


def test_carve_set_names_each_sound_and_takes_only_whole_words(pack, tmp_path):
    out = tmp_path / "lib"
    made = uasset_audio.carve_set(pack, {"real_rifle": "gun_rifle_shot_[0-9]*", "whiz": "bullet_flyby_*"}, out)
    assert sorted(p.name for p in made["real_rifle"]) == ["real_rifle_01.wav", "real_rifle_02.wav", "real_rifle_03.wav"]
    assert [p.name for p in made["whiz"]] == ["whiz_01.wav"]
    with wave.open(str(out / "whiz_01.wav")) as w:
        assert w.getframerate() == 48000


def test_carve_set_says_which_name_found_nothing(pack, tmp_path):
    with pytest.raises(ValueError, match="nothing matches 'laser_\\*'"):
        uasset_audio.carve_set(pack, {"zap": "laser_*"}, tmp_path / "lib")


def test_command_reads_a_set_file(pack, tmp_path):
    from cli.asset_commands import sfx_carve

    spec = tmp_path / "set.json"
    spec.write_text(json.dumps({"real_rifle": "gun_rifle_shot_[0-9]*"}))
    out = tmp_path / "lib"
    res = CliRunner().invoke(sfx_carve, [str(pack), str(spec), str(out)])
    assert res.exit_code == 0, res.output
    assert "real_rifle: 3" in res.output
    assert len(list(out.glob("real_rifle_*.wav"))) == 3
