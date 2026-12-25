"""Renders the wardrobe images for the design questionnaire.
python wardrobe.py OUT_DIR [name ...]   (needs the bpy package; no names = all)"""
import sys, os, time
import bpy
from mathutils import Vector

W, H, D, T = 2.0, 2.4, 0.6, 0.03   # metres; T is thicker than a real board so edges read at thumbnail size
SPLIT = 0.05                        # x of the divider
PLINTH = 0.08

# name, centre, size, material role, level (0 big parts, 1 inside, 2 hardware), group
def parts(door):
    out = []
    add = lambda n, c, s, m, l, g: out.append((n, Vector(c), Vector(s), m, l, g))
    zmid = PLINTH + (H - PLINTH) / 2
    add("side_l", (-W/2+T/2, 0, zmid), (T, D, H-PLINTH), "body", 0, "left")
    add("side_r", (W/2-T/2, 0, zmid), (T, D, H-PLINTH), "body", 0, "right")
    add("top", (0, 0, H-T/2), (W-2*T, D, T), "body", 0, "top")
    add("bottom", (0, 0, PLINTH+T/2), (W-2*T, D, T), "body", 0, "bottom")
    add("plinth", (0, .02, PLINTH/2), (W-.04, D-.06, PLINTH), "metal", 0, "plinth")
    add("back", (0, D/2+.006, zmid), (W-.01, .012, H-PLINTH-.01), "inside", 0, "back")
    add("divider", (SPLIT, .03, zmid), (T, D-.09, H-PLINTH-2*T), "inside", 1, "divider")
    lx, lw = (-W/2+T+SPLIT-T/2)/2, (W/2-T+SPLIT-T/2)
    rx, rw = (W/2-T+SPLIT+T/2)/2, (W/2-T-SPLIT-T/2)
    add("shelf_l", (lx, .03, 2.02), (lw-.004, D-.1, .024), "inside", 1, "shelf")
    for i, z in enumerate((1.12, 1.45, 1.75, 2.05)):
        add(f"shelf_r{i}", (rx, .03, z), (rw-.004, D-.1, .024), "inside", 1, "shelf")
    dh = .235
    for i in range(4):
        z = PLINTH+T+.01+dh/2+i*(dh+.008)
        add(f"dfront{i}", (rx, -D/2+.09, z), (rw-.01, .02, dh), "drawer", 1, f"drawer{i}")
        for n, c, s in (("a", (rx-rw/2+.025, .03, z-.02), (.014, D-.18, dh-.07)), ("b", (rx+rw/2-.025, .03, z-.02), (.014, D-.18, dh-.07)),
                        ("c", (rx, D/2-.07, z-.02), (rw-.05, .014, dh-.07)), ("d", (rx, .03, z-dh/2+.03), (rw-.05, D-.18, .01))):
            add(f"dbox{i}{n}", c, s, "inside", 1, f"drawer{i}")
        add(f"dpull{i}", (rx, -D/2+.074, z+.05), (.16, .014, .014), "metal", 1, f"drawer{i}")
    add("rail", (lx, .03, 1.9), (lw-.01, .028, .028), "metal", 2, "rail")
    for i in range(6):
        add(f"screw{i}", ((-1)**i*(W/2+.004), (-.18, 0, .18)[i % 3], H-.05 if i < 3 else PLINTH+.05), (.03, .03, .03), "metal", 2, "screw_l" if i % 2 else "screw_r")
    y = -D/2-.02
    zl, hl = zmid, H-PLINTH-.03
    if door == "shaker":
        n, w = 4, (W-.02)/4
        for i in range(n):
            x = -W/2+.01+w*(i+.5); g = f"door{i}"
            add(g, (x, y, zl), (w-.006, .016, hl), "front", 0, g)
            b = .075
            for k, c, s in (("t", (x, y-.014, zl+hl/2-b/2), (w-.006, .014, b)), ("b", (x, y-.014, zl-hl/2+b/2), (w-.006, .014, b)), ("m", (x, y-.014, zl-.15), (w-.006, .014, b)),
                            ("l", (x-w/2+b/2+.003, y-.014, zl), (b, .014, hl-2*b)), ("r", (x+w/2-b/2-.003, y-.014, zl), (b, .014, hl-2*b))):
                add(g+k, c, s, "front", 0, g)
            add(g+"h", (x+(1 if i % 2 == 0 else -1)*(w/2-.045), y-.035, zl-.15), (.022, .03, .16), "metal", 0, g)
    else:
        add("track_t", (0, y+.005, H-.02), (W-.01, .05, .03), "metal", 2, "track_t")
        add("track_b", (0, y+.005, PLINTH+.01), (W-.01, .05, .02), "metal", 2, "track_b")
        for i in range(2):
            x, yy, w, g = (-1 if i == 0 else 1)*W/4, y-(.03 if i else 0), W/2+.03, f"door{i}"
            m = "mirror" if door == "mirror" and i else "front"
            add(g, (x, yy, zl), (w, .022, hl-.03), m, 0, g)
            if door == "slats":
                for k in range(16):
                    add(f"{g}s{k}", (x-w/2+.035+k*(w-.07)/15, yy-.018, zl), (.03, .018, hl-.03), "front", 0, g)
            else:
                add(g+"h", (x+(w/2-.05)*(-1 if i == 0 else 1), yy-.014, zl), (.022, .012, .9), "metal", 0, g)
    return out

