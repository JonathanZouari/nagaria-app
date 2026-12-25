"""Claude 3D parts (design/cad/*.stl) -> textures, wardrobe.glb and poster for the site.
python export_site.py CAD_DIR PROTOTYPE_DIR   (needs bpy)"""
import sys, os, glob
import bpy
from mathutils import Vector
CAD, OUT = map(os.path.abspath, sys.argv[1:3])
GRAIN = 2.4  # metres of wood along the grain covered by one texture; one metre across

def lin(h):
    f = lambda v: v/12.92 if v <= .04045 else ((v+.055)/1.055)**2.4
    return tuple(f(int(h[i:i+2], 16)/255) for i in (0, 2, 4)) + (1,)

def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sc = bpy.context.scene; sc.render.engine = "CYCLES"
    pr = bpy.context.preferences.addons["cycles"].preferences; pr.compute_device_type = "OPTIX"; pr.get_devices()
    for d in pr.devices: d.use = d.type == "OPTIX"
    sc.cycles.device = "GPU"; sc.cycles.use_denoising = True
    return sc

def camera(sc, loc, rot):
    cd = bpy.data.cameras.new("c"); co = bpy.data.objects.new("c", cd); co.location = loc; co.rotation_euler = rot
    bpy.context.collection.objects.link(co); sc.camera = co
    return co

def texture(name, dark, light, seed):
    sc = reset(); sc.cycles.samples = 16; sc.view_settings.view_transform = "Standard"
    sc.render.resolution_x, sc.render.resolution_y = 768, 1843
    bpy.ops.mesh.primitive_plane_add(size=1); bpy.context.object.scale = (1, GRAIN, 1)
    m = bpy.data.materials.new("w"); m.use_nodes = True; bpy.context.object.data.materials.append(m)
    n, L = m.node_tree.nodes, m.node_tree.links; n.clear()
    co = n.new("ShaderNodeNewGeometry"); r = n.new("ShaderNodeValToRGB"); em = n.new("ShaderNodeEmission"); o = n.new("ShaderNodeOutputMaterial")
    def noise(scale, detail, dist, off):
        mp = n.new("ShaderNodeMapping"); mp.inputs["Scale"].default_value = scale; mp.inputs["Location"].default_value = (off, off*.7, seed)
        no = n.new("ShaderNodeTexNoise"); no.inputs["Scale"].default_value = 1; no.inputs["Detail"].default_value = detail; no.inputs["Distortion"].default_value = dist
        L.new(co.outputs["Position"], mp.inputs[0]); L.new(mp.outputs[0], no.inputs["Vector"]); return no.outputs[0]
    mix = n.new("ShaderNodeMath"); mix.operation = "MULTIPLY_ADD"; mix.inputs[1].default_value = .35
    half = n.new("ShaderNodeMath"); half.operation = "MULTIPLY"; half.inputs[1].default_value = .65
    L.new(noise((9, .55, 1), 6, .6, 3), half.inputs[0]); L.new(noise((170, 3.5, 1), 4, 0, 9), mix.inputs[0]); L.new(half.outputs[0], mix.inputs[2])
    r.color_ramp.elements[0].position, r.color_ramp.elements[1].position = .36, .64
    r.color_ramp.elements[0].color, r.color_ramp.elements[1].color = lin(dark), lin(light)
    L.new(mix.outputs[0], r.inputs[0]); L.new(r.outputs[0], em.inputs[0]); L.new(em.outputs[0], o.inputs[0])
    c = camera(sc, (0, 0, 2), (0, 0, 0)); c.data.type = "ORTHO"; c.data.ortho_scale = GRAIN
    sc.render.image_settings.file_format = "JPEG"; sc.render.image_settings.quality = 86; sc.render.filepath = os.path.join(OUT, name+".jpg")
    bpy.ops.render.render(write_still=True); print("texture", name)

