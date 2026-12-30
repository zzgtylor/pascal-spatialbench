from __future__ import annotations
import math
from typing import Any

Point2D = tuple[float, float]


def polygon_signed_area(pts: list[Point2D]) -> float:
    if len(pts) < 3:
        return 0.0
    acc = 0.0
    n = len(pts)
    for i in range(n):
        x1, z1 = pts[i]
        x2, z2 = pts[(i + 1) % n]
        acc += x1 * z2 - x2 * z1
    return 0.5 * acc


def polygon_area(pts: list[Point2D]) -> float:
    return abs(polygon_signed_area(pts))


def polygon_bounds(pts: list[Point2D]) -> tuple[float, float, float, float]:
    xs = [p[0] for p in pts]
    zs = [p[1] for p in pts]
    return (min(xs), min(zs), max(xs), max(zs))


def clean_collinear_vertices(pts: list[Point2D], eps: float = 1e-5) -> list[Point2D]:
    dedup: list[Point2D] = []
    for p in pts:
        if not dedup or math.hypot(p[0] - dedup[-1][0], p[1] - dedup[-1][1]) > eps:
            dedup.append(p)
    if len(dedup) > 1 and math.hypot(dedup[0][0] - dedup[-1][0], dedup[0][1] - dedup[-1][1]) <= eps:
        dedup.pop()
    if len(dedup) < 3:
        return dedup
    cleaned: list[Point2D] = []
    n = len(dedup)
    for i in range(n):
        prev_p = dedup[(i - 1) % n]
        curr_p = dedup[i]
        next_p = dedup[(i + 1) % n]
        v1 = (curr_p[0] - prev_p[0], curr_p[1] - prev_p[1])
        v2 = (next_p[0] - curr_p[0], next_p[1] - curr_p[1])
        l1 = math.hypot(v1[0], v1[1])
        l2 = math.hypot(v2[0], v2[1])
        if l1 <= eps or l2 <= eps:
            continue
        cross = abs(v1[0] * v2[1] - v1[1] * v2[0]) / (l1 * l2)
        dot = (v1[0] * v2[0] + v1[1] * v2[1]) / (l1 * l2)
        if cross <= 1e-4 and dot > 0:
            continue
        cleaned.append(curr_p)
    return cleaned


def inset_polygon(pts_raw: list[Point2D], inset_dist: float) -> list[Point2D]:
    pts = clean_collinear_vertices(pts_raw)
    if len(pts) < 3 or inset_dist <= 0:
        return pts
    signed = polygon_signed_area(pts)
    if abs(signed) < 1e-6:
        return []
    sign = 1.0 if signed > 0 else -1.0
    n = len(pts)
    lines: list[tuple[Point2D, Point2D]] = []
    for i in range(n):
        p1 = pts[i]
        p2 = pts[(i + 1) % n]
        dx = p2[0] - p1[0]
        dz = p2[1] - p1[1]
        seg_len = math.hypot(dx, dz)
        if seg_len < 1e-7:
            continue
        nx = sign * (-dz / seg_len)
        nz = sign * (dx / seg_len)
        q1 = (p1[0] + nx * inset_dist, p1[1] + nz * inset_dist)
        q2 = (p2[0] + nx * inset_dist, p2[1] + nz * inset_dist)
        lines.append((q1, q2))
    m = len(lines)
    if m < 3:
        return []
    result: list[Point2D] = []
    for i in range(m):
        a1, a2 = lines[(i - 1) % m]
        b1, b2 = lines[i]
        dax = a2[0] - a1[0]
        daz = a2[1] - a1[1]
        dbx = b2[0] - b1[0]
        dbz = b2[1] - b1[1]
        denom = dax * dbz - daz * dbx
        if abs(denom) < 1e-8:
            result.append(b1)
        else:
            t = ((b1[0] - a1[0]) * dbz - (b1[1] - a1[1]) * dbx) / denom
            ix = a1[0] + t * dax
            iz = a1[1] + t * daz
            result.append((ix, iz))
    min_x, min_z, max_x, max_z = polygon_bounds(pts)
    if max_x - min_x <= 2 * inset_dist or max_z - min_z <= 2 * inset_dist:
        return []
    for rx, rz in result:
        if rx < min_x - 0.5 or rx > max_x + 0.5 or rz < min_z - 0.5 or rz > max_z + 0.5:
            return []
    if polygon_signed_area(result) * signed <= 0:
        return []
    return result


def point_in_polygon(pt: Point2D, poly: list[Point2D]) -> bool:
    if len(poly) < 3:
        return False
    px, pz = pt
    inside = False
    n = len(poly)
    for i in range(n):
        x1, z1 = poly[i]
        x2, z2 = poly[(i + 1) % n]
        if (z1 > pz) != (z2 > pz):
            x_int = (x2 - x1) * (pz - z1) / (z2 - z1 + 1e-15) + x1
            if px < x_int:
                inside = not inside
    return inside


def point_to_segment_dist(pt: Point2D, a: Point2D, b: Point2D) -> float:
    px, pz = pt
    ax, az = a
    bx, bz = b
    dx = bx - ax
    dz = bz - az
    len_sq = dx * dx + dz * dz
    if len_sq < 1e-12:
        return math.hypot(px - ax, pz - az)
    t = max(0.0, min(1.0, ((px - ax) * dx + (pz - az) * dz) / len_sq))
    proj_x = ax + t * dx
    proj_z = az + t * dz
    return math.hypot(px - proj_x, pz - proj_z)


def dist_to_polygon_edges(pt: Point2D, poly: list[Point2D]) -> float:
    if len(poly) < 3:
        return 0.0
    best = float("inf")
    n = len(poly)
    for i in range(n):
        d = point_to_segment_dist(pt, poly[i], poly[(i + 1) % n])
        if d < best:
            best = d
    return best


def signed_dist_to_aabb(pt: Point2D, box: tuple[float, float, float, float]) -> float:
    px, pz = pt
    min_x, min_z, max_x, max_z = box
    dx = max(min_x - px, 0.0, px - max_x)
    dz = max(min_z - pz, 0.0, pz - max_z)
    if dx > 0.0 or dz > 0.0:
        return math.hypot(dx, dz)
    inside_depth = min(px - min_x, max_x - px, pz - min_z, max_z - pz)
    return -inside_depth


def normalize_angle(angle: float) -> float:
    two_pi = 2.0 * math.pi
    res = angle % two_pi
    return res + two_pi if res < 0 else res


def angle_in_arc(angle: float, start_angle: float, end_angle: float) -> bool:
    a = normalize_angle(angle)
    s = normalize_angle(start_angle)
    e = normalize_angle(end_angle)
    if s <= e:
        return s - 1e-6 <= a <= e + 1e-6
    return a >= s - 1e-6 or a <= e + 1e-6


def sector_aabb_overlap_m(
    hinge: Point2D,
    radius: float,
    start_angle: float,
    end_angle: float,
    box: tuple[float, float, float, float],
) -> float:
    hx, hz = hinge
    min_x, min_z, max_x, max_z = box
    if max_x < hx - radius or min_x > hx + radius or max_z < hz - radius or min_z > hz + radius:
        return 0.0
    max_pen = 0.0
    steps = 14
    for ix in range(steps + 1):
        px = min_x + (max_x - min_x) * (ix / steps)
        for iz in range(steps + 1):
            pz = min_z + (max_z - min_z) * (iz / steps)
            dx = px - hx
            dz = pz - hz
            dist = math.hypot(dx, dz)
            if dist <= 1e-6:
                max_pen = max(max_pen, radius)
                continue
            if dist < radius - 1e-4:
                ang = math.atan2(dz, dx)
                if angle_in_arc(ang, start_angle, end_angle):
                    max_pen = max(max_pen, radius - dist)
    ray_angles = [
        start_angle + (end_angle - start_angle) * (k / 16.0)
        for k in range(17)
    ]
    for ang in ray_angles:
        for r_frac in (0.25, 0.5, 0.75, 0.9, 0.98):
            rr = radius * r_frac
            qx = hx + rr * math.cos(ang)
            qz = hz + rr * math.sin(ang)
            if min_x < qx < max_x and min_z < qz < max_z:
                max_pen = max(max_pen, radius - rr)
    return round(max_pen, 4)