def offset(p, mode, detail, k):
    name, c, s, m, level, g = p
    if level > detail:
        g = "body"
    door = g.startswith("door")
    if detail == 0 and not door and g != "back":
        return Vector()
    if mode == "layers":
        table = {"left": (-.35, 0, 0), "right": (.35, 0, 0), "top": (0, 0, .4), "bottom": (0, 0, -.12), "plinth": (0, 0, -.3), "back": (0, 1.0, 0),
                 "divider": (0, 0, 0), "shelf": (0, -.55, 0), "rail": (0, -.95, 0), "track_t": (0, -1.2, .22), "track_b": (0, -1.2, -.1), "screw_l": (-.6, 0, 0), "screw_r": (.6, 0, 0)}
        v = Vector(table.get(g, (0, 0, 0)))
        if g.startswith("drawer"): v = Vector((0, -.75-.17*(3-int(g[-1])), 0))
        if door: v = Vector(((-1 if c.x < 0 else 1)*1.45, -.75, 0))
        return v*k
    if mode == "all":
        v = Vector((c.x*.75, c.y*1.6, (c.z-H/2)*.55))
        if g.startswith("drawer"): v = Vector((.9, -.35-.12*int(g[-1]), (int(g[-1])-2.4)*.2))
        if door: v = Vector(((-1 if c.x < 0 else 1)*1.75, -.7, .1))
        if g == "back": v = Vector((0, 1.3, .25))
        if g == "rail": v = Vector((-.55, -.5, .1))
        if g in ("screw_l", "screw_r"): v *= 1.5
        return v*k
    if mode == "side":
        v = {"left": -1.15, "back": .0, "divider": .0, "right": 1.55, "rail": -.55, "top": 0, "bottom": 0}.get(g, 0)
        if g == "shelf": v = -.55 if c.x < SPLIT else .55
        if g.startswith("drawer"): v = 1.0
        z = {"top": .3, "bottom": -.05}.get(g, 0)
        if door: return Vector(((-1 if c.x < 0 else 1)*2.35, -.1, 0))*k
        if g.startswith("screw"): v = -1.4 if c.x < 0 else 1.8
        return Vector((v, 0, z))*k
    return Vector()

def lin(h):
    f = lambda v: v/12.92 if v <= .04045 else ((v+.055)/1.055)**2.4
    return tuple(f(int(h[i:i+2], 16)/255) for i in (0, 2, 4)) + (1,)

def paint(h, rough=.45, metal=0.):
    m = bpy.data.materials.new("p"); m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = lin(h); b.inputs["Roughness"].default_value = rough; b.inputs["Metallic"].default_value = metal
    return m

def wood(dark, light, axis):
    m = paint(light, .5); t = m.node_tree; n = t.nodes; L = t.links
    co = n.new("ShaderNodeTexCoord"); mp = n.new("ShaderNodeMapping"); no = n.new("ShaderNodeTexNoise"); r = n.new("ShaderNodeValToRGB")
    mp.inputs["Scale"].default_value = [.55 if i == axis else 26 for i in range(3)]
    no.inputs["Scale"].default_value = 1.6; no.inputs["Detail"].default_value = 9; no.inputs["Distortion"].default_value = .25
    r.color_ramp.elements[0].position, r.color_ramp.elements[1].position = .25, .7
    r.color_ramp.elements[0].color, r.color_ramp.elements[1].color = lin(dark), lin(light)
    L.new(co.outputs["Object"], mp.inputs[0]); L.new(mp.outputs[0], no.inputs["Vector"]); L.new(no.outputs[0], r.inputs[0]); L.new(r.outputs[0], n["Principled BSDF"].inputs["Base Color"])
    return m

