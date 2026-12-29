--!nocheck
-- Konova Studio plugin: preview scenes in the viewport, and turn split meshes into R6 or R15 rigs.
local Selection = game:GetService("Selection")
local History = game:GetService("ChangeHistoryService")
local CoreGui = game:GetService("CoreGui")
local Workspace = game:GetService("Workspace")

local toolbar = plugin:CreateToolbar("Konova")
local button = toolbar:CreateButton("Konova", "Preview scenes and rig characters", "")
button.ClickableWhenViewportHidden = true
local dock = plugin:CreateDockWidgetPluginGuiAsync("Konova", DockWidgetPluginGuiInfo.new(Enum.InitialDockState.Right, false, false, 280, 420, 240, 300))
dock.Title = "Konova"
button.Click:Connect(function() dock.Enabled = not dock.Enabled end)
dock:GetPropertyChangedSignal("Enabled"):Connect(function() button:SetActive(dock.Enabled) end)

local frame = Instance.new("ScrollingFrame")
frame.Size, frame.BackgroundColor3, frame.BorderSizePixel = UDim2.fromScale(1, 1), Color3.fromHex("#241f28"), 0
frame.AutomaticCanvasSize, frame.CanvasSize, frame.ScrollBarThickness = Enum.AutomaticSize.Y, UDim2.new(), 6
frame.Parent = dock
local list = Instance.new("UIListLayout")
list.Padding, list.SortOrder = UDim.new(0, 8), Enum.SortOrder.LayoutOrder
list.Parent = frame
local pad = Instance.new("UIPadding")
pad.PaddingLeft, pad.PaddingRight, pad.PaddingTop, pad.PaddingBottom = UDim.new(0, 12), UDim.new(0, 12), UDim.new(0, 12), UDim.new(0, 12)
pad.Parent = frame
local order = 0
local function item(class, text)
	order += 1
	local x = Instance.new(class)
	x.LayoutOrder, x.Font, x.TextSize, x.TextColor3, x.Text = order, Enum.Font.GothamMedium, 14, Color3.fromHex("#f4eff6"), text
	x.TextWrapped, x.BorderSizePixel = true, 0
	x.Parent = frame
	return x
end
local function label(text)
	local l = item("TextLabel", text)
	l.Size, l.AutomaticSize, l.BackgroundTransparency, l.TextXAlignment = UDim2.fromScale(1, 0), Enum.AutomaticSize.Y, 1, Enum.TextXAlignment.Left
	return l
end
local function action(text, fn)
	local b = item("TextButton", text)
	b.Size, b.BackgroundColor3 = UDim2.new(1, 0, 0, 34), Color3.fromHex("#3a3240")
	local c = Instance.new("UICorner"); c.CornerRadius = UDim.new(0, 6); c.Parent = b
	b.Activated:Connect(fn)
	return b
end

label("Select a scene folder you imported, then play it here in the viewport.")
local current, status
local function say(text) status.Text = text end
local function stop() if current and not current.done then current:stop() end; current = nil end
local function findKit()
	for _, s in Selection:Get() do
		local at = s
		while at and at ~= game do
			if at:FindFirstChild("Runtime") and at:FindFirstChild("Scene") then return at end
			at = at.Parent
		end
	end
	return nil
end
local function play(cinematic)
	stop()
	local kit = findKit()
	if not kit then say("Select the imported scene folder first."); return end
	-- Require a copy, so edits to the modules are picked up every time.
	local copy = kit:Clone()
	local ok, err = pcall(function()
		local Runtime, Scene = require(copy.Runtime), require(copy.Scene)
		Runtime.preload(Scene)
		local cam = Workspace.CurrentCamera
		local origin = CFrame.identity
		for _, s in Selection:Get() do
			if s:IsA("Model") and s:FindFirstChild("HumanoidRootPart") then origin = Runtime.groundFrame(s) end
		end
		if not cinematic and cam then
			local look = cam.CFrame.LookVector * Vector3.new(1, 0, 1)
			local hit = Workspace:Raycast(cam.CFrame.Position, cam.CFrame.LookVector * 300)
			if hit and look.Magnitude > 0.1 then origin = CFrame.lookAt(hit.Position, hit.Position + look) end
		end
		current = Runtime.play(Scene, { origin = origin, cinematic = cinematic, gui = CoreGui })
	end)
	say(if ok then "Playing " .. kit.Name else "Could not play: " .. tostring(err))
end
action("Play cutscene", function() play(true) end)
action("Play effects where I look", function() play(false) end)
action("Stop", function() stop(); say("Stopped.") end)

