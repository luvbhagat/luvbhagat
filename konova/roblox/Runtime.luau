--!nocheck
-- Konova runtime. Plays a compiled Konova scene. Client side only; keep damage on the server.
--
--   local Konova = require(path.Runtime)
--   local run = Konova.play(require(path.Scene), { caster = character, targets = { B = enemy }, cinematic = true })
--   run:stop()            -- ends early and cleans up
--   run.ended:Connect(fn) -- fires once, however it ends
--
-- options: caster (Model) or origin (CFrame on the ground, facing LookVector). targets maps actor ids to
-- Models; any actor without a model is spawned as a local stand-in unless spawnMissing = false.
-- hold = false leaves characters unanchored. cinematic = true also plays camera, world swap and screen effects (for the caster and the victim).
local RunService = game:GetService("RunService")
local Lighting = game:GetService("Lighting")
local Players = game:GetService("Players")
local UserInputService = game:GetService("UserInputService")

local Textures = require(script:WaitForChild("Textures"))
local Runtime = { Speed = 1, LineBudget = 110, Quality = if UserInputService.TouchEnabled then 0.6 else 1 }
local Run = {}
Run.__index = Run
local V, CF, rad = Vector3.new, CFrame.new, math.rad
local HIDDEN = CF(0, -5000, 0)
local BASIC = { ball = true, cyl = true, wedge = true, box = true }

---------------------------------------------------------------- math shared with the browser preview
local Ease = {}
function Ease.linear(x) return x end
function Ease.cut(x) return if x >= 1 then 1 else 0 end
Ease["in"] = function(x) return x ^ 3 end
function Ease.out(x) return 1 - (1 - x) ^ 3 end
function Ease.inout(x) return x * x * (3 - 2 * x) end
function Ease.back(x) return 1 + 2.7 * (x - 1) ^ 3 + 1.7 * (x - 1) ^ 2 end
function Ease.expo(x) return if x >= 1 then 1 else 1 - 2 ^ (-10 * x) end
function Ease.bounce(x)
	local n = 7.5625
	if x < 0.3636 then return n * x * x end
	if x < 0.7273 then x -= 0.5455; return n * x * x + 0.75 end
	if x < 0.9091 then x -= 0.8182; return n * x * x + 0.9375 end
	x -= 0.9545
	return n * x * x + 0.984375
end

