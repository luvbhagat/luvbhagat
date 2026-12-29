--!nocheck
-- Boss brain. Spawns the boss, chases the nearest player, picks attacks, deals damage. Settings are in Config.
-- Put a part named "KonovaBossSpawn" in the Workspace to choose where it appears.
-- When it is beaten:  kit.Defeated.Event:Connect(function(boss) ... give rewards ... end)
local Players = game:GetService("Players")
local RunService = game:GetService("RunService")
local HttpService = game:GetService("HttpService")

local kit = script.Parent
local Config = require(kit:WaitForChild("Config"))
local Data = HttpService:JSONDecode(kit:WaitForChild("Data").Value)
local remote = kit:FindFirstChild("BossEvent") or Instance.new("RemoteEvent")
remote.Name, remote.Parent = "BossEvent", kit
local defeated = kit:FindFirstChild("Defeated") or Instance.new("BindableEvent")
defeated.Name, defeated.Parent = "Defeated", kit
local current = kit:FindFirstChild("Boss") or Instance.new("ObjectValue")
current.Name, current.Parent = "Boss", kit
local ignore = RaycastParams.new()
ignore.FilterType, ignore.RespectCanCollide = Enum.RaycastFilterType.Exclude, true

local function ground(p, boss)
	local skip = { boss }
	for _, player in Players:GetPlayers() do
		if player.Character then table.insert(skip, player.Character) end
	end
	ignore.FilterDescendantsInstances = skip
	local hit = workspace:Raycast(p + Vector3.new(0, 30, 0), Vector3.new(0, -400, 0), ignore)
	return if hit then hit.Position else p
end

-- Same shapes the telegraph effect draws: c circle, l lane, k cone. x, z are in the boss's own space, facing -Z.
local function inside(hit, x, z)
	for _, s in hit.s do
		local at = s.c or s.l or s.k
		local dx, dz = x - at[1], z - at[2]
		if s.c then
			if math.sqrt(dx * dx + dz * dz) <= s.r then return true end
		elseif s.k then
			if -dz >= 0 and -dz <= s.len and math.abs(dx) <= -dz * 0.5 + 0.5 then return true end
		else
			local y = math.rad(s.yaw)
			local along, across = -dx * math.sin(y) - dz * math.cos(y), dx * math.cos(y) - dz * math.sin(y)
			if along >= 0 and along <= s.len and math.abs(across) <= s.w / 2 then return true end
		end
	end
	return false
end

local function living(player)
	local character = player.Character
	local humanoid = character and character:FindFirstChildOfClass("Humanoid")
	local root = character and character:FindFirstChild("HumanoidRootPart")
	if humanoid and root and humanoid.Health > 0 then return root, humanoid end
	return nil
end

