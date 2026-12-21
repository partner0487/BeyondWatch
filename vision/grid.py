"""禁用英雄投票畫面（1920x1080）的英雄格子位置與名稱，用來切出遊戲內頭像模板。"""
TANK = [['dva', 'orisa', 'ramattra', 'doomfist'],
        ['zarya', 'mauga', 'junker-queen', 'winston'],
        ['wrecking-ball', 'reinhardt', 'sigma', 'roadhog'],
        [None, None, 'domina', 'hazard']]
DPS = [['hanzo', 'cassidy', 'echo', 'emre', 'bastion', 'soldier-76'],
       ['anran', 'freja', 'torbjorn', 'venture', 'vendetta', 'reaper'],
       ['pharah', 'genji', 'junkrat', 'tracer', 'symmetra', 'sojourn'],
       ['mei', 'ashe', 'sierra', 'sombra', 'widowmaker']]  # 第 4 排置中，往右半格
SUPPORT = [['illari', 'lucio', 'mercy', 'ana'],
           ['baptiste', 'brigitte', 'wuyang', 'juno'],
           ['mizuki', 'lifeweaver', 'zenyatta', 'moira'],
           ['kiriko', 'jetpack-cat']]
ROW_Y = [323, 434, 545, 656]
CELL = 77  # 頭像區（不含名字）


def cells():
    """[(hero_id, x, y)]：頭像左上角"""
    out = []
    for grid, x0, step, half_last in ((TANK, 362, 80.67, False), (DPS, 718, 81.0, True), (SUPPORT, 1238, 80.67, False)):
        for r, row in enumerate(grid):
            for c, h in enumerate(row):
                if h is None:
                    continue
                x = x0 + (c + (0.5 if half_last and r == 3 else 0)) * step
                out.append((h, round(x), ROW_Y[r]))
    return out
