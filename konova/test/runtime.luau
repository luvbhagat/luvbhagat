-- lune run test/runtime.luau <dir from test/export.js> [name filter]
-- Loads each exported .rbxmx, runs the real runtime against Lune's Roblox property database, and checks:
-- no bad properties or errors, everything cleaned up, and rig poses equal to the browser preview's.
local fs, luau, roblox, process, serde = require("@lune/fs"), require("@lune/luau"), require("@lune/roblox"), require("@lune/process"), require("@lune/serde")
local dir = process.args[1]
local problems = {}
local function problem(...) table.insert(problems, table.concat({ ... }, " ")) end

local real, cache = setmetatable({}, { __mode = "k" }), {}
local wrap
local function unwrap(v) return if v ~= nil and real[v] then real[v] else v end
local emitted = 0
local methods = {
	Emit = function(_, n) assert(type(n) == "number" and n >= 1, "bad Emit count"); emitted += n end, Play = function() end,
	Destroy = function(i) for _, d in i:GetDescendants() do cache[d] = nil end; cache[i] = nil; i:Destroy() end,
	Clone = function(i) return wrap(i:Clone()) end,
	Fire = function() end,
	IsA = function(i, c) return i:IsA(c) end,
	WaitForChild = function(i, n) return wrap(assert(i:FindFirstChild(n), "no child " .. n)) end,
	FindFirstChild = function(i, n, deep) local f = i:FindFirstChild(n, deep); return f and wrap(f) end,
	FindFirstChildOfClass = function(i, n) local f = i:FindFirstChildOfClass(n); return f and wrap(f) end,
	GetChildren = function(i) local o = {}; for k, c in i:GetChildren() do o[k] = wrap(c) end; return o end,
	GetDescendants = function(i) local o = {}; for k, c in i:GetDescendants() do o[k] = wrap(c) end; return o end,
}
local touched = {}
function wrap(i)
	if cache[i] then return cache[i] end
	local p = newproxy(true)
	local m = getmetatable(p)
	local extra = {}
	m.__index = function(_, k)
		if methods[k] then return function(_, ...) return methods[k](i, ...) end end
		if extra[k] ~= nil then return extra[k] end
		if k == "Position" and i:IsA("BasePart") then return i.CFrame.Position end
		if k == "AbsoluteSize" then return roblox.Vector2.new(1920, 1080) end -- read-only in Studio, missing in Lune
		if k == "Event" then return { Connect = function() end } end
		if roblox.Instance and pcall(function() return i[k] end) then
			local v = i[k]
			return if typeof(v) == "Instance" then wrap(v) else v
		end
		local child = i:FindFirstChild(k)
		if child then return wrap(child) end
		if k == "Parent" or k == "Part0" or k == "Part1" or k == "PrimaryPart" then return nil end
		error("no member " .. k .. " on " .. i.ClassName)
	end
	m.__newindex = function(_, k, v)
		v = unwrap(v)
		touched[i.ClassName .. "." .. k] = true
		if typeof(v) == "Vector3" and k == "Size" then assert(v.X == v.X and v.X >= 0 and v.Y >= 0 and v.Z >= 0, "bad size " .. tostring(v)) end
		if typeof(v) == "CFrame" then assert(v.X == v.X and math.abs(v.X) < 1e6, "bad CFrame on " .. i.Name) end
		if type(v) == "number" then assert(v == v and math.abs(v) < math.huge, "bad number for " .. k) end
		if k == "WorldPosition" then assert(v.X == v.X, "NaN WorldPosition"); extra[k] = v; return end -- real, but not stored in files
		if k == "Transform" then extra[k] = v; return end
		i[k] = v
	end
	real[p], cache[i] = i, p
	return p
end

