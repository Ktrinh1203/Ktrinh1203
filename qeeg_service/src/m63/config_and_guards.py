HB44_LEADS: tuple[str, ...] = ("FP1", "FP2", "F7", "F8", "T5", "T6", "O1", "O2")
BIPOLAR_PAIRS: tuple[tuple[int, int], ...] = (
    (0, 1),  # 0: FP1 - FP2 (transverse prefrontal)
    (2, 3),  # 1: F7 - F8   (transverse anterior temporal)
    (4, 5),  # 2: T5 - T6   (transverse posterior temporal)
    (6, 7),  # 3: O1 - O2   (transverse occipital)
    (0, 2),  # 4: FP1 - F7  (local left anterior)
    (1, 3),  # 5: FP2 - F8  (local right anterior)
    (4, 6),  # 6: T5 - O1   (local left posterior)
    (5, 7),  # 7: T6 - O2   (local right posterior)
    (0, 6),  # 8: FP1 - O1  (longitudinal left fronto-occipital)
    (1, 7),  # 9: FP2 - O2  (longitudinal right fronto-occipital)
    (2, 4),  # 10: F7 - T5  (longitudinal left temporal)
    (3, 5),  # 11: F8 - T6  (longitudinal right temporal)
    (2, 5),  # 12: F7 - T6  (diagonal L->R)
    (3, 4),  # 13: F8 - T5  (diagonal R->L)
)
FS: int = 128
SEG_SEC: int = 5
SEG_LEN: int = FS * SEG_SEC
BLOCK_SEGS: int = 8
NARROW_BANDS: tuple[tuple[float, float], ...] = (
    (1.0, 2.5),
    (2.5, 4.0),
    (4.0, 6.0),
    (6.0, 8.0),
    (8.0, 10.5),
    (10.5, 13.0),
    (13.0, 20.0),
    (20.0, 30.0),
    (30.0, 42.0),
)
COV_BANDS: tuple[tuple[float, float], ...] = (
    (1.0, 4.0),
    (4.0, 8.0),
    (8.0, 10.5),
    (10.5, 13.0),
    (13.0, 22.0),
    (22.0, 40.0),
)
CONN_BANDS: tuple[tuple[float, float], ...] = (
    (1.0, 4.0),
    (4.0, 8.0),
    (8.0, 13.0),
    (13.0, 22.0),
    (22.0, 35.0),
)
CONN_PAIRS: tuple[tuple[int, int], ...] = (
    (0, 1), (2, 3), (4, 5), (6, 7),
    (0, 6), (1, 7), (2, 4), (3, 5),
)