label("Rig a character: select the model whose parts came from the Konova mesh splitter (or are named like R15 or R6 parts).")

-- child = { parent, joint name, edge of the child that touches its parent (-1 bottom, 1 top, 0 centre) }
local R15 = {
	LowerTorso = { "HumanoidRootPart", "Root", 0 }, UpperTorso = { "LowerTorso", "Waist", -1 }, Head = { "UpperTorso", "Neck", -1 },
}
-- Jaws, wings and tails, for creatures that have them
local EXTRA = { Jaw = "Head", RightWing = "UpperTorso", LeftWing = "UpperTorso", Tail1 = "LowerTorso", Tail2 = "Tail1", Tail3 = "Tail2" }
local R6 = { Torso = { "HumanoidRootPart", "RootJoint", 0 }, Head = { "Torso", "Neck", -1 } }
for _, s in { "Right", "Left" } do
	R15[s .. "UpperArm"], R15[s .. "LowerArm"], R15[s .. "Hand"] = { "UpperTorso", s .. "Shoulder", 1 }, { s .. "UpperArm", s .. "Elbow", 1 }, { s .. "LowerArm", s .. "Wrist", 1 }
	R15[s .. "UpperLeg"], R15[s .. "LowerLeg"], R15[s .. "Foot"] = { "LowerTorso", s .. "Hip", 1 }, { s .. "UpperLeg", s .. "Knee", 1 }, { s .. "LowerLeg", s .. "Ankle", 1 }
	R6[s .. " Arm"], R6[s .. " Leg"] = { "Torso", s .. " Shoulder", 1 }, { "Torso", s .. " Hip", 1 }
end
local TWIST = { RootJoint = { -90, 0, 180 }, Neck = { -90, 0, 180 }, ["Right Shoulder"] = { 0, 90, 0 }, ["Right Hip"] = { 0, 90, 0 }, ["Left Shoulder"] = { 0, -90, 0 }, ["Left Hip"] = { 0, -90, 0 } }