local function curve(c, u)
	if type(c) == "number" then return c end
	if u <= c[1] then return c[2] end
	for i = 3, #c, 2 do
		if u <= c[i] then
			local a = c[i - 2]
			return c[i - 1] + (c[i + 1] - c[i - 1]) * (if c[i] > a then (u - a) / (c[i] - a) else 1)
		end
	end
	return c[#c]
end
local function vec(a) return V(a[1], a[2], a[3]) end
local function euler(x, y, z) return CFrame.Angles(rad(x), rad(y), rad(z)) end
local colors = {}
local function color(hex)
	local c = colors[hex]
	if not c then c = Color3.fromHex(hex); colors[hex] = c end
	return c
end
-- keys before/after time t, with eased progress between them
local function segment(keys, t, timeOf, easeOf)
	local i, n = 0, #keys + 1
	while n - i > 1 do
		local m = (i + n) // 2
		if timeOf(keys[m]) <= t then i = m else n = m end
	end
	if i == 0 then return keys[1], keys[1], 0 end
	local a, z = keys[i], keys[i + 1]
	if not z then return a, a, 0 end
	return a, z, Ease[easeOf(z)]((t - timeOf(a)) / (timeOf(z) - timeOf(a)))
end
local function moved(c, u)
	if not c then return Vector3.zero end
	local i = 1
	while i + 7 < #c and c[i + 4] <= u do i += 4 end
	local j = math.min(i + 4, #c - 3)
	local k = if j > i then math.clamp((u - c[i]) / (c[j] - c[i]), 0, 1) else 0
	return V(c[i + 1], c[i + 2], c[i + 3]):Lerp(V(c[j + 1], c[j + 2], c[j + 3]), k)
end
local function sequence(c, map)
	if type(c) == "number" then return NumberSequence.new(map(c)) end
	local points, last = {}, -1
	for i = 1, #c, 2 do
		if c[i] > last then table.insert(points, NumberSequenceKeypoint.new(c[i], map(c[i + 1]))); last = c[i] end
	end
	if points[1].Time > 0 then table.insert(points, 1, NumberSequenceKeypoint.new(0, points[1].Value)) end
	if points[#points].Time < 1 then table.insert(points, NumberSequenceKeypoint.new(1, points[#points].Value)) end
	return NumberSequence.new(points)
end
local function gradient(list)
	if #list == 1 then return ColorSequence.new(color(list[1])) end
	local points = {}
	for i, c in list do table.insert(points, ColorSequenceKeypoint.new((i - 1) / (#list - 1), color(c))) end
	return ColorSequence.new(points)
end

---------------------------------------------------------------- characters
local JOINTS = { "LowerTorso", "UpperTorso", "Head", "RightUpperArm", "RightLowerArm", "RightHand", "LeftUpperArm", "LeftLowerArm",
	"LeftHand", "RightUpperLeg", "RightLowerLeg", "RightFoot", "LeftUpperLeg", "LeftLowerLeg", "LeftFoot" }
local EXTRA = { "Jaw", "RightWing", "LeftWing", "Tail1", "Tail2", "Tail3" } -- only creatures have these
-- On R6 a joint maps to one of six parts, with a height offset inside it.
local R6 = { LowerTorso = { "Torso", 0 }, UpperTorso = { "Torso", 0 }, Head = { "Head", 0 }, HumanoidRootPart = { "HumanoidRootPart", 0 } }
for _, side in { "Right", "Left" } do
	R6[side .. "UpperArm"], R6[side .. "LowerArm"], R6[side .. "Hand"] = { side .. " Arm", 0.5 }, { side .. " Arm", -0.4 }, { side .. " Arm", -1 }
	R6[side .. "UpperLeg"], R6[side .. "LowerLeg"], R6[side .. "Foot"] = { side .. " Leg", 0.5 }, { side .. " Leg", -0.4 }, { side .. " Leg", -0.9 }
end
local keyTime, keyEase = function(k) return k[1] end, function(k) return k[5] end

local function sampleJoint(track, joint, t)
	local keys = track[joint]
	if not keys then return CFrame.identity end
	local a, z, u = segment(keys, t, keyTime, keyEase)
	return euler(a[2], a[3], a[4]):Lerp(euler(z[2], z[3], z[4]), u)
end
-- Part name -> motion added at its joint, in part space
local function localPose(isR6, track, t)
	local q, out = {}, {}
	for _, j in JOINTS do q[j] = sampleJoint(track, j, t) end
	for _, j in EXTRA do
		if track[j] then
			q[j] = sampleJoint(track, j, t)
			out[j] = q[j]
		end
	end
	local root = Vector3.zero
	if track.root then
		local a, z, u = segment(track.root, t, keyTime, keyEase)
		root = V(a[2], a[3], a[4]) + (V(z[2], z[3], z[4]) - V(a[2], a[3], a[4])) * u -- back easing may overshoot
	end
	if not isR6 then
		q.LowerTorso = CF(root) * q.LowerTorso
		return q
	end
	local back = q.UpperTorso:Inverse()
	out.Torso, out.Head = CF(root) * q.LowerTorso * q.UpperTorso, q.Head
	for _, s in { "Right", "Left" } do
		out[s .. " Arm"] = q[s .. "UpperArm"] * CFrame.identity:Lerp(q[s .. "LowerArm"], 0.4)
		out[s .. " Leg"] = back * q[s .. "UpperLeg"] * CFrame.identity:Lerp(q[s .. "LowerLeg"], 0.35)
	end
	return out
end

-- A rig is driven either by joint Transforms (live characters) or by placing its anchored parts (stand-ins).
local function wrapRig(model, anchored)
	local rig = { model = model, joints = {}, r6 = model:FindFirstChild("Torso") ~= nil, anchored = anchored, order = {} }
	rig.root = model:FindFirstChild("HumanoidRootPart")
	local ground = model:FindFirstChild("GroundOffset") -- Konova rigs note how high their root stands
	rig.size = if ground then ground.Value / 3 else 1
	local byPart0 = {}
	for _, j in model:GetDescendants() do
		local p0, p1, c0
		if j:IsA("AnimationConstraint") and j.Attachment0 and j.Attachment1 then -- newer avatar joints
			p0, p1, c0 = j.Attachment0.Parent, j.Attachment1.Parent, j.Attachment0.CFrame
		elseif j:IsA("JointInstance") and j.Part0 and j.Part1 then
			p0, p1, c0 = j.Part0, j.Part1, j.C0
		elseif anchored and j:IsA("BasePart") then
			j.Anchored, j.CanCollide = true, false
		end
		if p0 and p1 then
			local entry = { joint = j, part = p1, twist = c0.Rotation, weld = j:IsA("Weld") }
			if not entry.weld then rig.joints[p1.Name] = entry end
			byPart0[p0] = byPart0[p0] or {}
			table.insert(byPart0[p0], entry)
		end
	end
	if anchored and rig.root then
		local queue = { rig.root }
		while #queue > 0 do
			local p = table.remove(queue, 1)
			for _, e in byPart0[p] or {} do e.parent = p; table.insert(rig.order, e); table.insert(queue, e.part) end
		end
	end
	return rig
end
-- Runtime.fade(model, seconds): glide from the pose it has now into whatever is played next, instead of snapping
local fades = setmetatable({}, { __mode = "k" })
local function fade(model, seconds)
	local from = {}
	for _, d in model:GetDescendants() do
		if d:IsA("Motor6D") then from[d] = d.Transform end
	end
	fades[model] = { from = from, at = os.clock(), len = seconds }
end
local function poseRig(rig, track, t)
	if not track or not next(track) then return end
	local pose = localPose(rig.r6, track, t)
	local f, mix = fades[rig.model], 1
	if f then
		mix = math.clamp((os.clock() - f.at) / f.len, 0, 1)
		mix = mix * mix * (3 - 2 * mix)
		if mix >= 1 then fades[rig.model] = nil end
	end
	for name, e in rig.joints do
		local m = pose[name]
		-- the joint frame may be rotated (R6 joints are), so move the motion into that frame
		if m then
			local x = e.twist:Inverse() * m * e.twist
			if not rig.anchored and mix < 1 and f.from[e.joint] then x = f.from[e.joint]:Lerp(x, mix) end
			if rig.anchored then e.now = x else e.joint.Transform = x end
		end
	end
	if rig.anchored then
		for _, e in rig.order do e.part.CFrame = e.parent.CFrame * e.joint.C0 * (e.now or CFrame.identity) * e.joint.C1:Inverse() end
	end
end
local function partCFrame(rig, name)
	if rig.r6 then
		local m = R6[name]
		local p = m and rig.model:FindFirstChild(m[1])
		return if p then p.CFrame * CF(0, m[2] * (rig.size or 1), 0) else nil
	end
	local p = rig.model:FindFirstChild(name)
	return if p then p.CFrame else nil
end
local function groundFrame(model)
	local root = model:FindFirstChild("HumanoidRootPart")
	local hum = model:FindFirstChildOfClass("Humanoid")
	local known = model:FindFirstChild("GroundOffset")
	local down = if known then known.Value elseif model:FindFirstChild("Torso") then 3 else (if hum then hum.HipHeight else 2) + root.Size.Y / 2
	local _, yaw = root.CFrame:ToOrientation()
	return CF(root.Position - V(0, down, 0)) * CFrame.Angles(0, yaw, 0)
end

---------------------------------------------------------------- primitives
function Run:part(props)
	local p = if props.copy then props.copy:Clone() else Instance.new(props.class or "Part")
	p.Anchored, p.CanCollide, p.CanQuery, p.CanTouch, p.CastShadow = true, false, false, false, false
	if not props.copy then p.TopSurface, p.BottomSurface = Enum.SurfaceType.Smooth, Enum.SurfaceType.Smooth end
	p.Size = props.size or V(0.2, 0.2, 0.2)
	p.Transparency = props.transparency or 0
	p.CFrame = HIDDEN
	p.Parent = self.folder
	return p
end
-- Frame of a primitive at time t: CFrame, aim length
function Run:frame(p, u)
	local pos, rot, length = vec(p.p) + moved(p.mv, u), if p.r then euler(p.r[1], p.r[2], p.r[3]) else CFrame.identity, 1
	local world
	if p.at then
		local id, name = string.match(p.at, "(%w+)%.(%w+)")
		local rig = self.rigs[id]
		local at = rig and partCFrame(rig, name)
		if at then
			at = self.origin:ToObjectSpace(at)
			if p.ar then world = at * CF(pos) * rot else pos += at.Position end
		end
	end
	if p.aim then
		local d = vec(p.aim) - pos
		length = math.max(0.01, d.Magnitude)
		rot = CFrame.lookAt(Vector3.zero, d, if math.abs(d.Y) > length * 0.99 then Vector3.xAxis else Vector3.yAxis)
		if p.aimScale == 0 then length = 1 end
	end
	world = self.origin * (world or CF(pos) * rot)
	if p.bb then
		local cam = workspace.CurrentCamera
		world = CF(world.Position) * (if cam then cam.CFrame.Rotation else CFrame.identity)
	end
	if p.rx or p.ry or p.rz then world *= euler(curve(p.rx or 0, u), curve(p.ry or 0, u), curve(p.rz or 0, u)) end
	return world, length
end

---------------------------------------------------------------- 3D shapes
-- Rocks, energy domes, slashes and the rest. Looked for in this order:
--   1. MeshParts named like the shape in a "Shapes" folder under Runtime (import shapes.glb from the asset pack)
--   2. built on the fly with EditableMesh, from the data under Runtime.Meshes. Works in Studio; a published game needs
--      Game Settings > Security > Allow Mesh / Image APIs, which asks for a verified owner
--   3. plain parts and lines, so a scene always plays
local templates, warned = {}, false
local function ramp(h, main, edge, mat)
	if mat == "rock" then return Color3.new(main.R * (0.45 + 0.55 * h), main.G * (0.45 + 0.55 * h), main.B * (0.45 + 0.55 * h)) end
	if mat == "black" then return main end
	if h < 0.65 then return edge:Lerp(main, h / 0.65) end
	return main:Lerp(Color3.new(1, 1, 1), (math.min(1, h) - 0.65) / 0.35 * 0.7)
end
-- Glowing ribbons thin out towards their cool edges, like flame does
local function feather(h, mat) return if mat == "neon" or mat == nil then math.clamp(0.25 + h * 1.3, 0, 1) else 1 end
local function shapeData(name)
	local folder = script:FindFirstChild("Meshes")
	local module = folder and folder:FindFirstChild(name)
	return module and require(module)
end
local function buildShape(p, data)
	local service = game:GetService("AssetService")
	local mesh = service:CreateEditableMesh()
	local main = if p.mat == "rock" or p.mat == "black" then Color3.new(1, 1, 1) else color(p.c)
	local edge = if p.c2 then color(p.c2) else main:Lerp(Color3.new(), 0.55)
	local ids, shade, tints, uvs = {}, {}, {}, {}
	local skin = Textures.surface(p.mat)
	for i = 1, #data.h do
		ids[i] = mesh:AddVertex(V(data.v[i * 3 - 2], data.v[i * 3 - 1], data.v[i * 3]) / 1000)
		local h = data.h[i]
		if not tints[h] then tints[h] = mesh:AddColor(ramp(h / 20, main, edge, p.mat), feather(h / 20, p.mat)) end
		shade[i] = tints[h]
		if skin and data.u then uvs[i] = mesh:AddUV(Vector2.new(data.u[i * 2 - 1] / 300, data.u[i * 2] / 100)) end
	end
	local both = p.mat ~= "rock" and p.mat ~= "glass" -- glowing shells are seen from inside too
	for i = 1, #data.t, 3 do
		local a, b, c = data.t[i], data.t[i + 1], data.t[i + 2]
		for side = 1, if both then 2 else 1 do
			if side == 2 then b, c = c, b end
			local face = mesh:AddTriangle(ids[a], ids[b], ids[c])
			mesh:SetFaceColors(face, { shade[a], shade[b], shade[c] })
			if skin and data.u then mesh:SetFaceUVs(face, { uvs[a], uvs[b], uvs[c] }) end
		end
	end
	local part = service:CreateMeshPartAsync(Content.fromObject(mesh), { CollisionFidelity = Enum.CollisionFidelity.Box, RenderFidelity = Enum.RenderFidelity.Precise })
	part.Color = Color3.new(1, 1, 1) -- the colours are in the mesh
	if skin then part.TextureID = skin end
	return part
end
local function shapeKey(p) return if p.mat == "rock" or p.mat == "black" then p.sh .. p.mat else p.sh .. p.c .. (p.c2 or "") .. (p.mat or "") end
local function shape(p)
	local plain = p.mat == "rock" or p.mat == "black" -- shaded in grey and tinted per part, so one mesh serves every colour
	local key = shapeKey(p)
	local found = templates[key]
	if found ~= nil then return found end
	found = false
	local data = shapeData(p.sh)
	if data then
		local folder = script:FindFirstChild("Shapes")
		local own = folder and folder:FindFirstChild(p.sh, true)
		if own and own:IsA("MeshPart") then
			local copy = own:Clone()
			copy.Color = color(p.c)
			local skin = Textures.surface(p.mat)
			if skin then copy.TextureID = skin end
			found = { part = copy, size = vec(data.s), mid = vec(data.o), tint = plain }
		else
			local ok, part = pcall(buildShape, p, data)
			if ok and part then found = { part = part, size = vec(data.s), mid = vec(data.o), tint = plain }
			elseif not warned then
				warned = true
				warn("[Konova] 3D shapes are off here, so simple parts are used. Turn on Allow Mesh / Image APIs, or add the Shapes folder. " .. tostring(part))
			end
		end
	end
	templates[key] = found
	return found
end
-- Builds every shape a scene needs, so nothing hitches on the first cast
function Runtime.preload(scene)
	local n = 0
	for _, p in scene.prims do
		if p.k == "pr" and not BASIC[p.sh] and templates[shapeKey(p)] == nil then
			shape(p)
			n += 1
			if n % 3 == 0 then task.wait() end
		end
	end
end
-- What a shape turns into without meshes: part class, size against the shape's own, transparency. Missing = left out
local SIMPLE = { rock = { "Part", 0.75 }, slab = { "Part", 0.85 }, spike = { "WedgePart", 0.6 }, shard = { "WedgePart", 0.7 }, blade = { "Part", 0.7 }, dome = { "Ball", 1 } }

local MATERIAL = { neon = Enum.Material.Neon, glass = Enum.Material.Glass, force = Enum.Material.ForceField, rock = Enum.Material.Slate, metal = Enum.Material.Metal, black = Enum.Material.Neon }
local Make = {}

function Make.pr(run, p)
	local mesh = not BASIC[p.sh] and shape(p)
	local simple = not BASIC[p.sh] and not mesh and SIMPLE[string.match(p.sh, "^%a+")]
	if p.alt and run.meshes or not BASIC[p.sh] and not mesh and not simple then return function() end end
	local part = run:part({ class = if p.sh == "wedge" then "WedgePart" elseif simple and simple[1] ~= "Ball" then simple[1] else "Part", copy = mesh and mesh.part })
	local grow, mid = if mesh then mesh.size elseif simple and shapeData(p.sh) then vec(shapeData(p.sh).s) * simple[2] else Vector3.one, if mesh then mesh.mid elseif simple and shapeData(p.sh) then vec(shapeData(p.sh).o) else Vector3.zero
	if simple and simple[1] == "Ball" then part.Shape, grow, mid = Enum.PartType.Ball, V(2, 2, 2), Vector3.zero end
	if p.sh == "ball" then part.Shape = Enum.PartType.Ball elseif p.sh == "cyl" then part.Shape = Enum.PartType.Cylinder end
	part.Material = if simple and simple[1] == "Ball" then Enum.Material.ForceField else MATERIAL[p.mat] or Enum.Material.SmoothPlastic
	if not mesh or mesh.tint then part.Color = color(p.c) end
	local water = p.mat == "glass" and (string.find(p.sh, "^crown") or string.find(p.sh, "^wave"))
	local base = if water then 0.4 elseif p.mat == "glass" then 0.18 else 0
	if water then part.Reflectance = 0.12 end
	local s = p.s
	return function(u, life)
		local cf, length = run:frame(p, u)
		local sc = curve(p.sc or 1, u) * (if p.jit then 1 + p.jit * math.sin(life * 71) * math.sin(life * 43) else 1)
		local kx, ky, kz = curve(p.sx or 1, u), curve(p.sy or 1, u), curve(p.sz or 1, u)
		if p.sh == "cyl" and p.sx and not p.sz then kz = kx end
		if sc <= 0.001 or kx <= 0.001 or ky <= 0.001 then part.CFrame = HIDDEN; return end
		local size = V(s[1] * kx, s[2] * ky, s[3] * kz) * sc
		if p.aim and p.aimScale == 0 then
			cf *= CFrame.Angles(-math.pi / 2, 0, 0) -- faces along the aim, keeps its own size
		elseif p.aim then
			size = V(s[1] * kx * sc, length * ky, s[3] * kz * sc)
			cf = cf * CF(0, 0, -length * ky / 2) * CFrame.Angles(-math.pi / 2, 0, 0)
		else
			if p.off then cf *= CF(p.off[1] * kx * sc, p.off[2] * ky * sc, p.off[3] * kz * sc) end
			if p.rf then cf *= CFrame.Angles(0, rad(p.rf), 0) end
			if p.vel then
				local floor, y0 = s[2] * 0.35, run.origin:PointToObjectSpace(cf.Position).Y
				local land = (p.vel[2] + math.sqrt(p.vel[2] ^ 2 + 2 * p.g * math.max(0, y0 - floor))) / p.g
				local q = math.min(life, land)
				local at = run.origin:PointToObjectSpace(cf.Position) + V(p.vel[1] * q, p.vel[2] * q - p.g * q * q / 2, p.vel[3] * q)
				cf = run.origin * CF(at.X, math.max(floor, at.Y), at.Z) * cf.Rotation * euler(p.tum[1] * q, p.tum[2] * q, 0)
			end
		end
		if p.sh == "cyl" then size, cf = V(size.Y, size.X, size.Z), cf * CFrame.Angles(0, 0, math.pi / 2) end -- Roblox cylinders lie on X
		if not BASIC[p.sh] then cf, size = cf * CF(mid * size), size * grow end
		part.Size, part.CFrame = size:Max(V(0.05, 0.05, 0.05)), cf
		part.Transparency = if water then 1 - 0.6 * curve(p.ac or 1, u) elseif p.ac then 1 - curve(p.ac, u) else base
	end
end

function Make.pt(run, p)
	local holder = run:part({ transparency = 1 })
	local e = Instance.new("ParticleEmitter")
	e.Enabled, e.LightInfluence, e.LockedToPart = false, 0, false
	e.Texture = Textures.particle(p.tex)
	if Textures.sheet(p.tex) then e.FlipbookLayout, e.FlipbookMode = Enum.ParticleFlipbookLayout.Grid4x4, Enum.ParticleFlipbookMode.OneShot; e.FlipbookBlendFrames = true end
	e.Color, e.LightEmission = gradient(p.cols), p.emis or 1
	if p.emis and p.emis < 0.2 and Textures.sheet(p.tex) then e.LightInfluence = 0.6 end -- smoke and spray catch the light of the fire next to them
	e.Size, e.Transparency = sequence(p.size, function(x) return x end), sequence(p.alpha or 1, function(x) return 1 - math.clamp(x, 0, 1) end)
	e.Lifetime, e.Speed = NumberRange.new(p.life[1], p.life[2]), NumberRange.new(p.speed[1], p.speed[2])
	e.Drag, e.TimeScale = p.drag or 0, math.clamp(Runtime.Speed, 0, 1)
	if p.acc then e.Acceleration = run.origin:VectorToWorldSpace(vec(p.acc)) end
	if p.spin then e.Rotation, e.RotSpeed = NumberRange.new(0, 360), NumberRange.new(-p.spin, p.spin) end
	if p.orient == "vel" then e.Orientation = Enum.ParticleOrientation.VelocityParallel
	elseif p.orient == "flat" then e.Orientation, e.Speed = Enum.ParticleOrientation.VelocityPerpendicular, NumberRange.new(0.01) end
	local d = if p.orient == "flat" then Vector3.yAxis else vec(p.dir or { 0, 1, 0 }).Unit
	local side = if math.abs(d.Y) > 0.99 then Vector3.xAxis else d:Cross(Vector3.yAxis).Unit
	local turn = CFrame.fromMatrix(Vector3.zero, side, d) -- Y axis is the emission direction
	e.EmissionDirection = Enum.NormalId.Top
	local spread = math.clamp(p.spread or 0, 0, 180)
	e.SpreadAngle = Vector2.new(spread, spread)
	local r = (p.rad or 0) * 2
	if p.shape == "sphere" then
		holder.Size, e.Shape, e.ShapeStyle = V(r, r, r), Enum.ParticleEmitterShape.Sphere, Enum.ParticleEmitterShapeStyle.Surface
		e.ShapeInOut = if p.inward then Enum.ParticleEmitterShapeInOut.Inward else Enum.ParticleEmitterShapeInOut.Outward
	elseif p.shape == "ringin" then
		holder.Size, e.Shape, e.ShapeStyle = V(r, 0.1, r), Enum.ParticleEmitterShape.Cylinder, Enum.ParticleEmitterShapeStyle.Surface
		e.ShapeInOut, e.SpreadAngle = Enum.ParticleEmitterShapeInOut.Inward, Vector2.zero
	elseif p.shape == "disc" then
		holder.Size = V(r, 0.1, r)
		if spread < 1 or r > 4 then e.Shape = Enum.ParticleEmitterShape.Box end
	end
	e.Parent = holder
	local sent, tick = false, 0
	return function(u)
		tick += 1
		local cf = run:frame(p, u)
		if p.off then cf *= CF(vec(p.off)) end
		holder.CFrame = cf * turn
		if tick < 2 then return end -- a new emitter can drop an Emit made in its first frame
		if p.rate then
			e.Rate, e.Enabled = p.rate * Runtime.Quality, true
		elseif not sent then
			sent = true
			e:Emit(if p.n < 3 then p.n else math.max(1, math.floor(p.n * Runtime.Quality)))
		end
	end, function() e.Enabled = false end, p.life[2]
end

local PROFILE = {
	flat = function() return 1 end, taper = function(k) return math.sin(math.clamp(k, 0, 1) * math.pi) ^ 0.7 end,
	head = function(k) return k end, tail = function(k) return 1 - k * 0.92 end,
}
local function hash(a, b)
	local s = math.sin(a * 127.1 + b * 311.7) * 43758.5453
	return s - math.floor(s)
end
-- Lightning: noise in four octaves, big bends first and small kinks on top. The preview has the same function.
local function bolt(k, tick, seed)
	local v, a, f = 0, 1, 2.6
	for o = 0, 3 do
		local x = k * f + o * 3.7
		local i = math.floor(x)
		local q = x - i
		v += (hash(tick + i * 7.3, seed + o * 5) * (1 - q) + hash(tick + (i + 1) * 7.3, seed + o * 5) * q - 0.5) * a
		a *= 0.52
		f *= 2.4
	end
	return v
end
-- Point s along a creature's body, offset up by y and sideways by z
local function spinePoint(sp, s, y, z, life, u)
	local a = sp.path
	local n = #a / 3 - 1
	local k = math.clamp(curve(sp.u, u) - s * sp.len, 0, 1) * n
	local i = math.min(n - 1, math.floor(k))
	local f = k - i
	local function pt(q) q = math.clamp(q, 0, n) * 3; return V(a[q + 1], a[q + 2], a[q + 3]) end
	if sp.flap then y += math.sin(life * 7 - s * 1.5) * math.abs(z) * 0.26
	else y += math.sin(life * 2.2) * math.max(0, math.abs(z) - 3) * 0.12 end
	local tangent = (pt(i + 2) - pt(i - 1)).Unit
	local at = pt(i):Lerp(pt(i + 1), f)
	if sp.wave then at += sp.ref * math.sin(s * 14 - life * 5) * sp.wave end
	return at + sp.ref:Cross(tangent) * y + sp.ref * z
end

-- Lines are chains of Beams, or thin neon strips when they lie on the ground.
function Make.ln(run, p)
	local lines, base = {}, if p.flat then nil else run:part({ transparency = 1, size = V(0.05, 0.05, 0.05) })
	-- Keep each layer under the segment budget by thinning long lines; short ones keep every corner.
	local total = 0
	for _, raw in p.L do total += #raw / 3 - 1 end
	local step = math.max(1, math.ceil(total / (Runtime.LineBudget * Runtime.Quality)))
	local c = color(p.c)
	if base then base.CFrame = run.origin end
	if p.sp and not p.sp.ref then
		local a = p.sp.path
		local d = V(a[#a - 2] - a[1], 0, a[#a] - a[3])
		if d.Magnitude < 0.1 then d = Vector3.xAxis end
		p.sp.ref = d.Unit:Cross(Vector3.yAxis).Unit
	end
	local glow = p.glow and not p.flat and total <= 48 and Runtime.Quality >= 0.8
	for li, raw in p.L do
		local idx = {}
		for i = 0, #raw / 3 - 1, if #raw > 18 then math.min(step, math.floor(#raw / 3 / 4)) else 1 do table.insert(idx, i) end
		if idx[#idx] ~= #raw / 3 - 1 then table.insert(idx, #raw / 3 - 1) end
		local line = { raw = raw, idx = idx, at = {}, seg = {} }
		if not p.flat then
			for i = 1, #idx do line.at[i] = Instance.new("Attachment"); line.at[i].Parent = base end
		end
		for i = 1, #idx - 1 do
			local s
			if p.flat then
				s = run:part({}); s.Material, s.Color = Enum.Material.Neon, c
			else
				s = {}
				for layer = 1, if glow then 2 else 1 do
					local b = Instance.new("Beam")
					b.Attachment0, b.Attachment1, b.FaceCamera, b.Segments = line.at[i], line.at[i + 1], true, 1
					b.Color, b.LightEmission, b.LightInfluence = ColorSequence.new(c), p.emis or 1, 0
					b.Texture, b.TextureMode = Textures.beam(), Enum.TextureMode.Stretch
					b.Parent = base
					s[layer] = b
				end
			end
			line.seg[i] = s
		end
		lines[li] = line
	end
	local profile = PROFILE[p.wp or "flat"]
	local still = not (p.sp or p.jit or p.mv or p.at or p.bb or p.rx or p.ry or p.rz or type(p.sc) == "table")
	local was = {}
	return function(u, life)
		local cf, length = run:frame(p, u)
		local sc, alpha, w = curve(p.sc or 1, u), curve(p.ac or 1, u), p.w * curve(p.wc or 1, u)
		local d0, d1 = math.max(0, curve(p.d0 or 0, u)), math.min(1, curve(p.d1 or 1, u))
		if still and was[1] == alpha and was[2] == w and was[3] == d0 and was[4] == d1 then return end
		was = { alpha, w, d0, d1 }
		local jt = math.floor(life * (p.jf or 1))
		for _, line in lines do
			local raw, idx, pos = line.raw, line.idx, {}
			local last = #raw / 3 - 1
			for i, k in idx do
				-- keep points inside the drawn range, so the ends slide instead of popping
				local q = math.clamp(k, d0 * last, d1 * last)
				local a = math.min(last - 1, math.floor(q))
				local f, o = q - a, a * 3
				local x, y, z = raw[o + 1] + (raw[o + 4] - raw[o + 1]) * f, raw[o + 2] + (raw[o + 5] - raw[o + 2]) * f, raw[o + 3] + (raw[o + 6] - raw[o + 3]) * f
				if p.sp then
					pos[i] = spinePoint(p.sp, x, y, z, life, u)
				else
					z *= length
					if p.jit then
						local e, seed = math.sin(math.pi * math.clamp(q / last, 0, 1)) ^ 0.5 * p.jit, p.sd or 1
						x += bolt(q / last, jt, seed) * 1.7 * e
						y += bolt(q / last, jt, seed + 29) * 1.7 * e
					end
					pos[i] = V(x, y, z) * sc
				end
				if base then line.at[i].WorldPosition = if p.sp then run.origin * pos[i] else cf * pos[i] end
			end
			local span = math.max(1e-4, d1 - d0)
			for i, s in line.seg do
				local k0, k1 = (idx[i] / last - d0) / span, (idx[i + 1] / last - d0) / span
				local on = alpha > 0.004 and k1 > 0 and k0 < 1 and d1 > d0
				local w0, w1 = w * profile(math.clamp(k0, 0, 1)), w * profile(math.clamp(k1, 0, 1))
				if p.jit then w0 *= 0.55 + 0.9 * hash(jt + idx[i], 3); w1 *= 0.55 + 0.9 * hash(jt + idx[i + 1], 3) end
				if p.flat then
					local a, b = cf * pos[i], cf * pos[i + 1]
					local long = (b - a).Magnitude
					if on and long > 0.01 then
						s.Size, s.CFrame, s.Transparency = V(math.max(0.05, (w0 + w1) / 2), 0.05, long + 0.05), CFrame.lookAt((a + b) / 2, b), 1 - alpha
					else
						s.CFrame = HIDDEN
					end
				else
					for layer, b in s do
						local grow = if layer == 2 then 2.6 else (if Textures.beam() == "" then 0.55 else 1)
						b.Enabled = on
						b.Width0, b.Width1 = w0 * grow, w1 * grow
						b.Transparency = NumberSequence.new(1 - alpha * (if layer == 2 then p.glow * 0.45 else 1))
					end
				end
			end
		end
	end
end

function Make.li(run, p)
	local holder = run:part({ transparency = 1 })
	local l = Instance.new("PointLight")
	l.Color, l.Range, l.Shadows, l.Brightness = color(p.c), math.min(60, p.range), false, 0
	l.Parent = holder
	return function(u)
		local cf = run:frame(p, u)
		if p.off then cf *= CF(vec(p.off)) end
		holder.CFrame, l.Brightness = cf, p.b * curve(p.ac or 1, u)
	end
end

function Make.sn(run, p)
	if p.id == "" then return function() end end
	local holder = run:part({ transparency = 1 })
	holder.CFrame = run:frame(p, 0)
	local s = Instance.new("Sound")
	s.SoundId, s.Volume, s.PlaybackSpeed, s.RollOffMaxDistance = "rbxassetid://" .. p.id, p.v or 1, p.sp or 1, 400
	s.Parent = holder
	s:Play()
	return function() end
end

function Make.sh(run, p)
	return function(u, life)
		local k = p.amp * (1 - u) ^ 2
		local cam = workspace.CurrentCamera
		if cam and not run.cinematic then k *= math.clamp(1 - (cam.CFrame.Position - run.origin * vec(p.p)).Magnitude / 140, 0, 1) end
		run.shake += V(math.sin(run.t * 83) * math.sin(run.t * 31), math.sin(run.t * 71 + 2) * math.sin(run.t * 37), 0) * k
	end
end

-- Screen effects and the world swap only run in cinematic mode
function Make.sc(run, p)
	if not run.cinematic then return end
	if p.m == "flash" or p.m == "bars" or p.m == "text" then
		if not run.gui then return end
		local items, stroke = {}, nil
		for i = 1, if p.m == "bars" then 2 else 1 do
			local f = Instance.new(if p.m == "text" then "TextLabel" else "Frame")
			f.BorderSizePixel, f.BackgroundColor3, f.BackgroundTransparency, f.Size = 0, if p.m == "flash" then color(p.c) else Color3.new(), 1, UDim2.fromScale(1, 1)
			f.ZIndex = if p.m == "flash" then 1 elseif p.m == "bars" then 2 else 3
			if p.m == "bars" then f.BackgroundTransparency, f.AnchorPoint, f.Position = 0, Vector2.new(0, i - 1), UDim2.fromScale(0, i - 1) end
			if p.m == "text" then
				f.Size, f.Position = UDim2.fromScale(1, 0.09), UDim2.fromScale(0, if p.low then 0.76 else 0.13)
				f.Text, f.TextColor3, f.TextScaled, f.Font = p.text, color(p.c), true, if p.st then Enum.Font.Bangers else Enum.Font.GothamBold
				if p.st then -- big slam in the middle of the screen
					f.AnchorPoint, f.Position, f.Rotation = Vector2.new(0.5, 0.5), UDim2.fromScale(0.5, 0.48), -5
					stroke = Instance.new("UIStroke")
					stroke.Color, stroke.Thickness = Color3.new(), 8
					stroke.Parent = f
				end
			end
			f.Parent = run.gui
			items[i] = f
		end
		return function(u)
			local k = curve(p.ac or 1, u)
			for _, f in items do
				if p.m == "flash" then f.BackgroundTransparency = 1 - k
				elseif p.m == "bars" then f.Size = UDim2.fromScale(1, p.size * k)
				else
					f.TextTransparency = 1 - k
					if stroke then
						stroke.Transparency = 1 - k
						f.Size = UDim2.fromScale(1, (if p.st == "ko" then 0.42 else 0.24) * curve(p.sc or 1, u))
					end
				end
			end
		end
	end
	if p.m == "lines" then
		if not run.gui then return end
		local items = {}
		for i = 1, math.floor(p.n * Runtime.Quality) do
			local f = Instance.new("Frame")
			f.BorderSizePixel, f.BackgroundColor3, f.AnchorPoint = 0, color(p.c), Vector2.new(0.5, 0.5)
			local fade = Instance.new("UIGradient") -- see-through at the inner end
			fade.Transparency = NumberSequence.new(1, 0)
			fade.Parent = f
			f.Parent = run.gui
			items[i] = f
		end
		local last = -1
		return function(u)
			local k, tick = curve(p.ac or 1, u), math.floor(run.t * 14)
			for i, f in items do
				if tick ~= last then
					local view = run.gui.AbsoluteSize
					local w, h = math.max(view.X, 640), math.max(view.Y, 360)
					local R = math.sqrt(w * w + h * h) / 2
					local a = (i - 1 + hash(tick, i) * 0.9) / #items * math.pi * 2
					local r0 = (p.hole + hash(i, tick) * 0.35) * R
					local inner = Vector2.new(math.cos(a) * r0 * (if w > h then 1.1 else 0.8), math.sin(a) * r0 * (if w > h then 0.75 else 1.1))
					local outer = Vector2.new(math.cos(a), math.sin(a)) * R * 1.1
					local mid, along = (inner + outer) / 2, outer - inner
					f.Position = UDim2.new(0.5, mid.X, 0.5, mid.Y)
					f.Size = UDim2.fromOffset(along.Magnitude, 2 + hash(i, tick + 5) * h * 0.012)
					f.Rotation = math.deg(math.atan2(along.Y, along.X))
				end
				f.BackgroundTransparency = 1 - k * 0.85
			end
			last = tick
		end
	end
	local cc = Instance.new("ColorCorrectionEffect")
	cc.Enabled = false
	cc.Parent = Lighting
	table.insert(run.extras, cc)
	return function(u)
		local k = curve(p.ac or 1, u)
		cc.Enabled = true
		if p.m == "bw" then
			cc.Saturation, cc.Contrast = -1, if p.inv then -6 else 6 -- a negative contrast flips light and dark
		else
			cc.Contrast, cc.Saturation, cc.TintColor = (p.con or 0) * k, (p.sat or 0) * k, Color3.new(1, 1, 1):Lerp(color(p.c), k)
		end
	end, function() cc.Enabled = false end
end

local ROOM = 420
function Make.wd(run, p)
	if not run.cinematic then return end
	local top, hor, gr = color(p.top), color(p.hor), color(p.gr)
	local walls = {}
	-- A closed box around the scene hides the real map. Bands near the floor fake the horizon glow.
	local function wall(size, offset, c) local w = run:part({ size = size }); w.Material, w.Color = Enum.Material.Neon, c; w.Transparency = 1; table.insert(walls, { w, CF(offset), 1 }); return w end
	wall(V(ROOM * 2, 1, ROOM * 2), V(0, 330, 0), top)
	local bands = 14
	for b = 1, bands do
		local y0, y1 = 330 * ((b - 1) / bands) ^ 2, 330 * (b / bands) ^ 2
		local c = top:Lerp(hor, math.exp(-(y0 + y1) / 2 / ROOM * 9))
		for s = 0, 3 do
			local w = wall(V(ROOM * 2, y1 - y0 + 0.2, 1), Vector3.zero, c)
			walls[#walls][2] = CFrame.Angles(0, s * math.pi / 2, 0) * CF(0, (y0 + y1) / 2, -ROOM)
			w.Name = "Horizon"
		end
	end
	local floor = wall(V(ROOM * 2, 0.1, ROOM * 2), Vector3.zero, gr)
	floor.Material, floor.Reflectance = Enum.Material.SmoothPlastic, 0.12
	if p.stars and p.stars > 0 then
		local rng = Random.new(5)
		for _ = 1, math.floor(170 * p.stars * Runtime.Quality) do
			local a, y = rng:NextNumber(0, math.pi * 2), rng:NextNumber(0.03, 0.75)
			local s = rng:NextNumber(0.5, 1.5)
			local w = wall(V(s, s, s), V(math.cos(a) * (ROOM - 20) * 0.95, y * 330, math.sin(a) * (ROOM - 20) * 0.95), Color3.new(1, 1, 1))
			w.Shape = Enum.PartType.Ball
		end
	end
	if not run.lighting then
		run.lighting = { Ambient = Lighting.Ambient, OutdoorAmbient = Lighting.OutdoorAmbient, Brightness = Lighting.Brightness, FogEnd = Lighting.FogEnd, FogStart = Lighting.FogStart }
		run.atmosphere = Lighting:FindFirstChildOfClass("Atmosphere")
		run.density = run.atmosphere and run.atmosphere.Density
	end
	local before, last = run.lighting, -1
	return function(u)
		local k = curve(p.ac, u)
		if k == last then return end
		last = k
		for _, w in walls do w[1].CFrame, w[1].Transparency = run.origin * w[2], 1 - k end
		Lighting.Ambient = before.Ambient:Lerp(hor:Lerp(Color3.new(0.5, 0.5, 0.5), 0.45), k)
		Lighting.OutdoorAmbient = before.OutdoorAmbient:Lerp(hor:Lerp(Color3.new(0.35, 0.35, 0.35), 0.5), k)
		Lighting.Brightness = before.Brightness * (1 - k * 0.8)
		if run.atmosphere then run.atmosphere.Density = run.density * (1 - k) end
	end
end

---------------------------------------------------------------- playing
function Run:step(dt)
	if self.done then return end
	self.t += dt * Runtime.Speed
	local t = self.t
	self.shake = Vector3.zero
	for id, rig in self.rigs do
		if rig.anchored then poseRig(rig, self.scene.anim[id], math.min(t, self.scene.dur)) end
	end
	while self.queue[self.nextPrim] and self.queue[self.nextPrim].t <= t do
		local p = self.queue[self.nextPrim]
		self.nextPrim += 1
		if t < p.t + p.d or p.k == "pt" then
			local mark = #self.folder:GetChildren()
			local update, finish, linger = Make[p.k](self, p)
			if update then
				local kids, mine = self.folder:GetChildren(), {}
				for i = mark + 1, #kids do table.insert(mine, kids[i]) end
				table.insert(self.live, { p = p, update = update, finish = finish, linger = linger or 0, parts = mine })
			end
		end
	end
	for i = #self.live, 1, -1 do
		local l = self.live[i]
		local life = t - l.p.t
		if life < l.p.d or not l.ran then
			l.ran = (l.ran or 0) + 1
			l.update(math.clamp(life / l.p.d, 0, 1), life)
			if l.ran < 3 and l.p.k == "pt" then l.ran = nil end
		else
			if l.finish and not l.finished then l.finished = true; l.finish() end
			if life > l.p.d + l.linger + 0.2 then
				for _, part in l.parts do part:Destroy() end
				table.remove(self.live, i)
			end
		end
	end
	if t > self.scene.dur + 0.05 and self.camera then self:releaseCamera() end
	if t > self.scene.dur + 0.3 and self.nextPrim > #self.queue and #self.live == 0 or t > self.scene.dur + 8 then self:stop() end
end
function Run:animate()
	for id, rig in self.rigs do
		if not rig.anchored and self.t <= self.scene.dur then poseRig(rig, self.scene.anim[id], self.t) end
	end
end
function Run:view()
	local cam = workspace.CurrentCamera
	if not cam then return end
	if self.camera then
		local a, z, u = segment(self.scene.camera, self.t, function(k) return k.t end, function(k) return k.ease end)
		local function at(k) return vec(a[k]) + (vec(z[k]) - vec(a[k])) * u end
		cam.CameraType = Enum.CameraType.Scriptable
		cam.CFrame = self.origin * CFrame.lookAt(at("pos"), at("look")) * CFrame.Angles(0, 0, rad(a.roll + (z.roll - a.roll) * u))
		cam.FieldOfView = math.clamp(a.fov + (z.fov - a.fov) * u, 1, 120)
	end
	if self.shake.Magnitude > 0 then cam.CFrame *= CF(self.shake * 0.6) end
end
function Run:releaseCamera()
	local cam = workspace.CurrentCamera
	if self.camera and cam then cam.CameraType, cam.FieldOfView = self.camera.kind, self.camera.fov; cam.CFrame = self.camera.cframe end
	self.camera = nil
end
function Run:stop()
	if self.done then return end
	self.done = true
	for _, c in self.connections do c:Disconnect() end
	if self.bound then RunService:UnbindFromRenderStep(self.bound) end
	self:releaseCamera()
	for k, v in self.lighting or {} do Lighting[k] = v end
	if self.atmosphere then self.atmosphere.Density = self.density end
	for _, x in self.extras do x:Destroy() end
	if self.gui then self.gui:Destroy() end
	for _, rig in self.rigs do
		if rig.held and rig.root and rig.root.Parent then rig.root.Anchored = rig.wasAnchored end
		if not rig.anchored and not self.leave then for _, e in rig.joints do e.joint.Transform = CFrame.identity end end
	end
	self.folder:Destroy()
	self.endedEvent:Fire()
	self.endedEvent:Destroy()
end

local count = 0
function Runtime.play(scene, options)
	options = options or {}
	count += 1
	local caster = options.caster
	local run = setmetatable({ scene = scene, t = 0, queue = table.clone(scene.prims), nextPrim = 1, live = {}, rigs = {}, extras = {}, connections = {}, shake = Vector3.zero, cinematic = options.cinematic, leave = options.leave }, Run)
	table.sort(run.queue, function(a, b) return a.t < b.t end)
	for _, p in scene.prims do -- the older line versions of a shape only play where shapes cannot
		if p.k == "pr" and not BASIC[p.sh] then run.meshes = shape(p) and true or false; break end
	end
	if run.meshes then for i = #run.queue, 1, -1 do if run.queue[i].alt then table.remove(run.queue, i) end end end
	run.origin = options.origin or (if caster then groundFrame(caster) else CFrame.identity)
	run.endedEvent = Instance.new("BindableEvent")
	run.ended = run.endedEvent.Event
	run.folder = Instance.new("Folder")
	run.folder.Name = "Konova"
	run.folder.Parent = options.parent or workspace
	local rigsFolder = script.Parent and script.Parent:FindFirstChild("Rigs")
	for i, actor in scene.actors do
		local model = if i == 1 then caster else options.targets and options.targets[actor.id]
		local base = run.origin * CF(vec(actor.pos)) * CFrame.Angles(0, rad(actor.yaw), 0)
		if model then
			local rig = wrapRig(model, false)
			if rig.root then
				if options.hold ~= false then -- keep the character in place while its animation plays
					rig.held, rig.wasAnchored = true, rig.root.Anchored
					rig.root.Anchored = true
				end
				run.rigs[actor.id] = rig
			end
		elseif options.spawnMissing ~= false and rigsFolder and rigsFolder:FindFirstChild(actor.id) then
			local copy = rigsFolder[actor.id]:Clone()
			copy.Parent = run.folder
			local rig = wrapRig(copy, true)
			rig.root.CFrame = base * CF(0, if copy:FindFirstChild("GroundOffset") then copy.GroundOffset.Value else 3, 0)
			run.rigs[actor.id] = rig
			poseRig(rig, scene.anim[actor.id] or {}, 0)
			for _, e in rig.order do e.part.CFrame = e.parent.CFrame * e.joint.C0 * (e.now or CFrame.identity) * e.joint.C1:Inverse() end
		end
	end
	if run.cinematic then
		local player = Players.LocalPlayer
		local host = options.gui or (player and player:FindFirstChildOfClass("PlayerGui"))
		if host then
			run.gui = Instance.new("ScreenGui")
			run.gui.Name, run.gui.IgnoreGuiInset, run.gui.ResetOnSpawn, run.gui.DisplayOrder = "KonovaScreen", true, false, 50
			run.gui.Parent = host
		end
		local bloom = Instance.new("BloomEffect")
		bloom.Intensity, bloom.Size, bloom.Threshold = 0.6, 28, 1.05
		bloom.Parent = Lighting
		table.insert(run.extras, bloom)
		local cam = workspace.CurrentCamera
		if cam and #scene.camera > 0 then run.camera = { kind = cam.CameraType, fov = cam.FieldOfView, cframe = cam.CFrame } end
	end
	table.insert(run.connections, RunService.Heartbeat:Connect(function(dt)
		local ok, err = pcall(run.step, run, dt)
		if not ok then warn("[Konova] scene stopped: " .. tostring(err)); run:stop() end
	end))
	-- Stepped runs after the Animator has written its pose, so this wins over playing animations
	table.insert(run.connections, RunService.Stepped:Connect(function() if not run.done then run:animate() end end))
	if RunService:IsRunning() then
		run.bound = "KonovaView" .. count
		RunService:BindToRenderStep(run.bound, Enum.RenderPriority.Camera.Value + 2, function() run:view() end)
	else
		table.insert(run.connections, RunService.Heartbeat:Connect(function() if not run.done then run:view() end end))
	end
	return run
end

Runtime.groundFrame, Runtime.wrapRig, Runtime.poseRig, Runtime.fade = groundFrame, wrapRig, poseRig, fade
return Runtime