def sector_sector_overlap_m(
    h1: Point2D,
    r1: float,
    s1: float,
    e1: float,
    h2: Point2D,
    r2: float,
    s2: float,
    e2: float,
) -> float:
    center_dist = math.hypot(h1[0] - h2[0], h1[1] - h2[1])
    if center_dist >= r1 + r2 - 1e-4 or center_dist < 1e-4:
        return 0.0
    max_pen = 0.0
    for k in range(13):
        ang = s1 + (e1 - s1) * (k / 12.0)
        for frac in (0.4, 0.7, 0.95):
            px = h1[0] + r1 * frac * math.cos(ang)
            pz = h1[1] + r1 * frac * math.sin(ang)
            d2 = math.hypot(px - h2[0], pz - h2[1])
            if d2 < r2 - 1e-3:
                ang2 = math.atan2(pz - h2[1], px - h2[0])
                if angle_in_arc(ang2, s2, e2):
                    max_pen = max(max_pen, r2 - d2)
    return round(max_pen, 4)


def find_max_inscribed_circle(
    inner_poly: list[Point2D],
    fixture_boxes: list[tuple[float, float, float, float]],
) -> tuple[float, float, float]:
    if len(inner_poly) < 3:
        return (0.0, 0.0, 0.0)
    min_x, min_z, max_x, max_z = polygon_bounds(inner_poly)
    if max_x <= min_x or max_z <= min_z:
        return ((min_x + max_x) * 0.5, (min_z + max_z) * 0.5, 0.0)

    is_axis_rect = (
        len(inner_poly) == 4
        and abs(polygon_area(inner_poly) - (max_x - min_x) * (max_z - min_z)) < 1e-3
    )

    def clearance_at(px: float, pz: float) -> float:
        if is_axis_rect:
            if px <= min_x or px >= max_x or pz <= min_z or pz >= max_z:
                return -1.0
            r = min(px - min_x, max_x - px, pz - min_z, max_z - pz)
        else:
            if not point_in_polygon((px, pz), inner_poly):
                return -1.0
            r = dist_to_polygon_edges((px, pz), inner_poly)
        for fbox in fixture_boxes:
            df = signed_dist_to_aabb((px, pz), fbox)
            if df <= 0.0:
                return -1.0
            if df < r:
                r = df
        return r

    nx = min(26, max(6, int(math.ceil((max_x - min_x) / 0.16))))
    nz = min(26, max(6, int(math.ceil((max_z - min_z) / 0.16))))
    candidates: list[tuple[float, float, float]] = []
    for ix in range(nx + 1):
        px = min_x + (max_x - min_x) * (ix / nx)
        for iz in range(nz + 1):
            pz = min_z + (max_z - min_z) * (iz / nz)
            r = clearance_at(px, pz)
            if r > 0:
                candidates.append((r, px, pz))

    if not candidates:
        cx = (min_x + max_x) * 0.5
        cz = (min_z + max_z) * 0.5
        return (round(cx, 3), round(cz, 3), 0.0)

    candidates.sort(key=lambda item: item[0], reverse=True)
    top_seeds = candidates[:6]
    best_r, best_x, best_z = top_seeds[0]

    for _, sx, sz in top_seeds:
        cur_x, cur_z = sx, sz
        for radius_win, step in ((0.12, 0.02), (0.025, 0.005)):
            steps_half = int(round(radius_win / step))
            local_best = (best_r, cur_x, cur_z)
            for dx_i in range(-steps_half, steps_half + 1):
                qx = cur_x + dx_i * step
                for dz_i in range(-steps_half, steps_half + 1):
                    qz = cur_z + dz_i * step
                    qr = clearance_at(qx, qz)
                    if qr > local_best[0]:
                        local_best = (qr, qx, qz)
            if local_best[0] > best_r:
                best_r, best_x, best_z = local_best
            cur_x, cur_z = local_best[1], local_best[2]

    return (round(best_x, 3), round(best_z, 3), round(best_r * 2.0, 3))


def infer_room_role(name: str, explicit_role: str | None = None) -> str:
    if explicit_role in {"living", "bedroom", "bathroom", "study", "kitchen", "corridor"}:
        return explicit_role
    lowered = name.lower()
    if any(k in lowered for k in ("bath", "wc", "toilet", "restroom", "卫", "浴", "厕")):
        return "bathroom"
    if any(k in lowered for k in ("bed", "master", "卧")):
        return "bedroom"
    if any(k in lowered for k in ("study", "office", "书房")):
        return "study"
    if any(k in lowered for k in ("kitchen", "厨")):
        return "kitchen"
    return "living"


def role_privacy_rank(role: str) -> int:
    ranks = {
        "bathroom": 5,
        "bedroom": 4,
        "study": 3,
        "kitchen": 2,
        "living": 1,
        "corridor": 0,
    }
    return ranks.get(role, 1)


def _eval_expr(expr: Any, env: dict[str, float]) -> float:
    if isinstance(expr, (int, float)):
        return float(expr)
    if isinstance(expr, str):
        return float(env.get(expr, 0.0))
    if isinstance(expr, dict):
        op = expr.get("op")
        vals = [_eval_expr(a, env) for a in expr.get("args", [])]
        if op == "add":
            return sum(vals)
        if op == "sub":
            return -vals[0] if len(vals) == 1 else (vals[0] - vals[1])
        if op == "mul":
            prod = 1.0
            for v in vals:
                prod *= v
            return prod
        if op == "div":
            return vals[0] / vals[1] if len(vals) >= 2 and vals[1] != 0 else 0.0
        if op == "min":
            return min(vals) if vals else 0.0
        if op == "max":
            return max(vals) if vals else 0.0
    return 0.0


