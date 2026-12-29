--!nocheck
-- Shows the boss fight: attack effects, idle and walk animation, health bar. All rules are on the server.
local Players = game:GetService("Players")
local RunService = game:GetService("RunService")
local UserInputService = game:GetService("UserInputService")
local kit = script.Parent
local Runtime, Config = require(kit:WaitForChild("Runtime")), require(kit:WaitForChild("Config"))
task.spawn(function()
	for _, attack in kit:WaitForChild("Attacks"):GetChildren() do Runtime.preload(require(attack)) end
end)
local remote, current = kit:WaitForChild("BossEvent"), kit:WaitForChild("Boss")
local Loops = game:GetService("HttpService"):JSONDecode(kit:WaitForChild("Data").Value).loops
local player = Players.LocalPlayer
local run, rig, clock, wrapped, doing, before = nil, nil, 0, 0, "", nil

local gui = Instance.new("ScreenGui")
gui.Name, gui.ResetOnSpawn, gui.Enabled = "KonovaBossBar", false, false
gui.Parent = player:WaitForChild("PlayerGui")
local function box(parent, size, position, hex)
	local f = Instance.new("Frame")
	f.Size, f.Position, f.BackgroundColor3, f.BorderSizePixel = size, position, Color3.fromHex(hex), 0
	f.Parent = parent
	return f
end
local back = box(gui, UDim2.new(0.5, 0, 0, 14), UDim2.new(0.25, 0, 0, 58), "#17131f")
local lag, fill = box(back, UDim2.fromScale(1, 1), UDim2.new(), "#ffffff"), box(back, UDim2.fromScale(1, 1), UDim2.new(), Config.BarColor)
for _, f in { back, lag, fill } do
	local c = Instance.new("UICorner")
	c.CornerRadius, c.Parent = UDim.new(1, 0), f
end
local name = Instance.new("TextLabel")
name.Size, name.Position, name.BackgroundTransparency = UDim2.new(1, 0, 0, 26), UDim2.new(0, 0, 0, -28), 1
name.Font, name.TextScaled, name.TextColor3, name.TextStrokeTransparency, name.Text = Enum.Font.GothamBlack, true, Color3.new(1, 1, 1), 0.4, Config.Name
name.Parent = back

local function play(id, origin, cinematic)
	local boss = current.Value
	local module = kit.Attacks:FindFirstChild(id)
	if not boss or not module or not boss:FindFirstChild("HumanoidRootPart") then return end
	if run and not run.done then run:stop() end
	Runtime.fade(boss, 0.16)
	doing = id
	run = Runtime.play(require(module), { caster = boss, origin = origin, hold = false, leave = true, spawnMissing = false, cinematic = cinematic })
end
remote.OnClientEvent:Connect(function(kind, id, origin)
	local character = player.Character
	local root = character and character:FindFirstChild("HumanoidRootPart")
	local close = root and (root.Position - origin.Position).Magnitude < Config.SightRange * 1.5
	play(id, origin, kind ~= "attack" and Config.Cutscenes and close or false)
end)

-- Idle and walk between attacks. Stepped runs after any Animator.
RunService.Stepped:Connect(function(_, dt)
	local boss = current.Value
	if not boss or not boss:FindFirstChild("HumanoidRootPart") then rig, gui.Enabled = nil, false return end
	clock += dt
	wrapped += dt
	if not rig or rig.model ~= boss or wrapped < 3 then -- parts can stream in late
		if not rig or rig.model ~= boss then wrapped = 0 end
		rig = Runtime.wrapRig(boss, false)
	end
	-- steps match the ground it covers, so the feet do not slide
	local at = boss.HumanoidRootPart.Position
	local speed = if before and dt > 0 then ((at - before) * Vector3.new(1, 0, 1)).Magnitude / dt else 0
	before = at
	if not run or run.done or run.t > run.scene.dur then -- the last sparks may still be flying
		local walking = boss:GetAttribute("Moving") and true or false
		local track = if walking then Loops.walk else Loops.idle
		if doing ~= track then
			Runtime.fade(boss, 0.22)
			doing = track
		end
		if walking and (track.pace or 0) > 0 then clock += dt * (math.clamp(speed / track.pace, 0.6, 2.6) - 1) end
		Runtime.poseRig(rig, track.anim, clock % track.dur)
	end
	local humanoid = boss:FindFirstChildOfClass("Humanoid")
	if humanoid then
		local k = math.clamp(humanoid.Health / math.max(1, humanoid.MaxHealth), 0, 1)
		gui.Enabled = k > 0
		fill.Size = UDim2.fromScale(k, 1)
		lag.Size = lag.Size:Lerp(fill.Size, math.min(1, dt * 3))
		if boss:GetAttribute("Enraged") then fill.BackgroundColor3 = Color3.fromHex("#ff2a3d") end
	end
end)

-- Test punch: remove when your game has its own weapons (they only need humanoid:TakeDamage on the server)
if Config.TestPunch then
	UserInputService.InputBegan:Connect(function(input, typing)
		if not typing and (input.UserInputType == Enum.UserInputType.MouseButton1 or input.UserInputType == Enum.UserInputType.Touch) then remote:FireServer() end
	end)
end
