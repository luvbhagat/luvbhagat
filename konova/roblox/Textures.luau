-- Paste image ids here (from the texture pack, uploaded in Asset Manager) for the full look.
-- Empty entries use textures that ship with Roblox, so scenes always play.
local Textures = {
	ids = {
		glow = "", spark = "", star = "", smoke = "", flame = "", ring = "",
		shard = "", feather = "", square = "", glyph = "", petal = "", bubble = "", beam = "",
	},
}
local P = "rbxasset://textures/particles/"
local FALLBACK = {
	smoke = P .. "smoke_main.dds", flame = P .. "fire_main.dds", ring = P .. "explosion01_shockwave_main.dds",
	glow = P .. "forcefield_glow_main.dds", bubble = P .. "forcefield_glow_main.dds",
}
local function id(name)
	local x = tostring(Textures.ids[name] or "")
	if x == "" then return nil end
	return if string.match(x, "^%d+$") then "rbxassetid://" .. x else x
end
function Textures.particle(name) return id(name) or FALLBACK[name] or P .. "sparkles_main.dds" end
function Textures.beam() return id("beam") or "" end
return Textures
