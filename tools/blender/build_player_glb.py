"""
Monta o jogador.glb: esqueleto Mixamo + manequim articulado + animações (sem deslocamento da raiz).
Uso: python build_player_glb.py -- <pasta_dos_fbx> <saida.glb> <saida_meta.json> [beta|manequim]
"""
import bpy, bmesh, sys, os, glob, json, math
from mathutils import Vector, Matrix, Quaternion

args = sys.argv[sys.argv.index('--')+1:]
SRC, OUT, META = args[:3]
# corpo: "hibrido" (cabeça, braços e camisa realistas do Ch01 + pernas do Beta),
#        "beta" (atleta com pele do Mixamo) ou "manequim" (bonecos de elipsoides)
BODY = args[3] if len(args) > 3 else "hibrido"
BODY_FBX = "Soccer_Header_1"  # qualquer FBX baixado "With Skin"
TOP_FBX = "Ch01"  # personagem realista do Mixamo (With Skin) para cabeça, braços e camisa
TEX_SIZE = 1024
DECIMATE = 0.5
P = "mixamorig:"

# nome do arquivo (sem prefixo do upload) -> nome da animação no jogo
FILES = {
    "Idle": "Idle", "Running": "Run", "Running_Backward": "RunBack",
    "Soccer_Header": "JumpHeader", "Header": "Header", "Header_Soccerball": "HeaderBall",
    "Kneeing_Soccerball": "ThighTouch", "Receive": "ChestTouch",
    "Victory": "Celebrate",
    "Soccer_Penalty_Kick": "Kick", "Jumping_Down": "Jump", "Soccer_Pass": "Pass",
    # deslocamento e base de espera
    "Goalkeeper_Idle": "Ready", "Left_Strafe": "StrafeL", "Right_Strafe": "StrafeR",
    "Left_Turn": "TurnL", "Right_Turn": "TurnR",
    # shark: último passo, alavanca e salto mortal para trás (mantém a altura do quadril do arquivo)
    "Run_To_Flip": "SharkFlip",
    # quedas depois do shark: de lado (trecho do Stumbling) e levantar da areia (Getting Up);
    # de quatro apoios (aterrissagem agachada do Backflip, com as mãos na areia)
    "Stumbling": "Dive", "Getting_Up": "GetUp", "Backflip": "Backflip",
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

def hips_height_curve(act):
    for fc in fcurves(act):
        if fc.data_path == f'pose.bones["{P}Hips"].location' and fc.array_index == 1: return fc
idle_h = hips_height_curve(base_action).keyframe_points[0].co[1]

def strip_yaw(act):
    """Tira o giro do quadril em torno da vertical (eixo Y local): no jogo quem gira é o boneco inteiro;
    a animação fica só com os passinhos do giro."""
    rc = {fc.array_index: fc for fc in fcurves(act) if fc.data_path == f'pose.bones["{P}Hips"].rotation_quaternion'}
    assert len(rc) == 4 and len({len(rc[i].keyframe_points) for i in range(4)}) == 1, "quadril sem quaternion"
    def twist(q):
        t = Quaternion((q.w, 0.0, q.y, 0.0)); t.normalize(); return t
    get = lambda k: Quaternion([rc[i].keyframe_points[k].co[1] for i in range(4)])
    t0 = twist(get(0))
    for k in range(len(rc[0].keyframe_points)):
        q = get(k)
        q2 = t0 @ twist(q).inverted() @ q
        if q2.dot(q) < 0: q2.negate()
        for i in range(4):
            kp = rc[i].keyframe_points[k]
            kp.co[1] = q2[i]; kp.handle_left[1] = q2[i]; kp.handle_right[1] = q2[i]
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
        strip_idx = (0, 1, 2) if anim in ("JumpHeader", "Jump") else (0, 2)
        if fc.data_path == f'pose.bones["{P}Hips"].location' and fc.array_index in strip_idx:
            v0 = fc.keyframe_points[0].co[1]
            for k in fc.keyframe_points:
                k.co[1] = v0; k.handle_left[1] = v0; k.handle_right[1] = v0
    if anim in ("TurnL", "TurnR"): strip_yaw(act)
    # Animações baixadas com outro personagem (altura diferente): alinha a altura do quadril à do Idle.
    if anim in ("Pass",):
        fc = hips_height_curve(act); d = idle_h - fc.keyframe_points[0].co[1]
        print("ajuste quadril", anim, d)
        for k in fc.keyframe_points:
            k.co[1] += d; k.handle_left[1] += d; k.handle_right[1] += d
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

# ---------- Corpo: atleta "Beta" do Mixamo (With Skin) ----------
def build_beta():
    """Usa a malha com pele do Mixamo, pintada por região: camisa (tronco), short (quadril e coxas), pele (resto)."""
    before = set(bpy.data.objects)
    bpy.ops.import_scene.fbx(filepath=find(BODY_FBX), automatic_bone_orientation=False)
    new = [o for o in bpy.data.objects if o not in before]
    meshes = [o for o in new if o.type == "MESH"]
    src_arms = [o for o in new if o.type == "ARMATURE"]
    mats = {}
    for name, col, rough in (("skin", (0.62, 0.4, 0.28, 1), 0.55), ("shirt", (0.95, 0.5, 0.12, 1), 0.8), ("shorts", (0.12, 0.12, 0.16, 1), 0.8)):
        m = bpy.data.materials.new(name); m.diffuse_color = col; m.use_nodes = True
        bsdf = m.node_tree.nodes.get("Principled BSDF")
        bsdf.inputs["Base Color"].default_value = col
        bsdf.inputs["Roughness"].default_value = rough
        mats[name] = m
    order = ["skin", "shirt", "shorts"]
    region = {}
    for b in ("Spine", "Spine1", "Spine2", "LeftShoulder", "RightShoulder"): region[P + b] = 1
    for b in ("Hips", "LeftUpLeg", "RightUpLeg"): region[P + b] = 2
    # junta as partes (corpo + articulações) numa malha só
    for o in bpy.context.selected_objects: o.select_set(False)
    for o in meshes: o.select_set(True)
    bpy.context.view_layer.objects.active = meshes[0]
    if len(meshes) > 1: bpy.ops.object.join()
    body = bpy.context.view_layer.objects.active
    body.name = "Corpo"
    me = body.data
    me.materials.clear()
    for n in order: me.materials.append(mats[n])
    gname = {g.index: g.name for g in body.vertex_groups}
    waist = (arm.matrix_world @ arm.data.bones[P + "Hips"].head_local).z + 0.07
    vreg = []
    for v in me.vertices:
        acc = [0.0, 0.0, 0.0]
        for g in v.groups: acc[region.get(gname[g.group], 0)] += g.weight
        vreg.append(acc)
    for poly in me.polygons:
        acc = [0.0, 0.0, 0.0]
        for vi in poly.vertices:
            for k in range(3): acc[k] += vreg[vi][k]
        k = max(range(3), key=lambda k: acc[k])
        # barriga acima da cintura também é camisa
        if k == 2 and (body.matrix_world @ poly.center).z > waist: k = 1
        poly.material_index = k
    # leveza no celular: reduz os polígonos pela metade
    dec = body.modifiers.new("Reduz", "DECIMATE"); dec.ratio = DECIMATE
    bpy.ops.object.modifier_move_to_index(modifier="Reduz", index=0)
    bpy.ops.object.modifier_apply(modifier="Reduz")
    # passa a obedecer ao esqueleto principal (mesma pose de repouso)
    mw = body.matrix_world.copy()
    body.parent = arm
    body.matrix_world = mw
    for mod in body.modifiers:
        if mod.type == "ARMATURE": mod.object = arm
    for o in src_arms: bpy.data.objects.remove(o, do_unlink=True)
    return body

def build_mannequin():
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

    return body

def ensure_mode_object():
    if bpy.context.object and bpy.context.object.mode != "OBJECT": bpy.ops.object.mode_set(mode="OBJECT")

# Atlas dos uniformes (UV "kit"), o mesmo usado por tools/uniformes/gerar_uniformes.py:
#   camisa: frente u 0-0.5 e costas u 0.5-1 (v 0.3-1, x -0.26..0.26, z 0.86..1.56); mangas v 0-0.28
#   short: frente u 0-0.5 e costas u 0.5-1 (x -0.24..0.24, z SHORT_Z)
SHIRT_X, SHIRT_Z = 0.26, (0.86, 1.56)
SHORT_X = 0.24

def ensure_uv(o, base_from=None):
    """Deixa a malha com duas camadas de UV na ordem fixa: map1 (texturas do Ch01) e kit (uniforme)."""
    uvs = o.data.uv_layers
    if len(uvs) == 0: uvs.new(name="map1")
    uvs[0].name = "map1"
    while len(uvs) > 1: uvs.remove(uvs[1])
    uvs.new(name="kit")
    uvs[0].active_render = True
    return uvs["kit"]

def project_kit(o, kind, faces=None, zr=None):
    """UV do uniforme: projeção plana de frente/costas; mangas em volta do braço."""
    import math
    kit = o.data.uv_layers["kit"].data
    mw = o.matrix_world; rot = mw.to_3x3()
    for poly in o.data.polygons:
        if faces is not None and poly.index not in faces: continue
        n = (rot @ poly.normal); c = mw @ poly.center
        pts = [mw @ o.data.vertices[o.data.loops[li].vertex_index].co for li in poly.loop_indices]
        if kind == "camisa" and abs(c.x) > 0.21:
            side = 0.0 if c.x > 0 else 0.5
            fr = [((math.atan2(p.z - 1.42, p.y - 0.03) / (2 * math.pi)) % 1.0) for p in pts]
            if max(fr) - min(fr) > 0.5: fr = [f + 1 if f < 0.5 else f for f in fr]
            for li, p, f in zip(poly.loop_indices, pts, fr):
                kit[li].uv = (side + 0.5 * f, 0.28 * min(1, max(0, (abs(p.x) - 0.2) / 0.32)))
            continue
        hx = SHIRT_X if kind == "camisa" else SHORT_X
        z0, z1 = SHIRT_Z if kind == "camisa" else zr
        v0 = 0.3 if kind == "camisa" else 0.0
        front = n.y < 0
        for li, p in zip(poly.loop_indices, pts):
            fx = (p.x + hx) / (2 * hx) if front else (hx - p.x) / (2 * hx)
            fx = min(1, max(0, fx))
            fz = min(1, max(0, (p.z - z0) / (z1 - z0)))
            kit[li].uv = ((0 if front else 0.5) + 0.5 * fx, v0 + (1 - v0) * fz)

def attach(o):
    """Prende a malha ao esqueleto principal (pose de repouso igual)."""
    w = o.matrix_world.copy(); o.parent = arm; o.matrix_world = w
    for mod in list(o.modifiers): o.modifiers.remove(mod)
    mod = o.modifiers.new("Armature", "ARMATURE"); mod.object = arm

def decimate(o, ratio):
    for x in bpy.context.selected_objects: x.select_set(False)
    bpy.context.view_layer.objects.active = o; o.select_set(True)
    dec = o.modifiers.new("Reduz", "DECIMATE"); dec.ratio = ratio
    bpy.ops.object.modifier_move_to_index(modifier="Reduz", index=0)
    bpy.ops.object.modifier_apply(modifier="Reduz")

def cut(o, pred):
    bm = bmesh.new(); bm.from_mesh(o.data); mw = o.matrix_world
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if pred(mw @ f.calc_center_median())], context="FACES")
    bm.to_mesh(o.data); bm.free()

