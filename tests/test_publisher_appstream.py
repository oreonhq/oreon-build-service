from pathlib import Path

from oreon_build.services.publisher import _appstream_origin, _repodata_has_appstream


def test_appstream_origin_sanitizes_prefix() -> None:
    assert _appstream_origin("oreon-11-rp1/stable/x86_64") == "oreon-11-rp1-stable-x86_64"


def test_repodata_has_appstream_requires_catalog_and_icons(tmp_path: Path) -> None:
    repodata = tmp_path / "repodata"
    repodata.mkdir()
    (repodata / "repomd.xml").write_text(
        "<?xml version='1.0'?><repomd xmlns='http://linux.duke.edu/metadata/repo'>"
        "<data type='appstream'><location href='repodata/abc-appstream.xml.gz'/></data>"
        "<data type='appstream-icons'><location href='repodata/def-appstream-icons.tar.gz'/></data>"
        "</repomd>"
    )
    assert _repodata_has_appstream(repodata) is False
    (repodata / "abc-appstream.xml.gz").write_bytes(b"xml")
    (repodata / "def-appstream-icons.tar.gz").write_bytes(b"icons")
    assert _repodata_has_appstream(repodata) is True