def parse_pascal_scene_to_layout(raw_scene: dict[str, Any]) -> dict[str, Any]:
    nodes_map = raw_scene.get("nodes", {})
    nodes = list(nodes_map.values()) if isinstance(nodes_map, dict) else []
    walls_by_id: dict[str, dict[str, Any]] = {}
    ceilings_by_zone: dict[str, list[Point2D]] = {}
    wall_thickness = 0.14

    for node in nodes:
        ntype = node.get("type")
        if ntype == "wall":
            wid = str(node["id"])
            start = node.get("start", [0.0, 0.0])
            end = node.get("end", [0.0, 0.0])
            thick = float(node.get("thickness", 0.14))
            wall_thickness = thick
            is_ext = node.get("backSide") == "exterior" or node.get("frontSide") == "exterior"
            walls_by_id[wid] = {
                "id": wid,
                "start": (float(start[0]), float(start[1])),
                "end": (float(end[0]), float(end[1])),
                "thickness": thick,
                "isExterior": is_ext,
            }
        elif ntype == "ceiling" and node.get("zoneId"):
            poly = [(float(p[0]), float(p[1])) for p in node.get("polygon", []) if len(p) >= 2]
            if len(poly) >= 3:
                ceilings_by_zone[str(node["zoneId"])] = poly

    rooms: list[dict[str, Any]] = []
    for node in nodes:
        if node.get("type") != "zone":
            continue
        zid = str(node["id"])
        name = str(node.get("name", zid))
        poly = [(float(p[0]), float(p[1])) for p in node.get("polygon", []) if len(p) >= 2]
        inner = ceilings_by_zone.get(zid) or inset_polygon(poly, wall_thickness * 0.5)
        role = infer_room_role(name)
        rooms.append(
            {
                "id": zid,
                "name": name,
                "role": role,
                "polygon": poly,
                "innerPolygon": inner,
                "boundaryWallIds": [str(w) for w in node.get("boundaryWallIds", [])],
            }
        )

    windows: list[dict[str, Any]] = []
    doors: list[dict[str, Any]] = []
    for node in nodes:
        ntype = node.get("type")
        if ntype in {"window", "door"}:
            wid = str(node.get("wallId") or node.get("parentId") or "")
            wall = walls_by_id.get(wid)
            if not wall:
                continue
            sx, sz = wall["start"]
            ex, ez = wall["end"]
            wlen = math.hypot(ex - sx, ez - sz)
            if wlen < 1e-6:
                continue
            ux, uz = (ex - sx) / wlen, (ez - sz) / wlen
            pos = node.get("position", [0.0, 0.0, 0.0])
            offset_along = float(pos[0]) if isinstance(pos, list) and pos else 0.0
            cx = sx + offset_along * ux
            cz = sz + offset_along * uz
            if ntype == "window":
                windows.append(
                    {
                        "id": str(node["id"]),
                        "wallId": wid,
                        "center": (cx, cz),
                        "width": float(node.get("width", 1.0)),
                        "isExterior": bool(wall["isExterior"]),
                    }
                )
            else:
                doors.append(
                    {
                        "id": str(node["id"]),
                        "name": str(node.get("name", node["id"])),
                        "wallId": wid,
                        "center": (cx, cz),
                        "width": float(node.get("width", 0.86)),
                        "wallStart": wall["start"],
                        "wallEnd": wall["end"],
                        "swingDirection": str(node.get("swingDirection", "inward")),
                        "hingesSide": str(node.get("hingesSide", "left")),
                    }
                )

    fixtures: list[dict[str, Any]] = []
    for node in nodes:
        if node.get("type") != "procedural-item":
            continue
        name = str(node.get("name", "Fixture"))
        recipe = node.get("recipe", {}) if isinstance(node.get("recipe"), dict) else {}
        tags = recipe.get("classification", {}).get("tags", [])
        if "vanity" in tags or "vanity" in name.lower():
            kind = "vanity"
        elif "bed" in tags or "bed" in name.lower():
            kind = "bed"
        elif "sofa" in tags or "sofa" in name.lower():
            kind = "sofa"
        else:
            kind = "fixture"

        env: dict[str, float] = {}
        for p in recipe.get("parameters", []):
            if isinstance(p, dict) and "id" in p:
                env[str(p["id"])] = float(p.get("default", 0.0))
        if isinstance(node.get("parameters"), dict):
            for k, v in node["parameters"].items():
                if isinstance(v, (int, float)):
                    env[str(k)] = float(v)

        pos = node.get("position", [0.0, 0.0, 0.0])
        rot = node.get("rotation", [0.0, 0.0, 0.0])
        px, pz = float(pos[0]), float(pos[2])
        rot_y = float(rot[1]) if isinstance(rot, list) and len(rot) >= 2 else 0.0
        cos_y = math.cos(rot_y)
        sin_y = math.sin(rot_y)

        sub_boxes: list[tuple[str, tuple[float, float, float, float]]] = []
        for part in recipe.get("parts", []):
            for shape in part.get("shapes", []):
                sz = shape.get("size", [0.5, 0.5, 0.5])
                sp = shape.get("position", [0.0, 0.0, 0.0])
                sx_len = _eval_expr(sz[0], env)
                sz_len = _eval_expr(sz[2], env) if len(sz) >= 3 else sx_len
                lx = _eval_expr(sp[0], env)
                lz = _eval_expr(sp[2], env) if len(sp) >= 3 else 0.0
                wx = px + lx * cos_y + lz * sin_y
                wz = pz - lx * sin_y + lz * cos_y
                hw = 0.5 * (abs(sx_len * cos_y) + abs(sz_len * sin_y))
                hd = 0.5 * (abs(sx_len * sin_y) + abs(sz_len * cos_y))
                sub_boxes.append((str(shape.get("id", "part")), (wx - hw, wz - hd, wx + hw, wz + hd)))

        if not sub_boxes:
            sub_boxes.append(("body", (px - 0.4, pz - 0.4, px + 0.4, pz + 0.4)))

        min_fx = min(b[1][0] for b in sub_boxes)
        min_fz = min(b[1][1] for b in sub_boxes)
        max_fx = max(b[1][2] for b in sub_boxes)
        max_fz = max(b[1][3] for b in sub_boxes)

        host_room_id = ""
        for rm in rooms:
            if point_in_polygon((px, pz), rm["polygon"]):
                host_room_id = rm["id"]
                break

        if kind == "sofa":
            primary_boxes = [b[1] for b in sub_boxes if "sofa" in b[0]] or [b[1] for b in sub_boxes]
            walk_box = (
                min(b[0] for b in primary_boxes),
                min(b[1] for b in primary_boxes),
                max(b[2] for b in primary_boxes),
                max(b[3] for b in primary_boxes),
            )
        else:
            walk_box = (min_fx, min_fz, max_fx, max_fz)

        fixtures.append(
            {
                "id": str(node["id"]),
                "name": name,
                "kind": kind,
                "roomId": host_room_id,
                "center": (px, pz),
                "aabb": (min_fx, min_fz, max_fx, max_fz),
                "walkwayAabb": walk_box,
                "subBoxes": [b[1] for b in sub_boxes],
            }
        )

    all_pts = [p for rm in rooms for p in rm["polygon"]]
    for w in walls_by_id.values():
        all_pts.extend([w["start"], w["end"]])
    if all_pts:
        lot_bounds = polygon_bounds(all_pts)
    else:
        lot_bounds = (-5.0, -4.0, 5.0, 4.0)

    return {
        "sourceKind": "pascal_scene",
        "wallThickness": wall_thickness,
        "lotBounds": lot_bounds,
        "rooms": rooms,
        "walls": list(walls_by_id.values()),
        "doors": doors,
        "windows": windows,
        "fixtures": fixtures,
    }


