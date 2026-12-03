import os
import json
import math
import subprocess
import bpy
import bmesh
from mathutils import Vector

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
REPO_ROOT = os.path.abspath(os.path.join(SCRIPT_DIR, "..", ".."))
SHOTS_DIR = os.path.join(REPO_ROOT, "shots")
os.makedirs(SHOTS_DIR, exist_ok=True)

# Real accepted layouts:
# t014 ("Forty-Two Unit Ribbon", 12 pieces, joinery.json, ~wren-refill-a)
# t004 ("Flush Bench Joinery", 6 pieces, bench.json, ~neon-builder-two)
joinery_set = json.load(open(os.path.join(REPO_ROOT, "sets", "joinery.json")))
bench_set = json.load(open(os.path.join(REPO_ROOT, "sets", "bench.json")))
t014 = json.load(open(os.path.join(REPO_ROOT, "layouts", "t014.json")))
t004 = json.load(open(os.path.join(REPO_ROOT, "layouts", "t004.json")))


def turn_point(x, y, turn, flip):
    if flip:
        x = -x
    if turn == 0:
        return (x, y)
    if turn == 90:
        return (-y, x)
    if turn == 180:
        return (-x, -y)
    if turn == 270:
        return (y, -x)
    raise ValueError(turn)


def transform_poly(verts, pl):
    pts = [turn_point(u, v, pl["turn"], pl.get("flip", False)) for (u, v) in verts]
    min_x = min(p[0] for p in pts)
    min_y = min(p[1] for p in pts)
    return [(p[0] - min_x + pl["x"], p[1] - min_y + pl["y"]) for p in pts]


bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene

# Cycles Metal GPU
scene.render.engine = "CYCLES"
prefs = bpy.context.preferences.addons["cycles"].preferences
try:
    prefs.compute_device_type = "METAL"
    prefs.get_devices()
    has_gpu = False
    for d in prefs.devices:
        if d.type == "METAL":
            d.use = True
            has_gpu = True
        else:
            d.use = False
    scene.cycles.device = "GPU" if has_gpu else "CPU"
except Exception:
    scene.cycles.device = "CPU"

scene.cycles.samples = 144
scene.cycles.use_denoising = True
scene.cycles.max_bounces = 8

scene.view_settings.view_transform = "AgX"
try:
    scene.view_settings.look = "AgX - Medium High Contrast"
except Exception:
    scene.view_settings.look = "None"
scene.view_settings.exposure = -1.20

scene.render.resolution_x = 1600
scene.render.resolution_y = 1200
scene.render.resolution_percentage = 100
scene.render.image_settings.file_format = "JPEG"
scene.render.image_settings.quality = 94


def srgb_to_linear(hex_str):
    h = hex_str.lstrip("#")
    r, g, b = [int(h[i:i + 2], 16) / 255.0 for i in (0, 2, 4)]
    def conv(c):
        return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4
    return (conv(r), conv(g), conv(b), 1.0)


def make_wood(name, col_a, col_b, sx=4.0, sy=26.0, rough=0.42, coat=0.18):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = nt.nodes["Principled BSDF"]
    if "Coat Weight" in bsdf.inputs:
        bsdf.inputs["Coat Weight"].default_value = coat
        bsdf.inputs["Coat Roughness"].default_value = 0.22
    tc = nt.nodes.new("ShaderNodeTexCoord")
    mp = nt.nodes.new("ShaderNodeMapping")
    mp.inputs["Scale"].default_value = (sx, sy, 8.0)
    nt.links.new(tc.outputs["Object"], mp.inputs["Vector"])
    wv = nt.nodes.new("ShaderNodeTexWave")
    wv.wave_type = "BANDS"
    wv.bands_direction = "X"
    wv.inputs["Scale"].default_value = 3.0
    wv.inputs["Distortion"].default_value = 4.0
    wv.inputs["Detail"].default_value = 4.0
    nt.links.new(mp.outputs["Vector"], wv.inputs["Vector"])
    mix = nt.nodes.new("ShaderNodeMix")
    mix.data_type = "RGBA"
    mix.inputs["A"].default_value = srgb_to_linear(col_a)
    mix.inputs["B"].default_value = srgb_to_linear(col_b)
    nt.links.new(wv.outputs["Fac"], mix.inputs["Factor"])
    nt.links.new(mix.outputs["Result"], bsdf.inputs["Base Color"])
    bsdf.inputs["Roughness"].default_value = rough
    bmp = nt.nodes.new("ShaderNodeBump")
    bmp.inputs["Strength"].default_value = 0.05
    bmp.inputs["Distance"].default_value = 0.0003
    nt.links.new(wv.outputs["Fac"], bmp.inputs["Height"])
    nt.links.new(bmp.outputs["Normal"], bsdf.inputs["Normal"])
    return mat


def make_metal(name, hex_color, rough=0.22):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes["Principled BSDF"]
    bsdf.inputs["Base Color"].default_value = srgb_to_linear(hex_color)
    bsdf.inputs["Metallic"].default_value = 1.0
    bsdf.inputs["Roughness"].default_value = rough
    return mat


