"""
Monta o jogador.glb: esqueleto Mixamo + manequim articulado + animações (sem deslocamento da raiz).
Uso: python build_glb.py -- <pasta_dos_fbx> <saida.glb> <saida_meta.json>
"""
import bpy, bmesh, sys, os, glob, json, math
from mathutils import Vector, Matrix

args = sys.argv[sys.argv.index('--')+1:]
SRC, OUT, META = args
P = "mixamorig:"

# nome do arquivo (sem prefixo do upload) -> nome da animação no jogo
FILES = {
    "Idle": "Idle", "Running": "Run", "Running_Backward": "RunBack",
    "Soccer_Header": "JumpHeader", "Header": "Header", "Header_Soccerball": "HeaderBall",
    "Kneeing_Soccerball": "ThighTouch", "Receive": "ChestTouch",
    "Flying_Bicycle_Kick": "SharkAttack", "Victory": "Celebrate",
    "Soccer_Penalty_Kick": "Kick",
}

def find(name):
    for f in glob.glob(os.path.join(SRC, "*.fbx")):
        base = os.path.basename(f).split("-", 1)[-1][:-4]
        if base == name: return f
    raise SystemExit("faltou " + name)

def fcurves(act):
    out = []
    for layer in act.layers:
        for strip in layer.strips:
            for cb in strip.channelbags:
                out += list(cb.fcurves)
    return out

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.fbx(filepath=find("Idle"), automatic_bone_orientation=False)
arm = [o for o in bpy.context.scene.objects if o.type == "ARMATURE"][0]
arm.name = "Jogador"
base_action = arm.animation_data.action

actions = {}
meta = {}
for src_name, anim in FILES.items():
    if src_name == "Idle":
        act = base_action
    else:
        before = set(bpy.data.objects)
        bpy.ops.import_scene.fbx(filepath=find(src_name), automatic_bone_orientation=False)
        new = [o for o in bpy.data.objects if o not in before]
        a2 = [o for o in new if o.type == "ARMATURE"][0]
        act = a2.animation_data.action
        act.use_fake_user = True
        for o in new: bpy.data.objects.remove(o, do_unlink=True)
    act.name = anim
    # Remove o deslocamento horizontal da raiz (o jogo move o boneco). Mantém a altura (pulos).
    for fc in fcurves(act):
        # No pulo, a subida vem do jogo; a animação só cuida das pernas e do corpo.
        strip_idx = (0, 1, 2) if anim == "JumpHeader" else (0, 2)
        if fc.data_path == f'pose.bones["{P}Hips"].location' and fc.array_index in strip_idx:
            v0 = fc.keyframe_points[0].co[1]
            for k in fc.keyframe_points:
                k.co[1] = v0; k.handle_left[1] = v0; k.handle_right[1] = v0
    f0, f1 = act.frame_range
    meta[anim] = {"frames": [int(f0), int(f1)]}
    actions[anim] = act

# Coloca cada animação numa trilha NLA (o exportador glTF gera uma animação por trilha)
arm.animation_data.action = None
for anim, act in actions.items():
    tr = arm.animation_data.nla_tracks.new()
    tr.name = anim
    st = tr.strips.new(anim, int(act.frame_range[0]), act)
    try:
        st.action_slot = act.slots[0]
    except Exception as e:
        print("slot", e)
    tr.mute = False

# ---------- Manequim articulado (pose de repouso) ----------
arm.data.pose_position = "REST"
bpy.context.view_layer.update()
mw = arm.matrix_world

