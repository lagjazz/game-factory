"""A chapter's route must be open from end to end for a body as wide as the runtime keeps it."""
from factory.pipelines.brawler_walk import route_break

ROUTE = [[0, 0], [60, 0]]


def test_two_pieces_that_barely_overlap_leave_an_unseen_wall():
    walk = [{"rect": [-6, -3, 40.4, 3]}, {"rect": [39.8, -3, 66, 3]}]
    x, y = route_break({"route": ROUTE, "walk": walk})
    assert 40.0 <= x <= 40.2 and y == 0


def test_pieces_that_overlap_well_are_open():
    assert route_break({"route": ROUTE, "walk": [{"rect": [-6, -3, 41, 3]}, {"rect": [39.8, -3, 66, 3]}]}) is None


def test_lanes_paths_and_plazas_count():
    assert route_break({"route": ROUTE}) is None
    walk = [{"path": [[-1, 0], [30, 0]], "width": 4}, {"circle": [33, 0], "r": 6}, {"rect": [66, 3, 36, -3]}]
    assert route_break({"route": ROUTE, "walk": walk}) is None