# Curated marquetry & stained hardwood workshop palette
mat_bench = make_wood("DarkWalnutBench", "#33251B", "#231911", sx=2.5, sy=16.0, rough=0.52, coat=0.10)
mat_jig_bed = make_wood("JigBedAsh", "#262B30", "#1E2226", sx=4.0, sy=20.0, rough=0.62, coat=0.05)
mat_brass = make_metal("BrassFence", "#D6A844", rough=0.20)
mat_steel = make_metal("SteelBlade", "#C2C8CE", rough=0.18)

PIECE_MATS = [
    make_wood("Maple", "#DEC497", "#C9AB78", sx=5.0, sy=30.0, rough=0.38, coat=0.22),
    make_wood("TerracottaStain", "#BA5334", "#9E3F24", sx=5.0, sy=30.0, rough=0.40, coat=0.20),
    make_wood("SageStain", "#4C735B", "#395945", sx=5.0, sy=30.0, rough=0.40, coat=0.20),
    make_wood("SlateStain", "#375B78", "#27455E", sx=5.0, sy=30.0, rough=0.40, coat=0.20),
    make_wood("OchreStain", "#C99028", "#AE7719", sx=5.0, sy=30.0, rough=0.40, coat=0.20),
    make_wood("Cherry", "#9E4C31", "#7E3821", sx=5.0, sy=30.0, rough=0.38, coat=0.24),
    make_wood("Walnut", "#66462E", "#4D321E", sx=5.0, sy=30.0, rough=0.40, coat=0.22),
    make_wood("TealStain", "#2B666B", "#1F4F54", sx=5.0, sy=30.0, rough=0.40, coat=0.20),
]


def add_box(name, size, loc, mat, bevel=0.0006, rot=(0, 0, 0)):
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=loc, rotation=rot)
    obj = bpy.context.active_object
    obj.name = name
    obj.scale = size
    bpy.ops.object.transform_apply(scale=True)
    if bevel > 0:
        m = obj.modifiers.new("Bevel", "BEVEL")
        m.width = bevel
        m.segments = 3
    obj.data.materials.append(mat)
    return obj


def build_polygon_block(name, pts_2d, offset_x, offset_y, unit_m, z0, height, mat, shrink=0.00038):
    # Inset vertices slightly toward centroid so crisp laser-cut kerf seams catch real shadows!
    cx = sum(p[0] for p in pts_2d) / len(pts_2d)
    cy = sum(p[1] for p in pts_2d) / len(pts_2d)
    # Use small uniform inset along inward edge normals (or safe centroid shrink for concave polygons -> slight 2% scale)
    scaled = []
    for (x, y) in pts_2d:
        wx = offset_x + x * unit_m
        wy = offset_y + y * unit_m
        # Pull gently toward local center by tiny kerf factor
        wcx = offset_x + cx * unit_m
        wcy = offset_y + cy * unit_m
        dx, dy = wx - wcx, wy - wcy
        d = math.hypot(dx, dy)
        if d > 1e-6:
            f = max(0.92, (d - shrink) / d)
            wx = wcx + dx * f
            wy = wcy + dy * f
        scaled.append((wx, wy))

    # Build extruded clean polygon via Blender 2D Curve (handles arbitrary concave polygons flawlessly!)
    cd = bpy.data.curves.new(name, type="CURVE")
    cd.dimensions = "2D"
    cd.fill_mode = "BOTH"
    cd.extrude = height / 2.0
    cd.bevel_depth = 0.00035
    cd.bevel_resolution = 3
    sp = cd.splines.new("POLY")
    sp.points.add(len(scaled) - 1)
    for i, (wx, wy) in enumerate(scaled):
        sp.points[i].co = (wx, wy, 0.0, 1.0)
    sp.use_cyclic_u = True

    obj = bpy.data.objects.new(name, cd)
    bpy.context.collection.objects.link(obj)
    obj.location = (0.0, 0.0, z0 + height / 2.0)
    obj.data.materials.append(mat)
    return obj


# Workbench
add_box("Workbench", (0.9, 0.7, 0.02), (0, 0, -0.01), mat_bench, bevel=0.0)

# Scale: 1 unit = 6.2mm -> t014 strip (42 x 8) = 260mm x 49.6mm!
# Let's frame the dramatic interlocking center of t014 (all 12 pieces) + t004 (6 pieces, width 6) parallel in front!
UNIT = 0.0062
TRAY_Z = 0.006