def normalize_direct_json_layout(raw: dict[str, Any], task: dict[str, Any] | None = None) -> dict[str, Any]:
    wall_thickness = float(raw.get("wallThickness", task["wallThicknessM"] if task else 0.14))
    lot_w = float(task["lotWidthM"]) if task else float(raw.get("lotWidthM", 10.0))
    lot_d = float(task["lotDepthM"]) if task else float(raw.get("lotDepthM", 8.0))
    lot_bounds = (0.0, 0.0, lot_w, lot_d)

    rooms_raw = raw.get("rooms", [])
    if not isinstance(rooms_raw, list):
        rooms_raw = []

    rooms: list[dict[str, Any]] = []
    walls: list[dict[str, Any]] = []
    room_by_name: dict[str, dict[str, Any]] = {}

    for idx, r in enumerate(rooms_raw):
        if not isinstance(r, dict):
            continue
        rid = str(r.get("id") or r.get("key") or f"room_{idx + 1}")
        name = str(r.get("name") or rid)
        if isinstance(r.get("polygon"), list) and len(r["polygon"]) >= 3:
            poly = [(float(p[0]), float(p[1])) for p in r["polygon"] if isinstance(p, (list, tuple)) and len(p) >= 2]
        else:
            rx = float(r.get("x", 0.0))
            rz = float(r.get("z", r.get("y", 0.0)))
            rw = float(r.get("w", r.get("width", 0.0)))
            rd = float(r.get("d", r.get("depth", r.get("h", 0.0))))
            if rw <= 0.05 or rd <= 0.05:
                continue
            poly = [(rx, rz), (rx + rw, rz), (rx + rw, rz + rd), (rx, rz + rd)]
        inner = inset_polygon(poly, wall_thickness * 0.5)
        role = infer_room_role(name, str(r.get("role")) if r.get("role") else None)
        room_obj = {
            "id": rid,
            "key": str(r.get("key") or ""),
            "name": name,
            "role": role,
            "polygon": poly,
            "innerPolygon": inner,
            "boundaryWallIds": [],
        }
        rooms.append(room_obj)
        room_by_name[name.lower()] = room_obj
        room_by_name[rid.lower()] = room_obj
        if room_obj["key"]:
            room_by_name[room_obj["key"].lower()] = room_obj

        n_pts = len(poly)
        for ei in range(n_pts):
            p1 = poly[ei]
            p2 = poly[(ei + 1) % n_pts]
            is_ext = (
                (abs(p1[0]) < 0.05 and abs(p2[0]) < 0.05)
                or (abs(p1[0] - lot_w) < 0.05 and abs(p2[0] - lot_w) < 0.05)
                or (abs(p1[1]) < 0.05 and abs(p2[1]) < 0.05)
                or (abs(p1[1] - lot_d) < 0.05 and abs(p2[1] - lot_d) < 0.05)
            )
            wid = f"{rid}_w{ei}"
            walls.append(
                {
                    "id": wid,
                    "start": p1,
                    "end": p2,
                    "thickness": wall_thickness,
                    "isExterior": is_ext,
                }
            )
            room_obj["boundaryWallIds"].append(wid)

    def resolve_wall_edge(rm: dict[str, Any], wall_side: str) -> tuple[Point2D, Point2D, bool]:
        min_x, min_z, max_x, max_z = polygon_bounds(rm["polygon"])
        side = wall_side.lower()
        if side in {"north", "top"}:
            p1, p2 = (min_x, max_z), (max_x, max_z)
        elif side in {"east", "right"}:
            p1, p2 = (max_x, min_z), (max_x, max_z)
        elif side in {"west", "left"}:
            p1, p2 = (min_x, min_z), (min_x, max_z)
        else:
            p1, p2 = (min_x, min_z), (max_x, min_z)
        is_ext = (
            (abs(p1[0]) < 0.05 and abs(p2[0]) < 0.05)
            or (abs(p1[0] - lot_w) < 0.05 and abs(p2[0] - lot_w) < 0.05)
            or (abs(p1[1]) < 0.05 and abs(p2[1]) < 0.05)
            or (abs(p1[1] - lot_d) < 0.05 and abs(p2[1] - lot_d) < 0.05)
        )
        return p1, p2, is_ext

    def match_room(ref: str) -> dict[str, Any] | None:
        key = ref.strip().lower()
        if key in room_by_name:
            return room_by_name[key]
        inferred = infer_room_role(key)
        for rm in rooms:
            if key and (key in rm["name"].lower() or rm["name"].lower() in key):
                return rm
        for rm in rooms:
            if rm["role"] == inferred:
                return rm
        return rooms[0] if rooms else None

    doors: list[dict[str, Any]] = []
    doors_raw = raw.get("doors", [])
    if isinstance(doors_raw, list):
        for idx, d in enumerate(doors_raw):
            if not isinstance(d, dict):
                continue
            rm = match_room(str(d.get("room") or d.get("roomId") or ""))
            if not rm:
                continue
            width = max(0.5, min(1.6, float(d.get("width", 0.86))))
            if "x" in d and "z" in d:
                cx, cz = float(d["x"]), float(d["z"])
                best_seg = ((0.0, 0.0), (1.0, 0.0))
                best_dist = float("inf")
                poly = rm["polygon"]
                for ei in range(len(poly)):
                    a, b = poly[ei], poly[(ei + 1) % len(poly)]
                    dd = point_to_segment_dist((cx, cz), a, b)
                    if dd < best_dist:
                        best_dist = dd
                        best_seg = (a, b)
                p1, p2 = best_seg
            else:
                p1, p2, _ = resolve_wall_edge(rm, str(d.get("wall", "south")))
                off = max(0.15, min(0.85, float(d.get("offset", 0.5))))
                cx = p1[0] + off * (p2[0] - p1[0])
                cz = p1[1] + off * (p2[1] - p1[1])
            doors.append(
                {
                    "id": f"door_{idx + 1}",
                    "name": str(d.get("name") or f"Door {idx + 1}"),
                    "wallId": "",
                    "targetRoomId": rm["id"],
                    "center": (cx, cz),
                    "width": width,
                    "wallStart": p1,
                    "wallEnd": p2,
                    "swingDirection": str(d.get("swing", "inward")),
                    "hingesSide": str(d.get("hinge", "left")),
                }
            )

    windows: list[dict[str, Any]] = []
    windows_raw = raw.get("windows", [])
    if isinstance(windows_raw, list):
        for idx, w in enumerate(windows_raw):
            if not isinstance(w, dict):
                continue
            rm = match_room(str(w.get("room") or w.get("roomId") or ""))
            if not rm:
                continue
            p1, p2, is_ext = resolve_wall_edge(rm, str(w.get("wall", "north")))
            off = max(0.15, min(0.85, float(w.get("offset", 0.5))))
            cx = p1[0] + off * (p2[0] - p1[0])
            cz = p1[1] + off * (p2[1] - p1[1])
            windows.append(
                {
                    "id": f"win_{idx + 1}",
                    "roomId": rm["id"],
                    "wallId": "",
                    "center": (cx, cz),
                    "width": float(w.get("width", 1.0)),
                    "isExterior": is_ext,
                }
            )

    fixtures: list[dict[str, Any]] = []
    fixtures_raw = raw.get("fixtures", [])
    if isinstance(fixtures_raw, list):
        for idx, f in enumerate(fixtures_raw):
            if not isinstance(f, dict):
                continue
            kind = str(f.get("kind", "fixture")).lower()
            default_dims = {
                "vanity": (0.90, 0.54),
                "bed": (1.60, 2.05),
                "sofa": (2.20, 0.90),
            }.get(kind, (0.80, 0.60))
            fw = max(0.3, float(f.get("w", f.get("width", default_dims[0]))))
            fd = max(0.3, float(f.get("d", f.get("depth", default_dims[1]))))
            fx = float(f.get("x", 0.0))
            fz = float(f.get("z", f.get("y", 0.0)))
            rm = match_room(str(f.get("room") or ""))
            host_id = rm["id"] if rm else ""
            for cand in rooms:
                if point_in_polygon((fx, fz), cand["polygon"]):
                    host_id = cand["id"]
                    break
            aabb = (fx - 0.5 * fw, fz - 0.5 * fd, fx + 0.5 * fw, fz + 0.5 * fd)
            fixtures.append(
                {
                    "id": f"fix_{idx + 1}",
                    "name": str(f.get("name") or f"{kind.title()} {idx + 1}"),
                    "kind": kind,
                    "roomId": host_id,
                    "center": (fx, fz),
                    "aabb": aabb,
                    "walkwayAabb": aabb,
                    "subBoxes": [aabb],
                }
            )

    if isinstance(raw.get("explicitWalls"), list):
        walls = [
            {
                "id": str(w.get("id", f"ew_{i}")),
                "start": (float(w["start"][0]), float(w["start"][1])),
                "end": (float(w["end"][0]), float(w["end"][1])),
                "thickness": wall_thickness,
                "isExterior": bool(w.get("isExterior", False)),
            }
            for i, w in enumerate(raw["explicitWalls"])
        ]

    return {
        "sourceKind": "direct_json",
        "wallThickness": wall_thickness,
        "lotBounds": lot_bounds,
        "rooms": rooms,
        "walls": walls,
        "doors": doors,
        "windows": windows,
        "fixtures": fixtures,
    }


def _rect_overlap_area(poly_a: list[Point2D], poly_b: list[Point2D]) -> float:
    ax0, az0, ax1, az1 = polygon_bounds(poly_a)
    bx0, bz0, bx1, bz1 = polygon_bounds(poly_b)
    ox = max(0.0, min(ax1, bx1) - max(ax0, bx0))
    oz = max(0.0, min(az1, bz1) - max(az0, bz0))
    if ox * oz <= 1e-4:
        return 0.0
    is_rect_a = len(poly_a) == 4 and abs(polygon_area(poly_a) - (ax1 - ax0) * (az1 - az0)) < 1e-3
    is_rect_b = len(poly_b) == 4 and abs(polygon_area(poly_b) - (bx1 - bx0) * (bz1 - bz0)) < 1e-3
    if is_rect_a and is_rect_b:
        return ox * oz
    ix0, iz0 = max(ax0, bx0), max(az0, bz0)
    ix1, iz1 = min(ax1, bx1), min(az1, bz1)
    samples = 12
    hits = 0
    for sx_i in range(samples):
        px = ix0 + (ix1 - ix0) * ((sx_i + 0.5) / samples)
        for sz_i in range(samples):
            pz = iz0 + (iz1 - iz0) * ((sz_i + 0.5) / samples)
            if point_in_polygon((px, pz), poly_a) and point_in_polygon((px, pz), poly_b):
                hits += 1
    return (ox * oz) * (hits / (samples * samples))


def _find_dangling_wall_gaps(walls: list[dict[str, Any]], tol: float = 0.02) -> list[tuple[Point2D, Point2D]]:
    if not walls:
        return []
    dangling: list[tuple[Point2D, int, Point2D]] = []
    for i, w in enumerate(walls):
        for ep, other_ep in ((w["start"], w["end"]), (w["end"], w["start"])):
            connected = False
            for j, other in enumerate(walls):
                if i == j:
                    continue
                if point_to_segment_dist(ep, other["start"], other["end"]) <= tol:
                    connected = True
                    break
            if not connected:
                dangling.append((ep, i, other_ep))
    gaps: list[tuple[Point2D, Point2D]] = []
    used: set[int] = set()
    for i in range(len(dangling)):
        if i in used:
            continue
        best_j = -1
        best_d = float("inf")
        for j in range(i + 1, len(dangling)):
            if j in used:
                continue
            d = math.hypot(dangling[i][0][0] - dangling[j][0][0], dangling[i][0][1] - dangling[j][0][1])
            if d < best_d:
                best_d = d
                best_j = j
        used.add(i)
        if best_j >= 0:
            used.add(best_j)
            gaps.append((dangling[i][0], dangling[best_j][0]))
        else:
            ep_pt, w_idx, other_ep = dangling[i]
            nearest_pt = None
            nearest_d = float("inf")
            for k, cand_w in enumerate(walls):
                if k == w_idx:
                    continue
                for cand in (cand_w["start"], cand_w["end"]):
                    if math.hypot(cand[0] - other_ep[0], cand[1] - other_ep[1]) <= tol:
                        continue
                    d = math.hypot(ep_pt[0] - cand[0], ep_pt[1] - cand[1])
                    if tol < d < nearest_d:
                        nearest_d = d
                        nearest_pt = cand
            gaps.append((ep_pt, nearest_pt if nearest_pt is not None else (ep_pt[0] + 0.25, ep_pt[1])))
    return gaps


