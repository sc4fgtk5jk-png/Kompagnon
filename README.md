<img src="ui/oeuf.png" width="92" alt="Infernal Egg">

# Tizécaille

Formerly **Kompagnon**. The Windows executable is still named `Kompagnon.exe`.

**English** · [Français](README.fr.md) · [Download for Windows](https://github.com/sc4fgtk5jk-png/Kompagnon/releases/latest)

**Multi-account organizer & in-game overlay for Dofus 3 on Windows**

Whose turn is it? Which character still needs that quest? Kompagnon keeps your team in turn order above the game and remembers where each character left off.

| Tool | What you can do |
| --- | --- |
| **Floating team bar** | Switch windows with one shortcut and spot your leader by the crown. |
| **Quest planner** | Group nearby stops and see which character still needs a prerequisite. |
| **Dungeon guides** | Check boss resistances, then save your strategy, team roles and room order. |
| **Treasure hunts** | Look up clues and copy a destination to paste into the game. |
| **Levelling log** | Time your runs and compare your best time with your group average. |

 ![Dungeon gallery · sample data](docs/preview/donjons.png)

Open **Quêtes liées** on a dungeon card to check each character’s saved progress. Portraits © Ankama load from DofusDB when visible.

**Achievements** · Search 2,857 entries, track progress per character and preview linked quests or dungeon guides.

<details>
<summary>Preview the quest planner · French interface, sample character</summary>

![Quest route with nearby stops and requirements to check](docs/preview/route.png)

</details>

## Get started

1. Download the Windows ZIP from the [latest stable release](https://github.com/sc4fgtk5jk-png/Kompagnon/releases/latest).
2. Extract the entire archive. Keep `WebView2Loader.dll` next to `Kompagnon.exe`.
3. Run `Kompagnon.exe`. With your characters connected, open **Équipe** to select your leader. Check **Réglages → Commandes** for your shortcuts.

Tizécaille checks GitHub for stable releases at startup. The French labels below match the French interface.

## Play across windows

- **Team bar** — Jump to the next or previous character, or assign a shortcut to each window. The bar learns turn order from Windows taskbar notifications.
- **Window layout** — Identify characters by name and colour, and restore their window positions.
- **Quest routes** — Open **Quêtes → Parcours de quêtes** and enter your character’s level. Use 200 for Omega characters. Each route starts at the first unfinished step recorded for that character.
- **Uncertain requirements** — Check **Accès à vérifier** for quests that need confirmation. If you already accepted one in game, choose **Déjà acceptée en jeu**. You can undo this without changing prerequisite progress.
- **Tools** — Look up the daily Almanax, follow treasure hunt clues, track Archmonsters and compare run times in the levelling log. Timers keep running while their windows are hidden.

## What Kompagnon can see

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
