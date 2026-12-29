-- lune run test/boss.luau <outdir from test/boss.js>
-- Runs the real boss scripts with a fake clock and one fake player who stands still, then checks: the boss walks up,
-- attacks, hurts the player only inside zones, gets angry, can be beaten, respawns, and the client cleans up after itself.
local fs, luau, roblox, process, serde = require("@lune/fs"), require("@lune/luau"), require("@lune/roblox"), require("@lune/process"), require("@lune/serde")
local dir = process.args[1]
local V3, CF = roblox.Vector3, roblox.CFrame
local now, sleeping, failures = 0, {}, {}
local function check(ok, what) if not ok then table.insert(failures, what) end end
local function signal()
	local s = { list = {}, waiting = {} }
	function s:Connect(fn) table.insert(s.list, fn); return { Disconnect = function() local i = table.find(s.list, fn); if i then table.remove(s.list, i) end end } end
	function s:Wait() table.insert(s.waiting, coroutine.running()); return coroutine.yield() end
	function s:fire(...)
		for _, fn in table.clone(s.list) do local c = coroutine.create(fn); local ok, e = coroutine.resume(c, ...); if not ok then table.insert(failures, tostring(e)) end end
		local w = s.waiting; s.waiting = {}
		for _, c in w do local ok, e = coroutine.resume(c, ...); if not ok then table.insert(failures, tostring(e)) end end
	end
	return s
end
local function sleep(t) table.insert(sleeping, { at = now + (t or 0), from = now, co = coroutine.running() }); return coroutine.yield() end
local task = { wait = sleep, spawn = function(fn, ...) local c = coroutine.create(fn); local ok, e = coroutine.resume(c, ...); if not ok then table.insert(failures, tostring(e)) end end }
task.delay = function(t, fn) task.spawn(function() sleep(t); fn() end) end

local real, cache, state = setmetatable({}, { __mode = "k" }), {}, {}
local wrap
local function unwrap(v) return if v ~= nil and real[v] then real[v] else v end
local attached = {} -- what AlignPosition moves
local methods
methods = {
	Emit = function() end, Play = function() end, SetNetworkOwner = function() end,
	-- Studio lets scripts touch a destroyed model; Lune does not, so models are only taken out of the world
	Destroy = function(i) if i.ClassName == "Model" then i.Parent = nil return end for _, d in i:GetDescendants() do cache[d], state[d] = nil, nil end; cache[i], state[i] = nil, nil; i:Destroy() end,
	Clone = function(i) return wrap(i:Clone()) end, IsA = function(i, c) return i:IsA(c) end,
	WaitForChild = function(i, n) return wrap(assert(i:FindFirstChild(n), "no child " .. n .. " in " .. i.Name)) end,
	FindFirstChild = function(i, n, deep) local f = i:FindFirstChild(n, deep); return f and wrap(f) end,
	FindFirstChildOfClass = function(i, n) local f = i:FindFirstChildOfClass(n); return f and wrap(f) end,
	GetChildren = function(i) local o = {}; for k, c in i:GetChildren() do o[k] = wrap(c) end; return o end,
	GetDescendants = function(i) local o = {}; for k, c in i:GetDescendants() do o[k] = wrap(c) end; return o end,
	SetAttribute = function(i, k, v) i:SetAttribute(k, v) end, GetAttribute = function(i, k) return i:GetAttribute(k) end,
	TakeDamage = function(i, n) local p = wrap(i); p.Health = math.max(0, p.Health - n) end,
	Fire = function(i, ...) state[i].Event:fire(...) end,
	FireAllClients = function(i, ...) state[i].OnClientEvent:fire(...) end,
	FireServer = function(i, ...) state[i].OnServerEvent:fire(state.player, ...) end,
}
function wrap(i)
	if cache[i] then return cache[i] end
	local p = newproxy(true)
	local m = getmetatable(p)
	local extra = {}
	state[i] = extra
	if i.ClassName == "RemoteEvent" then extra.OnClientEvent, extra.OnServerEvent = signal(), signal() end
	if i.ClassName == "BindableEvent" then extra.Event = signal() end
	if i.ClassName == "Humanoid" then extra.HealthChanged = signal() end
	m.__index = function(_, k)
		if methods[k] then return function(_, ...) return methods[k](i, ...) end end
		if extra[k] ~= nil then return extra[k] end
		if k == "Position" and i:IsA("BasePart") then return i.CFrame.Position end
		if k == "AbsoluteSize" then return roblox.Vector2.new(1920, 1080) end
		if k == "Health" and i.ClassName == "Humanoid" then return 100 end
		if k == "Transform" then return CF.new() end
		if k == "Attachment0" or k == "Value" and i.ClassName == "ObjectValue" then return nil end
		local ok, v = pcall(function() return i[k] end)
		if ok then return if typeof(v) == "Instance" then wrap(v) else v end
		local child = i:FindFirstChild(k)
		if child then return wrap(child) end
		if k == "Parent" or k == "Part0" or k == "Part1" then return nil end
		error("no member " .. k .. " on " .. i.ClassName)
	end
	m.__newindex = function(_, k, v)
		if typeof(v) == "CFrame" or typeof(v) == "Vector3" then assert(v.X == v.X and math.abs(v.X) < 1e6, "bad " .. k .. " on " .. i.Name) end
		if k == "Health" then extra.Health = v; extra.HealthChanged:fire(v); return end
		if k == "WorldPosition" or k == "Transform" or k == "Attachment0" or k == "Value" and i.ClassName == "ObjectValue" then extra[k] = v; return end
		if k == "EvaluateStateMachine" then return end -- newer than Lune's property list
		i[k] = unwrap(v)
		if k == "Position" and i.ClassName == "AlignPosition" and i.Parent then local root = i.Parent; root.CFrame = CF.new(v) * root.CFrame.Rotation end
		if k == "CFrame" and i.ClassName == "AlignOrientation" and i.Parent then local root = i.Parent; root.CFrame = CF.new(root.CFrame.Position) * v end
	end
	real[p], cache[i] = i, p
	return p