WOODS = {"oak": ("a97845", "dcb380"), "walnut": ("3d2415", "79502f"), "birch": ("cfae7d", "ecd6ae")}
LOOKS = {  # role -> wood name or paint hex
    "oak": dict(body="oak", front="oak", inside="birch", drawer="oak"),
    "walnut": dict(body="walnut", front="walnut", inside="birch", drawer="walnut"),
    "white": dict(body="f1eeea", front="f1eeea", inside="oak", drawer="oak"),
    "color": dict(body="1f4a52", front="1f4a52", inside="birch", drawer="birch"),
}

def cube(c, s, mat, bevel=.003, round_=False):
    if round_:
        bpy.ops.mesh.primitive_cylinder_add(radius=.5, depth=1, vertices=32, location=c, rotation=(0, 1.5708, 0))
        o = bpy.context.object; o.scale = (s.z, s.y, s.x)
        bpy.ops.object.shade_smooth()
    else:
        bpy.ops.mesh.primitive_cube_add(size=1, location=c)
        o = bpy.context.object; o.scale = s
        bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
        b = o.modifiers.new("b", "BEVEL"); b.width = min(bevel, min(s)/3); b.segments = 2
    o.data.materials.append(mat)
    return o

def light(loc, size, power, color=(1, 1, 1), target=(0, 0, 1.2)):
    d = bpy.data.lights.new("a", "AREA"); d.size = size; d.energy = power; d.color = color
    o = bpy.data.objects.new("a", d); o.location = loc; o.rotation_euler = (Vector(target)-Vector(loc)).to_track_quat("-Z", "Y").to_euler()
    bpy.context.collection.objects.link(o)