def compute_door_sector(
    door: dict[str, Any],
    rooms: list[dict[str, Any]],
    half_wall: float,
    clearance_m: float = 0.05,
) -> dict[str, Any]:
    cx, cz = door["center"]
    sx, sz = door["wallStart"]
    ex, ez = door["wallEnd"]
    wlen = max(1e-6, math.hypot(ex - sx, ez - sz))
    tx, tz = (ex - sx) / wlen, (ez - sz) / wlen
    n1 = (-tz, tx)
    n2 = (tz, -tx)

    probe_dist = half_wall + 0.25
    room_pos1 = None
    room_pos2 = None
    for rm in rooms:
        if point_in_polygon((cx + n1[0] * probe_dist, cz + n1[1] * probe_dist), rm["polygon"]):
            room_pos1 = rm
        if point_in_polygon((cx + n2[0] * probe_dist, cz + n2[1] * probe_dist), rm["polygon"]):
            room_pos2 = rm

    target_room = None
    swing_normal = n1
    if door.get("targetRoomId"):
        for rm in rooms:
            if rm["id"] == door["targetRoomId"]:
                target_room = rm
                break
        if target_room is room_pos2:
            swing_normal = n2
        elif target_room is room_pos1:
            swing_normal = n1
        elif target_room:
            rc = polygon_bounds(target_room["polygon"])
            mid = ((rc[0] + rc[2]) * 0.5, (rc[1] + rc[3]) * 0.5)
            dot1 = (mid[0] - cx) * n1[0] + (mid[1] - cz) * n1[1]
            swing_normal = n1 if dot1 >= 0 else n2
    else:
        if room_pos1 and not room_pos2:
            target_room = room_pos1
            swing_normal = n1
        elif room_pos2 and not room_pos1:
            target_room = room_pos2
            swing_normal = n2
        elif room_pos1 and room_pos2:
            if role_privacy_rank(room_pos2["role"]) > role_privacy_rank(room_pos1["role"]):
                target_room = room_pos2
                swing_normal = n2
            else:
                target_room = room_pos1
                swing_normal = n1

    if door.get("swingDirection") == "outward":
        swing_normal = (-swing_normal[0], -swing_normal[1])

    nx, nz = swing_normal
    along_right = (nz, -nx)
    width = float(door["width"])
    hinge_left = door.get("hingesSide", "left") != "right"
    if hinge_left:
        hx = cx + nx * half_wall - along_right[0] * (0.5 * width)
        hz = cz + nz * half_wall - along_right[1] * (0.5 * width)
        closed_vec = along_right
    else:
        hx = cx + nx * half_wall + along_right[0] * (0.5 * width)
        hz = cz + nz * half_wall + along_right[1] * (0.5 * width)
        closed_vec = (-along_right[0], -along_right[1])

    ang_closed = math.atan2(closed_vec[1], closed_vec[0])
    ang_open = math.atan2(nx, nz if False else nx)
    ang_open = math.atan2(nz, nx)

    diff = (ang_open - ang_closed + math.pi) % (2.0 * math.pi) - math.pi
    if diff >= 0:
        start_angle = ang_closed
        end_angle = ang_closed + abs(diff)
    else:
        start_angle = ang_closed - abs(diff)
        end_angle = ang_closed

    return {
        "doorId": door["id"],
        "doorName": door["name"],
        "targetRoomId": target_room["id"] if target_room else "",
        "hinge": (round(hx, 4), round(hz, 4)),
        "nominalRadius": round(width, 4),
        "radius": round(width + clearance_m, 4),
        "startAngle": round(start_angle, 5),
        "endAngle": round(end_angle, 5),
        "openDirection": (round(nx, 4), round(nz, 4)),
    }


