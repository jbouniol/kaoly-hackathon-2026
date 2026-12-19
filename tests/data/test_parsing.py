"""Guard the format boundaries between the two sites."""

import pytest

from examples.load_data import load_csv
from pipeline.normalize import EBP, cents, iso, minutes, scaled, siret


def test_raw_ebp_decimal_and_bom():
    first = load_csv(EBP)[0]
    assert first["N° pièce"] and cents(first["Total HT"]) == 114_000
    assert cents("1\u00a0140,09") == 114_009
    assert cents("1\u202f140.09") == 114_009
    assert cents("") is None and cents("0,00") == 0
    assert scaled("9,53", 1000) == 9530
    assert scaled("", 1000) is None
    with pytest.raises(ValueError):
        cents("1,001")


def test_dates_and_minutes_are_not_floats():
    assert (
        iso("03/12/26") == iso("03/12/2026") == iso("2026-12-03 09:45") == "2026-12-03"
    )
    assert iso("") is None
    assert [minutes(v) for v in ("1h16", "0h34", "45", "", "-59", "2h60")] == [
        76,
        34,
        45,
        None,
        None,
        None,
    ]


def test_siret_preserves_leading_zeroes_and_rejects_damaged_values():
    assert siret(" 087 502 288\u00a041958") == "08750228841958"
    assert all(siret(v) is None for v in ("", "1234", "0875022884195X"))