def place_strip(layout, pset, ox, oy, strip_w_units, mat_offset=0, lift_piece_idx=None):
    by_id = {p["id"]: p["vertices"] for p in pset["pieces"]}
    max_x = 0
    polys = []
    for pl in layout["placements"]:
        poly = transform_poly(by_id[pl["piece"]], pl)
        max_x = max(max_x, max(p[0] for p in poly))
        polys.append((pl["piece"], poly))

    strip_len = max_x * UNIT
    strip_wid = strip_w_units * UNIT

    # Dark slate jig bed + precision brushed brass side fences
    add_box(f"Bed_{layout['id']}", (strip_len + 0.012, strip_wid + 0.012, TRAY_Z), (ox + strip_len / 2, oy + strip_wid / 2, TRAY_Z / 2), mat_jig_bed, bevel=0.0006)
    rail_t = 0.0045
    rail_h = 0.0095
    add_box(f"RailS_{layout['id']}", (strip_len + 0.012, rail_t, rail_h), (ox + strip_len / 2, oy - rail_t / 2 - 0.0005, TRAY_Z + rail_h / 2 - 0.001), mat_brass, bevel=0.0005)
    add_box(f"RailN_{layout['id']}", (strip_len + 0.012, rail_t, rail_h), (ox + strip_len / 2, oy + strip_wid + rail_t / 2 + 0.0005, TRAY_Z + rail_h / 2 - 0.001), mat_brass, bevel=0.0005)
    add_box(f"RailW_{layout['id']}", (rail_t, strip_wid + 2 * rail_t + 0.001, rail_h), (ox - rail_t / 2 - 0.0005, oy + strip_wid / 2, TRAY_Z + rail_h / 2 - 0.001), mat_brass, bevel=0.0005)

    for idx, (pid, poly) in enumerate(polys):
        mat = PIECE_MATS[(idx + mat_offset) % len(PIECE_MATS)]
        h = 0.0078
        z_off = TRAY_Z + (0.0028 if idx == lift_piece_idx else 0.0)
        obj = build_polygon_block(f"{layout['id']}_{pid}", poly, ox, oy, UNIT, z_off, h, mat)
        if idx == lift_piece_idx:
            # Slightly proud piece being fitted into the tight puzzle!
            obj.rotation_euler = (math.radians(-3.5), math.radians(2.5), 0.0)


# Strip 1 (main hero): t014 ("Forty-Two Unit Ribbon", 12 pieces, 42x8) centered horizontally
place_strip(t014, joinery_set, ox=-21 * UNIT, oy=0.006, strip_w_units=8, mat_offset=0, lift_piece_idx=4)
# Strip 2 (foreground companion): t004 ("Flush Bench Joinery", 6 pieces, width 6) nestled cleanly in front
place_strip(t004, bench_set, ox=-15 * UNIT, oy=-0.056, strip_w_units=6, mat_offset=3, lift_piece_idx=None)

# Warm craft studio lighting
world = bpy.data.worlds.new("JoineryWorld")
scene.world = world
world.use_nodes = True
bg = world.node_tree.nodes["Background"]
bg.inputs["Color"].default_value = srgb_to_linear("#1E1A16")
bg.inputs["Strength"].default_value = 0.22


def add_area_light(name, loc, target, energy, sx, sy, color):
    ld = bpy.data.lights.new(name, type="AREA")
    ld.energy = energy
    ld.shape = "RECTANGLE"
    ld.size = sx
    ld.size_y = sy
    ld.color = color
    lo = bpy.data.objects.new(name, ld)
    bpy.context.collection.objects.link(lo)
    lo.location = loc
    lo.rotation_euler = (Vector(target) - Vector(loc)).to_track_quat("-Z", "Y").to_euler()
    return lo


add_area_light("CraftKey", (-0.32, -0.24, 0.28), (0.0, 0.0, 0.01), 16.0, 0.42, 0.30, (1.0, 0.94, 0.84))
add_area_light("CraftFill", (0.36, -0.10, 0.26), (0.0, 0.0, 0.01), 5.5, 0.38, 0.28, (0.80, 0.90, 1.0))
add_area_light("CraftRim", (0.02, 0.34, 0.18), (0.0, 0.0, 0.01), 10.0, 0.40, 0.14, (1.0, 0.95, 0.86))

# Camera framing the interlocking strips at a dramatic craft-bench 3/4 perspective
cam_data = bpy.data.cameras.new("FitCam")
cam_data.lens = 68.0
cam_data.dof.use_dof = True
cam_data.dof.aperture_fstop = 8.0
cam_obj = bpy.data.objects.new("FitCam", cam_data)
bpy.context.collection.objects.link(cam_obj)
scene.camera = cam_obj

cam_pos = Vector((0.068, -0.245, 0.215))
cam_target = Vector((-0.010, -0.002, 0.010))
cam_obj.location = cam_pos
cam_obj.rotation_euler = (cam_target - cam_pos).to_track_quat("-Z", "Y").to_euler()
cam_data.dof.focus_distance = (cam_target - cam_pos).length

blend_path = os.path.join(SCRIPT_DIR, "cover.blend")
bpy.ops.wm.save_as_mainfile(filepath=blend_path, compress=True)

cover_path = os.path.join(SHOTS_DIR, "cover.jpg")
scene.render.filepath = cover_path
bpy.ops.render.render(write_still=True)

small_path = os.path.join(SHOTS_DIR, "cover-small.jpg")
subprocess.run(["sips", "-z", "600", "800", "-s", "format", "jpeg", "-s", "formatOptions", "90", cover_path, "--out", small_path], check=True)
print(f"Rendered {cover_path} and {small_path}")