def audit_layout(
    raw_input: dict[str, Any],
    task: dict[str, Any] | None = None,
) -> dict[str, Any]:
    if "nodes" in raw_input and isinstance(raw_input["nodes"], dict):
        layout = parse_pascal_scene_to_layout(raw_input)
    elif raw_input.get("sourceKind") in {"pascal_scene", "direct_json"}:
        layout = raw_input
    else:
        layout = normalize_direct_json_layout(raw_input, task)

    wall_thickness = float(layout["wallThickness"])
    half_wall = 0.5 * wall_thickness
    lot_min_x, lot_min_z, lot_max_x, lot_max_z = layout["lotBounds"]
    rooms: list[dict[str, Any]] = layout["rooms"]
    walls: list[dict[str, Any]] = layout["walls"]
    doors: list[dict[str, Any]] = layout["doors"]
    windows: list[dict[str, Any]] = layout["windows"]
    fixtures: list[dict[str, Any]] = layout["fixtures"]

    req_walkway = float(task["minWalkwayWidthM"]) if task else 0.75
    clearance_m = float(task["doorSwingClearanceM"]) if task else 0.05
    shaft_pt: Point2D | None = (
        (float(task["wetCoreShaft"][0]), float(task["wetCoreShaft"][1]))
        if task and task.get("wetCoreShaft")
        else None
    )

    r1_violations: list[str] = []
    wall_gaps = _find_dangling_wall_gaps(walls, tol=0.02)
    for g1, g2 in wall_gaps:
        gap_len = math.hypot(g2[0] - g1[0], g2[1] - g1[1])
        r1_violations.append(
            f"Open wall gap {gap_len:.2f}m between ({g1[0]:.2f}, {g1[1]:.2f}) and ({g2[0]:.2f}, {g2[1]:.2f})"
        )

    if not rooms:
        r1_violations.append("Floorplan contains zero valid closed rooms")

    for i, rm in enumerate(rooms):
        c_area = polygon_area(rm["polygon"])
        if c_area < 0.5 or len(rm["innerPolygon"]) < 3:
            r1_violations.append(f"Room '{rm['name']}' polygon is degenerate ({c_area:.2f} m²)")
        rx0, rz0, rx1, rz1 = polygon_bounds(rm["polygon"])
        if (
            rx0 < lot_min_x - 0.04
            or rz0 < lot_min_z - 0.04
            or rx1 > lot_max_x + 0.04
            or rz1 > lot_max_z + 0.04
        ):
            r1_violations.append(f"Room '{rm['name']}' exceeds lot boundary")
        for j in range(i + 1, len(rooms)):
            ov = _rect_overlap_area(rm["polygon"], rooms[j]["polygon"])
            if ov > 0.02:
                r1_violations.append(
                    f"Rooms '{rm['name']}' and '{rooms[j]['name']}' overlap by {ov:.2f} m²"
                )

    if task and len(rooms) >= 2 and not r1_violations:
        total_c_area = sum(polygon_area(rm["polygon"]) for rm in rooms)
        lot_area = (lot_max_x - lot_min_x) * (lot_max_z - lot_min_z)
        if total_c_area < lot_area * 0.65:
            r1_violations.append(
                f"Disconnected or incomplete footprint coverage ({total_c_area:.1f}/{lot_area:.1f} m²)"
            )

    r1_pass = len(r1_violations) == 0

    room_metrics: list[dict[str, Any]] = []
    for rm in rooms:
        c_area = round(polygon_area(rm["polygon"]), 2)
        n_area = round(polygon_area(rm["innerPolygon"]), 2)
        loss_pct = round(100.0 * max(0.0, c_area - n_area) / max(0.01, c_area), 1)
        room_metrics.append(
            {
                "roomId": rm["id"],
                "name": rm["name"],
                "role": rm["role"],
                "centerlineAreaSqm": c_area,
                "netAreaSqm": n_area,
                "wallLossSqm": round(c_area - n_area, 2),
                "wallLossPct": loss_pct,
            }
        )

    r2_violations: list[str] = []
    if task:
        used_room_ids: set[str] = set()
        for req in task["requiredRooms"]:
            candidates = [
                (m, rm)
                for m, rm in zip(room_metrics, rooms)
                if rm["id"] not in used_room_ids and rm["role"] == req["role"]
            ]
            if not candidates:
                candidates = [
                    (m, rm)
                    for m, rm in zip(room_metrics, rooms)
                    if rm["id"] not in used_room_ids
                ]
            if not candidates:
                r2_violations.append(
                    f"Missing required room '{req['nameEn']}' (min net {req['minNetAreaSqm']:.1f} m²)"
                )
                continue
            candidates.sort(key=lambda pair: pair[0]["netAreaSqm"], reverse=True)
            chosen_m, chosen_rm = candidates[0]
            used_room_ids.add(chosen_rm["id"])
            min_net = float(req["minNetAreaSqm"])
            chosen_m["requiredMinNetSqm"] = min_net
            if chosen_m["netAreaSqm"] + 1e-3 < min_net:
                r2_violations.append(
                    f"Room '{chosen_rm['name']}' net area {chosen_m['netAreaSqm']:.2f} m² < required {min_net:.2f} m² (centerline {chosen_m['centerlineAreaSqm']:.2f} m²)"
                )
    else:
        for m, rm in zip(room_metrics, rooms):
            min_default = (
                4.0
                if rm["role"] == "bathroom"
                else (9.5 if rm["role"] == "bedroom" else (7.0 if rm["role"] == "study" else 14.0))
            )
            if "minNetAreaSqm" in rm:
                min_default = float(rm["minNetAreaSqm"])
            m["requiredMinNetSqm"] = min_default
            if m["netAreaSqm"] + 1e-3 < min_default:
                r2_violations.append(
                    f"Room '{rm['name']}' net area {m['netAreaSqm']:.2f} m² < required {min_default:.2f} m² (centerline {m['centerlineAreaSqm']:.2f} m²)"
                )

    r2_pass = len(r2_violations) == 0

    r3_violations: list[str] = []
    door_sectors: list[dict[str, Any]] = []
    if len(doors) == 0:
        r3_violations.append("Zero doors placed in floorplan")
    if task and len(doors) < len(task["requiredRooms"]):
        r3_violations.append(
            f"Only {len(doors)} doors placed for {len(task['requiredRooms'])} required rooms"
        )

    for door in doors:
        sec = compute_door_sector(door, rooms, half_wall, clearance_m)
        colliding_name = None
        max_overlap_m = 0.0
        for fix in fixtures:
            for sbox in fix["subBoxes"]:
                pen = sector_aabb_overlap_m(
                    sec["hinge"],
                    sec["radius"],
                    sec["startAngle"],
                    sec["endAngle"],
                    sbox,
                )
                if pen > max_overlap_m:
                    max_overlap_m = pen
                    colliding_name = fix["name"]

        overlap_cm = round(max_overlap_m * 100.0, 1)
        collides = overlap_cm >= 0.5
        if collides and colliding_name:
            r3_violations.append(
                f"{door['name']} 90° swing arc collides with '{colliding_name}' ({overlap_cm:.1f} cm overlap)"
            )
        sec["collides"] = collides
        sec["collidingFixtureName"] = colliding_name if collides else None
        sec["overlapCm"] = overlap_cm if collides else 0.0
        door_sectors.append(sec)

    for i in range(len(door_sectors)):
        for j in range(i + 1, len(door_sectors)):
            s1, s2 = door_sectors[i], door_sectors[j]
            pen_d = sector_sector_overlap_m(
                s1["hinge"],
                s1["radius"],
                s1["startAngle"],
                s1["endAngle"],
                s2["hinge"],
                s2["radius"],
                s2["startAngle"],
                s2["endAngle"],
            )
            if pen_d >= 0.01:
                cm = round(pen_d * 100.0, 1)
                s1["collides"] = True
                s2["collides"] = True
                s1["overlapCm"] = max(s1["overlapCm"], cm)
                s2["overlapCm"] = max(s2["overlapCm"], cm)
                r3_violations.append(
                    f"{s1['doorName']} and {s2['doorName']} 90° swing arcs collide ({cm:.1f} cm)"
                )

    r3_pass = len(r3_violations) == 0

    r4_violations: list[str] = []
    turning_circles: list[dict[str, Any]] = []
    has_bathroom = any(rm["role"] == "bathroom" for rm in rooms)
    if not has_bathroom:
        r4_violations.append("No bathroom present to verify 1.50m ADA turning circle")

    for rm in rooms:
        rm_fixtures = [
            sbox
            for fix in fixtures
            if fix["roomId"] == rm["id"]
            for sbox in fix["subBoxes"]
        ]
        cx, cz, diam = find_max_inscribed_circle(rm["innerPolygon"], rm_fixtures)
        must_check_ada = (
            rm["role"] == "bathroom"
            or "accessible" in rm["name"].lower()
            or "ada" in rm["name"].lower()
            or bool(task and task.get("requiresAda1500mm"))
        )
        passes_1500 = diam + 1e-3 >= 1.50
        if must_check_ada and not passes_1500:
            r4_violations.append(
                f"Room '{rm['name']}' max unobstructed circle {diam:.2f}m < 1.50m ADA requirement"
            )
        turning_circles.append(
            {
                "roomId": rm["id"],
                "roomName": rm["name"],
                "role": rm["role"],
                "requiresAda1500mm": must_check_ada,
                "center": (cx, cz),
                "diameterM": diam,
                "passesAda1500mm": passes_1500 or not must_check_ada,
            }
        )

    r4_pass = len(r4_violations) == 0

    r5_violations: list[str] = []
    walkway_checks: list[dict[str, Any]] = []
    if task:
        req_bed_count = sum(
            1 for r in task["requiredRooms"] if "bed" in r.get("requiredFixtures", [])
        )
        actual_bed_count = sum(1 for f in fixtures if f["kind"] == "bed")
        if actual_bed_count < req_bed_count:
            r5_violations.append(
                f"Missing required bed fixtures for walkway clearance ({actual_bed_count}/{req_bed_count})"
            )

    for fix in fixtures:
        rm = next((r for r in rooms if r["id"] == fix["roomId"]), None)
        if not rm or len(rm["innerPolygon"]) < 3:
            r5_violations.append(f"Fixture '{fix['name']}' sits outside any valid room")
            continue
        ix0, iz0, ix1, iz1 = polygon_bounds(rm["innerPolygon"])
        fx0, fz0, fx1, fz1 = fix["walkwayAabb"]
        gaps_4 = [
            round(fx0 - ix0, 3),
            round(ix1 - fx1, 3),
            round(fz0 - iz0, 3),
            round(iz1 - fz1, 3),
        ]
        if fix["kind"] == "bed":
            sorted_gaps = sorted(gaps_4)
            accessible_three = sorted_gaps[1:]
            min_clear = min(accessible_three)
            ok = min_clear + 1e-3 >= req_walkway and sorted_gaps[0] >= -0.04
            if not ok:
                r5_violations.append(
                    f"Bed '{fix['name']}' accessible walkway {min_clear:.2f}m < required {req_walkway:.2f}m"
                )
            walkway_checks.append(
                {
                    "fixtureId": fix["id"],
                    "fixtureName": fix["name"],
                    "roomName": rm["name"],
                    "minClearanceM": round(min_clear, 3),
                    "requiredM": req_walkway,
                    "passes": ok,
                }
            )
        elif fix["kind"] in {"vanity", "sofa"}:
            front_clear = max(gaps_4)
            ok = front_clear + 1e-3 >= req_walkway
            if not ok:
                r5_violations.append(
                    f"Fixture '{fix['name']}' front clear passage {front_clear:.2f}m < {req_walkway:.2f}m"
                )
            walkway_checks.append(
                {
                    "fixtureId": fix["id"],
                    "fixtureName": fix["name"],
                    "roomName": rm["name"],
                    "minClearanceM": round(front_clear, 3),
                    "requiredM": req_walkway,
                    "passes": ok,
                }
            )

    r5_pass = len(r5_violations) == 0

    r6_violations: list[str] = []
    bathrooms = [rm for rm in rooms if rm["role"] == "bathroom"]
    if not bathrooms:
        r6_violations.append("Missing bathroom for wet-ventilation verification")

    walls_lookup = {w["id"]: w for w in walls}
    for bath in bathrooms:
        has_ext_win = False
        b_wall_ids = set(bath.get("boundaryWallIds", []))
        for win in windows:
            if not win.get("isExterior"):
                continue
            if win.get("wallId") and win["wallId"] in b_wall_ids:
                has_ext_win = True
                break
            if win.get("roomId") == bath["id"]:
                has_ext_win = True
                break
            if dist_to_polygon_edges(win["center"], bath["polygon"]) <= 0.16:
                has_ext_win = True
                break

        near_shaft = False
        shaft_dist = None
        if shaft_pt is not None:
            d_shaft = dist_to_polygon_edges(shaft_pt, bath["polygon"])
            if point_in_polygon(shaft_pt, bath["polygon"]):
                d_shaft = 0.0
            shaft_dist = round(d_shaft, 3)
            if d_shaft <= 0.20 + 1e-3:
                near_shaft = True

        if not has_ext_win and not near_shaft:
            has_any_ext_wall = any(
                walls_lookup.get(wid, {}).get("isExterior", False) for wid in b_wall_ids
            )
            detail = (
                "has exterior wall but zero ventilation window"
                if has_any_ext_wall
                else f"landlocked interior wet room (shaft distance {shaft_dist if shaft_dist is not None else 'N/A'}m)"
            )
            r6_violations.append(f"Bathroom '{bath['name']}' lacks ventilation ({detail})")

    r6_pass = len(r6_violations) == 0

    rules = {
        "R1_WALL_CLOSURE": {"passed": r1_pass, "violations": r1_violations},
        "R2_NET_USABLE_AREA": {"passed": r2_pass, "violations": r2_violations},
        "R3_DOOR_SWING_90_ARC": {"passed": r3_pass, "violations": r3_violations},
        "R4_ADA_1500MM_TURNING": {"passed": r4_pass, "violations": r4_violations},
        "R5_WALKWAY_CLEARANCE": {"passed": r5_pass, "violations": r5_violations},
        "R6_WET_VENTILATION": {"passed": r6_pass, "violations": r6_violations},
    }
    passed_count = sum(1 for r in rules.values() if r["passed"])

    return {
        "overallPassed": passed_count == 6,
        "passedRuleCount": passed_count,
        "totalRuleCount": 6,
        "rules": rules,
        "roomMetrics": room_metrics,
        "doorSectors": door_sectors,
        "turningCircles": turning_circles,
        "walkwayChecks": walkway_checks,
        "wallGaps": wall_gaps,
    }