local world, lighting, gui = roblox.Instance.new("Folder"), roblox.Instance.new("Lighting"), roblox.Instance.new("ScreenGui")
local camera = { CFrame = roblox.CFrame.new(0, 10, 40), FieldOfView = 70, CameraType = roblox.Enum.CameraType.Custom }
local signal = { Connect = function() return { Disconnect = function() end } end }
local services = {
	RunService = { Heartbeat = signal, Stepped = signal, BindToRenderStep = function() end, UnbindFromRenderStep = function() end, IsRunning = function() return true end },
	Lighting = wrap(lighting), UserInputService = { TouchEnabled = false }, Players = {}, HttpService = { JSONDecode = function(_, s) return serde.decode("json", s) end },
}
-- Stands in for EditableMesh, with its rules: ids must exist, one colour id per corner, at most 60000 corners and 20000 triangles
local built = 0
local AssetService = {
	CreateEditableMesh = function()
		local m, id, verts, cols, faces, uvs = {}, 0, {}, {}, {}, {}
		function m:AddVertex(v) assert(typeof(v) == "Vector3" and v.X == v.X, "bad vertex"); id += 1; verts[id] = v; return id end
		function m:AddColor(c, a) assert(typeof(c) == "Color3" and a >= 0 and a <= 1, "bad colour"); id += 1; cols[id] = c; return id end
		function m:AddTriangle(a, b, c) assert(verts[a] and verts[b] and verts[c] and a ~= b and b ~= c, "bad triangle"); id += 1; faces[id] = true; m.n = (m.n or 0) + 1; assert(m.n <= 20000, "too many triangles"); return id end
		function m:AddUV(v) assert(typeof(v) == "Vector2" and v.X == v.X, "bad uv"); id += 1; uvs[id] = v; return id end
		function m:SetFaceUVs(f, c) assert(faces[f] and #c == 3 and uvs[c[1]] and uvs[c[2]] and uvs[c[3]], "bad face uvs"); m.skinned = true end
		function m:SetFaceColors(f, c) assert(faces[f] and #c == 3 and cols[c[1]] and cols[c[2]] and cols[c[3]], "bad face colours") end
		return m
	end,
	CreateMeshPartAsync = function(_, content) assert(content.mesh.n > 0, "empty mesh"); built += 1; return wrap(roblox.Instance.new("MeshPart")) end,
}
local env = { warn = function(...) if not string.find((...), "3D shapes are off here") then problem(...) end end, task = { wait = function() end } }
for k, v in roblox do env[k] = v end
env.Instance = { new = function(c) return wrap(roblox.Instance.new(c)) end }
env.Content = { fromObject = function(m) return { mesh = m } end }
env.typeof = function(v) return if real[v] then "Instance" else typeof(v) end
env.game = { GetService = function(_, n) return services[n] end }
env.workspace = setmetatable({ CurrentCamera = camera }, {})
env.Random = { new = function() return { NextNumber = function(_, a, b) return a + math.random() * (b - a) end } end }
real[env.workspace] = world
local function newRequire(moduleProxy)
	local i = real[moduleProxy]
	local e = table.clone(env)
	e.script, e.require = moduleProxy, newRequire
	return luau.load(i.Source, { debugName = i.Name, environment = e })()
end

-- (textured scenes set MeshPart.TextureID and flipbook properties for real)
local expected = serde.decode("json", fs.readFile(dir .. "/expected.json"))
for _, name in fs.readDir(dir) do
	local key = string.match(name, "^(.*)%.rbxmx$")
	if not key or (process.args[2] and not string.find(key, process.args[2])) then continue end
	local kit = roblox.deserializeModel(fs.readFile(dir .. "/" .. name))[1]
	local k = wrap(kit)
	for _, s in { "Client", "Server" } do luau.compile(kit:FindFirstChild(s).Source) end
	local Runtime, Scene = newRequire(k.Runtime), newRequire(k.Scene)
	-- 1. poses match the preview
	local worst, compared = 0, 0
	for _, want in expected[key] do
		local actor
		for _, a in Scene.actors do if a.id == want.id then actor = a end end
		local copy = wrap(kit.Rigs:FindFirstChild(want.id):Clone())
		local rig = Runtime.wrapRig(copy, true)
		rig.root.CFrame = roblox.CFrame.new(actor.pos[1], actor.pos[2] + 3, actor.pos[3]) * roblox.CFrame.Angles(0, math.rad(actor.yaw), 0)
		Runtime.poseRig(rig, Scene.anim[want.id], want.t)
		if next(Scene.anim[want.id]) then
			for part, m in want.parts do
				local got = { copy:FindFirstChild(part).CFrame:GetComponents() }
				for q = 1, 12 do worst = math.max(worst, math.abs(got[q] - m[q])); compared += 1 end
			end
		end
	end
	if worst > 0.02 then problem(key, "pose differs from the preview by", tostring(worst)) end
	-- 2. play it through, cinematic and not, full quality and phone quality
	for _, mode in { { true, 1 }, { false, 0.6 } } do
		services.AssetService = if mode[1] then AssetService else nil -- once with real shapes, once with the plain-part fallback
		Runtime, built = newRequire(k.Runtime), 0
		Runtime.preload(Scene)
		local early = built
		Runtime.Quality, emitted = mode[2], 0
		local peak, ok = 0, true
		local run = Runtime.play(Scene, { cinematic = mode[1], origin = roblox.CFrame.new(20, 3, -8) * roblox.CFrame.Angles(0, 1, 0), gui = wrap(gui) })
		for frame = 1, math.ceil((Scene.dur + 9) * 20) do
			local good, err = pcall(function() run:step(1 / 20); if not run.done then run:animate(); run:view() end end)
			if not good then problem(key, tostring(err)); break end
			if frame % 5 == 0 then peak = math.max(peak, #world:GetDescendants()) end
			if run.done then break end
		end
		if not run.done then problem(key, "never finished") end
		if built ~= early then problem(key, "built shapes after preload") end
		if #world:GetChildren() + #lighting:GetChildren() + #gui:GetChildren() > 0 then problem(key, "left instances behind"); world:ClearAllChildren(); lighting:ClearAllChildren() end
		print(string.format("%-20s cinematic=%-5s  shapes %3d  peak instances %5d  burst particles %4d  pose error %.4f over %d values", key, tostring(mode[1]), built, peak, emitted, worst, compared))
	end
end
luau.compile(roblox.deserializeModel(fs.readFile(dir .. "/plugin.rbxmx_"))[1].Source)
for _, p in problems do print("PROBLEM", p) end
print(if #problems == 0 then "PASS" else "FAIL " .. #problems)
process.exit(if #problems == 0 then 0 else 1)
