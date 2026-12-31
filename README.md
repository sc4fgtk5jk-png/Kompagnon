**English** · [Français](README.fr.md) · [**Download Tizécaille for Windows**](https://github.com/sc4fgtk5jk-png/Tizecaille-Organizer-Dofus-3-Overlays-/releases/latest/download/Tizecaille.zip) · [Release notes](https://github.com/sc4fgtk5jk-png/Tizecaille-Organizer-Dofus-3-Overlays-/releases/latest)

![Tizécaille and the floating team bar](docs/preview/tizecaille-en.png)

# Multi-account organizer and overlay for Dofus 3

The **Squad HUD** keeps your characters in fixed positions. The green dot marks the active window and the crown marks your chosen leader. Drag the egg to move the HUD.

## Planning your next fight?

Search for a French name like **Bouftou Royal**. Scout matches keywords across 144 dungeons, 106 strategy guides and 1,998 quests offline. Select a linked quest to see saved progress for each character.

![Scout in French](docs/preview/eclaireur.png)

## Is everyone ready for the dungeon?

Check the boss’s resistances and save your strategy. Open **Linked quests** to see which characters still have a step to complete before the fight.

![Dungeon gallery](docs/preview/donjons.png)

## Pick up each character’s quest where you left off

Group nearby stops, check prerequisites and record progress separately for every character.

![Quest route](docs/preview/route.png)

## Keep the map in view

Click **+ Map** in Quests, Dungeons or Tools. In **Quests → Tracking**, choose a character and click the coordinates to locate the objective. **Refresh** reads saved progress.

## What changes with a new set?

In **Tools → Compare**, search for items in French, copy A to B and replace one piece. **B − A** includes set bonuses and penalties. Theoretical rolls exclude smithmagic, requirements and active effects. Data from [DofusDu.de](https://dofusdu.de).

## Shop once for the whole team

Pick any of the next seven Almanax days for up to eight characters. Add offerings, keys, loot and ingredients to one **Basket**. Tizécaille merges duplicates and deducts saved stock once per profession profile. Prices are entered manually.

## What can you craft with your loot?

Choose a profession and search for a resource. Open any matching recipe to see what’s missing for your batch based on the stock you entered.

![Recipes using wheat](docs/preview/atlas.png)

**Between fights**, compare net kamas per hour, time your runs or pick a new HUD palette.

![Palette and density settings](docs/preview/palettes.png)

_French UI with sample data. Game portraits via DofusDB, © Ankama._

## Get started on Windows

1. [Download Tizecaille.zip](https://github.com/sc4fgtk5jk-png/Tizecaille-Organizer-Dofus-3-Overlays-/releases/latest/download/Tizecaille.zip) and extract everything into a dedicated folder.
2. Run **Tizécaille.exe** with WebView2Loader.dll beside it.
3. Connect your characters, select a leader in **Team** and check your shortcuts in **Settings**.

Choose **English** or **Français** at first launch. Change it later in **Settings → Display**. Some labels and game data remain in French.

![Language](docs/preview/langue.png)

Already installed? If you use 0.73.0 or earlier, extract this version into a new folder and update your shortcut once. Your profile stays in the same location.

## Play across windows

- **Team bar** — Jump to the next or previous character, or assign a shortcut to each window. The bar learns turn order from Windows taskbar notifications.
- **Window layout** — Identify characters by name and colour, and restore their window positions.
- **Quest routes** — Open **Quêtes → Parcours de quêtes** and enter your character’s level. Use 200 for Omega characters. Each route starts at the first unfinished step recorded for that character.
- **Uncertain requirements** — Check **Accès à vérifier** for quests that need confirmation. If you already accepted one in game, choose **Déjà acceptée en jeu**. You can undo this without changing prerequisite progress.
- **Tools** — Look up the daily Almanax, follow treasure hunt clues, track Archmonsters and compare run times in the levelling log. Timers keep running while their windows are hidden.

## What Tizécaille can see

Tizécaille brings windows to the foreground. It does not read game memory, inspect game traffic or send clicks or keystrokes to the game. You paste and confirm copied `/travel` commands yourself. The optional return-to-leader feature uses local recognition of the combat results screen. Quest routes rely on progress you record, without reading your inventory or quest log.

The Almanax and treasure hunts use [DofusDu.de](https://api.dofusdu.de) and [DofusDB](https://dofusdb.fr). Team sharing uses [ntfy.sh](https://ntfy.sh) for presence, progress, meeting points and messages. Online narration sends step text to Microsoft. Windows voices work offline.

## Build and contribute

Tizécaille uses Tauri 2, Rust and an embedded HTML/JavaScript interface. On Windows, install Rust, Visual Studio C++ Build Tools and the Tauri CLI, then run the following from the repository root.

```sh
cargo install tauri-cli --version "^2"
cd src-tauri
cargo tauri build
```

See the [Linux cross-build instructions](README.fr.md#depuis-linux-cross-compilation) and [technical guide](LISEZ-MOI.md) in French. Issues and pull requests are welcome. Check new coordinates against two sources and write guide text in your own words.

Tizécaille is an unofficial fan project, independent of Ankama. Dofus is a trademark of Ankama Games. [MIT licence](LICENSE)