texture("walnut", "4a2b19", "8a5c39", 1); texture("oak", "c0925c", "e2bd8b", 5)
sc = reset()
MATS = {}
def mat(kind):
    if kind in MATS: return MATS[kind]
    m = bpy.data.materials.new(kind); m.use_nodes = True; t = m.node_tree; b = t.nodes["Principled BSDF"]
    color, rough, metal = {"white": ("f3f0ea", .5, 0), "gold": ("c99a3f", .3, .9), "mirror": ("e6ecee", .03, 1)}.get(kind, (None, .55, 0))
    b.inputs["Roughness"].default_value = rough; b.inputs["Metallic"].default_value = metal
    if color: b.inputs["Base Color"].default_value = lin(color)
    else:
        im = t.nodes.new("ShaderNodeTexImage"); im.image = bpy.data.images.load(os.path.join(OUT, kind+".jpg")); im.extension = "MIRROR"
        t.links.new(im.outputs[0], b.inputs["Base Color"])
    MATS[kind] = m; return m

def kind(name):
    if "__" in name: return name.split("__")[1]
    if name == "door_wood": return "walnut"
    if name in ("rail", "track_top", "track_bottom"): return "gold"
    return "white" if name in ("side_l", "side_r", "top", "bottom", "plinth", "door_mirror") else "oak"

def uv(o):
    me = o.data; layer = me.uv_layers.new(name="UVMap"); size = list(o.dimensions); grain = size.index(max(size))
    for f in me.polygons:
        flat = max(range(3), key=lambda i: abs(f.normal[i])); a, b = [i for i in range(3) if i != flat]
        v = a if a == grain else b; u = b if v == a else a
        for li in f.loop_indices:
            c = me.vertices[me.loops[li].vertex_index].co; layer.data[li].uv = (c[u]+.13, c[v]/GRAIN)

files = {os.path.basename(f)[:-4]: f for f in glob.glob(CAD+"/*.stl")}
objs = {}
for name, f in sorted(files.items()):
    bpy.ops.wm.stl_import(filepath=f, global_scale=.001)
    o = bpy.context.object; bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    o.data.materials.clear(); o.data.materials.append(mat(kind(name))); uv(o); objs[name] = o
for name in [n for n in objs if "__" in n or n == "wall_rail"]:
    main = "back" if name == "wall_rail" else name.split("__")[0]
    bpy.ops.object.select_all(action="DESELECT"); objs[name].select_set(True); objs[main].select_set(True); bpy.context.view_layer.objects.active = objs[main]
    bpy.ops.object.join(); del objs[name]
for name, o in objs.items(): o.name = name
bpy.ops.object.select_all(action="SELECT")
bpy.ops.export_scene.gltf(filepath=os.path.join(OUT, "wardrobe.glb"), export_format="GLB", use_selection=True, export_yup=True, export_image_format="JPEG")
print("glb", len(objs), "parts", os.path.getsize(os.path.join(OUT, "wardrobe.glb"))//1024, "KB")
# Poster: shown while the 3D loads, or instead of it.
sc.cycles.samples = 96; sc.render.film_transparent = True; sc.render.resolution_x, sc.render.resolution_y = 1000, 1000
w = bpy.data.worlds.new("w"); sc.world = w; w.use_nodes = True; w.node_tree.nodes["Background"].inputs[0].default_value = (1, 1, 1, 1); w.node_tree.nodes["Background"].inputs[1].default_value = .9
l = bpy.data.lights.new("a", "AREA"); l.size = 2.5; l.energy = 500; lo = bpy.data.objects.new("a", l); lo.location = (-4, -5, 5.5); lo.rotation_euler = (Vector((0, 0, 1.2))-lo.location).to_track_quat("-Z", "Y").to_euler(); bpy.context.collection.objects.link(lo)
d = Vector((.62, -1, .2)).normalized(); c = camera(sc, Vector((0, 0, 1.2))+d*8.6, (-d).to_track_quat("-Z", "Y").to_euler()); c.data.lens = 85
sc.view_settings.view_transform = "Standard"
sc.render.image_settings.file_format = "WEBP"; sc.render.image_settings.color_mode = "RGBA"; sc.render.filepath = os.path.join(OUT, "poster.webp")
bpy.ops.render.render(write_still=True); print("poster")
