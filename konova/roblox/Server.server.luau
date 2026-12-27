-- Relays casts to the other players. Do hit detection and damage here, never on the client.
local Players = game:GetService("Players")
local kit = script.Parent
local remote = kit:FindFirstChild("Cast") or Instance.new("RemoteEvent")
remote.Name = "Cast"
remote.Parent = kit
-- Characters set up with a Roblox username wear that player's avatar instead of blocks
for _, old in kit:WaitForChild("Rigs"):GetChildren() do
	local user = old:FindFirstChild("AvatarUser")
	if user then
		task.spawn(function()
			local ok, err = pcall(function()
				local id = Players:GetUserIdFromNameAsync(user.Value)
				local kind = if old:FindFirstChild("Torso") then Enum.HumanoidRigType.R6 else Enum.HumanoidRigType.R15
				local model = Players:CreateHumanoidModelFromDescription(Players:GetHumanoidDescriptionFromUserId(id), kind)
				model:ScaleTo(old.GroundOffset.Value / 3)
				if model:FindFirstChild("Animate") then model.Animate:Destroy() end
				local offset = Instance.new("NumberValue")
				offset.Name, offset.Parent = "GroundOffset", model
				offset.Value = if model:FindFirstChild("Torso") then old.GroundOffset.Value else model.Humanoid.HipHeight + model.HumanoidRootPart.Size.Y / 2
				model.Name, model.HumanoidRootPart.Anchored = old.Name, true
				old:Destroy()
				model.Parent = kit.Rigs
			end)
			if not ok then warn("[Konova] could not load the avatar " .. user.Value .. ": " .. tostring(err)) end
		end)
	end
end
local COOLDOWN = 8 -- seconds
local last = {}

remote.OnServerEvent:Connect(function(player)
	local character = player.Character
	local humanoid = character and character:FindFirstChildOfClass("Humanoid")
	if not humanoid or humanoid.Health <= 0 or os.clock() - (last[player] or -COOLDOWN) < COOLDOWN then return end
	last[player] = os.clock()
	for _, other in Players:GetPlayers() do
		if other ~= player then remote:FireClient(other, character) end
	end
	-- Example: task.delay(6, function() --[[ damage enemies near the impact point ]] end)
end)
Players.PlayerRemoving:Connect(function(player) last[player] = nil end)
