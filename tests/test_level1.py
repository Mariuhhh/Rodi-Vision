from core.level1 import parse_tire_code


def test_rodi_slide_example():
    res = parse_tire_code("205/55 R16 91V M+S DOT 4B2X 3423")
    assert res.amplada_mm == 205
    assert res.perfil_pct == 55
    assert res.construccio == "R"
    assert res.llanta_polzades == 16
    assert res.index_carrega == 91
    assert res.carrega_max_kg == 615
    assert res.codi_velocitat == "V"
    assert res.velocitat_max_kmh == 240
    assert res.dot_setmana == 34
    assert res.dot_any == 2023
    assert res.antiguitat_anys == 3
    assert "M+S" in res.marcatges_extra