PARTS = {  # osso: (raio em m, material, achatamento x/z)
    "Hips": (0.15, "shorts", (1.25, 0.85)), "Spine": (0.135, "shirt", (1.25, 0.8)),
    "Spine1": (0.145, "shirt", (1.3, 0.8)), "Spine2": (0.16, "shirt", (1.35, 0.8)),
    "Neck": (0.055, "skin", (1, 1)),
    "LeftShoulder": (0.06, "shirt", (1, 1)), "RightShoulder": (0.06, "shirt", (1, 1)),
    "LeftArm": (0.055, "skin", (1, 1)), "RightArm": (0.055, "skin", (1, 1)),
    "LeftForeArm": (0.045, "skin", (1, 1)), "RightForeArm": (0.045, "skin", (1, 1)),
    "LeftUpLeg": (0.085, "shorts", (1, 1)), "RightUpLeg": (0.085, "shorts", (1, 1)),
    "LeftLeg": (0.062, "skin", (1, 1)), "RightLeg": (0.062, "skin", (1, 1)),
    "LeftFoot": (0.048, "skin", (1, 1)), "RightFoot": (0.048, "skin", (1, 1)),
    "LeftToeBase": (0.038, "skin", (1, 1)), "RightToeBase": (0.038, "skin", (1, 1)),
}
mats = {}
for name, col in {"skin": (0.78, 0.55, 0.4, 1), "shirt": (0.95, 0.5, 0.12, 1), "shorts": (0.15, 0.15, 0.2, 1)}.items():
    m = bpy.data.materials.new(name); m.diffuse_color = col
    m.use_nodes = True
    bsdf = m.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = col
    bsdf.inputs["Roughness"].default_value = 0.8 if name != "skin" else 0.55
    mats[name] = m

bm = bmesh.new()
mat_index = {n: i for i, n in enumerate(mats)}
deform = bm.verts.layers.deform.verify()
group_names = []

def add_segment(bone_name, radius, mat, flat, a, b):
    """Elipsoide alongado de a até b, preso 100% ao osso."""
    gi = len(group_names); group_names.append(P + bone_name)
    axis = (b - a); length = max(axis.length, 1e-4)
    rot = axis.normalized().to_track_quat("Z", "Y").to_matrix().to_4x4()
    res = bmesh.ops.create_uvsphere(bm, u_segments=12, v_segments=8, radius=1.0)
    verts = res["verts"]
    sx, sz = flat
    half = max(length / 2 + radius * 0.35, radius * 1.1)
    m = Matrix.Translation((a + b) / 2) @ rot @ Matrix.Diagonal((radius * sx, radius * sz, half, 1))
    for v in verts:
        v.co = m @ v.co
        v[deform][gi] = 1.0
    for f in {f for v in verts for f in v.link_faces}:
        f.material_index = mat_index[mat]; f.smooth = True

bones = arm.data.bones
for bname, (r, mat, flat) in PARTS.items():
    bone = bones.get(P + bname)
    if not bone: print("sem osso", bname); continue
    a = mw @ bone.head_local; b = mw @ bone.tail_local
    if bname in ("Hips",): a, b = a + Vector((0, 0, -0.06)), a + Vector((0, 0, 0.08))
    add_segment(bname, r, mat, flat, a, b)
# Cabeça e mãos (esferas)
for bname, r in (("Head", 0.105), ("LeftHand", 0.045), ("RightHand", 0.045)):
    bone = bones[P + bname]
    a = mw @ bone.head_local; b = mw @ bone.tail_local
    c = a + (b - a) * (0.45 if bname == "Head" else 0.4)
    add_segment(bname, r, "skin", (1, 1.1) if bname == "Head" else (1, 1), c - Vector((0, 0, 0.001)), c + Vector((0, 0, 0.001)))

me = bpy.data.meshes.new("Corpo")
bm.to_mesh(me); bm.free()
body = bpy.data.objects.new("Corpo", me)
bpy.context.collection.objects.link(body)
for m in mats.values(): me.materials.append(m)
# grupos de vértices na mesma ordem dos índices usados
for g in group_names: body.vertex_groups.new(name=g)
body.parent = arm
body.matrix_parent_inverse = arm.matrix_world.inverted()
mod = body.modifiers.new("Armature", "ARMATURE"); mod.object = arm
arm.data.pose_position = "POSE"

# altura do manequim (para conferência)
zs = [ (body.matrix_world @ v.co).z for v in me.vertices ]
print("ALTURA", round(max(zs) - min(zs), 3), "MIN", round(min(zs), 3))

bpy.ops.export_scene.gltf(
    filepath=OUT, export_format="GLB", export_animation_mode="NLA_TRACKS",
    export_skins=True, export_morph=False, export_yup=True, export_apply=False,
    export_force_sampling=True, export_frame_step=1, export_optimize_animation_size=True,
    export_anim_slide_to_zero=True, export_materials="EXPORT",
)
json.dump(meta, open(META, "w"), indent=1)
print("OK", OUT, os.path.getsize(OUT))
