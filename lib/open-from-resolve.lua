-- Opens the MCSounds Importer panel from Workspace > Scripts.
-- The free version of Resolve does not let scripts start programs or write files freely.
-- It does let them save a Fusion preference, so this leaves a note there. The MCSounds
-- Importer app is waiting for that note and opens its panel.
-- Keep this free of io, os.execute, require and UIManager: none of them work there.

-- Which of these globals exists depends on the Resolve version, and reading a missing one may raise an error.
local function try(get)
    local ok, value = pcall(get)
    return ok and value or nil
end
local fusionApp = try(function() return fusion end)
    or try(function() return fu end)
    or try(function() return resolve:Fusion() end)

fusionApp:SetPrefs("Global.McVinciStudio.OpenMCSounds", os.time() .. " " .. os.clock())
if type(fusionApp.SavePrefs) == "function" then
    fusionApp:SavePrefs()
else
    -- Resolve 21.1.2 and newer have no SavePrefs, but SetData also writes the preferences to disk.
    fusionApp:SetData("McVinciStudio.Saved", os.time())
end

print("Opening MCSounds Importer. If nothing happens, start the MCSounds Importer app once.")