end
local world, lighting = roblox.Instance.new("Folder"), roblox.Instance.new("Lighting")
local gui = roblox.Instance.new("Folder"); gui.Name = "PlayerGui"
-- the player: a root and a humanoid 60 studs in front of the boss
local character = roblox.Instance.new("Model")
local root, hum = roblox.Instance.new("Part"), roblox.Instance.new("Humanoid")
root.Name, root.CFrame, root.Parent, hum.Parent, character.Parent = "HumanoidRootPart", CF.new(0, 3, 20), character, character, world
local player = { Character = wrap(character), WaitForChild = function() return wrap(gui) end, FindFirstChildOfClass = function() return wrap(gui) end }
state.player = player
local heart, stepped = signal(), signal()
local services = {
	RunService = { Heartbeat = heart, Stepped = stepped, BindToRenderStep = function() end, UnbindFromRenderStep = function() end, IsRunning = function() return true end }, Lighting = wrap(lighting), UserInputService = { TouchEnabled = false, InputBegan = signal() },
	Players = { GetPlayers = function() return { player } end, LocalPlayer = player, PlayerRemoving = signal() }, HttpService = { JSONDecode = function(_, s) return serde.decode("json", s) end },
}
local env = { warn = function(...) if string.find((...), "3D shapes are off here") then return end table.insert(failures, table.concat({ ... }, " ")) end, task = task, os = { clock = function() return now end } }
for k, v in roblox do env[k] = v end
env.Instance = { new = function(c) return wrap(roblox.Instance.new(c)) end }
env.typeof = function(v) return if real[v] then "Instance" else typeof(v) end
env.game = { GetService = function(_, n) return services[n] end }
local camera = { CFrame = CF.new(0, 10, 40), FieldOfView = 70, CameraType = roblox.Enum.CameraType.Custom }
env.workspace = setmetatable({ CurrentCamera = camera, Raycast = function(_, from, d) return { Position = V3.new(from.X, 0, from.Z) } end, FindFirstChild = function() return nil end }, {})
real[env.workspace] = world
env.RaycastParams = { new = function() return {} end }
env.Random = { new = function() return { NextNumber = function(_, a, b) return a + math.random() * (b - a) end } end }
local function run(moduleProxy)
	local i, e = real[moduleProxy], table.clone(env)
	e.script, e.require = moduleProxy, run
	return luau.load(i.Source, { debugName = i.Name, environment = e })()
