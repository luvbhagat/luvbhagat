-- Paste image ids here (from the texture pack, uploaded in Asset Manager) for the full look.
-- Empty entries use textures that ship with Roblox, so scenes always play.
local Textures = {
	ids = {
		glow = "", spark = "", star = "", smoke = "", flame = "", ring = "",
		shard = "", feather = "", square = "", glyph = "", petal = "", bubble = "", beam = "",
		flare = "", fire = "", puff = "", blaze = "", splash = "", -- the last four are 4x4 flipbooks
		surface = "", -- streaks on the glowing 3D shapes
	},
}
local P = "rbxasset://textures/particles/"
local FALLBACK = {
	smoke = P .. "smoke_main.dds", flame = P .. "fire_main.dds", ring = P .. "explosion01_shockwave_main.dds",
	fire = P .. "fire_main.dds", blaze = P .. "fire_main.dds", puff = P .. "smoke_main.dds", splash = P .. "smoke_main.dds", flare = P .. "forcefield_glow_main.dds",
	glow = P .. "forcefield_glow_main.dds", bubble = P .. "forcefield_glow_main.dds",
}
local function id(name)
	local x = tostring(Textures.ids[name] or "")
	if x == "" then return nil end
	return if string.match(x, "^%d+$") then "rbxassetid://" .. x else x
end
function Textures.particle(name) return id(name) or FALLBACK[name] or P .. "sparkles_main.dds" end
local SHEET = { fire = true, puff = true, blaze = true, splash = true }
function Textures.sheet(name) return SHEET[name] and id(name) ~= nil end
function Textures.surface(mat) return if mat == "neon" then id("surface") else nil end
function Textures.beam() return id("beam") or "" end
return Textures