def mark_trim(o, trim_index, skip):
    """Acabamento (gola, cava, barra da manga): as faces da borda recebem o material de acabamento."""
    bm = bmesh.new(); bm.from_mesh(o.data); mw = o.matrix_world
    edge_verts = {v for e in bm.edges if e.is_boundary for v in e.verts}
    ring = {f for v in edge_verts for f in v.link_faces}
    for f in ring:
        if not skip(mw @ f.calc_center_median()): f.material_index = trim_index
    bm.to_mesh(o.data); bm.free()

def flat_mat(name, col, rough):
    m = bpy.data.materials.new(name); m.use_nodes = True; m.diffuse_color = col
    b = m.node_tree.nodes.get("Principled BSDF")
    b.inputs["Base Color"].default_value = col; b.inputs["Roughness"].default_value = rough
    return m

def build_hybrid():
    """Parte de cima realista (Ch01: rosto e braços com textura) + pernas e short do Beta.
    Camiseta em malha separada, com UV próprio para as estampas dos uniformes."""
    import numpy as np
    legs = build_beta()
    hips_z = (arm.matrix_world @ arm.data.bones[P + "Hips"].head_local).z
    # Beta: fica só com short, pernas e pés
    me = legs.data
    bm = bmesh.new(); bm.from_mesh(me); mw = legs.matrix_world
    kill = [f for f in bm.faces if f.material_index == 1 or (f.material_index == 0 and (mw @ f.calc_center_median()).z > hips_z - 0.1)]
    bmesh.ops.delete(bm, geom=kill, context="FACES")
    # bermuda até o joelho (como nos uniformes de futevôlei); cobre a articulação arredondada do Beta
    for f in bm.faces:
        if f.material_index == 0 and (mw @ f.calc_center_median()).z > 0.5: f.material_index = 2
    bm.to_mesh(me); bm.free()

    # --- Ch01 ---
    before = set(bpy.data.objects)
    bpy.ops.import_scene.fbx(filepath=find(TOP_FBX), automatic_bone_orientation=False)
    new = [o for o in bpy.data.objects if o not in before]
    a2 = [o for o in new if o.type == "ARMATURE"][0]
    a2.animation_data.action = None
    pre2 = a2.data.bones[0].name.split(":")[0] + ":"
    keep = {}
    for o in new:
        if o.type != "MESH": continue
        if o.name.startswith("Ch01_Body"): keep["skin"] = o
        elif o.name.startswith("Ch01_Shirt"): keep["shirt"] = o
        else: bpy.data.objects.remove(o, do_unlink=True)
    for pb in a2.pose.bones:
        pb.matrix_basis = Matrix.Identity(4)
    bpy.context.view_layer.update()
    # Ajusta o esqueleto do Ch01 às proporções do Beta (os dois estão em pose T): cada osso vai
    # para a posição do osso correspondente; a malha acompanha e vira a nova pose de repouso.
    inv2 = a2.matrix_world.inverted()
    def walk(b):
        yield b
        for c in b.children: yield from walk(c)
    for b in walk(a2.data.bones[0]):
        tb = arm.data.bones.get(P + b.name.split(":")[1])
        if not tb: continue
        h = inv2 @ (arm.matrix_world @ tb.head_local)
        t = inv2 @ (arm.matrix_world @ tb.tail_local)
        r_rest = b.matrix_local.to_3x3()
        d0 = (r_rest @ Vector((0, 1, 0))).normalized()
        d1 = (t - h).normalized()
        rot = d0.rotation_difference(d1).to_matrix()
        m = (rot @ r_rest).to_4x4(); m.translation = h
        a2.pose.bones[b.name].matrix = m
        bpy.context.view_layer.update()
    for key, o in keep.items():
        for mod in o.modifiers:
            if mod.type == "ARMATURE":
                for x in bpy.context.selected_objects: x.select_set(False)
                bpy.context.view_layer.objects.active = o; o.select_set(True)
                bpy.ops.object.modifier_apply(modifier=mod.name)
        w = o.matrix_world.copy(); o.parent = None; o.matrix_world = w
        for g in o.vertex_groups: g.name = g.name.replace(pre2, P)
    body = keep["skin"]
    cut(body, lambda c: c.z < 0.6)  # pedaços de perna/pé que sobram sob a calça

    # --- texturas do Ch01 (pele) reduzidas ---
    src_mat = body.data.materials[0]
    imgs = [n.image for n in src_mat.node_tree.nodes if n.type == "TEX_IMAGE"]
    diff = next(i for i in imgs if "Diffuse" in i.filepath)
    norm = next(i for i in imgs if "Normal" in i.filepath)
    for im in (diff, norm):
        im.scale(TEX_SIZE, TEX_SIZE)
    norm.colorspace_settings.name = "Non-Color"
    # tom de pele médio, para as pernas e os ombros do Beta combinarem com os braços
    px = np.empty(TEX_SIZE * TEX_SIZE * 4, dtype=np.float32); diff.pixels.foreach_get(px)
    px = px.reshape(TEX_SIZE, TEX_SIZE, 4)
    uv = body.data.uv_layers.active.data
    samp = []
    for poly in body.data.polygons:
        c = body.matrix_world @ poly.center
        if 1.3 < c.z < 1.6 and abs(c.x) > 0.4:  # antebraços (pose T)
            u, v = uv[poly.loop_start].uv
            samp.append(px[int((v % 1) * (TEX_SIZE - 1)), int((u % 1) * (TEX_SIZE - 1)), :3])
    skin_rgb = np.mean(samp, axis=0) if samp else np.array([0.6, 0.42, 0.3])
    print("PELE", skin_rgb, len(samp))
    def tex_mat(name, rough, with_diffuse):
        m = bpy.data.materials.new(name); m.use_nodes = True
        nt = m.node_tree; bsdf = nt.nodes.get("Principled BSDF")
        if with_diffuse:
            ti = nt.nodes.new("ShaderNodeTexImage"); ti.image = diff
            nt.links.new(ti.outputs["Color"], bsdf.inputs["Base Color"])
        else:
            bsdf.inputs["Base Color"].default_value = (1, 1, 1, 1)
        tn = nt.nodes.new("ShaderNodeTexImage"); tn.image = norm
        nm = nt.nodes.new("ShaderNodeNormalMap")
        nt.links.new(tn.outputs["Color"], nm.inputs["Color"]); nt.links.new(nm.outputs["Normal"], bsdf.inputs["Normal"])
        bsdf.inputs["Roughness"].default_value = rough
        return m
    lin = lambda c: ((c + 0.055) / 1.055) ** 2.4 if c > 0.04045 else c / 12.92  # textura sRGB -> cor linear
    skin_col = (lin(float(skin_rgb[0])), lin(float(skin_rgb[1])), lin(float(skin_rgb[2])), 1)
    sk = legs.data.materials[0]
    sk.diffuse_color = skin_col; sk.node_tree.nodes.get("Principled BSDF").inputs["Base Color"].default_value = skin_col

    # --- camisas: camiseta (gola redonda) e regata (sem mangas, cava funda) ---
    shirt = keep["shirt"]
    tee = shirt; tee.name = "Camiseta"
    # achata a gola polo contra o pescoço: vira uma gola baixa, como a das camisas de futevôlei
    imw = tee.matrix_world.inverted(); twm = tee.matrix_world
    neck_y = (arm.matrix_world @ arm.data.bones[P + "Neck"].head_local).y
    for v in tee.data.vertices:
        w = twm @ v.co
        if abs(w.x) < 0.13 and w.z > 1.45:
            k = min(1.0, (w.z - 1.45) / 0.09)
            w.z = 1.45 + (w.z - 1.45) * 0.35
            w.x *= 1 - 0.12 * k; w.y = neck_y + (w.y - neck_y) * (1 - 0.12 * k)
            v.co = imw @ w
    shirt_mat = tex_mat("shirt_kit", 0.85, False)
    shirt_mat.use_backface_culling = False  # pela gola e pelas mangas aparece o avesso do tecido
    trim = flat_mat("trim", (0.9, 0.7, 0.2, 1), 0.7)
    tee.data.materials.clear(); tee.data.materials.append(shirt_mat); tee.data.materials.append(trim)
    for p in tee.data.polygons: p.material_index = 0
    mark_trim(tee, 1, lambda c: c.z < 1.05)  # barra da manga; a barra de baixo fica sem acabamento
    # gola polo inteira na cor de acabamento
    collar = lambda c: abs(c.x) < 0.12 and c.z > 1.465
    for p in tee.data.polygons:
        if collar(tee.matrix_world @ p.center): p.material_index = 1
    body.data.materials.clear(); body.data.materials.append(tex_mat("skin_tex", 0.6, True))

    # leveza no celular
    for o in (body, tee): decimate(o, 0.55)
    # UV dos uniformes
    for o in (legs, body, tee): ensure_uv(o)
    shorts_faces = {p.index for p in legs.data.polygons if p.material_index == 2}
    zs = [(legs.matrix_world @ legs.data.vertices[v].co).z for p in legs.data.polygons if p.index in shorts_faces for v in p.vertices]
    short_z = (min(zs), max(zs)); meta["_short_z"] = short_z
    print("SHORT_Z", short_z)
    project_kit(legs, "short", shorts_faces, short_z)
    project_kit(tee, "camisa")
    # corpo: Beta (pernas e short) + Ch01 (cabeça e braços) numa malha; camiseta separada
    for x in bpy.context.selected_objects: x.select_set(False)
    for mod in list(body.modifiers): body.modifiers.remove(mod)
    legs.select_set(True); body.select_set(True)
    bpy.context.view_layer.objects.active = legs
    bpy.ops.object.join()
    legs.name = "Corpo"
    attach(tee)
    bpy.data.objects.remove(a2, do_unlink=True)
    return legs

body = build_hybrid() if BODY == "hibrido" else build_beta() if BODY == "beta" else build_mannequin()
me = body.data
bpy.context.view_layer.update()
zs = [(body.matrix_world @ v.co).z for v in me.vertices]
print("MALHAS", [(o.name, len(o.data.vertices)) for o in bpy.data.objects if o.type == "MESH"])
print("VERTICES", len(me.vertices), "ALTURA", round(max(zs) - min(zs), 3), "MIN", round(min(zs), 3))

bpy.ops.export_scene.gltf(
    filepath=OUT, export_format="GLB", export_animation_mode="NLA_TRACKS",
    export_skins=True, export_morph=False, export_yup=True, export_apply=False,
    export_force_sampling=True, export_frame_step=1, export_optimize_animation_size=True,
    export_anim_slide_to_zero=True, export_materials="EXPORT", export_image_format="JPEG", export_jpeg_quality=82,
)
json.dump(meta, open(META, "w"), indent=1)
print("OK", OUT, os.path.getsize(OUT))
