-- Relays casts to the other players. Do hit detection and damage here, never on the client.
local Players = game:GetService("Players")
local kit = script.Parent
local remote = kit:FindFirstChild("Cast") or Instance.new("RemoteEvent")
remote.Name = "Cast"
remote.Parent = kit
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
