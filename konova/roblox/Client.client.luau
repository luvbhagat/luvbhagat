-- Press F (or tap the button) to play the scene. Other players see the VFX, not your camera.
local Players = game:GetService("Players")
local ContextActionService = game:GetService("ContextActionService")
local kit = script.Parent
local Runtime, Scene = require(kit:WaitForChild("Runtime")), require(kit:WaitForChild("Scene"))
task.spawn(Runtime.preload, Scene)
local remote = kit:WaitForChild("Cast")
local player = Players.LocalPlayer
local KEY, current = Enum.KeyCode.F, nil

ContextActionService:BindAction("Konova_" .. kit.Name, function(_, state)
	local character = player.Character
	local humanoid = character and character:FindFirstChildOfClass("Humanoid")
	if state ~= Enum.UserInputState.Begin or not humanoid or humanoid.Health <= 0 then return end
	if current and not current.done then return end
	current = Runtime.play(Scene, { caster = character, cinematic = true })
	remote:FireServer()
end, true, KEY)

remote.OnClientEvent:Connect(function(character)
	if character and character ~= player.Character and character:FindFirstChild("HumanoidRootPart") then
		Runtime.play(Scene, { caster = character, hold = false, spawnMissing = false })
	end
end)