def scene(name, door="flat", look="oak", mode=None, k=1., detail=2, cam=(.62, -1, .2), bg="studio"):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sc = bpy.context.scene; sc.render.engine = "CYCLES"
    pr = bpy.context.preferences.addons["cycles"].preferences; pr.compute_device_type = "OPTIX"; pr.get_devices()
    for d in pr.devices: d.use = d.type == "OPTIX"
    sc.cycles.device = "GPU"; sc.cycles.samples = 96; sc.cycles.use_denoising = True
    sc.render.resolution_x, sc.render.resolution_y = 800, 600
    sc.view_settings.view_transform = "AgX"; sc.view_settings.look = "AgX - Medium High Contrast"
    mats = {}
    def mat(role, s):
        ax = max(range(3), key=lambda i: s[i]); spec = LOOKS[look].get(role)
        key = (role, ax)
        if key not in mats:
            mats[key] = paint("2b2a29", .35, .6) if role == "metal" else paint("dfe5e6", .03, 1.) if role == "mirror" else wood(*WOODS[spec], ax) if spec in WOODS else paint(spec)
        return mats[key]
    objs = []
    for p in parts(door):
        n, c, s, m, l, g = p
        objs.append(cube(c + (offset(p, mode, detail, k) if mode else Vector()), s, mat(m, s), round_=n == "rail" or n.startswith("screw")))
    bpy.context.view_layer.update()
    pts = [o.matrix_world @ Vector(v) for o in objs for v in o.bound_box]
    low = min(p.z for p in pts)
    world = bpy.data.worlds.new("w"); sc.world = world; world.use_nodes = True
    wb = world.node_tree.nodes["Background"]
    back = {"studio": "e9e6e1", "dark": "17181a", "flat": "e9a27c", "room": "d8cfc2"}[bg]
    wb.inputs[0].default_value = lin({"studio": "ffffff", "dark": "20242c", "flat": "ffe3cf", "room": "fff4e4"}[bg]); wb.inputs[1].default_value = {"studio": .75, "dark": .12, "flat": .7, "room": .35}[bg]
    fz = low-.005
    if bg == "room":
        fm = wood("6f4a2c", "a87a4e", 0)
        cube((0, 0, fz-.05), (14, 14, .1), fm)
        cube((0, D/2+.1, fz+2), (14, .1, 4), paint(back, .8)); cube((0, D/2+.04, fz+.06), (14, .03, .12), paint("f4efe8", .5))
        cube((-.2, -1.5, fz+.008), (2.6, 1.5, .016), paint("a9998a", .95))
        cube((1.75, -.15, fz+.22), (.5, .45, .44), wood(*WOODS["walnut"], 0)); 
        bpy.ops.mesh.primitive_uv_sphere_add(radius=.17, location=(1.75, -.15, fz+.62)); bpy.ops.object.shade_smooth(); bpy.context.object.data.materials.append(paint("fff0d0", .4))
        cube((-1.75, .28, fz+1.5), (.55, .03, .75), paint("2f4b50", .6))
        light((-4.5, -4, 3.6), 1.2, 420, (1, .86, .68))
        light((4, -5, 3), 4, 90)
    else:
        bpy.ops.mesh.primitive_plane_add(size=80, location=(0, 0, fz)); bpy.context.object.data.materials.append(paint(back, .75 if bg != "dark" else .35))
        bpy.ops.mesh.primitive_plane_add(size=80, location=(0, 14, 0), rotation=(1.5708, 0, 0)); bpy.context.object.data.materials.append(paint(back, .9))
        if bg == "dark":
            light((-4, 1.5, 4), 1.5, 650, (1, .78, .55)); light((4.5, -3.5, 3), 1.2, 260, (.75, .85, 1)); light((0, -6, 5), 2, 90)
        else:
            light((-4, -5, 5.5), 2.2, 620, (1, .95, .88)); light((5, -4, 3), 4, 160)
    cd = bpy.data.cameras.new("c"); cd.lens = 55; co = bpy.data.objects.new("c", cd); bpy.context.collection.objects.link(co); sc.camera = co
    mid = Vector([(min(p[i] for p in pts)+max(p[i] for p in pts))/2 for i in range(3)])
    d = Vector(cam).normalized(); co.location = mid+d*8; co.rotation_euler = (-d).to_track_quat("-Z", "Y").to_euler()
    bpy.context.view_layer.update()
    loc, _ = co.camera_fit_coords(bpy.context.evaluated_depsgraph_get(), [x for p in pts for x in p])
    co.location = loc + d*(loc-mid).length*(.32 if bg == "room" else .12)
    if co.location.z < fz+.15: co.location.z = fz+.15
    sc.render.image_settings.file_format = "PNG"; sc.render.filepath = os.path.join(OUT, name+".png")
    t = time.time(); bpy.ops.render.render(write_still=True); print("DONE", name, round(time.time()-t, 1), flush=True)

EX = (.3, -1, .24)
SHOTS = {
    "style_flat": dict(look="white"), "style_slats": dict(door="slats"), "style_shaker": dict(door="shaker", look="white"), "style_mirror": dict(door="mirror", look="walnut"),
    "mat_oak": dict(), "mat_walnut": dict(look="walnut"), "mat_white": dict(look="white", mode="layers", k=.45, detail=0, cam=EX), "mat_color": dict(look="color"),
    "cam_front": dict(cam=(0, -1, .03)), "cam_34": dict(), "cam_top": dict(cam=(.6, -1, .55)), "cam_low": dict(cam=(.5, -1, -.12)),
    "bg_studio": dict(), "bg_room": dict(bg="room", cam=(.35, -1, .12)), "bg_dark": dict(bg="dark"), "bg_flat": dict(bg="flat"),
    "ex_layers": dict(mode="layers", cam=EX), "ex_all": dict(mode="all", cam=EX), "ex_side": dict(mode="side", cam=(.25, -1, .15)),
    "det_0": dict(mode="layers", cam=EX, detail=0, k=.7), "det_1": dict(mode="layers", cam=EX, detail=1, k=.85), "det_2": dict(mode="layers", cam=EX, detail=2),
    "seq_half": dict(mode="layers", cam=EX, k=.4),
}
OUT = os.path.abspath(sys.argv[1]); os.makedirs(OUT, exist_ok=True)
for name in sys.argv[2:] or SHOTS:
    scene(name, **SHOTS[name])