local function fight()
	local marker = workspace:FindFirstChild("KonovaBossSpawn", true)
	local home = if marker then marker.CFrame else CFrame.new(0, 5, -60)
	local boss = kit.Rigs:WaitForChild("Boss"):Clone()
	boss.Name = Config.Name
	local humanoid, root, height = boss.Humanoid, boss.HumanoidRootPart, boss.GroundOffset.Value
	humanoid.MaxHealth, humanoid.Health = Config.Health, Config.Health
	humanoid.DisplayDistanceType, humanoid.HealthDisplayType = Enum.HumanoidDisplayDistanceType.None, Enum.HumanoidHealthDisplayType.AlwaysOff
	humanoid.BreakJointsOnDeath, humanoid.RequiresNeck, humanoid.EvaluateStateMachine = false, false, false
	for _, p in boss:GetDescendants() do
		if p:IsA("BasePart") then p.Anchored, p.CanCollide, p.Massless = false, false, p ~= root end
	end
	-- Movers instead of Humanoid walking: works for any size and any number of legs
	local pos, _, yaw = ground(home.Position, boss), home:ToOrientation()
	_, yaw = home:ToOrientation()
	local hold = Instance.new("Attachment")
	hold.Name, hold.Parent = "KonovaHold", root
	local move, turn = Instance.new("AlignPosition"), Instance.new("AlignOrientation")
	move.Mode, move.Attachment0, move.MaxForce, move.Responsiveness = Enum.PositionAlignmentMode.OneAttachment, hold, math.huge, 120
	turn.Mode, turn.Attachment0, turn.MaxTorque, turn.Responsiveness = Enum.OrientationAlignmentMode.OneAttachment, hold, math.huge, 60
	move.Parent, turn.Parent = root, root
	root.CFrame = CFrame.new(pos + Vector3.new(0, height, 0)) * CFrame.Angles(0, yaw, 0)
	local function place()
		move.Position, turn.CFrame = pos + Vector3.new(0, height, 0), CFrame.Angles(0, yaw, 0)
	end
	place()
	boss.Parent = workspace
	root:SetNetworkOwner(nil)
	current.Value = boss

	local alive, enraged, last, idle = true, false, nil, 0
	local function nearest()
		local best, distance = nil, Config.SightRange
		for _, player in Players:GetPlayers() do
			local r = living(player)
			local d = r and ((r.Position - pos) * Vector3.new(1, 0, 1)).Magnitude
			if d and d < distance then best, distance = r, d end
		end
		return best, distance
	end
	local function face(target, dt)
		local d = target.Position - pos
		local want = math.atan2(-d.X, -d.Z)
		local diff = math.atan2(math.sin(want - yaw), math.cos(want - yaw))
		yaw += diff * math.min(1, dt * 9)
		return math.abs(diff)
	end
	local function strike(hit, origin)
		for _, player in Players:GetPlayers() do
			local r, h = living(player)
			local p = r and origin:PointToObjectSpace(r.Position)
			if p and math.abs(p.Y) < 14 and inside(hit, p.X, p.Z) then h:TakeDamage(Config.Damage * hit.dmg * (if enraged then 1.25 else 1)) end
		end
	end
	local function attack(a)
		last = a.id
		boss:SetAttribute("Moving", false)
		local origin = CFrame.new(pos) * CFrame.Angles(0, yaw, 0)
		remote:FireAllClients("attack", a.id, origin)
		for _, hit in a.hits do
			task.delay(hit.t, function() if alive then strike(hit, origin) end end)
		end
		local t, frames = 0, #a.path / 2
		while alive and t < a.dur do
			t += RunService.Heartbeat:Wait()
			if frames > 1 then -- follow the root motion of the animation
				local i = math.clamp(t / 0.05, 0, frames - 1.001)
				local n = math.floor(i)
				local k = i - n
				local x, z = a.path[n * 2 + 1] + (a.path[n * 2 + 3] - a.path[n * 2 + 1]) * k, a.path[n * 2 + 2] + (a.path[n * 2 + 4] - a.path[n * 2 + 2]) * k
				pos = ground((origin * CFrame.new(x, 0, z)).Position, boss)
				place()
			end
		end
	end
	humanoid.HealthChanged:Connect(function(health)
		if health > 0 or not alive then return end
		alive = false
		local origin = CFrame.new(pos) * CFrame.Angles(0, yaw, 0)
		remote:FireAllClients("death", "death", origin)
		defeated:Fire(boss)
	end)

	-- wait for someone to come close, then make an entrance
	while not nearest() do task.wait(0.25) end
	remote:FireAllClients("intro", "intro", CFrame.new(pos) * CFrame.Angles(0, yaw, 0))
	task.wait(Data.introTime)
	while alive do
		local target, distance = nearest()
		if not target then
			boss:SetAttribute("Moving", false)
			idle += task.wait(0.25)
			if idle > 10 then humanoid.Health = humanoid.MaxHealth end -- everyone gave up: heal
			continue
		end
		idle = 0
		if not enraged and humanoid.Health <= humanoid.MaxHealth * Config.EnrageAt then
			enraged = true
			boss:SetAttribute("Enraged", true)
			for _, a in Data.attacks do if a.kind == "roar" then attack(a) break end end
			continue
		end
		-- choose the next attack first, then walk into its range
		local options = {}
		for _, a in Data.attacks do
			if a.id ~= last or #Data.attacks == 1 then table.insert(options, a) end
		end
		if #options == 0 then task.wait(0.5) continue end
		local a, chased = options[math.random(#options)], 0
		while alive and target.Parent and chased < 5 do
			distance = ((target.Position - pos) * Vector3.new(1, 0, 1)).Magnitude
			if distance <= a.far * 0.85 then break end
			local dt = RunService.Heartbeat:Wait()
			chased += dt
			face(target, dt)
			local speed = Config.WalkSpeed * (if enraged then 1.35 else 1)
			pos = ground(pos + CFrame.Angles(0, yaw, 0).LookVector * math.min(speed * dt, distance), boss)
			boss:SetAttribute("Moving", true)
			place()
		end
		boss:SetAttribute("Moving", false)
		if distance > a.far then continue end -- they outran it: think again
		for _ = 1, 40 do
			local off = if alive and target.Parent then face(target, RunService.Heartbeat:Wait()) else 0
			if off < 0.08 then break end
			boss:SetAttribute("Moving", off > 0.3) -- turn with steps, not like a statue
			place()
		end
		boss:SetAttribute("Moving", false)
		place()
		if alive then attack(a) end
		if alive then task.wait(Config.Cooldown * (if enraged then 0.4 else 1)) end
	end
	task.wait(Data.deathTime)
	current.Value = nil
	boss:Destroy()
end

-- Optional: wear a real Roblox avatar instead of blocks (Config.AvatarUser)
local function wearAvatar()
	local old = kit.Rigs:WaitForChild("Boss")
	if Config.AvatarUser == "" then return end
	local ok, err = pcall(function()
		local id = Players:GetUserIdFromNameAsync(Config.AvatarUser)
		local model = Players:CreateHumanoidModelFromDescription(Players:GetHumanoidDescriptionFromUserId(id), Enum.HumanoidRigType.R15)
		model:ScaleTo(old.GroundOffset.Value / 3)
		if model:FindFirstChild("Animate") then model.Animate:Destroy() end
		local offset = Instance.new("NumberValue")
		offset.Name, offset.Value, offset.Parent = "GroundOffset", model.Humanoid.HipHeight + model.HumanoidRootPart.Size.Y / 2, model
		model.Name = "Boss"
		old:Destroy()
		model.Parent = kit.Rigs
	end)
	if not ok then warn("[Konova] could not load the avatar " .. Config.AvatarUser .. ": " .. tostring(err)) end
end

-- Test punch: clicking near the boss hurts it, so you can try the fight before adding weapons.
local lastPunch = {}
remote.OnServerEvent:Connect(function(player)
	local boss, root = current.Value, living(player)
	if not Config.TestPunch or not boss or not root or os.clock() - (lastPunch[player] or 0) < 0.35 then return end
	if (root.Position - boss.HumanoidRootPart.Position).Magnitude > 12 + boss.GroundOffset.Value * 2 then return end
	lastPunch[player] = os.clock()
	boss.Humanoid:TakeDamage(Config.Health * 0.02)
end)
Players.PlayerRemoving:Connect(function(player) lastPunch[player] = nil end)

wearAvatar()
repeat
	fight()
	task.wait(Config.RespawnTime)
until Config.RespawnTime <= 0