local function rig(kind)
	local model = Selection:Get()[1]
	if not model or not model:IsA("Model") then say("Select one Model."); return end
	local spec, missing = if kind == "R15" then R15 else R6, {}
	local parts = {}
	for _, d in model:GetDescendants() do
		if d:IsA("BasePart") and spec[d.Name] then parts[d.Name] = d end
	end
	for name in spec do if not parts[name] then table.insert(missing, name) end end
	table.sort(missing)
	local middle = parts.UpperTorso or parts.Torso
	if not middle then say("Missing parts for " .. kind .. ": " .. table.concat(missing, ", ")); return end
	spec = table.clone(spec)
	for _, d in model:GetDescendants() do
		local on = EXTRA[d.Name]
		if on and d:IsA("BasePart") then
			if kind == "R6" and string.find(on, "Torso") then on = "Torso" end
			parts[d.Name], spec[d.Name] = d, { on, d.Name, 0 }
		end
	end
	for name, info in spec do -- a tail that lost a piece hangs on the hips
		if string.find(name, "Tail") and not parts[info[1]] then spec[name] = { if kind == "R6" then "Torso" else "LowerTorso", name, 0 } end
	end
	local recording = History:TryBeginRecording("Konova rig")
	for _, d in model:GetDescendants() do
		if d:IsA("JointInstance") or d:IsA("WeldConstraint") then d:Destroy() end
	end
	-- A snake has no arms: parts it lacks become tiny invisible ones, so every rig is complete
	local filled = {}
	for _, name in missing do
		local p = Instance.new("Part")
		p.Name, p.Size, p.Transparency, p.CanCollide, p.CanQuery, p.Massless, p.CFrame, p.Parent = name, Vector3.one * 0.05, 1, false, false, true, middle.CFrame, model
		parts[name], filled[name] = p, true
	end
	local body = parts.UpperTorso or parts.Torso
	local hip = parts.LowerTorso or parts.Torso
	local root = model:FindFirstChild("HumanoidRootPart") or Instance.new("Part")
	root.Name, root.Transparency, root.CanCollide, root.Size = "HumanoidRootPart", 1, false, Vector3.new(body.Size.X, math.max(1, body.Size.Y + (if kind == "R15" then hip.Size.Y else 0)), math.max(0.5, body.Size.Z))
	root.CFrame = CFrame.new((body.Position + hip.Position) / 2)
	root.Parent = model
	parts.HumanoidRootPart = root
	local low = math.huge
	for name, info in spec do
		local child, parent = parts[name], parts[info[1]]
		-- Joints live in world-aligned space, on the edge where the child meets its parent.
		local at = child.Position + Vector3.new(0, child.Size.Y / 2 * info[3], 0)
		if info[3] == 1 and (string.find(name, "UpperArm") or string.find(name, " Arm")) then at -= Vector3.new(0, math.min(child.Size.X, child.Size.Z) / 2, 0) end
		local t = TWIST[info[2]]
		local frame0 = CFrame.new(at) * (if kind == "R6" and t then CFrame.Angles(math.rad(t[1]), math.rad(t[2]), math.rad(t[3])) else CFrame.identity)
		local m = Instance.new("Motor6D")
		m.Name, m.Part0, m.Part1 = info[2], parent, child
		m.C0, m.C1 = parent.CFrame:ToObjectSpace(frame0), child.CFrame:ToObjectSpace(frame0)
		m.Parent = if kind == "R6" then parent else child
		child.Anchored, child.CanCollide, child.Parent = false, name == "Head" or string.find(name, "Torso") ~= nil, model
		if not filled[name] then low = math.min(low, child.Position.Y - child.Size.Y / 2) end
	end
	root.Anchored = false
	local hum = model:FindFirstChildOfClass("Humanoid") or Instance.new("Humanoid")
	hum.RigType = if kind == "R15" then Enum.HumanoidRigType.R15 else Enum.HumanoidRigType.R6
	hum.HipHeight = if kind == "R15" then math.max(0, root.Position.Y - root.Size.Y / 2 - low) else 0
	hum.Parent = model
	if not hum:FindFirstChildOfClass("Animator") then Instance.new("Animator").Parent = hum end
	model.PrimaryPart = root
	if recording then History:FinishRecording(recording, Enum.FinishRecordingOperation.Commit) end
	say(kind .. " rig ready. Open the Animation Editor and click it to check the joints." .. (if #missing > 0 then " Not in this model, so left empty: " .. table.concat(missing, ", ") .. "." else ""))
end
action("Rig as R15", function() rig("R15") end)
action("Rig as R6", function() rig("R6") end)
label("Use the smooth mesh in the game: select the model you just rigged, then also select the blocky character inside the kit's Rigs folder (Ctrl+click), and press this.")
action("Swap into kit", function()
	local new, old
	for _, s in Selection:Get() do
		if s:IsA("Model") and s:FindFirstChild("HumanoidRootPart") then
			if s.Parent and s.Parent.Name == "Rigs" then old = s else new = s end
		end
	end
	if not new or not old then say("Select both: your rigged model and the one inside Rigs."); return end
	local recording = History:TryBeginRecording("Konova swap")
	local function height()
		local root, low = new.HumanoidRootPart, math.huge
		for _, p in new:GetDescendants() do if p:IsA("BasePart") and p ~= root then low = math.min(low, p.Position.Y - p.Size.Y / 2) end end
		return root.Position.Y - low
	end
	-- same body size as the blocky one, measured from top to bottom
	local function tall(m)
		local lo, hi = math.huge, -math.huge
		for _, p in m:GetDescendants() do if p:IsA("BasePart") and p.Name ~= "HumanoidRootPart" and p.Name ~= "Block" and p.Size.Y > 0.06 then lo, hi = math.min(lo, p.Position.Y - p.Size.Y / 2), math.max(hi, p.Position.Y + p.Size.Y / 2) end end
		return hi - lo
	end
	new:ScaleTo(new:GetScale() * tall(old) / math.max(0.1, tall(new)))
	-- The blocky one carries the exact joints from Konova. Offsets are measured from the middle of each part, so they fit as they are.
	local exact = {}
	for _, j in old:GetDescendants() do if j:IsA("Motor6D") and j.Part1 then exact[j.Part1.Name] = j end end
	for _, j in new:GetDescendants() do
		local from = j:IsA("Motor6D") and j.Part1 and exact[j.Part1.Name]
		if from then j.C0, j.C1 = from.C0, from.C1 end
	end
	local value = Instance.new("NumberValue")
	value.Name, value.Value, value.Parent = "GroundOffset", if old:FindFirstChild("GroundOffset") then old.GroundOffset.Value else height(), new
	new.Name, new.HumanoidRootPart.Anchored = old.Name, true
	local folder = old.Parent
	old:Destroy()
	new.Parent = folder
	if recording then History:FinishRecording(recording, Enum.FinishRecordingOperation.Commit) end
	say("Done. The kit now uses your smooth " .. new.Name .. ".")
end)
status = label("Ready.")
status.TextColor3 = Color3.fromHex("#ffb39c")
plugin.Unloading:Connect(stop)