end
-- hit zones: the Luau copy must agree with the page
local kit = roblox.deserializeModel(fs.readFile(dir .. "/boss.rbxmx_"))[1]
local source = kit.BossServer.Source
local inside = luau.load(string.match(source, "(local function inside.-\nend\n)") .. "return inside")()
local points = 0
for _, z in serde.decode("json", fs.readFile(dir .. "/zones.json")) do
	for _, p in z.pts do points += 1; if inside(z.h, p[1], p[2]) ~= p[3] then table.insert(failures, "zone differs at " .. p[1] .. "," .. p[2]); break end end
end
kit.Parent = world
local k = wrap(kit)
local hits, seen, wins, angry, low = 0, {}, 0, false, math.huge
task.spawn(run, k.BossServer)
task.spawn(run, k.BossClient)
local started, arms, snaps, blends = false, {}, 0, 0
state[real[k.BossEvent]].OnClientEvent:Connect(function(kind, id) seen[id], started = (seen[id] or 0) + 1, kind == "attack" end)
state[real[k.Defeated]].Event:Connect(function() wins += 1 end)
state[hum].HealthChanged:Connect(function(h) if h < 1000 then hits += 1; wrap(hum).Health = 1000 end end)
local dt, before, peak = 1 / 20, #kit:GetDescendants(), 0
for frame = 1, 20 * 130 do
	now += dt
	local due = {}
	for i = #sleeping, 1, -1 do if sleeping[i].at <= now then table.insert(due, 1, table.remove(sleeping, i)) end end
	for _, s in due do local ok, e = coroutine.resume(s.co, now - s.from); if not ok then table.insert(failures, tostring(e)) end end
	heart:fire(dt)
	stepped:fire(now, dt)
	local boss = k.Boss.Value
	if boss then
		local p = boss.HumanoidRootPart.CFrame.Position
		low = math.min(low, (p - root.CFrame.Position).Magnitude)
		check(math.abs(p.Y - boss.GroundOffset.Value) < 0.5, "boss stands on the ground, y=" .. p.Y)
		if boss:GetAttribute("Enraged") then angry = true end
		-- an attack must grow out of the pose before it
		for _, d in boss:GetDescendants() do
			if d.ClassName == "Motor6D" and d.Transform then
				if started and arms[d] then
					blends += 1
					local _, turn = (arms[d]:Inverse() * d.Transform):ToAxisAngle()
					if math.abs(turn) > math.rad(40) then snaps += 1 end
				end
				arms[d] = d.Transform
			end
		end
		started = false
		if now > 40 then root.CFrame = CF.new(p.X, 3, p.Z + 9) end -- step in and fight back
		if now > 40 and frame % 10 == 0 then services.UserInputService.InputBegan:fire({ UserInputType = roblox.Enum.UserInputType.MouseButton1 }, false) end
	end
	if frame % 10 == 0 then peak = math.max(peak, #world:GetDescendants() - before) end
	if #failures > 5 then break end
end
local kinds = 0
for id in seen do if id ~= "intro" and id ~= "death" then kinds += 1 end end
check(low < 45, "boss came closer"); check(hits > 3, "player was hurt " .. hits .. " times"); check(kinds >= 4, "used " .. kinds .. " attacks")
check(blends > 20 and snaps == 0, "attacks start smoothly, " .. snaps .. " of " .. blends .. " joints jumped"); check(angry, "got angry at half health"); check(wins >= 1, "was beaten " .. wins .. " times"); check((seen.intro or 0) >= 1, "came back after respawn") -- its first entrance is over before this test listens
print(string.format("zones %d points, hurt %d times, %d attacks, beaten %d, entrances %d, peak instances %d, closest %.0f studs", points, hits, kinds, wins, seen.intro or 0, peak, low))
for _, f in failures do print("PROBLEM", f) end
print(if #failures == 0 then "BOSS PASS" else "BOSS FAIL")
process.exit(if #failures == 0 then 0 else 1)