def build_naive_centerline_layout(task: dict[str, Any]) -> dict[str, Any]:
    lot_w = float(task["lotWidthM"])
    lot_d = float(task["lotDepthM"])
    reqs = task["requiredRooms"]
    n_rooms = len(reqs)

    south_reqs = [r for r in reqs if r["role"] in {"living", "study"}]
    north_reqs = [r for r in reqs if r["role"] not in {"living", "study"}]
    if not north_reqs:
        north_reqs = [south_reqs.pop()]

    south_target = sum(float(r["minNetAreaSqm"]) for r in south_reqs)
    north_target = sum(float(r["minNetAreaSqm"]) for r in north_reqs)
    total_target = max(1.0, south_target + north_target)
    south_d = round(lot_d * (south_target / total_target), 3)
    south_d = max(2.2, min(lot_d - 2.2, south_d))
    north_d = round(lot_d - south_d, 3)

    rooms: list[dict[str, Any]] = []
    doors: list[dict[str, Any]] = []
    windows: list[dict[str, Any]] = []
    fixtures: list[dict[str, Any]] = []

    cur_x = 0.0
    for idx, r in enumerate(south_reqs):
        share = float(r["minNetAreaSqm"]) / max(0.1, south_target)
        rw = round(lot_w - cur_x if idx == len(south_reqs) - 1 else lot_w * share, 3)
        rooms.append(
            {
                "key": r["key"],
                "name": r["nameEn"],
                "role": r["role"],
                "x": cur_x,
                "z": 0.0,
                "w": rw,
                "d": south_d,
            }
        )
        doors.append(
            {
                "room": r["nameEn"],
                "wall": "south" if idx == 0 else "east",
                "offset": 0.80 if idx == 0 else 0.50,
                "width": 0.90,
                "swing": "inward",
                "hinge": "left",
            }
        )
        windows.append({"room": r["nameEn"], "wall": "south", "offset": 0.45, "width": 2.2})
        if "sofa" in r.get("requiredFixtures", []):
            fixtures.append(
                {
                    "room": r["nameEn"],
                    "kind": "sofa",
                    "name": "Living Sofa",
                    "x": round(cur_x + rw * 0.35, 3),
                    "z": round(south_d * 0.45, 3),
                    "w": 2.20,
                    "d": 0.90,
                }
            )
        if "bed" in r.get("requiredFixtures", []):
            fixtures.append(
                {
                    "room": r["nameEn"],
                    "kind": "bed",
                    "name": "Studio Bed",
                    "x": round(cur_x + rw * 0.72, 3),
                    "z": round(south_d - 1.15, 3),
                    "w": 1.60,
                    "d": 2.05,
                }
            )
        cur_x = round(cur_x + rw, 3)

    cur_x = 0.0
    for idx, r in enumerate(north_reqs):
        if idx == len(north_reqs) - 1:
            rw = round(lot_w - cur_x, 3)
        elif r["role"] == "bathroom":
            rw = round(min(lot_w - cur_x - 1.6, max(1.42, float(r["minNetAreaSqm"]) / max(1.8, north_d))), 3)
        else:
            exact_centerline_w = float(r["minNetAreaSqm"]) / max(1.8, north_d)
            rw = round(min(lot_w - cur_x - 1.4, exact_centerline_w * 1.02), 3)

        rooms.append(
            {
                "key": r["key"],
                "name": r["nameEn"],
                "role": r["role"],
                "x": cur_x,
                "z": south_d,
                "w": rw,
                "d": north_d,
            }
        )
        doors.append(
            {
                "room": r["nameEn"],
                "wall": "south",
                "offset": 0.48,
                "width": 0.86,
                "swing": "inward",
                "hinge": "left",
            }
        )
        if r["role"] != "bathroom" or (int(task["sequence"]) % 2 == 1):
            windows.append({"room": r["nameEn"], "wall": "north", "offset": 0.5, "width": 1.2})

        if r["role"] == "bathroom":
            fixtures.append(
                {
                    "room": r["nameEn"],
                    "kind": "vanity",
                    "name": "South Corner Vanity",
                    "x": round(cur_x + rw * 0.45, 3),
                    "z": round(south_d + 0.62, 3),
                    "w": 0.90,
                    "d": 0.54,
                }
            )
        elif "bed" in r.get("requiredFixtures", []):
            fixtures.append(
                {
                    "room": r["nameEn"],
                    "kind": "bed",
                    "name": f"{r['nameEn']} Queen Bed",
                    "x": round(cur_x + rw * 0.5, 3),
                    "z": round(south_d + north_d - 1.20, 3),
                    "w": 1.60,
                    "d": 2.05,
                }
            )
        cur_x = round(cur_x + rw, 3)

    return {
        "wallThickness": float(task["wallThicknessM"]),
        "lotWidthM": lot_w,
        "lotDepthM": lot_d,
        "rooms": rooms,
        "doors": doors,
        "windows": windows,
        "fixtures": fixtures,
    }


