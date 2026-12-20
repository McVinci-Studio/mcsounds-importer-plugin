# MCSounds Importer

Find Minecraft sounds and drag them straight into your DaVinci Resolve timeline, in both the free version and Resolve Studio. Each sound is downloaded once and kept in one folder, so it never goes missing from a project.

<img src="docs/panel.png" width="360" alt="The panel with a right-click search for anvil sounds" />

## Install

| Your Resolve | Download | Opens from |
| --- | --- | --- |
| Free version, Windows | [MCSounds-Importer-Setup.exe](https://github.com/McVinci-Studio/mcsounds-importer-plugin/releases/latest/download/MCSounds-Importer-Setup.exe) | Workspace > Scripts |
| Studio 19.0.2 or newer, Windows or macOS | [MCSounds-Importer.zip](https://github.com/McVinci-Studio/mcsounds-importer-plugin/releases/latest/download/MCSounds-Importer.zip) | Workspace > Workflow Integrations |

Both have the same panel and features, and they share your sounds, favorites and settings.

### Free version

1. Run the installer. If Windows warns about an unknown publisher, choose **More info > Run anyway**.
2. Choose **Yes, set it up** when it asks about opening the panel from Resolve.
3. In Resolve, open **Workspace > Scripts > MCSounds Importer**. Restart Resolve if the entry is not there yet.

Only Resolve Studio can load plugins, so this is a small app that waits in the system tray and opens its panel when you click the menu entry. Right-click the tray icon to turn that off or to quit. You can also open the panel from the Start menu.

### Resolve Studio

1. Download [MCSounds-Importer.zip](https://github.com/McVinci-Studio/mcsounds-importer-plugin/releases/latest/download/MCSounds-Importer.zip) and unpack the whole ZIP.
2. Run the installer:
   - **Windows:** double-click `install.cmd`. If Windows warns about an unknown publisher, choose **More info > Run anyway**.
   - **macOS:** open Terminal in the unpacked folder and run `sudo sh install.sh`.
3. Restart Resolve and open **Workspace > Workflow Integrations > MCSounds Importer**.

To install by hand instead, copy the `com.mcvincistudio.mcsoundsimporter` folder from the ZIP into Resolve's plugin folder, creating it if needed:

- **Windows:** `%PROGRAMDATA%\Blackmagic Design\DaVinci Resolve\Support\Workflow Integration Plugins`
- **macOS:** `/Library/Application Support/Blackmagic Design/DaVinci Resolve/Workflow Integration Plugins`

### Updating

Install the new version the same way. Your favorites, settings and sounds are kept.

## Use

| To do this | Do this |
| --- | --- |
| Hear a sound | Click it |
| Add it to your timeline | Drag it onto an audio track or into the Media Pool |
| Search from anywhere in the panel | Right-click and type, then drag a result out |
| Pick a specific variation | Click the number on the right, then drag the one you want |
| Mark a favorite | Click the star |
| Disable a sound or one variation | Right-click it. It turns grey and can't be played or dragged until you enable it again |
| Sort by name, most used or favorites | Use the first dropdown |
| Use sounds from another Minecraft version | Use the last dropdown (1.7.10 and newer) |
| Open or change the sound folder | Click the folder icon |
| Keep the panel above Resolve | Click the pin icon |

Resolve does not let plugins add items to its own right-click menus, so the right-click search works inside the panel only.

## Where files go

Sounds are saved in `McVinci Studio/Minecraft Sounds` in your user folder, as 48 kHz WAV files, because Resolve does not list Minecraft's Ogg Vorbis format as supported. If you pick another folder, new sounds go there and existing ones stay where they are, so older projects keep working. If you delete a sound by accident, dragging it again restores it to the same place.

Previews, favorites and settings are in `McVinci Studio/mcsounds-importer` in your app data folder.

A drag counts as a use when you let go outside the panel. On macOS the panel can't tell where you let go, so every drag counts.

## Development

```
npm install
npm start    # runs the panel without Resolve
npm test
```

To install the plugin from a clone, run `scripts\install.cmd` or `sudo sh scripts/install.sh`.

To publish a release, set the new version in both `manifest.xml` and `package.json`, commit, then push a matching tag such as `v0.2.0`. GitHub builds and tests both downloads and attaches them to the release. `npm run build` makes the Windows installer locally.

| Path | Contents |
| --- | --- |
| `main.js`, `preload.js` | Window, native drag and drop, and the bridge to the panel |
| `lib/catalog.js` | Sound list and downloads from Mojang's asset servers |
| `lib/library.js` | The sound folder |
| `lib/store.js` | Favorites, disabled sounds, use counts and settings |
| `lib/companion.js`, `lib/open-from-resolve.lua` | Opening the app from the free version's Scripts menu |
| `ui/` | The panel |

Since 21.1, the free version of Resolve does not let scripts start programs, open windows or use Python. Its menu script therefore saves a short note in Fusion's preferences, which it is allowed to do, and the app watches that file for it.

## Credits

Inspired by [MCSounds](https://github.com/KartoffelChipss/mcsounds) by KartoffelChipss. This plugin has its own code and reads Mojang's asset servers directly. The way the free version opens the app was worked out by [AutoSubs](https://github.com/tmoroney/auto-subs).

Minecraft and its sounds belong to Mojang and are not included here. Check the [Minecraft usage guidelines](https://www.minecraft.net/usage-guidelines) before publishing content that uses them. Not an official Minecraft product, and not affiliated with Mojang, Microsoft or Blackmagic Design.