def solve_and_repair_layout(
    task: dict[str, Any],
    intent_hints: dict[str, Any] | None = None,
) -> tuple[dict[str, Any], dict[str, Any], int]:
    lot_w = float(task["lotWidthM"])
    lot_d = float(task["lotDepthM"])
    wt = float(task["wallThicknessM"])
    walkway = float(task["minWalkwayWidthM"])
    reqs = list(task["requiredRooms"])

    bath_side_pref = "center"
    if isinstance(intent_hints, dict) and intent_hints.get("bathPlacement") in {"west", "center", "east"}:
        bath_side_pref = str(intent_hints["bathPlacement"])

    south_reqs = [r for r in reqs if r["role"] in {"living", "study"}]
    north_reqs = [r for r in reqs if r["role"] not in {"living", "study"}]

    if len(reqs) == 2 and len(north_reqs) == 1:
        studio_req = south_reqs[0]
        bath_req = north_reqs[0]
        bath_net_w = max(1.86, math.sqrt(float(bath_req["minNetAreaSqm"]) * 0.75))
        bath_w = round(min(lot_w * 0.42, bath_net_w + wt), 3)
        studio_w = round(lot_w - bath_w, 3)
        rooms = [
            {
                "key": studio_req["key"],
                "name": studio_req["nameEn"],
                "role": studio_req["role"],
                "x": 0.0,
                "z": 0.0,
                "w": studio_w,
                "d": lot_d,
            },
            {
                "key": bath_req["key"],
                "name": bath_req["nameEn"],
                "role": bath_req["role"],
                "x": studio_w,
                "z": 0.0,
                "w": bath_w,
                "d": lot_d,
            },
        ]
        doors = [
            {
                "room": studio_req["nameEn"],
                "wall": "south",
                "offset": 0.25,
                "width": 0.92,
                "swing": "inward",
                "hinge": "left",
            },
            {
                "room": bath_req["nameEn"],
                "wall": "west",
                "offset": 0.24,
                "width": 0.86,
                "swing": "inward",
                "hinge": "left",
            },
        ]
        windows = [
            {"room": studio_req["nameEn"], "wall": "south", "offset": 0.65, "width": 2.0},
            {"room": bath_req["nameEn"], "wall": "north", "offset": 0.50, "width": 0.9},
        ]
        fixtures = [
            {
                "room": studio_req["nameEn"],
                "kind": "sofa",
                "name": "Studio Sofa",
                "x": round(studio_w * 0.50, 3),
                "z": round(lot_d * 0.34, 3),
                "w": min(1.90, round(studio_w - wt - 2 * walkway, 2)),
                "d": 0.85,
            },
            {
                "room": studio_req["nameEn"],
                "kind": "bed",
                "name": "Studio Bed",
                "x": round(studio_w * 0.50, 3),
                "z": round(lot_d - 0.5 * wt - 0.15 - 1.025, 3),
                "w": min(1.50, round(studio_w - wt - 2 * walkway - 0.06, 2)),
                "d": 2.05,
            },
            {
                "room": bath_req["nameEn"],
                "kind": "vanity",
                "name": "Cleared North Vanity",
                "x": round(studio_w + bath_w * 0.50, 3),
                "z": round(lot_d - 0.5 * wt - 0.34, 3),
                "w": 0.90,
                "d": 0.54,
            },
        ]
        candidate = {
            "wallThickness": wt,
            "lotWidthM": lot_w,
            "lotDepthM": lot_d,
            "rooms": rooms,
            "doors": doors,
            "windows": windows,
            "fixtures": fixtures,
        }
        report = audit_layout(candidate, task)
        return candidate, report, 1

    beds_north = [r for r in north_reqs if r["role"] == "bedroom"]
    baths_north = [r for r in north_reqs if r["role"] == "bathroom"]
    if len(beds_north) == 2 and len(baths_north) == 1:
        if bath_side_pref == "west":
            ordered_north = [baths_north[0], beds_north[0], beds_north[1]]
        elif bath_side_pref == "east":
            ordered_north = [beds_north[0], beds_north[1], baths_north[0]]
        else:
            ordered_north = [beds_north[0], baths_north[0], beds_north[1]]
    else:
        ordered_north = beds_north + baths_north

    def min_gross_width_for_north(r: dict[str, Any], clear_d: float) -> float:
        area_need = float(r["minNetAreaSqm"]) / max(1.5, clear_d) + wt + 0.04
        if r["role"] == "bathroom":
            return max(1.92, area_need)
        if "bed" in r.get("requiredFixtures", []):
            return max(1.60 + 2.0 * walkway + wt + 0.08, area_need)
        return max(1.80, area_need)

    def min_gross_width_for_south(r: dict[str, Any], clear_d: float) -> float:
        area_need = float(r["minNetAreaSqm"]) / max(1.5, clear_d) + wt + 0.04
        if r.get("requiresAdaCircle"):
            return max(1.75 + wt, area_need)
        return max(1.70, area_need)

    shaft_raw = task.get("wetCoreShaft")
    shaft_z = float(shaft_raw[1]) if isinstance(shaft_raw, (list, tuple)) and len(shaft_raw) >= 2 else (lot_d - 0.10)
    is_interior_shaft = 0.25 * lot_d < shaft_z < 0.75 * lot_d

    best_north_d = lot_d * 0.52
    candidate_nds = [
        round(3.85 + (lot_d - 6.80) * (trial_i / 40.0), 3)
        for trial_i in range(41)
    ]
    if is_interior_shaft:
        candidate_nds = [round(lot_d - shaft_z, 3)] + candidate_nds

    for raw_nd in candidate_nds:
        nd = max(3.85, min(lot_d - 2.95, raw_nd))
        sd = round(lot_d - nd, 3)
        clear_nd = nd - wt
        clear_sd = sd - wt
        if clear_nd < 2.05 + walkway + 0.85:
            continue
        req_nw = sum(min_gross_width_for_north(r, clear_nd) for r in ordered_north)
        req_sw = sum(min_gross_width_for_south(r, clear_sd) for r in south_reqs)
        if req_nw <= lot_w + 1e-4 and req_sw <= lot_w + 1e-4:
            best_north_d = nd
            break

    north_d = round(best_north_d, 3)
    south_d = round(lot_d - north_d, 3)
    clear_nd = north_d - wt
    clear_sd = south_d - wt

    s_mins = [min_gross_width_for_south(r, clear_sd) for r in south_reqs]
    s_slack = max(0.0, lot_w - sum(s_mins))
    s_weights = [float(r["minNetAreaSqm"]) for r in south_reqs]
    s_w_sum = max(0.1, sum(s_weights))
    s_widths = [s_mins[i] + s_slack * (s_weights[i] / s_w_sum) for i in range(len(south_reqs))]

    n_mins = [min_gross_width_for_north(r, clear_nd) for r in ordered_north]
    n_slack = max(0.0, lot_w - sum(n_mins))
    n_weights = [float(r["minNetAreaSqm"]) for r in ordered_north]
    n_w_sum = max(0.1, sum(n_weights))
    n_widths = [n_mins[i] + n_slack * (n_weights[i] / n_w_sum) for i in range(len(ordered_north))]

    rooms = []
    doors = []
    windows = []
    fixtures = []

    cur_x = 0.0
    for idx, r in enumerate(south_reqs):
        rw = round(lot_w - cur_x if idx == len(south_reqs) - 1 else s_widths[idx], 3)
        rooms.append(
            {
                "key": r["key"],
                "name": r["nameEn"],
                "role": r["role"],
                "x": cur_x,
                "z": 0.0,
                "w": rw,
                "d": south_d,
            }
        )
        if idx == 0:
            doors.append(
                {
                    "room": r["nameEn"],
                    "wall": "south",
                    "offset": 0.82,
                    "width": 0.96,
                    "swing": "inward",
                    "hinge": "left",
                }
            )
            windows.append({"room": r["nameEn"], "wall": "south", "offset": 0.35, "width": min(3.2, rw * 0.48)})
        else:
            doors.append(
                {
                    "room": r["nameEn"],
                    "wall": "west",
                    "offset": 0.35,
                    "width": 0.88,
                    "swing": "inward",
                    "hinge": "left",
                }
            )
            windows.append({"room": r["nameEn"], "wall": "south", "offset": 0.50, "width": min(1.8, rw * 0.52)})

        if "sofa" in r.get("requiredFixtures", []):
            sofa_w = min(2.20, max(1.40, rw - wt - 1.90))
            fixtures.append(
                {
                    "room": r["nameEn"],
                    "kind": "sofa",
                    "name": "Living Sofa",
                    "x": round(cur_x + 0.5 * wt + 0.5 * sofa_w + 0.25, 3),
                    "z": round(0.5 * wt + 0.62, 3),
                    "w": round(sofa_w, 2),
                    "d": 0.88,
                }
            )
        cur_x = round(cur_x + rw, 3)

    cur_x = 0.0
    for idx, r in enumerate(ordered_north):
        rw = round(lot_w - cur_x if idx == len(ordered_north) - 1 else n_widths[idx], 3)
        rooms.append(
            {
                "key": r["key"],
                "name": r["nameEn"],
                "role": r["role"],
                "x": cur_x,
                "z": south_d,
                "w": rw,
                "d": north_d,
            }
        )
        doors.append(
            {
                "room": r["nameEn"],
                "wall": "south",
                "offset": 0.36,
                "width": 0.88 if task["requiresAda1500mm"] else 0.86,
                "swing": "inward",
                "hinge": "left",
            }
        )
        bath_touches_interior_shaft = (
            r["role"] == "bathroom"
            and is_interior_shaft
            and abs(south_d - shaft_z) <= 0.18
        )
        if not bath_touches_interior_shaft:
            windows.append(
                {
                    "room": r["nameEn"],
                    "wall": "north",
                    "offset": 0.50,
                    "width": 1.0 if r["role"] == "bathroom" else min(2.2, rw * 0.52),
                }
            )
        if r["role"] == "bathroom":
            fixtures.append(
                {
                    "room": r["nameEn"],
                    "kind": "vanity",
                    "name": "Cleared North Vanity & WC",
                    "x": round(cur_x + rw * 0.50, 3),
                    "z": round(lot_d - 0.5 * wt - 0.34, 3),
                    "w": min(0.90, round(rw - wt - 0.24, 2)),
                    "d": 0.54,
                }
            )
        elif "bed" in r.get("requiredFixtures", []):
            fixtures.append(
                {
                    "room": r["nameEn"],
                    "kind": "bed",
                    "name": f"{r['nameEn']} Queen Bed",
                    "x": round(cur_x + rw * 0.50, 3),
                    "z": round(lot_d - 0.5 * wt - 0.14 - 1.025, 3),
                    "w": 1.60,
                    "d": 2.05,
                }
            )
        cur_x = round(cur_x + rw, 3)

    candidate = {
        "wallThickness": wt,
        "lotWidthM": lot_w,
        "lotDepthM": lot_d,
        "rooms": rooms,
        "doors": doors,
        "windows": windows,
        "fixtures": fixtures,
    }

    iterations = 1
    report = audit_layout(candidate, task)
    while not report["overallPassed"] and iterations < 4:
        iterations += 1
        if not report["rules"]["R3_DOOR_SWING_90_ARC"]["passed"]:
            for fix in candidate["fixtures"]:
                if fix["kind"] == "vanity":
                    fix["z"] = round(lot_d - 0.5 * wt - 0.32, 3)
        if not report["rules"]["R4_ADA_1500MM_TURNING"]["passed"]:
            for fix in candidate["fixtures"]:
                if fix["kind"] == "bed":
                    fix["z"] = round(lot_d - 0.5 * wt - 0.08 - 1.025, 3)
        report = audit_layout(candidate, task)

    return candidate, report, iterations
